import test from 'node:test'
import assert from 'node:assert/strict'
import { cobertura, filtrarProductos, porProveedor, unicos } from './productosCompra.js'

const P = (id, articulo, o = {}) => ({ id, articulo, existencia: 0, estado: 'activo', comprado: false, comprado_directo: false, precio_origen: null, ...o })
const prods = [
  P('1', 'E43M', { comprado: true, comprado_directo: true, precio_origen: 'compra' }),
  P('2', 'E43M', { comprado: true, existencia: 4, precio_origen: 'compra_equivalente' }),
  P('3', 'X001', { comprado: true, comprado_directo: true, existencia: 2 }),
  P('4', 'L001', { existencia: 1, precio_origen: 'lista' }), P('5', 'Z001', { existencia: 3 }), P('6', 'Q001', { estado: 'pausado' }),
]
const pares = [
  { proveedor_id: 'a', proveedor_nombre: 'A', producto_id: '1', articulo: 'E43M', comprado: true, precio_de_compra: true, piezas: 5, importe: 50, ultima_compra: '2026-12-01' },
  { proveedor_id: 'a', proveedor_nombre: 'A', producto_id: '2', articulo: 'E43M', comprado: false },
  { proveedor_id: 'a', proveedor_nombre: 'A', producto_id: '4', articulo: 'L001', comprado: false },
  { proveedor_id: null, producto_id: '3', articulo: 'X001', comprado: true, precio_de_compra: false, piezas: 1, importe: 0 },
]
test('dos altas del mismo artículo cuentan una vez y suman piezas', () => {
  const u = unicos(prods.filter(p => p.comprado))
  assert.equal(u.length, 2); assert.deepEqual([u[0].id, u[0].existencia, u[0].altas], ['2', 4, 2])
})
test('cobertura: con precio, costo cargado y sin precio', () => {
  const [c, e, t] = cobertura(prods)
  assert.deepEqual([c.total, c.factura, c.sin], [2, 1, 1]); assert.deepEqual([e.total, e.factura, e.lista, e.sin], [4, 1, 1, 2]); assert.equal(t.total, 5)
})
test('por proveedor: catálogo contra lo comprado', () => {
  const [a, s] = porProveedor(pares)
  assert.deepEqual([a.catalogo, a.comprados, a.pct, a.conPrecio, a.importe], [2, 1, 50, 1, 50]); assert.deepEqual([s.id, s.sinPrecio], ['sin', 1])
})
test('filtros por vista y proveedor', () => {
  assert.equal(filtrarProductos(prods, pares, { ver: 'comprados', proveedor: 'a' }).length, 1)
  assert.deepEqual(filtrarProductos(prods, pares, { ver: 'comprados_sin' }).map(p => p.id), ['3'])
  assert.deepEqual(filtrarProductos(prods, pares, { ver: 'existencia_sin' }).map(p => p.id), ['3', '5'])
  assert.equal(filtrarProductos(prods, pares, { ver: 'todos' }).length, 5)
})
