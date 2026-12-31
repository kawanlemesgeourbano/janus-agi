<script lang="ts">
 import Activities from './Activities.svelte'
 import {activeCity} from '../../app/state'
 import {projectLabel} from '../../models/project-ui.mjs'
 let mode=$state('activities')
 import {onMount} from 'svelte'
 import {tauriService} from '../../services/tauri'
 import {showPage} from '../../app/navigation'
 import {audit,batches} from './check.mjs'
 import {search,validate,storage} from './guide.mjs'
 type Card={source:string,ref:string,title:string,text:string,images:string[]}
 type Base={cards:Card[],media:Record<string,string>}
 let guide=$state(false),busy=$state(true),msg=$state(''),filename=$state('')
 let base=$state.raw<Base>(), report=$state.raw<ReturnType<typeof audit>>()
 let part=$state(0)
 const chunks=$derived(batches(report?.codes??[]))
 let q=$state(''),source=$state(''),pics=$state(false),limit=$state(30)
 let manual=$state<HTMLInputElement>(),csv=$state<HTMLInputElement>()
 let dialog:HTMLDialogElement,zoom=$state(''),large=$state(false)
 const results=$derived<Card[]>(search(base?.cards??[],q,source,pics))
 function reset(){source='';q='';pics=false;limit=30}
 onMount(()=>{storage('get').then(v=>{if(v)base=validate(v)}).catch(()=>msg='Reimporte a base local.').finally(()=>busy=false)})
 async function load(input:HTMLInputElement,manual:boolean){
   const f=input.files?.[0];input.value=''
   if(!f)return
   busy=true;msg=''
   try{
     if(!manual){report=undefined;part=0;filename=f.name;limit=30}
     if(f.size>(manual?40:15)*1024*1024)throw Error('Divida o arquivo em partes menores.')
     const bytes=await f.arrayBuffer()
     let text:string
     try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
     catch{text=new TextDecoder('windows-1252').decode(bytes)}
     if(manual){
       const data=validate(JSON.parse(text))
       await storage('put',data);base=data;reset();msg='Base salva neste computador.'
     }else report=audit(text)
   }catch(e){msg=e instanceof SyntaxError?'Selecione o arquivo .janusbase extraído do ZIP.':String(e)}
   finally{busy=false}
 }
 async function remove(){
   try{await storage('delete');base=undefined;reset();msg='Base removida deste Janus.'}catch{msg='Falha ao remover a base.'}
 }
 async function copy(){
   const text=chunks[part]
   if(!text)return
   try{await (tauriService.isNative?tauriService.copyText(text):navigator.clipboard.writeText(text));msg=chunks.length>1?'Parte '+(part+1)+' copiada.':'Códigos copiados.'}
   catch{msg='Falha ao copiar. Selecione os códigos na lista.'}
 }
</script>
<div class="desk">
 <div class="bar">
  <button type="button" onclick={()=>showPage('divergences')}>← Voltar</button>
  <button type="button" class={{chosen:!guide}} onclick={()=>{guide=false;msg='';limit=30}}>Check</button>
  <button type="button" class={{chosen:guide}} onclick={()=>{guide=true;msg='';limit=30}}>Guias e exemplos</button>
 </div>
 <div class="scroll">
 {#if guide}
  <h2>Consulta offline</h2>
  <p>Escolha o manual do município. Os critérios podem variar entre projetos.</p>
  <div class="bar">
   <button disabled={busy} onclick={()=>manual?.click()}>{base?'Trocar base':'Importar .janusbase'}</button>
   <input hidden type="file" accept=".janusbase" bind:this={manual} onchange={e=>load(e.currentTarget,true)}/>
   {#if base}<button onclick={remove} disabled={busy}>Remover base</button>{/if}
  </div>
 {:else}
  <h2>{projectLabel($activeCity.name)||'Janus Check'}</h2>
  <select aria-label="Modo de conferência" bind:value={mode}>
   <option value="activities">Atividades extras</option>
   <option value="cross">Conferência cruzada</option>
   <option value="descriptions">Descrições de divergências</option>
   <option value="legacy">Conferência básica de áreas e pisos</option>
  </select>
  {#if mode!=='legacy'}
   {#key $activeCity.id+mode}<Activities {mode}/>{/key}
  {:else}
  <p>CSV local de até 15 MB. O arquivo original fica intacto.</p>
  <button class="chosen" disabled={busy} onclick={()=>csv?.click()}>Abrir CSV</button>
  <input hidden type="file" accept=".csv,.tsv" bind:this={csv} onchange={e=>load(e.currentTarget,false)}/>
  <small>{filename}</small>
  {/if}
 {/if}
 <p role="status">{busy?'Lendo dados locais…':msg}</p>
 {#if guide && base}
  <select aria-label="Manual" bind:value={source} onchange={()=>limit=30}>
   <option value="">Todos os manuais</option>
   {#each [...new Set(base.cards.map(c=>c.source))] as name}<option value={name}>{name}</option>{/each}
  </select>
  <input type="search" placeholder="Quando indicar possível demolição?" aria-label="Sua dúvida" bind:value={q} oninput={()=>limit=30}/>
  <div class="bar">{#each ['Área do lote','Logradouro','Edificação entre lotes'] as topic}<button onclick={()=>{q=topic;limit=30}}>{topic}</button>{/each}</div>
  <p><label><input type="checkbox" bind:checked={pics}/> Só com imagens</label> · {results.length} trechos</p>
  {#if !results.length}<p>Nenhum trecho encontrado. Tente outra palavra ou limpe os filtros.</p>{/if}
  {#each results.slice(0,limit) as c,i (c)}
   <details open={i===0&&!!q.trim()}>
    <summary><small>{c.source} · {c.ref}</small>{c.title}</summary>
    <div class="excerpt">{c.text}</div>
    {#each c.images as k}
     <button class="photo" onclick={()=>{zoom=base?.media[k]??'';large=false;dialog.showModal()}}><img loading="lazy" alt={c.title} src={base.media[k]}/>Ampliar imagem</button>
    {/each}
   </details>
  {/each}
  {#if results.length>limit}<button onclick={()=>limit+=30}>Ver mais</button>{/if}
 {:else if !guide && mode==='legacy' && report}
  <article><strong>{report.issues.length} de {report.total} linhas para revisar</strong>
   <p>{report.codes.length} códigos únicos · {report.identifier}</p>
   {#if chunks.length>1}
    <select aria-label="Parte para copiar" bind:value={part}>
     {#each chunks as chunk,i}<option value={i}>Parte {i+1} de {chunks.length}</option>{/each}
    </select>
   {/if}
   <button class="chosen" disabled={!report.codes.length} onclick={copy}>{chunks.length>1?'Copiar códigos desta parte':'Copiar somente códigos'}</button>
   <small>Regras aplicáveis · {report.checks.join(' · ')}</small>
   <small>Linhas sem código confiável ficam apenas no relatório. Confira as regras específicas da prefeitura separadamente.</small>
  </article>
  {#each report.issues.slice(0,limit) as item}
   <article><strong>{item.code||'Sem código confiável'}</strong> · linha {item.line}
    {#each item.errors as error}<p>{error}</p>{/each}
   </article>
  {/each}
  {#if report.issues.length>limit}<button onclick={()=>limit+=30}>Ver mais</button>{/if}
 {/if}
 </div>
 <dialog bind:this={dialog} onclose={()=>zoom=''}>
  <div class="bar"><button onclick={()=>dialog.close()}>Fechar</button><button onclick={()=>large=!large}>{large?'Ajustar':'Tamanho real'}</button></div>
  {#if zoom}<div class="preview"><img class={{large}} src={zoom} alt="Exemplo do manual"/></div>{/if}
 </dialog>
</div>
<style>
 .desk{display:flex;flex-direction:column;flex:1;min-height:0;gap:9px;padding-top:10px;font-size:12px;color:var(--ink-primary);line-height:1.55;overflow-wrap:anywhere}
 .scroll,.preview{overflow:auto;min-height:0;user-select:text;padding:0 5px 12px 0}
 .bar{display:flex;gap:6px;flex-wrap:wrap}
 h2{font-size:15px;margin:3px 0}
 p,small{margin:5px 0 9px}
 small{display:block;color:var(--ink-secondary);font-size:11px}
 button,select,input[type=search]{border-radius:8px;background:var(--surface-control);color:inherit;border:1px solid var(--border-subtle);padding:7px 10px;font:inherit;cursor:pointer}
 button:hover{border-color:var(--accent)}
 button.chosen{background:var(--accent);color:var(--surface-card)}
 button:disabled{opacity:.55;cursor:default}
 select,input[type=search]{width:100%;margin-bottom:8px;background:var(--surface-input)}
 article,details,dialog{border:1px solid var(--border-subtle);border-radius:10px;background:var(--surface-card);padding:11px;margin-bottom:7px;color:inherit}
 summary{cursor:pointer;font-weight:bold}
 .excerpt{white-space:pre-line;margin:9px 0}
 .photo,img{display:block;width:100%;margin:6px 0}
 dialog{width:95vw;margin:auto}
 dialog::backdrop{background:#101f30aa}
 .preview{max-height:72vh}
 img.large{width:auto;max-width:none}
</style>
