import test from 'node:test'
import assert from 'node:assert/strict'
import {activities,exportActivities} from '../src/modules/oficina/activities.mjs'
import {parse} from '../src/modules/oficina/check.mjs'

const header='CODIGO;Identificar Imóvel;Ramo de Atividade;Condição Visual do Imóvel;Possui Beiral;Meio-fio;Calçada;Muro;Possui mais de um piso;Quantidade de pisos;Publicidade Externa;É fracionado;Posição do Imóvel;Topografia;Frente do Imóvel Possui Árvore;Poste de Iluminação Publica;Tipo de Pavimentação;QUANT.PISO'
const row=(changes={})=>Object.assign('001;1. Residencial;;Regular;Sim;Sim;Não;Cerca;Não;1;Não;;Esquina;Horizontal;Sim;Não;Asfalto;1'.split(';'),changes).join(';')
const run=(...rows)=>activities([header,...rows].join('\n'))

test('aceita religioso sem identificação, lote vago e dois pisos com fracionamento',()=>{
 assert.equal(run(row({1:'',2:'6. Religioso'}),row({1:'Lote vago',3:'',4:'',8:'',9:'',17:''}),row({8:'Sim',9:2,11:'Não',17:2})).errors,0)
})
test('agrupa CCI preservando linhas e zeros e exporta somente ocorrências',()=>{
 const r=run(row({2:'Religioso'}),row({15:''}),row({1:'Comercial',2:'Serviços',3:''}),row())
 assert.deepEqual([r.total,r.affected,r.errors,r.groups.length],[4,3,3,1])
 const out=parse(exportActivities(r))
 assert.deepEqual(out.slice(1).map(i=>i.row.slice(0,3)),[['001','2','Identificar Imóvel'],['001','3','Poste de Iluminação Pública'],['001','4','Condição Visual do Imóvel']])
})
test('confere desenho, quantidade e fracionamento nos dois sentidos',()=>{
 assert.equal(run(row({17:2}),row({11:'Não'}),row({8:'Sim',9:2,17:2})).errors,3)
})
test('preserva colunas repetidas equivalentes e acusa conflito',()=>{
 const r=activities(header+';Identificar Imóvel\n'+row()+';Residencial\n'+row()+';Misto')
 assert.equal(r.errors,1)
 assert.equal(r.groups[0].issues[0].line,3)
})
test('não usa ID_shape como CCI, separa códigos vazios e protege células de fórmula',()=>{
 assert.throws(()=>activities(header.replace('CODIGO','ID_shape')+'\n'+row()),/CCI/)
 const r=run(row({0:''}),row({0:''}),row({0:'=1+1',15:''}))
 assert.equal(r.groups.length,3)
 assert.match(exportActivities(r),/'=1\+1/)
})

import {check,defaults,divergences,descriptions,suggest,importRules,rulesCSV} from '../src/modules/oficina/review.mjs'
const config={city:'Frutal',flags:defaults,rules:[{name:'Edificação entre lotes',values:['Sim','Sim','Completa','','','']}]}
const cross=(values,records,settings=config)=>check('cross',header+';AFERIR;HOMOLOGADO\n'+row(values)+';nao;sim','CCI;Tipo;Descrição\n'+records,settings)

test('Aferir desligado dispensa só a comparação com o desenho',()=>{
 const csv=header+';AFERIR\n'+row({17:2})+';2. Não\n'+row({17:2})+';sim\n'+row({17:2,15:''})+';nao'
 assert.deepEqual(activities(csv).groups[0].issues.map(i=>i.line),[3,4])
 assert.equal(activities(csv,{flags:[true,false,true,true,true,false]}).errors,4)
})
test('lê relatório paginado com várias divergências e rejeita outro município',()=>{
 const text=';;;;PREFEITURA DE FRUTAL;;;;\nCódigo imóvel: 001  Inscrição: 7;;;\nData:;;Tipo:;Área do lote;;\nDescrição:;;;Usuário:;Teste\nÁrea aferida;;\nFrutal - MG;;;;\n;;;;PREFEITURA DE FRUTAL;;;;\ncom aumento.;;;\nData:;;Tipo:;Foto frontal\nDescrição:;;\nSegunda'
 const records=divergences(text,'Frutal')
 assert.deepEqual(records.map(r=>r.cci),['001','001'])
 assert.equal(records[0].text,'Área aferida com aumento.')
 assert.throws(()=>divergences(text,'Silvânia'),/projeto/)
})
test('compara modelo oficial, quantidade decimal e troca de categoria',()=>{
 const items=[{category:'Área do lote',text:'Área aferida com aumento de {X} m².'}]
 const text='CCI;Tipo;Descrição\n001;Divergência na área do lote;Área aferida com aumento de 1.035,20 m².\n002;Verificação in loco;Área aferida com aumento de 35,20 m².'
 const report=descriptions(divergences(text,'Frutal'),items)
 assert.equal(report.errors,1)
 assert.equal(report.groups[0].cci,'002')
 assert.match(report.groups[0].issues[0].reason,/Área do lote/)
})
test('compara aferição pelo CCI textual e separa regras conflitantes',()=>{
 const record='001;Edificação entre lotes;texto'
 const r=cross({},record)
 assert.equal(r.errors,1)
 assert.equal(r.groups[0].issues[0].field,'Aferir')
 assert.throws(()=>cross({},'1;Edificação entre lotes;texto'),/Nenhum CCI/)
 const conflict=cross({},record+'\n001;Outra;texto',{...config,rules:[...config.rules,{name:'Outra',values:['Não','','','','','']}]})
 assert.match(conflict.groups[0].issues[0].reason,/conflitantes/)
})
test('pavimento não identificado dispensa respostas sem dispensar iluminação',()=>{
 const rules=[{name:'Pavimento',values:['Não','Sim','Completa','Vazio','Vazio','']}]
 const report=cross({8:'',9:'',15:''},'001;Pavimento;texto',{...config,rules})
 assert.equal(report.errors,1)
 assert.equal(report.groups[0].issues[0].field,'Poste de Iluminação Pública')
})
test('modelo de regras preserva acentos e rejeita critério inválido',()=>{
 assert.deepEqual(importRules(rulesCSV(config.rules)),config.rules)
 assert.throws(()=>importRules(rulesCSV(config.rules).replace('Sim','Talvez')),/inválido/)
 assert.equal(suggest({demolição:'Quando se encontra vazio\n- Aferir\n- Não aferir\n- Homologar'}).length,0)
})
