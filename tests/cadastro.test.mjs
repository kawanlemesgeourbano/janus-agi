import test from 'node:test'
import assert from 'node:assert/strict'
import {intent,preset,csv,totals} from '../src/modules/janus-ai/cadastro.mjs'

test('rotinas locais reconhecem comandos sem confundir perguntas gerais',()=>{
 assert.equal(intent('/cadastro conferir quadras'),'blocks')
 assert.equal(intent('Verifique os lotes sem tipo de imóvel'),'lots')
 assert.equal(intent('Confira o encaixe dos vértices'),'vertices')
 assert.equal(intent('Quais regras para geometrias?'),'')
})
test('mapeia campos truncados e não usa CCI como ID_SHAPE',()=>{
 const layer={fields:['CCI','ID_SHAPE','TIPO_DO_IM','DISPLAY']}
 assert.deepEqual(preset(layer,'lots').required,['TIPO_DO_IM'])
 assert.equal(preset(layer,'blocks').block,'DISPLAY')
 assert.equal(preset({fields:['QUADRA','CCI']},'blocks').id,'')
})
test('preserva código textual e exclui conteúdo cadastral da pergunta',()=>{
 const rows=[{id:'00198',fid:'27',issues:['QUADRA: encontrado QD PRIVADO','Vértice sem nó correspondente em 13 · X 123.456']}]
 assert.match(csv(rows),/"00198"/)
 assert.doesNotMatch(totals({total:2,rows}),/PRIVADO|00198|123\.456/)
})

import {lookup} from '../src/modules/janus-ai/cadastro.mjs'
test('busca local pelo ID preserva zeros e não transforma explicações em comandos',()=>{
 for (const q of ['localizar lote 00417','/cadastro localizar ID_SHAPE 00417','buscar shape 00417']){
  assert.equal(lookup(q),'00417')
  assert.equal(intent(q),'find')
 }
 assert.equal(intent('Quantos lotes estão sem tipo de imóvel?'),'lots')
 assert.equal(intent('Como verificar quadras?'),'')
 assert.equal(intent(totals({total:2,rows:[]})),'')
})
