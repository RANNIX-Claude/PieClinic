import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ordenarMatriz, filtrarColumnas, distribucion, nSucursales } from './saneamiento.js'

const A = { id: 'a', folio: 'PRD-2', nombre: 'Bota', marca: 'X', precio_catalogo: 100, sedes: [{ sede_id: 's1', precio: 100, piezas: 2 }, { sede_id: 's2', precio: 120, piezas: 1 }] }
const B = { id: 'b', folio: 'PRD-10', nombre: 'Andadera', marca: null, sedes: [{ sede_id: 's1', precio: null, piezas: 5 }] }
const C = { id: 'c', folio: 'PRD-1', nombre: 'Codera', marca: 'X', precio_catalogo: 50, sedes: [{ sede_id: 's2', precio: 50, piezas: 3 }] }

test('ordena por ID con números naturales y respeta el sentido', () => {
  assert.deepEqual(ordenarMatriz([A, B, C], { col: 'id', dir: 'asc' }).map(f => f.folio), ['PRD-1', 'PRD-2', 'PRD-10'])
  assert.deepEqual(ordenarMatriz([A, B, C], { col: 'id', dir: 'desc' }).map(f => f.folio), ['PRD-10', 'PRD-2', 'PRD-1'])
})
test('los vacíos van al final al ordenar por precio de sucursal o catálogo', () => {
  assert.deepEqual(ordenarMatriz([A, B, C], { col: 'sede:s2', dir: 'desc' }).map(f => f.id), ['a', 'c', 'b'])
  assert.deepEqual(ordenarMatriz([A, B, C], { col: 'catalogo', dir: 'asc' }).map(f => f.id), ['c', 'a', 'b'])
})
test('filtros de columna: sucursal, diferencia, marca y número de sucursales', () => {
  assert.deepEqual(filtrarColumnas([A, B, C], { 'sede:s1': 'sin_precio' }).map(f => f.id), ['b'])
  assert.deepEqual(filtrarColumnas([A, B, C], { 'sede:s2': 'no' }).map(f => f.id), ['b'])
  assert.deepEqual(filtrarColumnas([A, B, C], { dif: 'con' }).map(f => f.id), ['a'])
  assert.deepEqual(filtrarColumnas([A, B, C], { marca: 'Sin marca' }).map(f => f.id), ['b'])
  assert.deepEqual(filtrarColumnas([A, B, C], { nsuc: '1' }).map(f => f.id), ['b', 'c'])
  assert.deepEqual(filtrarColumnas([A, B, C], { nsuc: '2+', marca: 'X' }).map(f => f.id), ['a'])
})
test('distribución por sucursal y por número de sucursales', () => {
  const d = distribucion([A, B, C])
  assert.equal(nSucursales(A), 2)
  assert.deepEqual(d.porN, [{ n: 1, productos: 2 }, { n: 2, productos: 1 }])
  const s1 = d.sedes.find(x => x.sede_id === 's1'), s2 = d.sedes.find(x => x.sede_id === 's2')
  assert.deepEqual([s1.productos, s1.piezas, s1.soloAqui], [2, 7, 1])
  assert.deepEqual([s2.productos, s2.piezas, s2.soloAqui], [2, 4, 1])
  assert.deepEqual(d.parejas, [{ a: 's1', b: 's2', productos: 1 }])   // solo «a» está en ambas
})
