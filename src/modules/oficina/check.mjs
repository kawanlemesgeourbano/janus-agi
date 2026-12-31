export const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()

export function parse(input) {
  const text = input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const header = text.split('\n',1)[0].replace(/"[^"]*"/g,'')
  const sep = [';', '\t', ','].sort((a,b)=>header.split(b).length-header.split(a).length)[0]
  let quoted=false, closed=false, value='', row=[], line=1, start=1
  const rows=[]
  for(let i=0;i<=text.length;i++){
    const ch=text[i]??'\n'
    if(quoted){
      if(ch==='"'){
        if(text[i+1]==='"'){value+='"';i++}
        else {quoted=false; closed=true}
      } else {value+=ch;if(ch==='\n') line++}
    } else if(ch===sep||ch==='\n'){
      row.push(value.trim());value='';closed=false
      if(ch==='\n'){
        if(row.some(Boolean)) rows.push({line:start,row})
        start=++line;row=[]
      }
    } else if(ch==='"'&&!value&&!closed) quoted=true
    else if(closed&&ch.trim()||ch==='"') throw Error('Aspas inválidas na linha '+line)
    else value+=ch
  }
  if(quoted) throw Error('Aspas abertas na linha '+start)
  return rows
}

function number(s){
  if(!s)return null
  if(!/^[+-]?(?:\d{1,3}(?:\.\d{3})+,\d+|\d+(?:[.,]\d+)?)$/.test(s))return NaN
  return Number(s.includes(',')?s.replaceAll('.','').replace(',','.'):s)
}
const fields={
  id:['protocolo','codigo','codigo do imovel','cci','id shape'],
  kind:['identificacao do imovel','tipo do imovel'],
  multi:['possui mais de um piso','mais de um piso'],
  floors:['quantidade de piso','quantidade de pisos','pisos'],
  built:['area constr aferida','area construida aferida','area edificada aferida'],
  previous:['area constr anterior','area construida declarada','area constr declarada','area construida anterior'],
  delta:['diferenca construcao','diferenca area construida'],
  lot:['area lote aferida','area do lote aferida'],
  declared:['area lote anterior','area lote declarada','area do lote declarada'],
  diff:['diferenca lote','diferenca do lote'], measure:['aferir']
}
export function audit(text){
  const rows=parse(text), titles=rows.shift()?.row??[], names=titles.map(normalize)
  const index=Object.fromEntries(Object.entries(fields).map(([key,opts])=>[key,opts.map(x=>names.indexOf(x)).find(i=>i>=0)??-1]))
  if(index.id<0)throw Error('Falta PROTOCOLO, Código, CCI ou ID_shape.')
  if(Object.values(index).some(i=>i>=0&&names.lastIndexOf(names[i])!==i))throw Error('Há colunas repetidas no cabeçalho.')
  const has=(...keys)=>keys.every(k=>index[k]>=0)
  const checks=[]
  if(has('kind'))checks.push('Identificação')
  if(has('kind','built')||has('kind','multi')||has('kind','floors'))checks.push('Lote vago')
  if(has('multi','floors'))checks.push('Pisos')
  if(has('lot','declared','diff'))checks.push('Diferença de lote')
  if(has('built','previous','delta'))checks.push('Diferença de construção')
  if(!checks.length)throw Error('Não há colunas suficientes para as regras. Confira o modelo de CSV.')
  if(!rows.length)throw Error('O arquivo contém apenas o cabeçalho.')
  const issues=[], codes=new Set()
  for(const {line,row} of rows){
    const read=k=>row[index[k]]??''
    const errors=[], id=read('id')
    if(row.length!==names.length)errors.push('Número de colunas incorreto. Confira os separadores.')
    else{
      if(!id)errors.push('Identificador ausente')
      const kind=normalize(read('kind')), yes=k=>normalize(read(k)).replace(/^\d+ /,'')
      if(has('kind')&&!kind)errors.push('Identificação do imóvel ausente')
      const nums={}
      for(const k of ['floors','built','previous','delta','lot','declared','diff']){
        const n=nums[k]=number(read(k))
        if(Number.isNaN(n)||n!==null&&(!Number.isFinite(n)||(!['delta','diff'].includes(k)&&n<0)||k==='floors'&&!Number.isInteger(n)))errors.push(titles[index[k]]+' inválido')
      }
      if(/\blote vago\b/.test(kind)){
        if(nums.floors>0||yes('multi')==='sim')errors.push('Lote vago com pavimentos')
        if(nums.built>0)errors.push('Lote vago com área construída')
      }
      if(has('multi','floors')){
        if(yes('multi')==='sim'&&!(nums.floors>1))errors.push('Mais de um piso exige quantidade superior a 1')
        if(yes('multi')==='nao'&&nums.floors>1)errors.push('Quantidade contradiz a resposta sobre pisos')
        if(yes('multi')&&!['sim','nao'].includes(yes('multi')))errors.push('Resposta sobre pisos desconhecida')
      }
      if(yes('measure')!=='nao')for(const [a,b,d,label] of [['lot','declared','diff','lote'],['built','previous','delta','construção']]){
        if(!has(a,b,d))continue
        if([a,b,d].every(k=>Number.isFinite(nums[k]))){
          if(Math.abs(nums[a]-nums[b]-nums[d])>0.01000001)errors.push('Diferença de '+label+' incompatível com aferida menos declarada')
        }else if(yes('measure')==='sim'&&[a,b,d].some(k=>nums[k]===null))errors.push('Área ou diferença de '+label+' ausente')
      }
    }
    const code=row.length===names.length?id:''
    if(errors.length){issues.push({line,code,errors});if(code)codes.add(code)}
  }
  return {issues,codes:[...codes],total:rows.length,checks,identifier:titles[index.id]}
}

// O comando copy_text do Janus aceita até 10.000 bytes UTF-8.
export function batches(codes){
  const encoder=new TextEncoder(), result=[]
  let batch=[], size=0
  for(const code of codes){
    const length=encoder.encode(code).length
    if(batch.length&&size+length>10000){
      result.push(batch.join('\n'));batch=[];size=0
    }
    batch.push(code);size+=length+1
  }
  if(batch.length)result.push(batch.join('\n'))
  return result
}
