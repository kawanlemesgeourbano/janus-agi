import {parse, normalize} from './check.mjs'

const yesNo=['sim','nao']
const partial=[...yesNo,'parcial']
const lot={
 'Meio-fio':partial, 'Calçada':partial,
 'Muro':[...partial,'cerca','outro tipo de fechamento'],
 'Posição do Imóvel':['meio de quadra','encravado','esquina'],
 'Topografia':['horizontal','aclive','declive'],
 'Frente do Imóvel Possui Árvore':yesNo,
 'Poste de Iluminação Pública':yesNo,
 'Tipo de Pavimentação':['asfalto','bloquete','concreto','nenhum','nao existe','outro']
}
const kind='Identificar Imóvel', branch='Ramo de Atividade', condition='Condição Visual do Imóvel'
const multi='Possui mais de um piso', count='Quantidade de pisos', split='É fracionado', drawing='QUANT.PISO'
const optional={
 [kind]:['residencial','comercial','misto','lote vago'],
 [branch]:['industrial','publico','religioso','comercial','servicos','misto'],
 [condition]:['ruim','regular','bom','boa','otimo','otima','em construcao','em demolicao'],
 'Possui Beiral':partial, [multi]:yesNo, [split]:yesNo, 'Publicidade Externa':yesNo
}
const answer=s=>normalize(s.replace(/^\d+\s*[.)-]\s*/,''))
const integer=s=>/^\d+(?:[.,]0+)?$/.test(s)?Number(s.replace(',','.')):NaN

export function activities(text,{flags=[true,true,true,true,true,false],byCode=new Map(),cross=false}={}){
 const rows=parse(text)
 const headers=rows.shift()?.row.map(normalize)??[]
 const aliases={'CCI':['cci','codigo','codigo do imovel'],[kind]:[normalize(kind),'identificacao do imovel'],[count]:[normalize(count),'quantidade de piso']}
 const fields=['CCI',...Object.keys(lot),...Object.keys(optional),count,drawing]
 const columns=new Map()
 for(const field of fields){
   const names=aliases[field]??[normalize(field)]
   const indices=headers.flatMap((h,i)=>names.includes(h)?[i]:[])
   if(!indices.length)throw Error('Coluna ausente: '+field+'. Use o CSV completo de atividades extras.')
   if(indices.length>1 && ![kind,branch].includes(field))throw Error('Coluna ambígua: '+field)
   columns.set(field,indices)
 }
 if(!rows.length)throw Error('Nenhuma atividade encontrada.')
 const status=['Aferir','Homologado','Tipo de publicidade'].map(f=>headers.indexOf(normalize(f)))
 if(cross&&status.slice(0,2).includes(-1))throw Error('Conferência cruzada exige Aferir e Homologado.')
 if(flags[5]&&status[2]<0)throw Error('Falta a coluna Tipo de publicidade exigida pelo projeto.')
 const seen=new Set()
 const groups=new Map()
 let errors=0, affected=0
 for(const {row,line} of rows){
   const read=f=>row[columns.get(f)[0]]??''
   const value=f=>answer(read(f))
   const cci=read('CCI')
   const issues=[]
   const add=(field,reason)=>issues.push({line,field,found:read(field),reason})
   if(row.length!==headers.length)throw Error('Linha '+line+' com número de colunas incorreto. Confira o separador.')
   if(!cci)add('CCI','Código ausente')
   for(const f of [kind,branch]){
     if(columns.get(f).some(i=>answer(row[i])!==value(f)))add(f,'Colunas repetidas com respostas diferentes')
   }
   for(const [f,options] of Object.entries(lot)){
     if(!read(f))add(f,'Atividade obrigatória do lote em branco')
     else if(!options.includes(value(f)))add(f,'Resposta fora das opções do lote')
   }
   for(const [f,options] of Object.entries(optional)){
     if(read(f)&&!options.includes(value(f)))add(f,'Resposta fora das opções da atividade')
   }
   const measure=answer(row[status[0]]??'')
   const links=byCode.get(cci)??[]
   seen.add(cci)
   const names=['Aferir','Homologado','Atividades','Pisos','Fracionado','Publicidade']
   const source=links.map(l=>l.type+' (linha '+l.line+')').join(', ')
   for(const l of links)if(!l.rule?.some(Boolean))issues.push({line,field:'Regra pendente',found:l.type,reason:'Defina a regra no projeto · relatório linha '+l.line})
   const policy=names.map((field,i)=>{
     const values=[...new Set(links.map(l=>l.rule?.[i]).filter(Boolean))]
     if(values.length>1)issues.push({line,field,found:values.join(' / '),reason:'Regras conflitantes: '+source})
     return values.length===1?values[0]:''
   })
   for(let i=0;i<2;i++){
     const found=row[status[i]]??''
     if(policy[i]&&answer(found)!==normalize(policy[i]))issues.push({line,field:names[i],found,reason:'Esperado '+policy[i]+' · '+source})
   }
   const lotOnly=policy[2]==='Lote', full=policy[2]==='Completa'
   const omit=lotOnly||policy[3]==='Vazio'
   const omitSplit=omit||policy[4]==='Vazio'
   const requireField=f=>{if(!read(f))add(f,'Campo obrigatório · '+source)}
   const clear=f=>{if(read(f))add(f,'Deixe em branco · '+source)}
   if(lotOnly)[kind,branch,condition,'Possui Beiral'].forEach(clear)
   if(omit)[multi,count].forEach(clear)
   else if(full||policy[3]==='Obrigatório')requireField(multi)
   if(omitSplit)clear(split)
   if(policy[5]==='Vazio')clear('Publicidade Externa')
   else if(policy[5]==='Obrigatório'||full)requireField('Publicidade Externa')
   if(flags[5]&&value('Publicidade Externa')==='sim'&&!row[status[2]])issues.push({line,field:'Tipo de publicidade',found:'',reason:'Informe o tipo de publicidade'})
   const type=value(kind), business=value(branch)
   if(full&&business!=='religioso')requireField(kind)
   if(full&&type!=='lote vago'){
     requireField('Possui Beiral')
     if(type!=='comercial'||!flags[3])requireField(condition)
   }
   if(!lotOnly&&flags[4]&&business==='religioso' && type)add(kind,'Ramo religioso exige identificação em branco')
   else if(!lotOnly&&flags[4]&&['residencial','lote vago'].includes(type)&&business)add(branch,'Deixe o ramo em branco para este tipo de imóvel')
   if(!lotOnly&&type==='comercial'){
     if(flags[4]&&!business)add(branch,'Comercial exige ramo de atividade')
     if(flags[3]&&!read(condition))add(condition,'Comercial exige condição visual')
   }
   const n=integer(read(count)), d=integer(read(drawing))
   if(!lotOnly&&type==='lote vago'){
     for(const f of [condition,'Possui Beiral',multi,count,split])if(read(f))add(f,'Lote vago exige campo em branco')
     if(d>0)add(drawing,'Lote vago com pavimentos no desenho')
   }else if(!omit){
     if(value(multi)==='sim'){
       if(!(n>=2))add(count,'Mais de um piso exige quantidade de pelo menos 2')
       if(!omitSplit&&(flags[2]||policy[4])&&!read(split))add(split,'Informe o fracionamento quando houver mais de um piso')
     }else{
       if(!omitSplit&&flags[2]&&read(split))add(split,'Só responda quando houver mais de um piso marcado como Sim')
       if(read(count)&&(!(n>=1)||(value(multi)==='nao'&&n!==1)))add(count,'Quantidade inválida ou incompatível com a resposta sobre pisos')
     }
     if(read(drawing)&&!Number.isFinite(d))add(drawing,'Quantidade inválida no desenho')
     if(flags[0]&&!(flags[1]&&measure==='nao')&&Number.isFinite(n)&&Number.isFinite(d)&&n!==d)add(count,'Desenho (QUANT.PISO) indica '+d+' e a atividade indica '+n)
   }
   if(issues.length){
     affected++;errors+=issues.length
     const key=cci||Symbol()
     if(!groups.has(key))groups.set(key,{cci,issues:[]})
     groups.get(key).issues.push(...issues)
   }
 }
 const missing=[...byCode.keys()].filter(cci=>!seen.has(cci))
 if(cross&&missing.length===byCode.size)throw Error('Nenhum CCI em comum. Confira o município e os arquivos.')
 return {unmatched:missing.length,total:rows.length,affected,errors,groups:[...groups.values()]}
}

export function exportActivities(report){
 const quote=v=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'
 const lines=['CCI;Linha;Campo;Encontrado;Inconsistência']
 for(const {cci,issues} of report.groups)
   for(const i of issues)lines.push([cci,i.line,i.field,i.found,i.reason].map(quote).join(';'))
 return '\uFEFF'+lines.join('\r\n')+'\r\n'
}
