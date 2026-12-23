import test from 'node:test'
import assert from 'node:assert/strict'
import { faltaAltaCaja, parecidosAlta, SIN_TIPO, valoresDe } from './altaCaja.js'

const P = [
  { id: 1, nombre: 'SILLA DE RUEDAS PLEGABLE', marca: 'Medipar', sku: 'SR-1', codigo_barras: '7501234567890', categoria: 'Movilidad' },
  { id: 2, nombre: 'Silla cómodo con ruedas', marca: 'MEDIPAR', sku: 'SC-2', categoria: 'Movilidad' },
  { id: 3, nombre: 'Bastón de aluminio', marca: 'Medipar', sku: 'BA-3', talla: 'MD', categoria: 'Por clasificar' },
  { id: 4, nombre: 'Rodillera deportiva', marca: '', sku: 'RO-4', categoria: 'Rodilla' },
]
const ids = r => r.filas.map(p => p.id)

test('valoresDe: una sola vez cada marca, la forma más usada, sin vacíos ni omitidos', () => {
  assert.deepEqual(valoresDe(P, 'marca'), ['Medipar'])
  assert.deepEqual(valoresDe(P, 'categoria', ['Por clasificar']), ['Movilidad', 'Rodilla'])
  assert.deepEqual(valoresDe(null, 'marca'), [])
})
test('parecidos: sin importar orden, acentos, plural ni palabras de enlace', () => {
  assert.deepEqual(ids(parecidosAlta(P, { nombre: 'sillas ruedas' })), [1, 2])
  assert.deepEqual(ids(parecidosAlta(P, { nombre: 'baston' })), [3])
  assert.deepEqual(ids(parecidosAlta(P, { nombre: 'rodilleras' })), [4])
})
test('parecidos: encuentra aunque sobre una palabra, pero no con una sola en común de varias', () => {
  assert.deepEqual(ids(parecidosAlta(P, { nombre: 'silla de ruedas negra' })), [1, 2])
  assert.deepEqual(ids(parecidosAlta(P, { nombre: 'silla para baño blanca' })), [])
})
test('parecidos: a medio escribir', () => assert.deepEqual(ids(parecidosAlta(P, { nombre: 'basto' })), [3]))
test('parecidos: con pocas letras no propone nada', () => assert.deepEqual(ids(parecidosAlta(P, { nombre: 'si' })), []))
test('parecidos: el código exacto va primero y se avisa', () => {
  const r = parecidosAlta(P, { nombre: 'baston', codigo: '7501234567890' })
  assert.deepEqual(ids(r), [1, 3]); assert.equal(r.exacto, true)
})
test('parecidos: si empatan, antes el que hay aquí; y dice cuántos son en total', () => {
  const r = parecidosAlta(P, { nombre: 'silla ruedas' }, p => (p.id === 2 ? 3 : 0), 1)
  assert.deepEqual(ids(r), [2]); assert.equal(r.total, 2)
})
test('lo que falta', () => {
  const f = { nombre: 'X', tipo: 't', categoria: 'Movilidad', precio: '10', piezas: '1' }
  assert.equal(faltaAltaCaja(f), null)
  assert.equal(faltaAltaCaja({ ...f, tipo: SIN_TIPO }), null)
  assert.match(faltaAltaCaja({ ...f, tipo: '' }), /tipo/)
  assert.match(faltaAltaCaja({ ...f, categoria: '' }), /línea/)
  assert.match(faltaAltaCaja({ ...f, precio: '0' }), /precio/)
  assert.match(faltaAltaCaja({ ...f, piezas: '1.5' }), /piezas/)
  assert.equal(faltaAltaCaja({ piezas: '2' }, true), null)
  assert.match(faltaAltaCaja({ piezas: '' }, true), /piezas/)
})
