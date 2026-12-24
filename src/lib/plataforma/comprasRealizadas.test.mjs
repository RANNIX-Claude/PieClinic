import test from 'node:test'
import assert from 'node:assert/strict'
import { unirCompras, filtrarCompras, agruparCompras, tipoDocumento, fechaCreible, SIN_PROVEEDOR } from './comprasRealizadas.js'

const documentos = [
  { id: 'a', fecha: '2026-11-05', serie: 'F', folio: '12', proveedor_id: 'p1', proveedor_nombre: 'Medimetrics', sede_id: 's1', sede_nombre: 'Centenario', renglones: 2, piezas: 5, total: 100.1, archivo_path: 'o/compras/a.jpg' },
  { id: 'b', fecha: '2026-12-04', folio: null, proveedor_id: null, proveedor_nombre: null, sede_id: 's2', renglones: 1, piezas: 1, total: 0, subtotal: 50 },
  { id: 'c', fecha: '0026-12-22', folio: '1', proveedor_id: 'p2', proveedor_nombre: 'Álma', sede_id: 's1', total: 10, archivo_path: 'o/compras/c.pdf' },
]
const ordenes = [
  { id: 'o1', estado: 'recibida', fecha: '2026-11-01', folio: 'OC-1', proveedor_id: 'p1', proveedor_nombre: 'Medimetrics', sede_id: 's1', total: 100 },
  { id: 'o2', estado: 'recibida_parcial', fecha: '2026-11-01', folio: 'OC-2', proveedor_id: 'p1', proveedor_nombre: 'Medimetrics', sede_id: 's1', total: 30 },
  { id: 'o3', estado: 'enviada', fecha: '2026-11-01', folio: 'OC-3', proveedor_id: 'p1', total: 30 },
]
const recepciones = [{ oc_id: 'o1', fecha: '2026-11-05', factura_numero: 'F-12' }, { oc_id: 'o2', fecha: '2026-11-20T10:00:00Z' }]
const lista = unirCompras({ documentos, ordenes, recepciones, hoy: '2026-12-24' })

test('une facturas y órdenes recibidas sin repetir la que ya tiene factura; fecha dudosa al final', () => {
  assert.deepEqual(lista.map(c => c.id), ['d:b', 'o:o2', 'd:a', 'd:c'])
  assert.equal(lista[0].proveedor, SIN_PROVEEDOR); assert.equal(lista[0].total, 50)
  assert.equal(lista[1].fecha, '2026-11-20'); assert.equal(lista[3].fechaDudosa, true)
})
test('filtra por proveedor, documento, fechas y texto (también dentro del detalle, sin acentos)', () => {
  const ids = (f, t) => filtrarCompras(lista, f, t).map(c => c.id)
  assert.deepEqual(ids({ proveedor: 'p1' }), ['o:o2', 'd:a'])
  assert.deepEqual(ids({ documento: 'sin' }), ['d:b', 'o:o2'])
  assert.deepEqual(ids({ desde: '2026-11-10', hasta: '2026-12-31' }), ['d:b', 'o:o2'])
  assert.deepEqual(ids({ texto: 'alma' }), ['d:c'])
  assert.deepEqual(ids({ texto: 'rodillera medi' }, { 'd:a': 'Rodillera larga' }), ['d:a'])
})
test('agrupa por mes y por proveedor con su total', () => {
  assert.deepEqual(agruparCompras(lista).map(g => [g.titulo, g.compras.length, g.total]), [['Diciembre 2026', 1, 50], ['Noviembre 2026', 2, 130.1], ['Fecha por revisar', 1, 10]])
  assert.deepEqual(agruparCompras(lista, 'proveedor').map(g => g.titulo), ['Álma', 'Medimetrics', SIN_PROVEEDOR])
})
test('tipo de documento y fecha creíble', () => {
  assert.equal(tipoDocumento('x/a.JPG'), 'imagen'); assert.equal(tipoDocumento('x/a.xml'), 'otro'); assert.equal(tipoDocumento(null), null)
  assert.equal(fechaCreible('2027-01-01', '2026-12-24'), false); assert.equal(fechaCreible(null), false)
})
