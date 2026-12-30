<script lang="ts">
 import {onMount,tick,untrack} from 'svelte'
 import type {City} from '../../app/config'
 import {tauriService} from '../../services/tauri'
 import {showPage,setCompact} from '../../app/navigation'
 import {capture,clip,getSetup,key,visionBusy,visionRequest,type Box,type Setup} from './screen'
 import {labels,names,defaults,consensus,numberBR,preview,slot,validSelection,validTemplate} from './logic.mjs'
 import {recognize,stopOCR} from './ocr'
 let {city}:{city:City}=$props()
 const id=untrack(()=>city.id)
 let setup=$state<Setup|undefined>(getSetup(id))
 const original=defaults.map((text,i)=>city.items.find(item=>slot(item)===i)?.text??text)
 function loadTemplates(){
  try{const list=JSON.parse(localStorage.getItem(key(id)+'.texts')??'null')
   if(Array.isArray(list)&&list.length===4&&list.every(validTemplate))return list as string[]
  }catch{}
  return original.slice()
 }
 let templates=$state<string[]>(loadTemplates())
 let custom=$state(loadTemplates())
 let msg=$state(''),busy=$state(false),demo=$state(false),confirmed=$state(false),request=$state('')
 let shots=$state<string[]>([]),values=$state<string[]>([]),autoValues=$state<string[]>([])
 let rects=$state<Box[]>([]),bounds=$state<Box>([0,0,0,0]),source:HTMLCanvasElement|undefined
 let modal:HTMLDialogElement,board:HTMLCanvasElement,input=$state<HTMLInputElement>(),zoom=$state(1)
 let reference=$state(false)
 let drag:number[]|undefined,alive=true,expires=0,timer=0
 const target=$derived(slot({text:request}))
 function clear(){
  clearTimeout(timer);shots=[];values=[];autoValues=[];confirmed=false;expires=0
 }
 function persist(s:Setup){
  localStorage.setItem(key(id),JSON.stringify(s));setup=s
 }
 function resetBoard(){
  source=undefined
  if(board){board.width=1;board.height=1}
  drag=undefined
 }
 function closeCalibration(){
  if(modal?.open)modal.close()
  resetBoard()
  visionBusy.set(false)
 }
 function draw(temp?:Box){
  if(!source||!board)return
  const ctx=board.getContext('2d')!
  ctx.drawImage(source,0,0)
  ctx.lineWidth=1.5
  for(const [i,r] of [...rects,...(temp?[temp]:[])].entries()){
   ctx.strokeStyle=['#00749a','#c94206','#168448'][i]
   ctx.strokeRect(...r)
  }
 }
 function point(e:PointerEvent){
  const b=board.getBoundingClientRect()
  if(!b.width||!b.height)return [0,0]
  return [Math.max(0,Math.min(board.width,Math.round((e.clientX-b.left)*board.width/b.width))),Math.max(0,Math.min(board.height,Math.round((e.clientY-b.top)*board.height/b.height)))]
 }
 function move(e:PointerEvent,finish=false){
  if(!drag)return
  const [x,y]=point(e)
  const box:Box=[Math.min(drag[0],x),Math.min(drag[1],y),Math.abs(drag[0]-x),Math.abs(drag[1]-y)]
  if(!finish){draw(box);return}
  drag=undefined
  if(box[2]>=12&&box[3]>=7&&box[2]<=480&&box[3]<=120)rects.push(box)
  draw()
 }
 async function calibrate(file?:File){
  clear();request='';busy=true;demo=!!file;reference=false;rects=[];msg=''
  visionBusy.set(true)
  let opened=false
  try{
   if(file){
    if(file.size>16000000)throw Error('Imagem muito grande.')
    const image=await createImageBitmap(file)
    if(image.width*image.height>17000000){image.close();throw Error('Use uma imagem menor.')}
    source=document.createElement('canvas');source.width=image.width;source.height=image.height
    source.getContext('2d')!.drawImage(image,0,0);image.close()
    bounds=[0,0,source.width,source.height]
   }else{
    for(let n=3;n>0;n--){msg='Mova o cursor ao monitor do GeoSystem. Captura em '+n+' s…';await new Promise(r=>setTimeout(r,1000));if(!alive)return}
    const snap=await capture();bounds=snap.bounds;source=snap.canvas
    if(tauriService.isNative){
     await setCompact(false).catch(()=>{})
     await tauriService.showAndFocus().catch(()=>{})
    }
   }
   if(!alive||!source)return
   msg='';board.width=source.width;board.height=source.height;draw()
   if(!modal.open)modal.showModal()
   opened=true
   await tick()
   const avail=Math.max(260,(modal.clientWidth||window.innerWidth)-40)
   zoom=Math.max(0.15,Math.min(1,avail/board.width))
  }catch(e){msg='Calibração interrompida. '+String(e)}
  finally{
   busy=false
   if(!opened)visionBusy.set(false)
  }
 }
 async function accept(){
  if(!source||!validSelection(rects,bounds[2],bounds[3]))return
  const crops=rects.map(r=>clip(source!,r))
  closeCalibration()
  if(!demo)persist({rects:$state.snapshot(rects),monitor:bounds,auto:false})
  await read(crops)
 }
 async function live(){
  if(!setup||!validSelection(setup.rects,setup.monitor[2],setup.monitor[3]))throw Error('Calibre primeiro.')
  const images=[]
  for(const r of setup.rects)images.push((await capture($state.snapshot(setup.monitor),$state.snapshot(r))).canvas)
  return images
 }
 async function read(crops?:HTMLCanvasElement[]){
  if(busy)return
  clear();busy=true;visionBusy.set(true);demo=!!crops&&demo;msg='Lendo as duas diferenças localmente…'
  let timeout=0
  try{
   const images=crops??await live()
   const texts=[]
   const deadline=new Promise<never>((_,reject)=>{timeout=window.setTimeout(()=>reject(Error('Tempo de leitura excedido.')),25000)})
   for(const image of images.slice(0,2)){
    if(!alive)return
    texts.push(consensus(await Promise.race([recognize(image),deadline])))
   }
   if(!alive)return
   shots=images.map(c=>c.toDataURL());values=texts.slice();autoValues=texts
   expires=Date.now()+90000
   timer=window.setTimeout(()=>{clear();msg='Leitura expirada. Leia o imóvel novamente.'},90000)
   msg=texts.every(Boolean)?'Confira o sinal e o valor nos recortes.':'Valor zero ou incerto. Revise o recorte e preencha manualmente se necessário.'
  }catch(e){stopOCR();msg='Falha na leitura. '+String(e)}
  finally{clearTimeout(timeout);busy=false;visionBusy.set(false)}
 }
 function output(i:number){
  const n=numberBR(values[i])
  if(!n)return ''
  const k=i*2+Number(n<0)
  if(request&&target!==k)return ''
  const list=templates.slice()
  if(request)list[k]=request
  return preview(values[i],list,i)
 }
 async function copy(i:number){
  const text=output(i)
  if(!confirmed||!text||busy)return
  busy=true;visionBusy.set(true)
  try{
   if(!demo){
    const now=await live()
    if(now.some((im,j)=>im.toDataURL()!==shots[j])){clear();msg='A tela mudou. Leia novamente.';return}
   }
   if(!alive||Date.now()>=expires||text!==output(i)||!confirmed)return
   if(tauriService.isNative)await tauriService.copyText(text)
   else await navigator.clipboard.writeText(text)
   msg='Divergência copiada. Confira o imóvel antes de colar.'
   confirmed=false
  }catch(e){clear();msg='Cópia interrompida. '+String(e)}
  finally{busy=false;visionBusy.set(false)}
 }
 onMount(()=>{
  const unsubscribe=visionRequest.subscribe(text=>{
   if(!text)return
   visionRequest.set('');request=text
   if(!busy)void tick().then(()=>{if(alive)void read()})
  })
  return ()=>{alive=false;unsubscribe();clearTimeout(timer);closeCalibration();stopOCR()}
 })
</script>
<section class="vision">
 <div class="vision-top">
  <button type="button" class="back-btn" onclick={()=>showPage('divergences')}>← Voltar</button>
  <div>
   <h2>Janus Vision</h2>
   <small>{city.name||'Sem projeto'} · OCR local</small>
  </div>
 </div>
 <div class="buttons">
  <button type="button" class="primary" disabled={busy||!setup} onclick={()=>{request='';void read()}}>Ler agora</button>
  <button type="button" disabled={busy||!tauriService.isNative} onclick={()=>calibrate()}>{setup?'Recalibrar':'Calibrar tela'}</button>
  <button type="button" disabled={busy} onclick={()=>input?.click()}>Testar imagem</button>
  <input hidden type="file" accept="image/png,image/jpeg,image/webp" bind:this={input} onchange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void calibrate(f)}}/>
 </div>
 {#if setup}
  <label><input type="checkbox" checked={setup.auto} disabled={busy} onchange={e=>setup&&persist({...setup,auto:e.currentTarget.checked})}/> Ler ao escolher uma divergência de área com {'{X}'}</label>
  <button type="button" disabled={busy} onclick={()=>{clear();setup=undefined;localStorage.removeItem(key(id));msg='Calibração apagada.'}}>Esquecer regiões</button>
 {/if}
 {#if msg}<p class="status-msg" role="status">{msg}</p>{/if}
 {#if shots.length}
  <strong>{demo?'Teste com imagem':'Leitura da tela · válida por 90 s'}</strong>
  {#if request}<p>Atalho selecionado · {labels[target]}</p>{/if}
  <label><input type="checkbox" disabled={busy} bind:checked={confirmed}/> Confirmei o imóvel, Aferir, sinais e texto.</label>
  {#if shots[2]}<small>Referência do imóvel</small><img src={shots[2]} alt="Referência do cadastro" />{/if}
  {#each shots.slice(0,2) as url,i}
   <article>
    <strong>{names[i]}</strong>
    <img src={url} alt={'Recorte de '+names[i]} />
    <label>Diferença em m² {values[i]!==autoValues[i]?'· edição manual':''}
     <input type="text" disabled={busy} placeholder="Ex. -133,96" bind:value={values[i]} oninput={()=>confirmed=false}/>
    </label>
    <p>{output(i)||(!numberBR(values[i])?'Informe um valor diferente de zero com duas casas decimais.':'O tipo ou o sinal não corresponde ao atalho.')}</p>
    <button type="button" class="primary" disabled={busy||!confirmed||!output(i)} onclick={()=>copy(i)}>Copiar · {names[i]}</button>
   </article>
  {/each}
  <button type="button" disabled={busy} onclick={()=>{clear();msg='';request=''}}>Limpar leitura</button>
 {/if}
 <details>
  <summary>Modelos de divergência</summary>
  {#each labels as name,i}
   <label>{name}<textarea rows="3" bind:value={custom[i]}></textarea></label>
  {/each}
  <div class="buttons">
   <button type="button" disabled={busy||!custom.every(validTemplate)} onclick={()=>{templates=custom.slice();localStorage.setItem(key(id)+'.texts',JSON.stringify(templates));confirmed=false;msg='Modelos salvos localmente.'}}>Salvar modelos</button>
   <button type="button" onclick={()=>{custom=original.slice()}}>Restaurar</button>
  </div>
 </details>
</section>
<dialog bind:this={modal} onclose={closeCalibration} oncancel={e=>{e.preventDefault();closeCalibration()}}>
 <div class="dialog-head">
  <strong>{rects.length===0?'1 · Lote':rects.length===1?'2 · Construção':reference&&rects.length===2?'3 · Código do imóvel':'Confira as regiões'}</strong>
  <button type="button" class="close-dialog" aria-label="Fechar calibração" onclick={closeCalibration}>×</button>
 </div>
 <p>{reference&&rects.length===2?'Marque o código do imóvel para detectar a troca de registro.':'Arraste ao redor do número de Diferença (incluindo o sinal negativo).'}</p>
 <label><input type="checkbox" disabled={rects.length===3} bind:checked={reference}/> Conferir também o código do imóvel</label>
 <div class="buttons">
  <button type="button" onclick={()=>zoom=Math.max(0.1,zoom/1.4)}>−</button>
  <button type="button" onclick={()=>zoom=Math.min(6,zoom*1.4)}>+</button>
  <button type="button" onclick={()=>{rects.pop();draw()}}>Desfazer</button>
  <button type="button" onclick={closeCalibration}>Cancelar</button>
  <button type="button" class="primary" disabled={reference&&rects.length!==3||!validSelection(rects,bounds[2],bounds[3])} onclick={accept}>{demo?'Ler imagem':'Salvar e ler'}</button>
 </div>
 <div class="stage">
  <canvas bind:this={board} style:width={bounds[2]?bounds[2]*zoom+'px':'100%'}
   onpointerdown={e=>{if(rects.length<(reference?3:2)){board.setPointerCapture(e.pointerId);drag=point(e)}}}
   onpointermove={e=>move(e)} onpointerup={e=>move(e,true)} onpointercancel={()=>{drag=undefined;draw()}}></canvas>
 </div>
</dialog>
<style>
 .vision,dialog{font-size:12px;line-height:1.5;color:var(--ink-primary)}
 .vision{flex:1;min-height:0;overflow:auto;padding:10px 5px 15px 0}
 .vision-top{display:flex;align-items:center;gap:10px;margin-bottom:10px}
 .back-btn{padding:5px 10px;font-size:11px;font-weight:600}
 h2{font-size:15px;margin:0}
 p,label,details{display:block;margin:8px 0}
 small{color:var(--ink-secondary)}
 .status-msg{padding:7px 10px;border-radius:var(--radius-sm);background:var(--accent-soft);color:var(--accent);font-weight:600}
 .buttons{display:flex;gap:6px;flex-wrap:wrap}
 button,textarea,input[type=text]{font:inherit;padding:7px 10px;border-radius:var(--radius-sm);color:inherit;background:var(--surface-control);border:1px solid var(--border-subtle)}
 button,summary{cursor:pointer}
 button:disabled{opacity:.5;cursor:default}
 button.primary{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
 textarea,input[type=text]{width:100%;background:var(--surface-input);user-select:text}
 article,details,dialog{border-radius:var(--radius-md);background:var(--surface-card);border:1px solid var(--border-subtle);padding:10px;margin:8px 0}
 img{display:block;height:43px;max-width:100%;object-fit:contain;margin:5px 0}
 dialog{margin:auto;width:96vw;max-width:96vw;max-height:94vh}
 dialog[open]{display:flex;flex-direction:column;height:92vh}
 dialog::backdrop{background:rgba(16,28,42,0.72)}
 .dialog-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
 .close-dialog{padding:2px 8px;font-size:16px;line-height:1.2}
 .stage{overflow:auto;flex:1;min-height:0;background:#26323a;border-radius:var(--radius-sm);margin-top:8px}
 canvas{touch-action:none;display:block;max-width:none;cursor:crosshair}
</style>
