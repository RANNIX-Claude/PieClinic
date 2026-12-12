import { test } from 'node:test'
import assert from 'node:assert/strict'
import { estadoCuenta, vigenciaDe, faltantesExpediente, resumenEgresos, egresosPorProveedor, egresosPorMes, rangoMes } from './proveedorExpediente.js'

const movs = [
  { movimiento: 'abono', fecha: '2026-10-20', abono: 400, cargo: 0 },
  { movimiento: 'cargo', fecha: '2026-09-01', cargo: 1000, abono: 0 },
  { movimiento: 'cargo', fecha: '2026-10-20', cargo: 500, abono: 0 },
  { movimiento: 'abono', fecha: '2026-11-05', abono: 600, cargo: 0 },
]

test('estado de cuenta: saldo corrido, cargo antes que abono el mismo día', () => {
  const e = estadoCuenta(movs)
  assert.deepEqual(e.filas.map(f => f.saldo), [1000, 1500, 1100, 500])
  assert.equal(e.cargos, 1500); assert.equal(e.abonos, 1000); assert.equal(e.final, 500); assert.equal(e.inicial, 0)
})

test('estado de cuenta con periodo: lo anterior va al saldo inicial', () => {
  const e = estadoCuenta(movs, { desde: '2026-10-01', hasta: '2026-10-31' })
  assert.equal(e.inicial, 1000)
  assert.equal(e.filas.length, 2)
  assert.equal(e.final, 1100)
  assert.equal(e.filas.at(-1).saldo, 1100)
})

test('vigencia de documentos', () => {
  const hoy = '2026-12-12'
  assert.equal(vigenciaDe({}, hoy), 'sin_vigencia')
  assert.equal(vigenciaDe({ vigente_hasta: '2026-12-01' }, hoy), 'vencido')
  assert.equal(vigenciaDe({ vigente_hasta: '2027-01-05' }, hoy), 'por_vencer')
  assert.equal(vigenciaDe({ vigente_hasta: '2027-06-30' }, hoy), 'vigente')
  assert.equal(vigenciaDe({ vigente_desde: '2027-01-01', vigente_hasta: '2027-12-31' }, hoy), 'por_iniciar')
})

test('faltantes del expediente: vencido cuenta como faltante', () => {
  const docs = [{ tipo: 'constancia_fiscal' }, { tipo: 'opinion_cumplimiento', vigente_hasta: '2026-11-01' }, { tipo: 'comprobante_domicilio', vigente_hasta: '2027-02-01' }]
  assert.deepEqual(faltantesExpediente(docs, '2026-12-12'), ['opinion_cumplimiento', 'estado_cuenta_bancario'])
})

const pagos = [
  { proveedor_id: 'a', proveedor_nombre: 'A', cuenta_pagar_id: 'c1', fecha: '2026-10-02', monto: 100, forma_pago: 'transferencia', conciliado: true, comprobantes: 1 },
  { proveedor_id: 'a', proveedor_nombre: 'A', cuenta_pagar_id: 'c1', fecha: '2026-11-02', monto: 50, forma_pago: 'cheque', conciliado: false, pagado_tarde: true, comprobantes: 0 },
  { proveedor_id: 'b', proveedor_nombre: 'B', cuenta_pagar_id: 'c2', fecha: '2026-11-10', monto: 350, forma_pago: 'transferencia', conciliado: false, comprobantes: 0 },
]

test('resumen de egresos', () => {
  const r = resumenEgresos(pagos)
  assert.equal(r.total, 500); assert.equal(r.pagos, 3); assert.equal(r.proveedores, 2)
  assert.deepEqual(r.porForma, { transferencia: 450, cheque: 50 })
  assert.equal(r.sinConciliar, 400); assert.equal(r.tarde, 1); assert.equal(r.sinComprobante, 2)
})

test('egresos por proveedor y por mes', () => {
  const g = egresosPorProveedor(pagos)
  assert.equal(g[0].proveedor_id, 'b'); assert.equal(g[0].participacion, 70)
  assert.equal(g[1].pagos, 2); assert.equal(g[1].facturas, 1); assert.equal(g[1].ultimo, '2026-11-02')
  assert.deepEqual(egresosPorMes(pagos), [{ periodo: '2026-10', total: 100 }, { periodo: '2026-11', total: 400 }])
})

test('rango de mes', () => {
  assert.deepEqual(rangoMes('2026-02'), { desde: '2026-02-01', hasta: '2026-02-28' })
  assert.deepEqual(rangoMes('2026-12'), { desde: '2026-12-01', hasta: '2026-12-31' })
})
