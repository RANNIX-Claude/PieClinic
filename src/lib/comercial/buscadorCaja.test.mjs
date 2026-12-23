import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buscarProductosCaja, preciosDeSede, textoExistencia, existenciasEnOtras, textoOtras } from './buscadorCaja.js'

const P = [
  { id: 'r', nombre: 'RECIPIENTE CON TAPA PARA SILLA COMODO L35', sku: 'L50-UNI' },
  { id: 'a', nombre: 'Silla cómodo 3 en 1 gris', sku: 'T-7103-A' },
  { id: 'b', nombre: 'SILLA COMODO CROMADA ALTURA AJUSTABLE', sku: 'L35-UNI' },
  { id: 'c', nombre: 'Silla de ruedas 18" negra', sku: 'T-WXC18N', folio: 'PR-00077' },
]
const ids = (t, ex, max) => buscarProductosCaja(P, t, ex, max).filas.map(p => p.id)

test('primero lo que empieza con lo escrito; el recipiente para silla queda al final', () => assert.deepEqual(ids('SILLA'), ['a', 'b', 'c', 'r']))
test('dentro del mismo grupo, primero lo que hay en la sucursal; tener piezas no adelanta a una peor coincidencia', () =>
  assert.deepEqual(ids('silla', p => ({ c: 2, r: 9 }[p.id] ?? 0)), ['c', 'a', 'b', 'r']))
test('sin piezas aquí, va antes lo que hay en otra sucursal; lo que hay aquí sigue primero', () =>
  assert.deepEqual(buscarProductosCaja(P, 'silla', p => (p.id === 'b' ? 1 : 0), 8, p => (p.id === 'c' ? [{ sede: 'X', piezas: 2 }] : [])).filas.map(p => p.id), ['b', 'c', 'a', 'r']))
test('existencias en otras sucursales: sin la propia, sin ceros ni negativos, de más a menos', () => {
  const red = { sedes: [{ id: 1, nombre: 'Centenario (matriz)' }, { id: 2, nombre: 'Pie Clinic Pabellón del Valle' }, { id: 3, nombre: 'Pie Clinic Chalco Centro' }, { id: 4, nombre: 'Sendero' }],
    filas: [{ producto_id: 'a', sede_id: 1, existencia: 9 }, { producto_id: 'a', sede_id: 3, existencia: 1 }, { producto_id: 'a', sede_id: 2, existencia: '2' }, { producto_id: 'a', sede_id: 4, existencia: 1 }, { producto_id: 'b', sede_id: 2, existencia: -1 }] }
  const m = existenciasEnOtras(red, 1)
  assert.deepEqual(Object.keys(m), ['a'])
  assert.equal(textoOtras(m.a), '2 en Pabellón del Valle · 1 en Chalco Centro · y en 1 más')
  assert.deepEqual([existenciasEnOtras(null, 1), textoOtras(undefined)], [{}, ''])
})
test('código exacto primero, aunque otro empiece igual', () => {
  assert.deepEqual(ids('l35-uni'), ['b'])
  assert.deepEqual(ids('l35'), ['b', 'r'])
})
test('varias palabras en cualquier orden, sin acentos', () => assert.deepEqual(ids('comodo cromada silla'), ['b']))
test('por folio parcial', () => assert.deepEqual(ids('00077'), ['c']))
test('menos de dos letras no busca; se recorta pero dice cuántos hay; no altera la lista recibida', () => {
  const antes = P.map(p => p.id)
  assert.deepEqual(ids('s'), [])
  const r = buscarProductosCaja(P, 'silla', () => null, 2)
  assert.deepEqual([r.filas.length, r.total], [2, 4])
  buscarProductosCaja(P, 'silla', p => (p.id === 'c' ? 1 : 0))
  assert.deepEqual(P.map(p => p.id), antes)
})
test('precio de la sucursal: el vigente más reciente', () =>
  assert.deepEqual(preciosDeSede([{ item_id: 'a', vigente_desde: '2026-12-01', precio: '100' }, { item_id: 'a', vigente_desde: '2026-12-20', precio: '120.50' }, { item_id: 'b', vigente_desde: '2026-12-02', precio: 9 }]), { a: 120.5, b: 9 }))
test('existencia: sin dato no es cero', () => {
  assert.deepEqual([null, 0, -1, 1, 3].map(x => textoExistencia(x).texto), ['Existencia sin dato', 'Sin existencia', 'Sin existencia', '1 pza', '3 pzas'])
})
