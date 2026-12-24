import test from 'node:test'
import assert from 'node:assert/strict'
import {
  leerCodigoKit, partesFolioKit, contenidoQrValido, ESTADOS_KIT, recorridoKit, usadoSinCobro, puedeKit, textoRechazo, rechazoGrave,
  necesidadLote, kitsPosibles, costoDeLote, paginarEtiquetas, resumenRemision, resumenArqueo, semaforoSucursal, totalesTablero, margenServicio,
} from './kitTrace.js'

const HEX = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'

test('leerCodigoKit: QR de etiqueta, folio legible y basura', () => {
  assert.deepEqual(leerCodigoKit(`KT-${HEX}`), { tipo: 'qr', codigo: `KT-${HEX}` })
  assert.deepEqual(leerCodigoKit(`  kt-${HEX.toUpperCase()}\n`), { tipo: 'qr', codigo: `KT-${HEX}` })
  assert.deepEqual(leerCodigoKit('ext-27-l014-0037'), { tipo: 'folio', codigo: 'EXT-27-L014-0037' })
  assert.equal(leerCodigoKit('7501234567890'), null, 'un código de barras de producto no es un kit')
  assert.equal(leerCodigoKit(`KT-${HEX}00`), null)
  assert.equal(leerCodigoKit(''), null)
  // lo que meten los lectores: guion raro, sin guion, liga, saltos de línea, apóstrofo por teclado distinto
  assert.deepEqual(leerCodigoKit(`KT\u2013${HEX}`), { tipo: 'qr', codigo: `KT-${HEX}` })
  assert.deepEqual(leerCodigoKit(`KT${HEX}\r\n`), { tipo: 'qr', codigo: `KT-${HEX}` })
  assert.deepEqual(leerCodigoKit(`KT'${HEX}`), { tipo: 'qr', codigo: `KT-${HEX}` })
  assert.deepEqual(leerCodigoKit(`https://pieclinic.online/k/KT-${HEX}`), { tipo: 'qr', codigo: `KT-${HEX}` })
  assert.deepEqual(leerCodigoKit("EXT'27'L014'0037"), { tipo: 'folio', codigo: 'EXT-27-L014-0037' })
  assert.equal(leerCodigoKit(`XKT-${HEX}`), null)
  assert.equal(leerCodigoKit(null), null)
  assert.equal(contenidoQrValido(`KT-${HEX}`), true)
  assert.equal(contenidoQrValido(HEX), false)
})

test('partesFolioKit', () => {
  assert.deepEqual(partesFolioKit('EXT-27-L014-0037'), { tipo: 'EXT', anio: 27, lote: 14, pieza: 37, folioLote: 'EXT-27-L014' })
  assert.equal(partesFolioKit('EXT-27-0037'), null)
})

test('estados: cinco, en orden, y el recorrido marca lo cumplido', () => {
  assert.deepEqual(ESTADOS_KIT, ['armado', 'enviado', 'recibido', 'usado', 'cobrado'])
  const r = recorridoKit('usado')
  assert.deepEqual(r.map(x => x.hecho), [true, true, true, true, false])
  assert.equal(r.find(x => x.actual).estado, 'usado')
})

test('usadoSinCobro: pasa el tiempo de gracia y sin renglón de ticket', () => {
  const ahora = new Date('2027-03-10T15:00:00Z')
  const k = { estado: 'usado', usado_en: '2027-03-10T13:30:00Z', venta_linea_id: null }
  assert.equal(usadoSinCobro(k, ahora, 60), true)
  assert.equal(usadoSinCobro({ ...k, usado_en: '2027-03-10T14:30:00Z' }, ahora, 60), false)
  assert.equal(usadoSinCobro({ ...k, venta_linea_id: 'x' }, ahora, 60), false)
  assert.equal(usadoSinCobro({ ...k, estado: 'cobrado' }, ahora, 60), false)
})

test('puedeKit espeja kit_exigir', () => {
  assert.equal(puedeKit('administrador', 'configurar'), true)
  assert.equal(puedeKit('supervisor', 'configurar'), false)
  assert.equal(puedeKit('operario', 'usar'), false, 'el operario de caja no usa kits en el cubículo')
  assert.equal(puedeKit('podologo', 'usar'), true)
  assert.equal(puedeKit('podologo', 'armar'), false)
  assert.equal(puedeKit('encargado', 'armar'), true)
  assert.equal(puedeKit('supervisor', 'arqueo'), true)
  assert.equal(puedeKit('encargado', 'arqueo'), false)
  assert.equal(puedeKit('operario', 'cobrar'), true)
  assert.equal(puedeKit('inventarista', 'ver'), false)
  assert.equal(puedeKit('administrador', 'inexistente'), false)
})

test('textoRechazo y rechazoGrave', () => {
  assert.equal(textoRechazo({ motivo: 'ya_usado', mensaje: 'El kit EXT-27-L001-0001 ya se usó el 10/03.' }), 'El kit EXT-27-L001-0001 ya se usó el 10/03.')
  assert.match(textoRechazo({ motivo: 'ya_cobrado' }), /cobró/)
  assert.match(textoRechazo({}), /quedó registrado/)
  assert.equal(rechazoGrave({ motivo: 'ya_usado' }), true)
  assert.equal(rechazoGrave({ motivo: 'otra_sucursal' }), false)
})

const receta = [{ producto_id: 'g', nombre: 'Gasa', por_kit: 2, costo_unitario: 10 }, { producto_id: 'h', nombre: 'Hoja', por_kit: 1, costo_unitario: 5 }]

test('necesidadLote: totales, faltante y receta vacía', () => {
  const ok = necesidadLote(receta, 10, { g: 50, h: 50 })
  assert.equal(ok.insuficiente, false); assert.deepEqual(ok.insumos.map(i => i.total), [20, 10])
  const mal = necesidadLote(receta, 30, { g: 50, h: 50 })
  assert.equal(mal.insuficiente, true); assert.deepEqual(mal.insumos.map(i => i.falta), [10, 0])
  assert.equal(necesidadLote([], 5).sinReceta, true)
  assert.equal(necesidadLote(receta, '7.9', { g: 99, h: 99 }).cantidad, 7)
  assert.equal(necesidadLote(receta, -3).cantidad, 0)
  assert.equal(necesidadLote(receta, 1, {}).insuficiente, true, 'sin existencia registrada no alcanza')
})

test('kitsPosibles: manda el insumo que más escasea', () => {
  assert.equal(kitsPosibles(receta, { g: 50, h: 50 }), 25)
  assert.equal(kitsPosibles(receta, { g: 50, h: 3 }), 3)
  assert.equal(kitsPosibles(receta, {}), 0)
  assert.equal(kitsPosibles([], { g: 5 }), 0)
})

test('costoDeLote: 2 gasas × $10 + 1 hoja × $5 = $25 por kit', () => {
  assert.deepEqual(costoDeLote(receta, 10), { costoKit: 25, costoTotal: 250 })
})

test('paginarEtiquetas: hojas de 3 × 8', () => {
  const kits = Array.from({ length: 30 }, (_, i) => ({ folio: `F${i}`, qr: `KT-${i}` }))
  const h = paginarEtiquetas(kits, 3, 8)
  assert.deepEqual(h.map(x => x.length), [24, 6])
  assert.deepEqual(paginarEtiquetas([], 3, 8), [])
})

test('resumenRemision', () => {
  assert.deepEqual(resumenRemision([{ estado: 'enviado' }, { estado: 'enviado' }], 'armando'), { total: 2, recibidos: 0, faltan: 2, completa: false, puedeDespachar: true, puedeCerrar: false })
  const r = resumenRemision([{ estado: 'recibido' }, { estado: 'usado' }], 'enviada')
  assert.equal(r.completa, true); assert.equal(r.puedeCerrar, true); assert.equal(r.puedeDespachar, false)
  assert.equal(resumenRemision([], 'armando').puedeDespachar, false)
})

test('resumenArqueo: 9 esperados, 8 encontrados → 1 faltante a precio de servicio', () => {
  const items = Array.from({ length: 9 }, (_, i) => ({ folio: `EXT-27-L001-000${i + 1}`, esperado: true, encontrado: i !== 8 }))
  const r = resumenArqueo(items, 800)
  assert.equal(r.esperados, 9); assert.equal(r.encontrados, 8); assert.equal(r.faltantes, 1)
  assert.equal(r.valorFaltante, 800); assert.deepEqual(r.foliosFaltantes, ['EXT-27-L001-0009']); assert.equal(r.cuadra, false)
  const sobrante = resumenArqueo([...items.slice(0, 8), { folio: 'X', esperado: false, encontrado: true }], 800)
  assert.equal(sobrante.sobrantes, 1); assert.equal(sobrante.cuadra, true)
})

test('semáforo y totales del tablero', () => {
  assert.equal(semaforoSucursal({ pesos_en_riesgo: 0, sin_cobro: 0, sin_localizar: 0, cobros_sin_kit: 0 }), 'verde')
  assert.equal(semaforoSucursal({ pesos_en_riesgo: 800, sin_cobro: 1 }), 'ambar')
  assert.equal(semaforoSucursal({ pesos_en_riesgo: 800, sin_localizar: 1 }), 'rojo')
  assert.equal(semaforoSucursal({ pesos_en_riesgo: 6000 }), 'rojo')
  const t = totalesTablero([{ usados: 10, cobrados: 6, pesos_en_riesgo: 800 }, { usados: 10, cobrados: 6, pesos_en_riesgo: '1600' }])
  assert.equal(t.usados, 20); assert.equal(t.cobrados, 12); assert.equal(t.pesos_en_riesgo, 2400); assert.equal(t.pctCobrado, 60)
  assert.equal(totalesTablero([]).pctCobrado, null)
})

test('margenServicio', () => {
  assert.deepEqual(margenServicio(800, 25), { margen: 775, pct: 96.9 })
  assert.deepEqual(margenServicio(0, 25), { margen: -25, pct: null })
})
