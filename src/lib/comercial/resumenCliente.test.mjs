import test from 'node:test'
import assert from 'node:assert/strict'
import { resumenCompras } from './resumenCliente.js'

const COB = ['cobrada', 'por_facturar', 'facturada']
test('total gastado descuenta lo devuelto (caso Rosa: $1,000 devuelto al monedero y $1,500 pagados)', () => {
  const ventas = [{ id: 'a', estado: 'cobrada', total: 1000, cobrada_en: '2026-12-15T06:40' }, { id: 'b', estado: 'cobrada', total: 1500, cobrada_en: '2026-12-15T06:47' }]
  const dev = [{ venta_id: 'a', monto_total: 200 }, { venta_id: 'a', monto_total: 800 }]
  const r = resumenCompras(ventas, dev, COB)
  assert.deepEqual([r.tickets, r.bruto, r.devuelto, r.total], [2, 2500, 1000, 1500])
})
test('no cuenta tickets cancelados ni devoluciones de otros tickets', () => {
  const r = resumenCompras([{ id: 'a', estado: 'cancelada', total: 400 }, { id: 'b', estado: 'cobrada', total: 300 }], [{ venta_id: 'a', monto_total: 400 }, { venta_id: 'b', monto_total: 100 }], COB)
  assert.deepEqual([r.tickets, r.total, r.devuelto], [1, 200, 100])
})
