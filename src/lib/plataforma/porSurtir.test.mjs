import test from 'node:test'
import assert from 'node:assert/strict'
import { consolidarPorSurtir } from './porSurtir.js'

const tr = [
  { id: 't1', folio: 'T-1', estado: 'solicitado', sede_origen: 'Centenario', sede_origen_id: 'A', sede_destino: 'Sede B' },
  { id: 't2', folio: 'T-2', estado: 'solicitado', sede_origen: 'Centenario', sede_origen_id: 'A', sede_destino: 'Sede C' },
  { id: 't3', folio: 'T-3', estado: 'enviado', sede_origen: 'Centenario', sede_origen_id: 'A', sede_destino: 'Sede B' },
]
const li = [
  { traspaso_id: 't1', producto_id: 'p1', cantidad_enviada: 21, existencia_origen: 20 },
  { traspaso_id: 't2', producto_id: 'p1', cantidad_enviada: 4, existencia_origen: 20 },
  { traspaso_id: 't2', producto_id: 'p2', cantidad_enviada: 3, existencia_origen: 10 },
  { traspaso_id: 't3', producto_id: 'p1', cantidad_enviada: 99, existencia_origen: 20 },
]
test('suma lo solicitado por producto y marca el faltante', () => {
  const [c] = consolidarPorSurtir(tr, li, { p1: { nombre: 'Bastón', sku: 'S1' }, p2: { nombre: 'Plantilla', sku: 'S2' } })
  assert.equal(c.origen, 'Centenario'); assert.equal(c.solicitudes, 2)
  const p1 = c.productos.find(p => p.producto_id === 'p1')
  assert.equal(p1.total, 25); assert.equal(p1.faltante, 5); assert.equal(p1.destinos.length, 2)
  assert.equal(c.productos.find(p => p.producto_id === 'p2').faltante, 0)
  assert.equal(c.productos[0].producto_id, 'p1', 'lo que no alcanza va primero')
})
test('ignora traspasos que ya no están solicitados', () => {
  assert.equal(consolidarPorSurtir([tr[2]], li).length, 0)
})
