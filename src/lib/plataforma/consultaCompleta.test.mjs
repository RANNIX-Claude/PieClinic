import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existenciasPorSede, resumenPorSede, totalNegocio, ultimaCompra, margenPct } from './consultaCompleta.js'

test('existencia por sucursal suma filas repetidas e ignora filas incompletas', () => {
  const m = existenciasPorSede([
    { producto_id: 'p1', sede_id: 'A', existencia: '3' }, { producto_id: 'p1', sede_id: 'A', existencia: 2 },
    { producto_id: 'p1', sede_id: 'B', existencia: 0 }, { producto_id: 'p2', sede_id: 'B', existencia: 7 }, { producto_id: null, sede_id: 'A', existencia: 9 },
  ])
  assert.deepEqual(m, { p1: { A: 5, B: 0 }, p2: { B: 7 } })
})

test('resumen por sucursal: productos con existencia y piezas de lo consultado', () => {
  const porSede = { p1: { A: 5, B: 0 }, p2: { B: 7 }, p3: { A: 1 } }
  const r = resumenPorSede([{ id: 'p1' }, { id: 'p2' }], porSede, [{ id: 'A', nombre: 'Centenario' }, { id: 'B', nombre: 'Chalco' }, { id: 'C', nombre: 'Otra' }])
  assert.deepEqual(r, [
    { id: 'A', nombre: 'Centenario', productos: 1, piezas: 5, valorCompra: 0, valorVenta: 0, sinCosto: 1, sinPrecio: 1 },
    { id: 'B', nombre: 'Chalco', productos: 1, piezas: 7, valorCompra: 0, valorVenta: 0, sinCosto: 1, sinPrecio: 1 },
    { id: 'C', nombre: 'Otra', productos: 0, piezas: 0, valorCompra: 0, valorVenta: 0, sinCosto: 0, sinPrecio: 0 },
  ])
})

test('resumen por sucursal: valor a precio de compra y de venta; sin precio se cuenta aparte; total del negocio', () => {
  const porSede = { p1: { A: 5, B: 2 }, p2: { B: 3 }, p3: { A: 1 } }
  const costo = { p1: 100, p2: '40.5' }, venta = { p1: 250, p2: 99.9, p3: 0 }
  const r = resumenPorSede([{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }], porSede, [{ id: 'A', nombre: 'Centenario' }, { id: 'B', nombre: 'Pabellón' }],
    { costoDe: p => costo[p.id] ?? null, ventaDe: p => venta[p.id] })
  assert.deepEqual(r[0], { id: 'A', nombre: 'Centenario', productos: 2, piezas: 6, valorCompra: 500, valorVenta: 1250, sinCosto: 1, sinPrecio: 1 })
  assert.deepEqual(r[1], { id: 'B', nombre: 'Pabellón', productos: 2, piezas: 5, valorCompra: 321.5, valorVenta: 799.7, sinCosto: 0, sinPrecio: 0 })
  assert.deepEqual(totalNegocio(r, 3), { productos: 3, piezas: 11, valorCompra: 821.5, valorVenta: 2049.7, sinCosto: 1, sinPrecio: 1 })
})

test('precio de compra: gana la compra más reciente; proveedor sin nombre se ignora', () => {
  const u = ultimaCompra([
    { producto_id: 'p1', proveedor_id: 'v1', ultimo_costo: '100', ultima_compra: '2026-10-01' },
    { producto_id: 'p1', proveedor_id: 'v2', ultimo_costo: 90, ultima_compra: '2026-11-15T10:00:00Z' },
    { producto_id: 'p1', proveedor_id: 'oculto', ultimo_costo: 1, ultima_compra: '2026-12-01' },
    { producto_id: 'p2', proveedor_id: 'v1', ultimo_costo: null, ultima_compra: null, updated_at: '2026-01-01' },
  ], { v1: 'Medipar', v2: 'Super Confort' })
  assert.deepEqual(u.p1, { proveedor: 'Super Confort', proveedor_id: 'v2', costo: 90, fecha: '2026-11-15' })
  assert.deepEqual(u.p2, { proveedor: 'Medipar', proveedor_id: 'v1', costo: null, fecha: null })
})

test('margen sobre precio de venta', () => {
  assert.equal(margenPct(200, 120), 40)
  assert.equal(margenPct(0, 10), null)
  assert.equal(margenPct(100, null), null)
  assert.equal(margenPct('', 5), null)
  assert.equal(margenPct(100, 130), -30)
})
