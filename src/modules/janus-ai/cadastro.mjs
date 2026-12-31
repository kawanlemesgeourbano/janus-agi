export function lookup(text){
 return text.trim().match(/^(?:\/cadastro\s+)?(?:localizar?|localize|buscar?|encontre|mostrar?|mostre|ver|ir para)\s+(?:o\s+)?(?:lote|id[ _]?shape|shape)\s*(?:n[º°.]?\s*)?[:#]?\s*([\w.-]*\d[\w.-]*)[?!]?$/i)?.[1]??''
}
export function intent(text){
 if(lookup(text))return 'find'
 const q=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
 if(!/^\s*\/cadastro\b/.test(q)&&!(/\b(quais|quantos|faltam|listar|buscar|mostrar|confira|checar|analise|verifique|conferir|verificar|identifique|localize|localizar|encontre|auditar|audite|liste|mostre)\b/.test(q)&&/quadra|lote|vertice|geometria|id_shape|tipo de imovel/.test(q)))return ''
 if(/^quais (?:sao )?(?:as )?regras/.test(q))return ''
 if(!/^\s*\/cadastro/.test(q)&&/como |explique|por que|sobrepos|area de|valor de|tribut/.test(q))return ''
 if(/vertice|encaix|ponto a ponto|topolog/.test(q))return 'vertices'
 if(/geometria|invalida/.test(q))return 'geometry'
 if(/tipo (?:de |do )?imovel/.test(q))return 'lots'
 if(/campos?|atributos?/.test(q))return 'fields'
 if(/quadra|\bqd\b/.test(q))return 'blocks'
 if(/tipo|lote/.test(q))return 'lots'
 return 'fields'
}
export function preset(layer,mode){
 const find=(...names)=>names.map(n=>layer.fields.find(f=>f.toUpperCase()===n)).find(Boolean)||''
 const type=find('TIPO_DO_IM','TIPO_IMOVEL','TIPO_IMOVE','TIPO_IMOV','TIPO')
 return {id:find('ID_SHAPE','IDSHAPE'),block:mode==='blocks'?find('DISPLAY','QUADRA'):'',
 required:mode==='lots'&&type?[type]:[],geometry:['geometry','vertices'].includes(mode),topology:mode==='vertices'}
}
export function totals(report){
 const counts=new Map()
 for(const row of report.rows)for(const issue of row.issues){
   const kind=issue.startsWith('Vértice')?'Encaixes a revisar':issue.startsWith('Geometria')?'Geometrias vazias ou inválidas':issue.startsWith('ID_SHAPE')?'Identificadores':issue.endsWith(' vazio')?'Campos vazios':'Padrão de quadra'
   counts.set(kind,(counts.get(kind)||0)+1)
 }
 return 'Atue como assistente de cadastro imobiliário e geoprocessamento. A conferência local no QGIS examinou '+report.total+' feições e sinalizou '+report.rows.length+'. Ocorrências: '+[...counts].map(([k,v])=>k+' '+v).join(', ')+'. Explique como priorizar a revisão no QGIS sem alterar a base. Diferencie suspeitas topológicas de erros confirmados. Não invente dados ou ações.'
}
export function csv(rows){
 const cell=v=>'"'+v.replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"'
 return '\uFEFFID_SHAPE;FID;Ocorrência\r\n'+rows.flatMap(r=>r.issues.map(i=>[r.id,r.fid,i].map(cell).join(';'))).join('\r\n')
}
