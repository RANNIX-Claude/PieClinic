import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cambiosDePiezas } from './piezasSucursal.js'

const F = [{ sede_id: 'a', nombre: 'Centenario', existencia: 1 }, { sede_id: 'b', nombre: 'Pabellón', existencia: 8 }, { sede_id: 'c', nombre: 'Chalco', existencia: 0, bloqueo: 'abierto' }, { sede_id: 'd', nombre: 'Patio', existencia: -2 }]
test('solo manda las sucursales que cambiaron, con lo que se veía antes', () => {
  assert.deepEqual(cambiosDePiezas(F, { a: '3', b: '8', d: '0' }), { cambios: [{ sede_id: 'a', nombre: 'Centenario', antes: 1, piezas: 3 }, { sede_id: 'd', nombre: 'Patio', antes: -2, piezas: 0 }], error: null })
  assert.deepEqual(cambiosDePiezas(F, {}).cambios, [])
  assert.deepEqual(cambiosDePiezas(null, { a: '1' }).cambios, [])
})
test('ignora las bloqueadas y rechaza vacío, decimales y negativos', () => {
  assert.deepEqual(cambiosDePiezas(F, { c: '5' }).cambios, [])
  for (const v of ['', '1.5', '-1', 'x', '100000']) assert.match(cambiosDePiezas(F, { a: v }).error, /Centenario/)
})
