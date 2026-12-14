// Reglas puras de devoluciones en ticket y monedero.   node --test src/lib/comercial/monedero.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { montoDevolucion, seleccionDevolucion, repartoDevolucion, requiereClave, validarDevolucion, payloadLineas, montoMaximoMonedero, etiquetaDestino } from './monederoReglas.js'
import { validarPagos, agregarPago, fijarMonto } from './pagosCaja.js'
import { resumenTurno } from './corte.js'

const linea = (o = {}) => ({ linea_id: 'l1', descripcion: 'Plantilla', cantidad: 3, importe: 300, devuelta: 0, devuelto_monto: 0, es_producto: true, ...o })

test('montoDevolucion: prorrateo y la última pieza absorbe el centavo', () => {
  assert.equal(montoDevolucion(linea({ importe: 100, cantidad: 3 }), 1), 33.33)
  assert.equal(montoDevolucion(linea({ importe: 100, cantidad: 3, devuelta: 2, devuelto_monto: 66.66 }), 1), 33.34)
  assert.equal(montoDevolucion(linea(), 0), 0)
  assert.equal(montoDevolucion(linea(), 3), 300)
})

test('seleccionDevolucion: solo lo marcado; reingresar solo aplica a productos', () => {
  const ls = [linea(), linea({ linea_id: 'l2', descripcion: 'Quiropodia', cantidad: 1, importe: 400, es_producto: false })]
  const r = seleccionDevolucion(ls, { l1: { cantidad: 2, reingresa: true }, l2: { cantidad: 1, reingresa: true } })
  assert.equal(r.total, 600)
  assert.deepEqual(r.items.map(i => i.reingresa), [true, false])
  assert.deepEqual(payloadLineas(r.items), [{ linea_id: 'l1', cantidad: 2, reingresa: true }, { linea_id: 'l2', cantidad: 1, reingresa: false }])
  assert.equal(seleccionDevolucion(ls, {}).items.length, 0)
})

test('repartoDevolucion: monedero elegido = todo al monedero', () => {
  assert.deepEqual(repartoDevolucion({ total: 100, ventaTotal: 300, destino: 'monedero' }), { monedero: 100, reembolso: 0, destinoFinal: 'monedero' })
  assert.deepEqual(repartoDevolucion({ total: 100, ventaTotal: 300, destino: 'efectivo' }), { monedero: 0, reembolso: 100, destinoFinal: 'efectivo' })
})
test('repartoDevolucion: lo pagado con monedero regresa al monedero en proporción', () => {
  // ticket de 300 pagado 200 con monedero: devolver todo → 200 al monedero, 100 al destino
  assert.deepEqual(repartoDevolucion({ total: 300, ventaTotal: 300, pagadoMonedero: 200, destino: 'efectivo' }), { monedero: 200, reembolso: 100, destinoFinal: 'efectivo' })
  // devolver la mitad → 100 al monedero y 50 al destino
  assert.deepEqual(repartoDevolucion({ total: 150, ventaTotal: 300, pagadoMonedero: 200, destino: 'tarjeta' }), { monedero: 100, reembolso: 50, destinoFinal: 'tarjeta' })
  // todo pagado con monedero: todo regresa al monedero aunque se pida efectivo
  assert.deepEqual(repartoDevolucion({ total: 120, ventaTotal: 120, pagadoMonedero: 120, destino: 'efectivo' }), { monedero: 120, reembolso: 0, destinoFinal: 'monedero' })
  // no se regresa más de lo que aún no se ha regresado
  assert.equal(repartoDevolucion({ total: 300, ventaTotal: 300, pagadoMonedero: 200, devueltoMonedero: 150, destino: 'efectivo' }).monedero, 50)
})

test('requiereClave: administrador solo; supervisor hasta su tope; los demás siempre', () => {
  assert.equal(requiereClave({ rol: 'administrador', total: 9999 }), false)
  assert.equal(requiereClave({ rol: 'supervisor', total: 200, topeSupervisor: 250 }), false)
  assert.equal(requiereClave({ rol: 'supervisor', total: 300, topeSupervisor: 250 }), true)
  assert.equal(requiereClave({ rol: 'supervisor', total: 1, topeSupervisor: 0 }), true)
  assert.equal(requiereClave({ rol: 'operario', total: 1, topeSupervisor: 999 }), true)
  assert.equal(requiereClave({ rol: 'encargado', total: 1 }), true)
})

test('validarDevolucion: motivo, destino, cliente y clave', () => {
  const base = { items: [{ linea_id: 'l1' }], destino: 'monedero', motivo: 'Defectuoso' }
  assert.equal(validarDevolucion(base), null)
  assert.match(validarDevolucion({ ...base, items: [] }), /Elige qué/)
  assert.match(validarDevolucion({ ...base, motivo: '  ' }), /motivo/)
  assert.match(validarDevolucion({ ...base, destino: '' }), /destino/)
  assert.match(validarDevolucion({ ...base, sinCliente: true }), /sin cliente/)
  assert.equal(validarDevolucion({ ...base, destino: 'efectivo', sinCliente: true }), null)
  assert.match(validarDevolucion({ ...base, necesitaClave: true }), /clave/)
  assert.equal(validarDevolucion({ ...base, necesitaClave: true, autorizador: 'u1', pin: '1234' }), null)
})

test('pago con monedero en Caja: no pasa del saldo y se combina con otros métodos', () => {
  assert.equal(montoMaximoMonedero(80, 300), 80)
  assert.equal(montoMaximoMonedero(500, 300), 300)
  assert.equal(montoMaximoMonedero(-5, 300), 0)
  let ps = agregarPago([], 'monedero', 300, 'a')
  ps = fijarMonto(ps, 'a', 80, 300)
  ps = agregarPago(ps, 'efectivo', 300, 'b')
  assert.equal(ps.reduce((a, p) => a + Number(p.monto), 0), 300)
  assert.equal(validarPagos(ps, 300, { saldoMonedero: 80 }), null)
  assert.match(validarPagos(ps, 300, { saldoMonedero: 50 }), /monedero/i)
  assert.match(validarPagos(agregarPago([], 'monedero', 300, 'a'), 300, {}), /monedero/i, 'sin saldo conocido no se permite')
})

test('corte: el monedero es una forma de pago aparte y no es efectivo', () => {
  const r = resumenTurno({ turno: { fondo_inicial: 100 }, pagos: [{ metodo: 'efectivo', monto: 200 }, { metodo: 'monedero', monto: 150 }], movimientos: [{ tipo: 'devolucion', monto: 50 }] })
  assert.equal(r.ventas_monedero, 150)
  assert.equal(r.efectivo_esperado, 250)
})

test('etiquetaDestino', () => { assert.equal(etiquetaDestino('tarjeta'), 'Tarjeta'); assert.equal(etiquetaDestino('x'), 'x') })
