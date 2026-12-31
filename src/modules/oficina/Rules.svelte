<script lang="ts">
 import {fields,flags,defaults,choices,decode,suggest,importRules,rulesCSV,key} from './review.mjs'
 import {parseGuidance} from '../../models/guidance.mjs'
 type Rule={name:string,values:string[]}
 type Settings={flags:boolean[],rules:Rule[]}
 let {settings,notes,apply,close}:{settings:Settings,notes:Record<string,string>,apply:(s:Settings)=>void,close:()=>void}=$props()
 function snapshot(){return JSON.parse(JSON.stringify(settings))}
 let draft=$state<Settings>(snapshot())
 let preview=$state<Rule[]>([]),msg=$state(''),name=$state(''),source=$state(''),loading=$state(false)
 let filter=$state('')
 function propose(n:Record<string,string>,origin:string){
   source=origin;preview=suggest(n)
   msg=preview.length?'Revise antes de aplicar. Campos vazios preservam a configuração atual.':'Nenhuma orientação inequívoca encontrada.'
 }
 async function open(input:HTMLInputElement){
   const f=input.files?.[0];input.value=''
   if(!f)return
   preview=[];loading=true
   try{
     if(f.size>40*1024*1024)throw Error('Limite de 40 MB.')
     if(/\.pdf$/i.test(f.name)){
       const {readPdf}=await import('../../models/pdf')
       propose(parseGuidance(await readPdf(f)).notes,f.name)
     }else{
       source=f.name;preview=importRules(decode(await f.arrayBuffer()))
       msg='O CSV substitui os campos das categorias listadas. Confira o município.'
     }
   }catch(e){msg=String(e)}finally{loading=false}
 }
 function merge(){
   for(const rule of preview){
     const old=draft.rules.find(r=>key(r.name)===key(rule.name))
     if(old)old.values=rule.values.map((v,i)=>v||(/\.csv$/i.test(source)?'':old.values[i]))
     else draft.rules.push(rule)
   }
   preview=[];msg='Revise o rascunho e salve para usar as regras.'
 }
 function add(){
   if(!key(name)||draft.rules.some(r=>key(r.name)===key(name))){msg='Informe um nome de divergência novo.';return}
   draft.rules.unshift({name:name.trim(),values:fields.map(()=>'')});name=filter=msg=''
 }
 function save(){
   try{
     if(draft.rules.length)importRules(rulesCSV(draft.rules))
     apply($state.snapshot(draft))
   }catch(e){msg=String(e)}
 }
 function download(){
   const a=document.createElement('a')
   a.href=URL.createObjectURL(new Blob([rulesCSV(draft.rules)],{type:'text/csv;charset=utf-8'}))
   a.download='Janus-regras.csv';document.body.append(a);a.click();a.remove()
   setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
</script>
<div class="actions"><button onclick={save} disabled={loading||!!preview.length}>Salvar no projeto</button><button onclick={close}>Cancelar</button></div>
<h3>Atividades extras</h3>
{#each flags as label,i}
 <label><input type="checkbox" bind:checked={draft.flags[i]}/> {label}</label>
{/each}
<h3>Regras por divergência</h3>
<p>“Lote” deixa os campos de edificação em branco. “Completa” exige dados da construção. Pisos e fracionamento seguem as exceções escolhidas.</p>
<button disabled={loading} onclick={download}>Exportar modelo CSV</button>
<button disabled={loading} onclick={()=>propose(notes,'Manual do projeto')}>Ler orientações do projeto</button>
<label>Importar regras CSV ou sugerir pelo PDF
 <input type="file" accept=".csv,.pdf" disabled={loading} onchange={e=>open(e.currentTarget)}/>
</label>
<p role="status">{loading?'Lendo arquivo…':msg}</p>
{#if preview.length}
 <b>Prévia · {source}</b>
 {#each preview as rule}
  <p><b>{rule.name}</b><br/>{rule.values.map((v,i)=>v?fields[i]+': '+v:'').filter(Boolean).join(' · ')||'Sem exigências'}</p>
 {/each}
 <button onclick={merge}>Aplicar ao rascunho</button><button onclick={()=>{preview=[];msg=''}}>Descartar</button>
{/if}
<input placeholder="Nova divergência" aria-label="Nova divergência" bind:value={name}/>
<button onclick={add}>Adicionar</button>
<input type="search" placeholder="Buscar regra" aria-label="Buscar regra" bind:value={filter}/>
{#each draft.rules as r,i}
 {#if key(r.name).includes(key(filter))}
  <details><summary>{r.name} · {r.values.filter(Boolean).length} critérios</summary>
   {#each fields as f,j}
    <label>{f}<select bind:value={r.values[j]}><option value="">Padrão</option>
     {#each choices[j] as c}<option>{c}</option>{/each}
    </select></label>
   {/each}
   <button onclick={()=>draft.rules.splice(i,1)}>Remover regra</button>
  </details>
 {/if}
{/each}
<button onclick={()=>{draft.flags=[...defaults];draft.rules.forEach(r=>r.values=fields.map(()=>''));msg='Padrões restaurados no rascunho.'}}>Restaurar padrões</button>
<style>
 .actions{position:sticky;top:0;background:var(--surface-card);padding:4px}
 label,summary{display:block;padding:5px 0}
 summary,button{cursor:pointer}
 button,input:not([type=checkbox]),select{font:inherit;color:inherit;background:var(--surface-control);border:1px solid var(--border-subtle);border-radius:7px;padding:6px;margin:3px 2px;max-width:100%}
 input:not([type=checkbox]),select{display:block;width:98%;box-sizing:border-box}
 details{padding:6px;border-bottom:1px solid var(--border-subtle)}
 h3{margin:10px 0 4px}
</style>
