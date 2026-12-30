import {normalize,fillTemplate} from '../../models/model.mjs'
export const names=['Lote','Construção']
export const labels=['Lote · aumento','Lote · redução','Construção · aumento','Construção · redução']
export const defaults=['Área do lote aferida com aumento de {X} m² em relação à área declarada.',
'Área do lote aferida reduzida {X} m² em relação à área declarada.',
'Área edificada aferida com aumento de {X} m² em relação à área declarada.',
'Área edificada aferida reduzida {X} m² em relação à área declarada.']
export function slot(item){
 if(!item||!validTemplate(item.text))return -1
 const text=normalize(item.text)
 const built=/area (?:construida|edificada|de construcao)/.test(text)
 const lot=/area (?:do )?lote/.test(text)
 const plus=/aument|acrescim/.test(text),minus=/redu[czt]|diminu/.test(text)
 return built===lot||plus===minus?-1:(built?2:0)+(minus?1:0)
}
export function validTemplate(text){
 return typeof text==='string'&&text.length<4000&&text.includes('{X}')&&!/[{}]/.test(text.replace('{X}',''))
}
export function numberBR(s){
 if(!/^[+-]?(?:\d{1,7}|\d{1,3}(?:\.\d{3}){1,2}),\d{2}$/.test(s))return null
 const n=Number(s.replaceAll('.','').replace(',','.'))
 return n!==0&&Number.isFinite(n)?n:null
}
export function consensus(readings){
 const valid=readings.filter(([s,confidence])=>numberBR(s)!==null&&confidence>=65)
 if(valid.length<2||new Set(valid.map(([s])=>s)).size!==1)return ''
 return valid[0][0]
}
export function preview(value,templates,kind){
 const n=numberBR(value)
 if(n===null)return ''
 const index=2*kind+(n<0?1:0)
 const text=templates[index]
 if(!validTemplate(text))return ''
 return fillTemplate(text,{X:Math.abs(n).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})})
}
export function validRects(rects,w,h){
 if(!Array.isArray(rects)||rects.length!==2||!rects.every(r=>Array.isArray(r)&&r.length===4&&r.every(Number.isInteger)&&r[0]>=0&&r[1]>=0&&r[2]>=12&&r[3]>=7&&r[2]<=480&&r[3]<=120&&r[0]+r[2]<=w&&r[1]+r[3]<=h))return false
 const [a,b]=rects
 return a[0]+a[2]<=b[0]||b[0]+b[2]<=a[0]||a[1]+a[3]<=b[1]||b[1]+b[3]<=a[1]
}

export function validSelection(rects,w,h){
 if(!Array.isArray(rects)||![2,3].includes(rects.length)||!validRects(rects.slice(0,2),w,h))return false
 return rects.length===2||rects.slice(0,2).every(r=>validRects([r,rects[2]],w,h))
}
