import test from 'node:test'
import assert from 'node:assert/strict'
import { contestadas, preguntasPara } from './preguntas.js'
import { fichaCompletada } from './pacientes.js'
import { resumenAntecedentesTexto } from './impresos.js'

const claves = p => preguntasPara(p).map(q => q.k)
test('embarazo solo se pregunta cuando aplica', () => {
  assert.ok(claves({ sexo: 'mujer', edad: 30 }).includes('embarazo')); assert.ok(claves({}).includes('embarazo'))
  for (const p of [{ sexo: 'hombre', edad: 30 }, { sexo: 'mujer', edad: 70 }, { sexo: 'mujer', edad: 5 }]) assert.ok(!claves(p).includes('embarazo'))
})
test('«no preguntado» no cuenta como contestada', () => {
  const q = preguntasPara({ sexo: 'hombre' })
  assert.equal(contestadas({ diabetes: 'si', varices: 'no_sabe', tabaquismo: null, hipertension: '' }, q), 2); assert.equal(contestadas(null, q), 0)
})
test('completar la ficha quita la marca de alta rápida, salvo al «solo cliente»', () => {
  assert.equal(fichaCompletada({ alta_rapida: true, tipo_registro: 'paciente' }), true)
  assert.equal(fichaCompletada({ alta_rapida: true, tipo_registro: 'cliente' }), false)
  assert.equal(fichaCompletada({ alta_rapida: false, tipo_registro: 'paciente' }), false); assert.equal(fichaCompletada(null), false)
})
test('el resumen de la consulta avisa de anticoagulantes y úlceras', () => {
  assert.match(resumenAntecedentesTexto({ anticoagulacion: 'si', ulcera_previa: 'si' }), /anticoagulantes.*úlcera/)
})
