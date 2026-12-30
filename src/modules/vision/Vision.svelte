<script lang="ts">
 import {onMount,tick,untrack} from 'svelte'
 import type {City} from '../../app/config'
 import {tauriService} from '../../services/tauri'
 import {capture,clip,getSetup,key,visionRequest,type Box,type Setup} from './screen'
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
 let rects=$state<Box[]>([]),bounds=$state<Box>([0,0,0,0]),source:HTMLCanvasElement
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
  source=undefined as unknown as HTMLCanvasElement
  board.width=1;board.height=1;drag=undefined
 }
 function draw(temp?:Box){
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
   }
   if(!alive)return
   msg='';board.width=source.width;board.height=source.height;draw()
   modal.showModal()
   zoom=Math.min(1,(modal.clientWidth-32)/board.width)
  }catch(e){msg='Calibração interrompida. '+String(e)}
  finally{busy=false}
 }
 async function accept(){
  if(!validSelection(rects,bounds[2],bounds[3]))return
  const crops=rects.map(r=>clip(source,r))
  modal.close();resetBoard()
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
  clear();busy=true;demo=!!crops&&demo;msg='Lendo as duas diferenças localmente…'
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
  finally{clearTimeout(timeout);busy=false}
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
  busy=true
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
  finally{busy=false}
 }
 onMount(()=>{
  const unsubscribe=visionRequest.subscribe(text=>{
   if(!text)return
   visionRequest.set('');request=text
   if(!busy)void tick().then(()=>{if(alive)void read()})
  })
  return ()=>{alive=false;unsubscribe();clearTimeout(timer);stopOCR()}
 })
</script>
<section class="vision">
 <h2>Janus Vision</h2>
 <small>{city.name||'Sem projeto'} · OCR local</small>
 <p>Deixe as diferenças visíveis, sem cobri-las com o Janus. Calibre novamente se mover a janela ou alterar a escala.</p>
 <div class="buttons">
  <button class="primary" disabled={busy||!setup} onclick={()=>{request='';void read()}}>Ler agora</button>
  <button disabled={busy||!tauriService.isNative} onclick={()=>calibrate()}>{setup?'Recalibrar':'Calibrar tela'}</button>
  <button disabled={busy} onclick={()=>input?.click()}>Testar imagem</button>
  <input hidden type="file" accept="image/png,image/jpeg,image/webp" bind:this={input} onchange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void calibrate(f)}}/>
 </div>
 {#if setup}
  <label><input type="checkbox" checked={setup.auto} disabled={busy} onchange={e=>setup&&persist({...setup,auto:e.currentTarget.checked})}/> Ler ao escolher uma divergência de área compatível com {'{X}'}</label>
  <button disabled={busy} onclick={()=>{clear();setup=undefined;localStorage.removeItem(key(id));msg='Calibração apagada.'}}>Esquecer regiões</button>
 {/if}
 <p role="status">{msg}</p>
 {#if shots.length}
  <strong>{demo?'Teste com imagem · sem leitura ao vivo':'Leitura da tela · válida por 90 s'}</strong>
  {#if request}<p>Atalho selecionado · {labels[target]}</p>{/if}
  <label><input type="checkbox" disabled={busy} bind:checked={confirmed}/> Confirmei o imóvel, a opção Aferir, os sinais e o texto do projeto.</label>
  {#if shots[2]}<small>Referência do imóvel</small><img src={shots[2]} alt="Referência do cadastro" />{/if}
  {#each shots.slice(0,2) as url,i}
   <article>
    <strong>{names[i]}</strong>
    <img src={url} alt={'Recorte de '+names[i]} />
    <label>Diferença em m² {values[i]!==autoValues[i]?'· edição manual':''}
     <input type="text" disabled={busy} placeholder="Ex. -133,96" bind:value={values[i]} oninput={()=>confirmed=false}/>
    </label>
    <p>{output(i)||(!numberBR(values[i])?'Informe um valor diferente de zero com duas casas decimais.':'O tipo ou o sinal não corresponde ao atalho.')}</p>
    <button class="primary" disabled={busy||!confirmed||!output(i)} onclick={()=>copy(i)}>Copiar · {names[i]}</button>
   </article>
  {/each}
  <button disabled={busy} onclick={()=>{clear();msg='';request=''}}>Limpar leitura</button>
 {/if}
 <details>
  <summary>Modelos de divergência</summary>
  <p>Revise antes de usar. O Janus sugere o primeiro modelo compatível do projeto ou um exemplo genérico. Mantenha um único {'{X}'} para o valor absoluto.</p>
  {#each labels as name,i}
   <label>{name}<textarea rows="3" bind:value={custom[i]}></textarea></label>
  {/each}
  <button disabled={busy||!custom.every(validTemplate)} onclick={()=>{templates=custom.slice();localStorage.setItem(key(id)+'.texts',JSON.stringify(templates));confirmed=false;msg='Modelos salvos localmente.'}}>Salvar modelos</button>
  <button onclick={()=>{custom=original.slice()}}>Restaurar sugestões</button>
 </details>
</section>
<dialog bind:this={modal} oncancel={resetBoard}>
 <strong>{rects.length===0?'1 · Lote':rects.length===1?'2 · Construção':reference&&rects.length===2?'3 · Código do imóvel':'Confira as regiões'}</strong>
 <p>{reference&&rects.length===2?'Marque o código do imóvel para detectar a troca de registro.':'Arraste em volta do número de Diferença, incluindo o sinal e uma pequena margem. Evite rótulos e linhas.'}</p>
 <label><input type="checkbox" disabled={rects.length===3} bind:checked={reference}/> Conferir também a região do código do imóvel</label>
 <div class="buttons">
  <button onclick={()=>zoom=Math.max(0.05,zoom/1.5)}>−</button>
  <button onclick={()=>zoom=Math.min(6,zoom*1.5)}>+</button>
  <button onclick={()=>{rects.pop();draw()}}>Desfazer</button>
  <button onclick={()=>{modal.close();resetBoard()}}>Cancelar</button>
  <button class="primary" disabled={reference&&rects.length!==3||!validSelection(rects,bounds[2],bounds[3])} onclick={accept}>{demo?'Ler imagem':'Salvar e ler'}</button>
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
 h2{font-size:16px;margin:0}
 p,label,details{display:block;margin:8px 0}
 small{color:var(--ink-secondary)}
 .buttons{display:flex;gap:5px;flex-wrap:wrap}
 button,textarea,input[type=text]{font:inherit;padding:7px;border-radius:7px;color:inherit;background:var(--surface-control);border:1px solid var(--border-subtle)}
 button,summary{cursor:pointer}
 button:disabled{opacity:.5;cursor:default}
 button.primary{background:var(--accent);color:var(--surface-card)}
 textarea,input[type=text]{width:100%;background:var(--surface-input);user-select:text}
 article,details,dialog{border-radius:10px;background:var(--surface-card);border:1px solid var(--border-subtle);padding:10px;margin:8px 0}
 img{display:block;height:43px;max-width:100%;object-fit:contain;margin:5px 0}
 dialog{margin:auto;width:96vw;max-width:96vw;max-height:96vh}
 dialog[open]{display:flex;flex-direction:column;height:94vh}
 dialog::backdrop{background:#101c2abf}
 .stage{overflow:auto;flex:1;min-height:0;background:#34434c;margin-top:8px}
 canvas{touch-action:none;display:block;max-width:none;cursor:crosshair}
</style>
