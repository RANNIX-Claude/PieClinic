import { test } from 'node:test'
import assert from 'node:assert/strict'
import { problemaPartida, cantidadRecibida } from './recepcionTraspaso.js'

test('recepción firmada: reglas por partida', () => {
  assert.equal(problemaPartida(10, {}), 'indica cómo llegó')
  assert.equal(problemaPartida(10, { condicion: 'completo' }), null)
  assert.equal(problemaPartida(10, { condicion: 'vacio' }), 'toma foto de la caja vacía')
  assert.equal(problemaPartida(10, { condicion: 'vacio', foto: {} }), null)
  assert.equal(problemaPartida(10, { condicion: 'faltante', cant: '' }), 'lo que llegó bien debe ser menor a lo enviado')
  assert.equal(problemaPartida(10, { condicion: 'faltante', cant: '10' }), 'lo que llegó bien debe ser menor a lo enviado')
  assert.equal(problemaPartida(10, { condicion: 'faltante', cant: '9' }), null)
  assert.equal(problemaPartida(10, { condicion: 'danado', cant: '8' }), 'toma foto de lo dañado')
  assert.equal(problemaPartida(10, { condicion: 'danado', cant: '8', foto: {} }), null)
  assert.equal(cantidadRecibida(10, { condicion: 'completo' }), 10)
  assert.equal(cantidadRecibida(10, { condicion: 'vacio', cant: '5' }), 0)
  assert.equal(cantidadRecibida(10, { condicion: 'faltante', cant: '7' }), 7)
})
