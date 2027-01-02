<script lang="ts">
 import Rules from './Rules.svelte'
 import {activeCity,activeGuidance} from '../../app/state'
 import {projectLabel} from '../../models/project-ui.mjs'
 import {key,defaults,fields as columns} from './review.mjs'
 let {mode}:{mode:string}=$props()
 type Settings={flags:boolean[],rules:{name:string,values:string[]}[]}
 function storageKey(){return 'janus.check.v1.'+$activeCity.id}
 function initial():Settings{
   const saved=localStorage.getItem(storageKey())
   const data:Settings=saved?JSON.parse(saved):{flags:[...defaults],rules:[]}
   for(const item of $activeCity.items){
     if(!data.rules.some(r=>key(r.name)===key(item.category)))data.rules.push({name:item.category,values:columns.map(()=>'')})
   }
   return data
 }
 let settings=$state.raw<Settings>(initial()),editing=$state(false)
 function apply(next:Settings){
   try{
     localStorage.setItem(storageKey(),JSON.stringify(next))
     settings=next;editing=false;result=undefined;message='Regras salvas. Execute a conferência novamente.'
   }catch{message='Não foi possível salvar as regras neste computador.'}
 }
 import {onDestroy} from 'svelte'
 import {activities,exportActivities} from './activities.mjs'
 import {recordProjectPanoramaRun, type PanoramaRunKind} from './panorama-store'
 import {tauriService} from '../../services/tauri'
 type Issue={line:number;field:string;found:string;reason:string}
 type Report=Omit<ReturnType<typeof activities>,'groups'|'unmatched'> & {unmatched?:number} & {groups:{cci:string;issues:Issue[]}[]}
 let result=$state.raw<Report>(), worker:Worker|undefined
 let busy=$state(false), message=$state(''), query=$state(''), field=$state(''), limit=$state(30)
 let files=$state.raw<(File|null)[]>([null,null])
 const fields=$derived([...new Set(result?.groups.flatMap(g=>g.issues.map(i=>i.field)))].sort())
 const matches=$derived((result?.groups??[]).filter(g=>g.cci.includes(query.trim())&&(!field||g.issues.some(i=>i.field===field))))
 const fmt=(n:number)=>n.toLocaleString('pt-BR')
 function stop(){worker?.terminate();worker=undefined;busy=false}
 onDestroy(stop)
 function choose(input:HTMLInputElement,i:number){
   const f=input.files?.[0];input.value=''
   if(!f)return
   result=undefined;message=''
   files=files.map((v,j)=>i===j?null:v)
   if(f.size>40*1024*1024){message='Limite de 40 MB por arquivo.';return}
   files=files.map((v,j)=>i===j?f:v)
 }
 function recordAuditToPanorama(rep: Report){
   const fieldCounts=new Map<string,number>()
   const samples:{code:string;detail:string}[]=[]
   for(const grp of rep.groups??[]){
     for(const iss of grp.issues??[]){
       fieldCounts.set(iss.field,(fieldCounts.get(iss.field)||0)+1)
       if(samples.length<15){
         samples.push({code:grp.cci?`CCI ${grp.cci}`:`Linha ${iss.line}`,detail:`${iss.field}: ${iss.reason}`})
       }
     }
   }
   const topIssueTypes=[...fieldCounts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([label,count])=>({label,count}))
   const kindMap:Record<string,PanoramaRunKind>={activities:'check-activities',cross:'check-cross',descriptions:'check-descriptions'}
   const labelMap:Record<string,string>={activities:'Check · Atividades extras',cross:'Check · Conferência cruzada',descriptions:'Check · Descrições de divergências'}
   recordProjectPanoramaRun($activeCity.id,{
     kind:kindMap[mode]??'check-activities',
     label:labelMap[mode]??'Janus Check',
     sourceName:files.filter(Boolean).map(f=>f!.name).join(' + ')||'CSV local',
     totalRecords:rep.total||0,
     affectedRecords:rep.affected||0,
     totalIssues:rep.errors||0,
     unmatchedCount:rep.unmatched,
     topIssueTypes,
     sampleFindings:samples
   })
 }
 function load(){
   stop();result=undefined;query=field=message='';limit=30
   busy=true
   try{
     worker=new Worker(new URL('./activities.worker.mjs',import.meta.url),{type:'module'})
     worker.onmessage=({data})=>{result=data.report;message=data.error??'';if(data.report)recordAuditToPanorama(data.report);stop()}
     worker.onerror=()=>{message='Falha ao iniciar a conferência local.';stop()}
     worker.postMessage({mode,files,config:{city:projectLabel($activeCity.name),items:mode==='descriptions'?$activeCity.items.map(({category,text})=>({category,text})):[],...settings}})
   }catch(e){message=String(e);stop()}
 }
 async function copy(code:string){
   try{await (tauriService.isNative?tauriService.copyText(code):navigator.clipboard.writeText(code));message='CCI '+code+' copiado.'}
   catch{message='Selecione o CCI para copiar.'}
 }
 function save(){
   if(!result)return
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([exportActivities(result)],{type:'text/csv;charset=utf-8'}))
   a.download='Janus-'+({activities:'atividades',cross:'cruzamento',descriptions:'descricoes'}[mode]??'check')+'-revisao.csv'
   document.body.append(a);a.click();a.remove()
   setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
</script>
<div class="row">
 <small>{mode==='descriptions'?$activeCity.items.length+' textos oficiais':settings.rules.filter(r=>r.values.some(Boolean)).length+' regras de divergência'}</small>
 <button disabled={busy} onclick={()=>editing=!editing}>{editing?'Fechar':'⚙ Regras do projeto'}</button>
</div>
{#if editing}
 <Rules {settings} notes={$activeGuidance.notes} {apply} close={()=>editing=false}/>
{:else}
 <small>Até 40 MB por CSV · Use arquivos do mesmo município e projeto.</small>
 {#if mode==='activities'&&settings.flags[1]&&settings.flags[0]}<small>Aferir = Não dispensa a comparação com QUANT.PISO.</small>{/if}
 {#if mode==='cross'}<p>Vínculo pelo CCI exato. Categorias sem regra ficam pendentes de revisão.</p>{/if}
 {#each ['Atividades extras','Relatório de divergências'] as title,i}
  {#if mode==='cross'||(i===0?mode==='activities':mode==='descriptions')}
   <div class="pick">{title}
    <input hidden type="file" disabled={busy} accept=".csv,.tsv" onchange={e=>choose(e.currentTarget,i)}/>
    <button disabled={busy} onclick={e=>(e.currentTarget.previousElementSibling as HTMLInputElement).click()}>{files[i]?.name||'Escolher CSV'}</button>
   </div>
  {/if}
 {/each}
 <div class="row">
 {#if busy}<button onclick={()=>{stop();message='Análise cancelada.'}}>Cancelar</button>
 {:else}<button class="main" disabled={(!files[0]&&mode!=='descriptions')||(!files[1]&&mode!=='activities')} onclick={load}>Conferir</button>{/if}
 {#if result?.errors}<button onclick={save}>Exportar tudo (.csv)</button>{/if}
 </div>
{/if}
<div role="status">{busy?'Conferindo atividades…':message}</div>
{#if result && !editing}
 <section>
  <strong>{fmt(result.errors)} {result.errors===1?'inconsistência':'inconsistências'}</strong>
  <div>{fmt(result.affected)} de {fmt(result.total)} registros para revisar</div>
 {#if result.unmatched}<small>{result.unmatched} CCIs do relatório sem atividade correspondente.</small>{/if}
 </section>
 {#if result.errors}
  <input type="search" placeholder="Buscar CCI" aria-label="Buscar CCI" bind:value={query} oninput={()=>limit=30}/>
  <select aria-label="Filtrar por campo" bind:value={field} onchange={()=>limit=30}>
   <option value="">Todos os campos</option>
   {#each fields as name}<option>{name}</option>{/each}
  </select>
  <small>{fmt(matches.length)} grupos encontrados</small>
  {#each matches.slice(0,limit) as group}
   <article>
    <div class="row"><b>{group.cci?'CCI '+group.cci:'Sem CCI'}</b>
     {#if group.cci}<button onclick={()=>copy(group.cci)}>Copiar CCI</button>{/if}
    </div>
    {#each group.issues.filter(i=>!field||i.field===field) as item}
     <div class="issue"><b>{item.field}</b> · linha {item.line}
      <div>{item.reason}</div><small>Encontrado: {item.found||'em branco'}</small>
     </div>
    {/each}
   </article>
  {/each}
  {#if matches.length>limit}<button onclick={()=>limit+=30}>Mostrar mais</button>{/if}
 {/if}
{/if}
<style>
 .pick{display:grid;gap:3px;margin:7px 0}
 .pick button{text-align:left;overflow-wrap:anywhere}
 button:disabled{opacity:.55;cursor:default}
 .row{display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap}
 button,input,select{font:inherit;color:inherit;background:var(--surface-control);border:1px solid var(--border-subtle);border-radius:8px;padding:7px 9px}
 button,select{cursor:pointer}
 button:hover{border-color:var(--accent)}
 .main{background:var(--accent);color:var(--surface-card)}
 select,input[type=search]{width:100%;box-sizing:border-box;margin-bottom:6px}
 article,section{background:var(--surface-card);border:1px solid var(--border-subtle);border-radius:10px;padding:10px;margin:8px 0}
 section{border-left:3px solid var(--accent)}
 strong{font-size:15px}
 .issue{border-top:1px solid var(--border-subtle);margin-top:7px;padding-top:7px}
 small{display:block;color:var(--ink-secondary);font-size:11px;margin:4px 0}
</style>
