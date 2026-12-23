import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filtrarVista, partidasRegistro, conflictos, resumenTraspasos, metricasTraspasos, VISTAS } from './traspasosRegistro.js'

const T = [
  { id: 't1', folio: 'CEN-TRA-000001', estado: 'recibido_con_diferencias', sede_origen: 'Centenario', sede_destino: 'Norte', solicitado_por: 'u1', solicitado_en: '2026-12-01T10:00:00Z', enviado_en: '2026-12-02T10:00:00Z', recibido_en: '2026-12-03T10:00:00Z' },
  { id: 't2', folio: 'CEN-TRA-000002', estado: 'enviado', sede_origen: 'Centenario', sede_destino: 'Sur', solicito_id: 'u2', created_at: '2026-12-05T10:00:00Z', enviado_en: '2026-12-05T12:00:00Z' },
  { id: 't3', folio: 'NOR-TRA-000001', estado: 'solicitado', sede_origen: 'Norte', sede_destino: 'Sur', solicitado_por: 'u1', solicitado_en: '2026-12-06T10:00:00Z' },
  { id: 't4', folio: 'NOR-TRA-000002', estado: 'autorizado', sede_origen: 'Norte', sede_destino: 'Centenario', solicitado_en: '2026-12-06T11:00:00Z' },
]
const L = [
  { id: 'l1', traspaso_id: 't1', producto_id: 'p1', cantidad_enviada: 5, cantidad_recibida: 3, cantidad_resuelta: 0, pendiente_diferencia: 2, motivo_diferencia: 'Faltante' },
  { id: 'l2', traspaso_id: 't1', producto_id: 'p2', cantidad_enviada: 2, cantidad_recibida: 2, cantidad_resuelta: 0, pendiente_diferencia: 0 },
  { id: 'l3', traspaso_id: 't2', producto_id: 'p1', cantidad_enviada: 4, cantidad_recibida: null, pendiente_diferencia: 0 },
  { id: 'l4', traspaso_id: 't3', producto_id: 'p2', cantidad_enviada: 1, cantidad_recibida: null, pendiente_diferencia: 0 },
]
const P = { p1: { nombre: 'Rodillera T-M', sku: 'ROD-M' }, p2: { nombre: 'Faja lumbar', codigo_barras: '7501' } }
const U = { u1: { nombre: 'Ana', apellidos: 'Ruiz' }, u2: { nombre: 'Luis' } }

test('las vistas filtran por etapa del proceso', () => {
  assert.deepEqual(filtrarVista(T, 'solicitudes').map(t => t.id), ['t3'])
  assert.deepEqual(filtrarVista(T, 'surtir').map(t => t.id), ['t4'])
  assert.deepEqual(filtrarVista(T, 'transito').map(t => t.id), ['t2'])
  assert.deepEqual(filtrarVista(T, 'cerrados').map(t => t.id), ['t1'])
  assert.equal(filtrarVista(T, 'otra').length, 4)
  assert.equal(filtrarVista(T, null).length, 4)
  assert.ok(Object.values(VISTAS).every(v => v.titulo && v.estados.length))
})

test('registro: una fila por producto con folio, fecha, quién pidió, de dónde a dónde y cantidades', () => {
  const r = partidasRegistro(T, L, P, U)
  assert.equal(r.length, 4)
  const f1 = r.find(x => x.id === 'l1')
  assert.equal(f1.folio, 'CEN-TRA-000001'); assert.equal(f1.fecha, '2026-12-02'); assert.equal(f1.solicito, 'Ana Ruiz')
  assert.equal(f1.origen, 'Centenario'); assert.equal(f1.destino, 'Norte'); assert.equal(f1.producto, 'Rodillera T-M'); assert.equal(f1.sku, 'ROD-M')
  assert.equal(f1.enviada, 5); assert.equal(f1.recibida, 3); assert.equal(f1.faltante, 2); assert.equal(f1.pendiente, 2)
  const f3 = r.find(x => x.id === 'l3')
  assert.equal(f3.solicito, 'Luis'); assert.equal(f3.recibida, null); assert.equal(f3.faltante, 0)   // en tránsito: aún no se recibe
  assert.equal(r.find(x => x.id === 'l4').sku, '7501')
  assert.equal(r[0].folio, 'NOR-TRA-000001')   // lo más reciente primero
})

test('registro: ignora partidas sin traspaso visible y tolera productos y personas desconocidos', () => {
  const r = partidasRegistro(T, [...L, { id: 'lx', traspaso_id: 'nope', producto_id: 'p1', cantidad_enviada: 1 }], {}, {})
  assert.equal(r.length, 4)
  assert.equal(r.find(x => x.id === 'l1').producto, '(producto)')
  assert.equal(r.find(x => x.id === 'l4').solicito, '—')
})

test('conflictos: solo partidas con faltante sin aclarar, agrupadas por traspaso con días abiertos', () => {
  const c = conflictos(T, L, P, new Date('2026-12-10T10:00:00Z').getTime())
  assert.equal(c.length, 1)
  assert.equal(c[0].folio, 'CEN-TRA-000001'); assert.equal(c[0].dias, 7); assert.equal(c[0].piezas, 2)
  assert.deepEqual(c[0].partidas.map(p => [p.producto, p.enviada, p.recibida, p.pendiente, p.motivo]), [['Rodillera T-M', 5, 3, 2, 'Faltante']])
  // ya aclarado (pendiente 0) → sale del conflicto
  assert.equal(conflictos(T, L.map(l => ({ ...l, pendiente_diferencia: 0 })), P).length, 0)
})

test('métricas de la franja: cuentan solo lo filtrado y, en una vista, solo sus etapas', () => {
  const filas = [{ estado: 'enviado', unidades: 4, valor_total: '10.5' }, { estado: 'enviado', unidades: '3', valor_total: null }, { estado: 'solicitado', unidades: 1 }, { estado: 'cancelado' }]
  const de = (fs, v) => Object.fromEntries(metricasTraspasos(fs, v).map(m => [m.clave, m]))
  const todo = de(filas, null)
  assert.deepEqual(Object.keys(todo), ['solicitado', 'autorizado', 'borrador', 'enviado', 'recibido_con_diferencias', 'total'])
  assert.equal(todo.enviado.cantidad, 2); assert.equal(todo.enviado.unidades, 7); assert.equal(todo.enviado.valor, 10.5)
  assert.equal(todo.solicitado.cantidad, 1); assert.equal(todo.autorizado.cantidad, 0); assert.equal(todo.total.cantidad, 4)
  assert.equal(de(filas.slice(0, 1), null).total.cantidad, 1)
  assert.deepEqual(Object.keys(de(filas, 'transito')), ['enviado', 'total'])
  assert.deepEqual(Object.keys(de(filas, 'surtir')), ['autorizado', 'borrador', 'total'])
  assert.ok(metricasTraspasos([], null).every(m => m.cantidad === 0))
})

test('resumen por etapa y piezas en conflicto', () => {
  const r = resumenTraspasos(T, L)
  assert.equal(r.solicitado, 1); assert.equal(r.autorizado, 1); assert.equal(r.enviado, 1); assert.equal(r.recibido_con_diferencias, 1)
  assert.equal(r.en_conflicto, 1); assert.equal(r.piezas_en_conflicto, 2)
})
