import {normalize,parse} from './check.mjs'
import {activities} from './activities.mjs'

export const key=s=>normalize(s).replace(/^\d+ /,'').replace(/^divergencia (?:na |no |de )?/,'').replace(/^reducao na /,'reducao de ').replace(/^(desmembramento|remembramento) de lote$/,'$1')
export const fields=['Aferir','Homologado','Atividades','Pisos','Fracionado','Publicidade']
export const flags=['Comparar pisos','Ignorar diferença sem aferição','Conferir fracionamento','Conferir condição visual','Conferir ramo','Exigir tipo de publicidade']
export const defaults=[true,true,true,true,true,false]
export const choices=[['Sim','Não'],['Sim','Não'],['Lote','Completa'],...Array(3).fill(['Obrigatório','Vazio'])]
export function decode(bytes){
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{return new TextDecoder('windows-1252').decode(bytes)}
}
export function suggest(notes){
 const rules=[]
 for(const [name,note] of Object.entries(notes)){
   const lines=note.split('\n').map(normalize)
   const options=['aferir','homologar'].map(verb=>{
     const hits=[...new Set(lines.filter(l=>l===verb||l==='nao '+verb))]
     return hits.length===1?(hits[0]===verb?'Sim':'Não'):''
   })
   const lot=lines.some(l=>l.startsWith('preencher a atividade extra do lote')||l.startsWith('preencher atividade extra do lote'))
   const full=lines.some(l=>l==='preencher toda atividade extra')
   const omit=key(name)==='impossivel identificacao de pavimento'&&/exceto.*fracionado/.test(normalize(note))
   if(lines.some(l=>l.startsWith('quando ')||l.includes('igual lote vago'))||lines.filter(l=>l.includes('no vincular')).length>1||/\b(exceto quando|dependendo|caso de)\b/.test(normalize(note)))continue
   const values=[...options,omit?'Completa':lot===full?'':lot?'Lote':'Completa',omit?'Vazio':'',omit?'Vazio':'',lot&&!normalize(note).includes('publicidade')?'Vazio':'']
   if(values.some(Boolean))rules.push({name,values})
 }
 return rules
}
export function importRules(text){
 const rows=parse(text)
 const expected=['Divergência',...fields]
 if(rows.shift()?.row.map(normalize).join('|')!==expected.map(normalize).join('|'))throw Error('Cabeçalho inválido. Use o modelo CSV.')
 const seen=new Set()
 if(!rows.length)throw Error('Sem regras no CSV.')
 return rows.map(({line,row})=>{
   const name=row[0],id=key(name)
   if(!id||seen.has(id)||row.length!==expected.length)throw Error('Regra duplicada ou inválida na linha '+line)
   seen.add(id)
   const values=row.slice(1).map((v,i)=>{
     if(!v)return ''
     const choice=choices[i].find(c=>normalize(c)===normalize(v))
     if(!choice)throw Error(fields[i]+' inválido na linha '+line)
     return choice
   })
   if((values[2]==='Lote'&&values[3]==='Obrigatório')||((values[2]==='Lote'||values[3]==='Vazio')&&values[4]==='Obrigatório'))throw Error('Regras incompatíveis na linha '+line)
   return {name,values}
 })
}
export function rulesCSV(rules){
 const quote=s=>'"'+s.replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'
 return '\uFEFF'+[['Divergência',...fields],...rules.map(r=>[r.name,...r.values])].map(row=>row.map(quote).join(';')).join('\r\n')
}

export function divergences(text,city){
 const records=[]
 if(!/c[oó]digo\s+(?:do )?im[oó]vel\s*:/i.test(text)){
   const rows=parse(text), titles=rows.shift()?.row.map(normalize)??[]
   const idx=[['cci','codigo','codigo imovel','codigo do imovel'],['tipo','divergencia','tipo de divergencia'],['descricao','descricao da divergencia']].map(list=>titles.findIndex(t=>list.includes(t)))
   if(idx.includes(-1))throw Error('O relatório precisa de CCI, Tipo e Descrição.')
   for(const {row,line} of rows){
     if(row.length!==titles.length)throw Error('Confira os separadores na linha '+line)
     records.push({cci:row[idx[0]],type:row[idx[1]],text:row[idx[2]],line})
   }
 }else{
   let cci='',current,reading=false,footer=false
   for(const [index,raw] of text.split(/\r\n?|\n/).entries()){
     const line=raw.replace(/^\uFEFF/,'').replace(/^[;\s]+|[;\s]+$/g,'').trim()
     if(!line)continue
     const town=line.match(/^PREFEITURA (?:MUNICIPAL )?DE ([^;]+)/i)
     if(town){
       if(!(' '+normalize(city)+' ').includes(' '+normalize(town[1])+' '))throw Error('Relatório de '+town[1]+'. Confira o projeto ativo.')
       footer=false;continue
     }
     if(/^ADM\.|^DIVERGÊNCIA DE IMÓVEIS/i.test(line))continue
     const code=line.match(/^C[oó]digo\s+(?:do )?im[oó]vel:\s*(.*?)\s*(?:Inscri[cç][aã]o:|;|$)/i)
     if(code){cci=code[1].trim();reading=false;current=undefined;footer=false;continue}
     if(/^Data:/i.test(line)){
       const type=line.match(/Tipo:[;\s]*([^;]*)/i)?.[1]?.trim()??''
       current={cci,type,text:'',line:index+1};records.push(current);reading=false;continue
     }
     if(/^Descri[cç][aã]o:/i.test(line)){reading=true;continue}
     if(/^[^;]+ - (?:Goiás|GO|MG|Minas Gerais)(?:;|$)/i.test(line)){footer=true;continue}
     if(reading&&current&&!footer)current.text+=(current.text?' ':'')+line.replace(/;+/g,' ')
   }
 }
 if(!records.length)throw Error('Nenhuma divergência encontrada.')
 return records
}

const canonical=s=>normalize(s.replace(/m\s*²/gi,'m2').replace(/(\d)\.(?=\d{3}(?:[,.]|\b))/g,'$1').replace(/(\d)[.,](\d)/g,'$1decimal$2').replace(/(\d)(m2)\b/gi,'$1 $2'))
function template(text){
 const tokens=canonical(text.replace(/\{(.*?)\}/g,(_,v)=>v.includes(' e ')?' januslotpair ':normalize(v)==='x'?' janusnumber ':' janusword ').replace(/00,00/g,' janusnumber '))
 const number='[0-9]+(?:decimal[0-9]+)?'
 return new RegExp('^'+tokens.split(' ').map(t=>t==='janusnumber'?number:t==='janusword'?'[a-z0-9]+':t==='januslotpair'?'[a-z0-9]+ e [a-z0-9]+':t).join(' ')+'$')
}
export function descriptions(records,items){
 if(!items.length)throw Error('Importe o catálogo de divergências no projeto ativo.')
 const patterns=items.filter(i=>i.text?.trim()).map(i=>({...i,id:key(i.category),pattern:template(i.text)}))
 const categories=new Set(patterns.map(i=>i.id))
 const groups=new Map()
 let errors=0
 for(const r of records){
   const id=key(r.type),text=canonical(r.text)
   const match=text?patterns.filter(p=>p.pattern.test(text)):[]
   let reason=''
   if(!r.cci)reason='CCI ausente'
   else if(!r.type)reason='Tipo ausente'
   else if(!text)reason='Descrição ausente'
   else if(!match.some(p=>p.id===id)){
     if(match.length)reason='Texto do catálogo corresponde a '+[...new Set(match.map(p=>p.category))].join(' ou ')
     else if(!categories.has(id))reason='Revisar: tipo ausente no catálogo do projeto'
     else reason='Revisar: texto incompleto ou diferente dos modelos oficiais'
   }
   if(reason){
     const k=r.cci||Symbol()
     if(!groups.has(k))groups.set(k,{cci:r.cci,issues:[]})
     groups.get(k).issues.push({line:r.line,field:r.type||'Divergência',found:r.text,reason})
     errors++
   }
 }
 return {total:records.length,affected:errors,errors,groups:[...groups.values()]}
}
export function check(mode,csv,report,config){
 const records=mode==='activities'?[]:divergences(report,config.city)
 if(mode==='descriptions')return descriptions(records,config.items)
 const byCode=new Map(),rules=new Map(config.rules.map(r=>[key(r.name),r.values]))
 for(const r of records){
   if(!r.cci)throw Error('Divergência sem CCI na linha '+r.line)
   if(!byCode.has(r.cci))byCode.set(r.cci,[])
   byCode.get(r.cci).push({...r,rule:rules.get(key(r.type))})
 }
 return activities(csv,{flags:config.flags,byCode,cross:mode==='cross'})
}
