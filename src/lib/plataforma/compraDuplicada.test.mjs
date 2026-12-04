import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buscarDuplicados, filtroCandidatos } from './compraDuplicada.js'

const reg = [
  { id: 'a', uuid_fiscal: '5C0F0000-0000-4000-8000-000000001001', proveedor_id: 'sc', rfc_emisor: 'SCO010101AB1', serie: 'SC', folio: '1001', fecha: '2026-12-03', total: 53300.15, subtotal: 45948.4 },
  { id: 'b', uuid_fiscal: null, proveedor_id: 'sc', rfc_emisor: null, serie: 'SC', folio: '0777', fecha: '2026-11-01', total: 1000, subtotal: 862.07 },
  { id: 'c', uuid_fiscal: null, proveedor_id: 'otro', rfc_emisor: 'OTR010101AA1', serie: 'SC', folio: '1001', fecha: '2026-12-03', total: 53300.15, subtotal: 45948.4 },
]

test('el mismo UUID bloquea', () => {
  const d = buscarDuplicados({ uuid: '5c0f0000-0000-4000-8000-000000001001', serie: 'SC', folio: '1001', fecha: '2026-12-03', total: 53300.15, emisor: { rfc: 'SCO010101AB1' } }, reg, 'sc')
  assert.equal(d.length, 1); assert.equal(d[0].registro.id, 'a'); assert.equal(d[0].bloquea, true)
  assert.ok(d[0].motivos.some(m => m.includes('serie y folio')) && d[0].motivos.some(m => m.includes('misma fecha')))
})

test('sin UUID (foto, PDF, Excel): misma serie y folio del mismo proveedor, aunque tenga ceros o guion', () => {
  const d = buscarDuplicados({ serie: 'sc', folio: '777', fecha: '2026-12-01', total: 5, emisor: { rfc: '' } }, reg, 'sc')
  assert.equal(d.length, 1); assert.equal(d[0].registro.id, 'b'); assert.equal(d[0].bloquea, false)
})

test('mismo monto y fecha del mismo proveedor; otro proveedor con el mismo folio NO cuenta', () => {
  const d = buscarDuplicados({ fecha: '2026-11-01', total: 1000, emisor: {} }, reg, 'sc')
  assert.deepEqual(d.map(x => x.registro.id), ['b']); assert.ok(d[0].motivos[0].includes('misma fecha'))
  const otra = buscarDuplicados({ fecha: '2026-11-20', total: 1000, emisor: {} }, reg, 'sc')
  assert.equal(otra[0].motivos[0], 'mismo proveedor y mismo monto')
  assert.deepEqual(buscarDuplicados({ serie: 'SC', folio: '1001', total: 1, emisor: { rfc: 'XYZ010101AA1' } }, reg, 'nuevo'), [])
})

test('factura nueva: sin coincidencias', () => {
  assert.deepEqual(buscarDuplicados({ uuid: 'X', serie: 'SC', folio: '2000', fecha: '2026-12-03', total: 99, emisor: { rfc: 'SCO010101AB1' } }, reg, 'sc'), [])
})

test('filtro de candidatos para la consulta', () => {
  assert.equal(filtroCandidatos({ uuid: 'AB-1', folio: '0012', total: 10, subtotal: 8.62 }), 'uuid_fiscal.eq."AB-1",folio.ilike."%12",total.eq.10.00,subtotal.eq.8.62')
  assert.equal(filtroCandidatos({}), '')
})
