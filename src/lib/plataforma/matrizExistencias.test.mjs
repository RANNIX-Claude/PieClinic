import test from 'node:test'
import assert from 'node:assert/strict'
import { matrizExistencias, renglonesMatriz } from './matrizExistencias.js'

const sedes = [{ id: 'a', nombre: 'Centenario' }, { id: 'b', nombre: 'Pabellón' }, { id: 'c', nombre: 'Sendero' }]
const filas = [
  { producto_id: 1, sede_id: 'a', existencia: '2' }, { producto_id: 1, sede_id: 'b', existencia: 2 }, { producto_id: 1, sede_id: 'c', existencia: 6 },
  { producto_id: 2, sede_id: 'a', existencia: 0 }, { producto_id: 3, sede_id: 'b', existencia: 12 }, { producto_id: 3, sede_id: 'cerrada', existencia: 50 },
  { producto_id: 4, sede_id: 'a', existencia: -1 },
]
const prods = [1, 2, 3, 4].map(id => ({ id, nombre: `P${id}` }))

test('las sucursales suman el total de cada producto', () => {
  const m = matrizExistencias(sedes, filas)
  assert.deepEqual(m.porProducto[1], { a: 2, b: 2, c: 6 }); assert.equal(m.total[1], 10)
  assert.equal(m.total[3], 12)   // una sucursal que no está en las columnas no se suma
})
test('solo productos con piezas, de más a menos, con totales por columna; los negativos se ven', () => {
  const r = renglonesMatriz(prods, sedes, matrizExistencias(sedes, filas))
  assert.deepEqual(r.filas.map(p => p.id), [3, 1, 4]); assert.equal(r.sinPiezas, 1)
  assert.deepEqual(r.porSede, { a: 1, b: 14, c: 6 }); assert.equal(r.piezas, 21)
  assert.equal(Object.values(r.porSede).reduce((a, b) => a + b, 0), r.piezas)
})
test('sin datos no falla', () => { assert.deepEqual(renglonesMatriz(null, null, matrizExistencias(null, null)).filas, []) })
