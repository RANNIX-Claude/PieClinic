import test from 'node:test'
import assert from 'node:assert/strict'
import { aNumero, buscarProductos, calcularCompra, duplicadosRelevantes, enCatalogo, faltaEnAlta, faltaEnCompra, pareceCodigo, productoPorCodigo } from './compraIndividual.js'

const P = [
  { id: 'a', sku: 'BAS-01', nombre: 'Bastón plegable', color: 'Negro', codigo_barras: '7501234567890' },
  { id: 'b', sku: 'CRE-01', nombre: 'Crema de urea', codigo_barras: '7500000000001' },
  { id: 'c', sku: 'CRE-02', nombre: 'Crema de urea grande', codigo_barras: '7500000000001' },
]
test('números con signo de pesos y comas; lo vacío o no numérico es null', () => {
  assert.equal(aNumero('$1,250.50'), 1250.5); assert.equal(aNumero(''), null); assert.equal(aNumero('abc'), null); assert.equal(aNumero('0'), 0)
})
test('busca sin acentos y en cualquier orden', () => {
  assert.deepEqual(buscarProductos('negro baston', P).filas.map(p => p.id), ['a'])
  assert.equal(buscarProductos('c', P).total, 0)
  const r = buscarProductos('crema', P, 1); assert.equal(r.total, 2); assert.equal(r.filas.length, 1)
})
test('código exacto; repetido no elige solo', () => {
  assert.equal(productoPorCodigo('7501234567890', P).id, 'a')
  assert.equal(productoPorCodigo('bas-01', P).id, 'a')
  assert.equal(productoPorCodigo('7500000000001', P), null)
  assert.equal(productoPorCodigo('', P), null)
})
test('importes por pieza, por total y con IVA incluido', () => {
  assert.deepEqual(calcularCompra({ cantidad: '3', precio: '100' }), { costo: 100, subtotal: 300, iva: 0, total: 300 })
  assert.deepEqual(calcularCompra({ cantidad: '2', precio: '116', conIva: true }), { costo: 100, subtotal: 200, iva: 32, total: 232 })
  assert.deepEqual(calcularCompra({ cantidad: '3', precio: '100', es: 'total' }), { costo: 33.3333, subtotal: 100, iva: 0, total: 100 })
  assert.equal(calcularCompra({ cantidad: '', precio: '100' }), null)
  assert.equal(calcularCompra({ cantidad: '1', precio: '' }), null)
})
test('dice qué falta', () => {
  const ok = { sede: 's', producto_id: 'a', cantidad: '1', precio: '5', fecha: '2026-12-22' }
  assert.equal(faltaEnCompra(ok, '2026-12-22'), null)
  assert.match(faltaEnCompra({ ...ok, producto_id: '' }), /producto/)
  assert.match(faltaEnCompra({ ...ok, cantidad: '0' }), /piezas/)
  assert.match(faltaEnCompra({ ...ok, precio: '' }), /precio/)
  assert.match(faltaEnCompra({ ...ok, fecha: '2026-12-23' }, '2026-12-22'), /futura/)
})
test('el mismo monto en otra fecha no se avisa', () => {
  assert.equal(duplicadosRelevantes([{ motivos: ['mismo proveedor y mismo monto'], bloquea: false }]).length, 0)
  assert.equal(duplicadosRelevantes([{ motivos: ['mismo proveedor, misma fecha y mismo monto'], bloquea: false }, { motivos: ['misma serie y folio (12)'], bloquea: false }]).length, 2)
})
test('solo productos dados de alta en el catálogo', () => {
  assert.ok(enCatalogo({ estado: 'activo' })); assert.ok(enCatalogo({ estado: 'sin_existencia' }))
  for (const estado of ['provisional', 'pausado', undefined]) assert.ok(!enCatalogo({ estado }))
})
test('sin sucursal no hay compra; alta exige nombre, línea y precio', () => {
  assert.match(faltaEnCompra({ sede: '', producto_id: 'a', cantidad: '1', precio: '5', fecha: '2026-12-22' }), /sucursal/)
  const a = { nombre: 'X', categoria: 'Cremas', precio: '10' }
  assert.equal(faltaEnAlta(a), null); assert.ok(faltaEnAlta({ ...a, nombre: ' ' })); assert.ok(faltaEnAlta({ ...a, categoria: 'Por clasificar' })); assert.ok(faltaEnAlta({ ...a, precio: '0' }))
  assert.ok(pareceCodigo('7501234567890')); assert.ok(!pareceCodigo('Rodillera'))
})
