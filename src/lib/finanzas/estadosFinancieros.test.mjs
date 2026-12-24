import test from 'node:test'
import assert from 'node:assert/strict'
import { resultadosAnuales, flujoAnual, posicion } from './estadosFinancieros.js'

test('estado de resultados anual: suma sucursales, separa secciones y saca utilidad', () => {
  const f = (mes, renglon_tipo, renglon_clave, real_importe) => ({ mes, renglon_tipo, renglon_clave, renglon_nombre: renglon_clave, orden: 1, real_importe })
  const r = resultadosAnuales([f(1, 'ingreso', 'ventas', '1000'), f(1, 'ingreso', 'ventas', 500), f(1, 'gasto', 'luz', 200), f(1, 'fijo', 'renta', 300), f(2, 'gasto', 'luz', 50), f(1, 'memo', 'iva', 999)])
  assert.equal(r.secciones[0].filas[0].meses[0], 1500)
  assert.equal(r.utilidad[0], 1000); assert.equal(r.utilidad[1], -50); assert.equal(r.utilidadTotal, 950)
  assert.equal(r.margen[0], 66.7); assert.equal(r.margen[1], null)
})
test('flujo: descuenta reembolsos, ignora anulados y acumula', () => {
  const r = flujoAnual([{ fecha_pago: '2026-01-05', importe_neto: 100, forma_pago: 'Efectivo' }, { fecha_pago: '2026-02-05', importe_neto: -20, forma_pago: 'Efectivo' }],
    [{ fecha: '2026-01-10', total: 40, grupo_nombre: 'Renta', estado: 'guardado' }, { fecha: '2026-01-10', total: 999, grupo_nombre: 'Renta', estado: 'anulado' }])
  assert.deepEqual(r.neto.slice(0, 3), [60, -20, 0]); assert.deepEqual(r.acumulado.slice(0, 2), [60, 40]); assert.equal(r.netoTotal, 40)
})
test('posición de hoy', () => {
  const r = posicion({ cuentas: [{ id: 'a', saldo_inicial: 100, banco: 'B', alias: 'x', terminacion: '1234', moneda: 'MXN', activa: true }, { id: 'u', saldo_inicial: 5, moneda: 'USD', activa: true }],
    movimientos: [{ cuenta_id: 'a', monto: -30 }], kpis: [{ valor_inventario: 500, por_cobrar: 10, por_pagar: 200 }, { valor_inventario: 100 }], monedero: [{ saldo: 5 }], anticipos: [{ estado: 'pagado', monto: 50 }, { estado: 'pendiente', monto: 999 }] })
  assert.equal(r.activos[0].importe, 70); assert.equal(r.totalActivos, 680); assert.equal(r.totalPasivos, 255); assert.equal(r.diferencia, 425); assert.equal(r.otrasMonedas, 1)
})
