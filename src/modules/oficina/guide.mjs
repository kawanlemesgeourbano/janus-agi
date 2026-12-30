import {normalize} from './check.mjs'

export function validate(data){
  if(data?.version!==1||!Array.isArray(data.cards)||!data.cards.length||data.cards.length>3000||!data.media||typeof data.media!=='object')throw Error('Formato de base inválido.')
  for(const c of data.cards){
    if(!c||![c.source,c.ref,c.title,c.text].every(s=>typeof s==='string')||
      !Array.isArray(c.images)||c.images.length>60||!c.images.every(k=>typeof k==='string'&&typeof data.media[k]==='string'&&/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(data.media[k])))throw Error('Trecho ou imagem inválida.')
  }
  return data
}
const aliases={rua:'logradouro',construida:'edificada',construcao:'edificada',aumentou:'aumento',diminuiu:'reducao',reduzida:'reducao',vincular:'chaveamento',vinculo:'chaveamento',andar:'pavimento',piso:'pavimento'}
function terms(s){
  return normalize(s).split(' ').filter(w=>w.length>2&&!/^(que|como|quando|qual|quais|dos|das|uma|para|com|por|devo|fazer|faco|caso|sobre|tem|posso|onde|esta|meu|exemplo|preciso|usar)$/.test(w)).map(w=>aliases[w]??w)
}
export function search(cards,q,source,illustrated){
  const words=[...new Set(terms(q))].slice(0,20)
  return cards.filter(c=>(!source||source===c.source)&&(!illustrated||c.images.length)).map(c=>{
    const title=terms(c.title), body=terms(c.text)
    let score=0
    for(const w of words)score+=title.includes(w)?5:body.includes(w)?1:0
    return {c,score}
  }).filter(x=>!q.trim()||x.score>0).sort((a,b)=>b.score-a.score).map(x=>x.c)
}
export function storage(action,value=null){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('janus-guias',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('manual')
    req.onerror=()=>reject(Error('Armazenamento indisponível.'))
    req.onsuccess=()=>{
      const db=req.result, tx=db.transaction('manual',action==='get'?'readonly':'readwrite')
      const store=tx.objectStore('manual')
      const op=action==='put'?store.put(value,'base'):action==='delete'?store.delete('base'):store.get('base')
      tx.oncomplete=()=>{db.close();resolve(op.result)}
      tx.onabort=()=>{db.close();reject(Error('Não foi possível acessar a base local.'))}
    }
  })
}
