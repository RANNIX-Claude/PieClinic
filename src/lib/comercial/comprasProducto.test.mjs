import test from 'node:test'
import assert from 'node:assert/strict'
import { refDocumento, indexarCompras, calidadNotas } from './comprasProducto.js'
import { cumple, CRITERIOS_VACIOS } from './criteriosProductos.js'

const docs = [
  { id: 'aaaa1111-0000', folio: '1005', serie: 'SC', fecha: '2026-11-19', proveedor: 'Super confort', total: 116, subtotal: 100 },
  { id: 'bbbb2222-0000', folio: null, fecha: '2026-12-04', proveedor: 'Medipar', total: 0, renglones_omitidos: 2 },
]
const ren = [
  { producto_id: 'p1', documento_id: 'aaaa1111-0000', cantidad: 2, costo_unitario: 30, importe: 60 },
  { producto_id: 'p2', documento_id: 'aaaa1111-0000', cantidad: 1, costo_unitario: 40, importe: 40 },
  { producto_id: 'p1', documento_id: 'bbbb2222-0000', cantidad: 3, costo_unitario: 35 },
  { producto_id: 'p1', documento_id: 'bbbb2222-0000', cantidad: 1, costo_unitario: 35 },
]

test('referencia de la nota: con folio o con el inicio del ID', () => {
  assert.equal(refDocumento(docs[0]), 'SC-1005')
  assert.equal(refDocumento(docs[1]), 'S/F·BBBB22')
})

test('índice por producto: notas, piezas y último costo', () => {
  const m = indexarCompras(ren, docs)
  const p1 = m.get('p1')
  assert.equal(p1.notas.length, 2); assert.equal(p1.piezas, 6)
  assert.equal(p1.ultimaRef, 'S/F·BBBB22'); assert.equal(p1.ultimoCosto, 35)
  assert.equal(m.get('p2').ultimoCosto, 40); assert.equal(m.has('p3'), false)
})

test('calidad de cada nota: productos, cuadre y avisos', () => {
  const [b, a] = calidadNotas(ren, docs)
  assert.equal(a.ref, 'SC-1005'); assert.equal(a.productos, 2); assert.equal(a.sumaImportes, 100); assert.deepEqual(a.avisos, [])
  assert.equal(b.renglones, 2); assert.equal(b.productos, 1)
  assert.ok(b.avisos.includes('Sin folio')); assert.ok(b.avisos.some(x => x.startsWith('Total en 0'))); assert.ok(b.avisos.some(x => x.includes('repiten')))
})

test('criterios del catálogo: comprados y por nota', () => {
  const m = indexarCompras(ren, docs)
  const ctx = { compras: p => m.get(p.id)?.notas ?? [] }
  const c = { ...CRITERIOS_VACIOS, estatus: '' }
  assert.equal(cumple({ id: 'p2' }, { ...c, compra: 'si' }, ctx), true)
  assert.equal(cumple({ id: 'p3' }, { ...c, compra: 'si' }, ctx), false)
  assert.equal(cumple({ id: 'p3' }, { ...c, compra: 'no' }, ctx), true)
  assert.equal(cumple({ id: 'p1' }, { ...c, nota: 'bbbb2222-0000' }, ctx), true)
  assert.equal(cumple({ id: 'p2' }, { ...c, nota: 'bbbb2222-0000' }, ctx), false)
})
