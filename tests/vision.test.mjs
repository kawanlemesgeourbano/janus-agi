import {test} from 'node:test'
import assert from 'node:assert/strict'
import {numberBR,consensus,slot,preview,validSelection,defaults,validTemplate} from '../src/modules/vision/logic.mjs'
test('separa lote e edificação, sinal e valor absoluto',()=>{
 assert.match(preview('-133,96',defaults,0),/lote aferida reduzida 133,96 m²/)
 assert.match(preview('21,88',defaults,1),/edificada aferida com aumento de 21,88 m²/)
 assert.equal(numberBR('+1.234,56'),1234.56)
})
test('não libera valores vazios, zerados ou malformados',()=>{
 for(const s of ['0,00','-0,00','2.34','1,1','1,30 m²','--21,88','', '1,23,4'])assert.equal(preview(s,defaults,0),'')
})
test('exige duas leituras e rejeita conflito de sinal',()=>{
 assert.equal(consensus([['-1,11',90],['1,11',90],['1,11',80]]),'')
 assert.equal(consensus([['1,11',90],['1,11',40]]),'')
 assert.equal(consensus([['-1,11',90],['-1,11',71]]),'-1,11')
})
test('não altera atalhos sem modelo inequívoco',()=>{
 defaults.forEach((text,i)=>assert.equal(slot({text}),i))
 for(const text of ['Lote {X}', 'Área do lote com aumento e redução {X}', 'Área do lote reduzida {X} {Y}'])assert.equal(slot({text}),-1)
 assert.equal(validTemplate('{X} {X}'),false)
})
test('limites do monitor e terceira região de referência',()=>{
 const a=[2,3,40,10],b=[2,20,45,11],c=[2,40,55,12]
 assert.ok(validSelection([a,b],80,80))
 assert.ok(validSelection([a,b,c],80,80))
 for(const r of [[a],[a,b,b],[a,a],[a,b,[55,40,55,12]]])assert.ok(!validSelection(r,80,80))
})
