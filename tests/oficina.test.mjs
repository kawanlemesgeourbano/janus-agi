import test from 'node:test'
import assert from 'node:assert/strict'
import { audit } from '../src/modules/oficina/check.mjs'
import { search,validate } from '../src/modules/oficina/guide.mjs'

test('preserva zeros, deduplica códigos e mantém linhas sem chave no relatório',()=>{
 const r=audit('\uFEFFPROTOCOLO;Identificação do imóvel;Quantidade de Piso;AREA CONSTR AFERIDA\r\n0002;4. Lote Vago;2;0\r\n0002;Lote Vago;;12,30\n;Lote Vago;;0')
 assert.deepEqual(r.codes,['0002'])
 assert.equal(r.issues.length,3)
 assert.equal(r.issues[2].line,4)
})
test('respeita aspas, vírgulas, quebras de linha e vírgula decimal',()=>{
 const r=audit('Código,Área lote anterior,Área lote aferida,Diferença lote,nota\n123,"1.276,69","1.142,73","-133,96","a, ""b""\nc"\n004,10,12,-2,')
 assert.deepEqual(r.codes,['004'])
 assert.equal(r.issues[0].line,4)
})
test('não compara área quando aferir está marcado como não',()=>{
 assert.equal(audit('CCI;AFERIR;Área lote anterior;Área lote aferida;Diferença lote\n1;2. Não;200;0;0').issues.length,0)
})
test('confere os dois sentidos da resposta sobre pisos',()=>{
 const r=audit('ID_shape\tPossui mais de um Piso?\tQuantidade de Piso\na\t1. Sim\t1\nb\t2. Não\t2\nc\t1. Sim\t2')
 assert.deepEqual(r.codes,['a','b'])
})
test('recusa CSV incompleto ou ambíguo',()=>{
 for(const input of ['a,b\n1,2','CCI;CCI;Tipo do imóvel\n1;2;A','CCI;Tipo do imóvel\n1;"A','CCI;Tipo do imóvel'])assert.throws(()=>audit(input))
})
test('diferença de construção e números malformados',()=>{
 const r=audit('CCI;Área constr anterior;Área constr aferida;Diferença construção\n1;325;346,88;21,88\n2;325;346,88;21,02\n3;3,4,5;10;2')
 assert.deepEqual(r.codes,['2','3'])
})
test('filtro por manual, sinônimos e normalização',()=>{
 const cards=[{source:'A',title:'Divergência de logradouro',text:'abc',images:[]},{source:'B',title:'Demolição',text:'logradouro',images:['1']}]
 assert.equal(search(cards,'rua','',false)[0].source,'A')
 assert.equal(search(cards,'demolicao','B',true).length,1)
 assert.equal(search(cards,'demolicao','A',false).length,0)
})
test('não carrega imagem externa de uma base',()=>{
 assert.throws(()=>validate({version:1,cards:[{title:'A',text:'B',source:'C',ref:'D',images:['foto']}],media:{foto:'https://example.org/'}}))
})
test('divide listas longas sem quebrar o identificador',async()=>{
 const {batches}=await import('../src/modules/oficina/check.mjs')
 const ids=Array.from({length:4000},(_,i)=>'ç'+i)
 const parts=batches(ids)
 assert.ok(parts.every(x=>Buffer.byteLength(x)<=10000))
 assert.equal(parts.join('\n'),ids.join('\n'))
})
