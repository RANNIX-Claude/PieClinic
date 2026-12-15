import test from 'node:test'
import assert from 'node:assert/strict'
import {
  notaVacia, totalNota, cuadraPago, erroresNota, notaParaGuardar, notaDesdeDetalle, renglonDesdeBusqueda, agruparAlertas,
  estadoDia, diasDelMes, rangoMes, mesVecino, diaSemana, matrizMes, filasExportar,
} from './notasVenta.js'

const nota = (o = {}) => ({ ...notaVacia(), folio: 'A-1', renglones: [{ tipo: 'producto', producto_id: 'p1', cantidad: 2, precio_unitario: 350 }, { tipo: 'otro', texto: 'Envío', cantidad: 1, precio_unitario: 49.5 }], ...o })

test('total y cuadre de pagos', () => {
  assert.equal(totalNota(nota()), 749.5)
  assert.equal(cuadraPago(nota()), true, 'sin forma de pago = efectivo')
  assert.equal(cuadraPago(nota({ pago_efectivo: 500, pago_tarjeta: 249.5 })), true)
  assert.equal(cuadraPago(nota({ pago_efectivo: 500 })), false)
})

test('errores de captura', () => {
  assert.deepEqual(erroresNota(nota()), [])
  assert.ok(erroresNota(nota({ folio: ' ' })).includes('Escribe el folio de la nota'))
  assert.ok(erroresNota(nota({ renglones: [{ tipo: 'producto', texto: '', cantidad: 1, precio_unitario: '' }] })).includes('Agrega al menos un renglón'))
  assert.match(erroresNota(nota({ renglones: [{ tipo: 'producto', producto_id: 'x', cantidad: 0, precio_unitario: 10 }] }))[0], /cantidad/)
  assert.match(erroresNota(nota({ pago_tarjeta: 10 })).at(-1), /formas de pago suman 10.00/)
})

test('nota para guardar: quita renglones vacíos y limpia ids según el tipo', () => {
  const x = notaParaGuardar(nota({ renglones: [...nota().renglones, { tipo: 'producto', texto: '', cantidad: 1, precio_unitario: '' }, { tipo: 'servicio', servicio_id: 's1', producto_id: 'p9', cantidad: 1, precio_unitario: 300 }] }))
  assert.equal(x.renglones.length, 3)
  assert.deepEqual(x.renglones[2], { tipo: 'servicio', texto: null, producto_id: null, servicio_id: 's1', cantidad: 1, precio_unitario: 300 })
  assert.equal(x.pago_efectivo, 0)
})

test('ida y vuelta desde el detalle y renglón desde la búsqueda', () => {
  const d = notaDesdeDetalle({ id: 'n1', folio: 'B-2', pago_efectivo: 100, renglones: [{ tipo: 'producto', producto_id: 'p', nombre: 'Funda', cantidad: 1, precio_unitario: 100 }] })
  assert.equal(d.renglones[0].nombre, 'Funda'); assert.equal(totalNota(d), 100)
  const g = renglonDesdeBusqueda({ tipo: 'producto', texto: 'funda gel', cantidad: 1, precio_unitario: '' }, { tipo: 'producto', id: 'p1', nombre: 'Funda de gel', precio: 350, existencia: 4 })
  assert.deepEqual([g.producto_id, g.precio_unitario, g.existencia, g.texto], ['p1', 350, 4, 'funda gel'])
  const s = renglonDesdeBusqueda({ ...g, precio_unitario: 300 }, { tipo: 'servicio', id: 's1', nombre: 'Quiropodia', precio: 450 })
  assert.deepEqual([s.tipo, s.servicio_id, s.producto_id, s.precio_unitario], ['servicio', 's1', null, 300], 'respeta el precio escrito')
})

test('alertas agrupadas por nivel', () => {
  const g = agruparAlertas([{ nivel: 'bloquea', texto: 'a' }, { nivel: 'aviso', texto: 'b' }, { nivel: 'raro', texto: 'c' }])
  assert.deepEqual(g, { bloquea: ['a'], aviso: ['b'], info: ['c'] })
})

test('estado del día', () => {
  assert.equal(estadoDia(null), 'sin_reporte')
  assert.equal(estadoDia({ notas: 0, cargos: 0 }), 'vacio')
  assert.equal(estadoDia({ notas: 3, notas_pendientes: 1 }), 'pendiente')
  assert.equal(estadoDia({ notas: 3, notas_pendientes: 0, cargos_pendientes: 0 }), 'aplicado')
  assert.equal(estadoDia({ notas: 3, revisado: true }), 'revisado')
})

test('calendario del mes', () => {
  assert.equal(diasDelMes('2026-12').length, 31); assert.equal(diasDelMes('2027-02').length, 28); assert.equal(diasDelMes('2028-02').at(-1), '2028-02-29')
  assert.deepEqual(rangoMes('2026-12'), { desde: '2026-12-01', hasta: '2026-12-31' })
  assert.equal(mesVecino('2026-12', 1), '2027-01'); assert.equal(mesVecino('2026-01', -1), '2025-12')
  assert.equal(diaSemana('2026-12-14'), 'Lu')
  const m = matrizMes([{ sede_id: 'a', fecha: '2026-12-01', ventas: 10 }, { sede_id: 'a', fecha: '2026-12-02', ventas: 5 }])
  assert.equal(m.a['2026-12-02'].ventas, 5)
})

test('exportar', () => {
  const [f] = filasExportar([{ fecha: '2026-12-01', sede: 'Centro', notas: 2, ventas: '100.456', efectivo_contado: null, revisado: true }])
  assert.equal(f.Ventas, 100.46); assert.equal(f['Efectivo contado'], ''); assert.equal(f.Revisado, 'Sí')
})
