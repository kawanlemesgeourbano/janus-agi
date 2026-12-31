<script lang="ts">
 import {onMount,tick} from 'svelte'
 import {invoke} from '@tauri-apps/api/core'
 import {preset,csv,totals} from './cadastro.mjs'
 type Layer={key:string,name:string,fields:string[],count:number,crs:string,units:string}
 type Row={id:string,fid:string,issues:string[]}
 type Report={total:number,rows:Row[]}
 let {city,initial,searchId,prepare}:{city:string,initial:string,searchId:string,prepare:(text:string)=>void}=$props()
 let layers=$state.raw<Layer[]>([]),selected=$state(''),mode=$state('lots')
 let layer=$derived(layers.find(l=>l.key===selected))
 let config=$state({id:'',required:[] as string[],block:'',geometry:false,topology:false})
 let report=$state.raw<Report>(), busy=$state(false),msg=$state(''),digits=$state(3),tolerance=$state(0)
 let code=$state('')
 let last=$state(''), notice=$state(''), head:HTMLElement
 const display=(v:string)=>/^\d+\.0+$/.test(v)?v.split('.')[0]:v
 async function top(){await tick();head.closest('.side-scroll')?.scrollTo(0,0)}
 let query=$state(''),limit=$state(40)
 const shown=$derived(report?.rows.filter(r=>!query||r.id.includes(query.trim())||r.issues.some(i=>i.toLowerCase().includes(query.toLowerCase())))??[])
 const call=<T,>(action:string,data:object={})=>invoke<T>('cadastro_qgis',{action,config:data})
 function reset(){notice=last='';report=undefined;query='';limit=40;msg=''}
 function pick(l?:Layer){
   reset();selected=l?.key??'';tolerance=0
   if(l)config=preset(l,mode)
 }
 function choose(m:string){
   mode=m
   const target=m==='blocks'?'quadras':'lotes'
   pick(layers.find(l=>l.name.toLowerCase()===target)??layer??layers[0])
 }
 async function refresh(){
   busy=true;reset();layers=[]
   try{
     layers=(await call<{layers:Layer[]}>('layers')).layers
     choose(mode)
     if(!layers.length)msg='Abra uma camada vetorial no QGIS.'
   }catch(e){msg=String(e)}finally{busy=false}
 }
 onMount(()=>{mode=initial||'lots';code=searchId;digits=Number(localStorage.getItem('janus.qd.'+city))||3;void refresh()})
 async function run(){
   if(!layer)return
   reset();busy=true
   try{
     if(config.block)localStorage.setItem('janus.qd.'+city,String(digits))
     report=await call<Report>('audit',{layer:selected,lookup:mode==='find'?code.trim():'',...$state.snapshot(config),digits:digits||3,tolerance:config.topology?tolerance:0})
     if(mode==='find'&&report.rows.length===1)await zoom(report.rows[0])
     report.rows.sort((a,b)=>Number(!a.id)-Number(!b.id))
   }catch(e){msg=String(e)}finally{busy=false;void top()}
 }
 async function zoom(r:Row){
   last=r.fid;notice='Localizando…'
   try{await call('zoom',{layer:selected,id:config.id,code:r.id,fid:r.fid});notice='Localizado no QGIS'}catch(e){notice=String(e)}
 }
 function download(){
   if(!report)return
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([csv(report.rows)],{type:'text/csv;charset=utf-8'}))
   a.download='Janus-ID_SHAPE.csv';document.body.append(a);a.click();a.remove()
   setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
</script>
<div class="cad" bind:this={head}>
 {#if !report}
  <div class="line"><strong>{layers.length?'● QGIS conectado':'Conexão com o QGIS'}</strong>
   <button disabled={busy} onclick={refresh}>Atualizar</button></div>
  <div role="status">{busy?'Lendo a camada no QGIS…':msg}</div>
  {#if layers.length}
   <fieldset disabled={busy}>
  <label>Rotina<select value={mode} onchange={e=>choose(e.currentTarget.value)}>
   <option value="find">Localizar por ID_SHAPE</option><option value="lots">Lotes sem tipo de imóvel</option><option value="blocks">Padrão de quadra</option>
   <option value="fields">Campos obrigatórios</option><option value="geometry">Geometrias inválidas</option>
   <option value="vertices">Encaixe de vértices</option>
  </select></label>
  <label>Camada<select value={selected} onchange={e=>pick(layers.find(l=>l.key===e.currentTarget.value))}>
   {#each layers as l}<option value={l.key}>{l.name} · {l.count}</option>{/each}
  </select></label>
  {#if layer}

   {#if mode==='find'}
    <label>ID_SHAPE<input type="text" placeholder="Ex.: 000123" bind:value={code} onkeydown={e=>{if(e.key==='Enter'&&code.trim()&&config.id&&!busy)void run()}}/></label>
   {:else if mode==='lots'}
    <label>Tipo de imóvel<select value={config.required[0]||''} onchange={e=>{config.required=e.currentTarget.value?[e.currentTarget.value]:[];reset()}}>
     <option value="">Escolha o campo</option>{#each layer.fields as f}<option>{f}</option>{/each}
    </select></label>
   {:else if mode==='fields'}
   <details open>
    <summary>Campos obrigatórios ({config.required.length})</summary>
    {#each layer.fields as f}
     <label><input type="checkbox" value={f} bind:group={config.required} onchange={reset}/> {f}</label>
    {/each}
   </details>

   {:else if mode==='blocks'}
   <label>Campo com prefixo QD<select bind:value={config.block} onchange={reset}><option value="">Não conferir</option>
    {#each layer.fields as f}<option>{f}</option>{/each}
   </select></label>
   {#if config.block}<label>Dígitos após QD · por projeto<input type="number" min="1" max="12" bind:value={digits} oninput={reset}/></label>
    <small>Exemplo: QD {'1'.padStart(Math.min(digits||1,12),'0')}. Nomes especiais exigem revisão.</small>
   {/if}

   {:else if mode==='vertices'}
   {#if config.topology}
    <label>Tolerância ({layer.units||'somente exato'})<input type="number" min="0" step="any" disabled={!layer.crs} bind:value={tolerance} oninput={reset}/></label>
    <p>Zero verifica coincidência exata com a borda vizinha. Uma junção em T pode ser legítima.</p>
   {/if}

   {:else}
    <p>Procura geometrias vazias e polígonos inválidos.</p>
   {/if}
   <details open={!config.id}><summary>Identificador · {config.id||'Escolher campo'}</summary>
   <small>{layer.crs||'SRC não informado'} · {layer.units||'unidade desconhecida'}</small>
   <label>Identificador do shape<select bind:value={config.id} onchange={reset}><option value="">Escolha o campo</option>
    {#each layer.fields as f}<option>{f}</option>{/each}
   </select></label>

   </details>
   <button class="primary" onclick={run} disabled={!config.id||(mode==='find'&&!code.trim())||((mode==='lots'||mode==='fields')&&!config.required.length)||(mode==='blocks'&&!config.block)||!!(config.block&&(!Number.isInteger(digits)||digits<1||digits>12))||(config.topology&&!(tolerance>=0))}>{busy?'Conferindo…':mode==='find'?'Localizar no QGIS':'Conferir '+layer.count.toLocaleString('pt-BR')+' feições'}</button>
  {/if}
  </fieldset>
  <small>Somente leitura · Nenhum dado é enviado à IA.</small>
 {/if}
 {:else}
  <div class="line"><strong>{layer?.name} · {report.rows.length.toLocaleString('pt-BR')} {mode==='find'?(report.rows.length===1?'encontrado':'encontrados'):'para revisar'}</strong>
   <button onclick={()=>{reset();void top()}}>Nova consulta</button></div>
  <small>{report.total.toLocaleString('pt-BR')} feições conferidas · {config.id}</small>
  <div class="line">
   {#if report.rows.length}<button onclick={download}>Exportar CSV</button>{/if}
   {#if mode!=='find'}<button onclick={()=>prepare(totals(report))}>Perguntar à IA com totais</button>{:else if !report.rows.length}<p>ID {code} não encontrado nesta camada.</p>{:else if report.rows.length>1}<p>Identificador repetido. Confira o FID antes de localizar.</p>{/if}
  </div>
  {#if report.rows.length}
   {#if report.rows.length>1}<input type="search" aria-label="Buscar ID_SHAPE ou erro" placeholder="Buscar ID_SHAPE ou erro" bind:value={query} oninput={()=>limit=40}/>{/if}
   {#if query}<small>{shown.length} encontrados</small>{/if}
   {#each shown.slice(0,limit) as row}
    <article class={{marked:row.fid===last}}>
     <div class="line"><b>{row.id?config.id+' '+display(row.id):'Sem ID · FID '+row.fid}</b>
      <button onclick={()=>zoom(row)}>{row.id?'Ver no mapa':'Ver por FID'}</button></div>
     {#if row.id}<small>FID {row.fid}</small>{/if}
     {#each row.issues as issue}<div>{issue}</div>{/each}
     {#if last===row.fid}<strong role="status">{notice}</strong>{/if}
    </article>
   {/each}
   {#if limit<shown.length}<button onclick={()=>limit+=40}>Mostrar mais</button>{/if}
  {/if}
 {/if}
</div>
<style>
 .line{display:flex;flex-wrap:wrap;gap:4px;align-items:center;justify-content:space-between}
 article.marked{border-color:var(--accent)}
 .cad{font-family:system-ui;font-size:13px;color:var(--ink-primary);line-height:1.55;overflow-wrap:anywhere;user-select:text}
 fieldset{min-width:0;border:0;padding:0}
 label,summary{display:block;margin:5px 0}
 button,select,input:not([type=checkbox]){font:inherit;background:var(--surface-control);color:inherit;border:1px solid var(--border-subtle);border-radius:8px;padding:7px;margin:4px 0}
 select,input:not([type=checkbox]){display:block;width:100%;box-sizing:border-box}
 button,summary{cursor:pointer}
 button:disabled{opacity:.5}
 button.primary{background:var(--accent);color:var(--surface-card);width:100%}
 article,details{background:var(--surface-card);padding:9px;border-radius:9px;border:1px solid var(--border-subtle);margin:6px 0}
 small,p{color:var(--ink-secondary)}
</style>
