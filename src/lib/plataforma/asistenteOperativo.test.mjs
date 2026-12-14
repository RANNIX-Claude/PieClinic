// node --test src/lib/plataforma/asistenteOperativo.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { interpretarLocal, palabrasANumero, numerosEnTexto, detectarSucursal, faltante, completarConRespuesta, describirPropuesta, aNumero } from './asistenteOperativo.js'

const SEDES = [
  { id: 's1', nombre: 'Pie Clinic Patio', codigo_corto: '01' },
  { id: 's2', nombre: 'Pie Clinic Sendero', codigo_corto: '02' },
  { id: 's3', nombre: 'Pie Clinic Galerías', codigo_corto: '03' },
  { id: 's4', nombre: 'Pie Clinic Centenario', codigo_corto: '04' },
  { id: 's5', nombre: 'Pie Clinic Chalco', codigo_corto: '05' },
]
const i = f => interpretarLocal(f, SEDES)

test('números escritos con palabras', () => {
  assert.equal(palabrasANumero('trescientos cincuenta'), 350)
  assert.equal(palabrasANumero('mil doscientos'), 1200)
  assert.equal(palabrasANumero('veinticinco'), 25)
  assert.equal(palabrasANumero('faja'), null)
  assert.equal(numerosEnTexto('pon cinco piezas de una faja'), 'pon 5 piezas de una faja')
  assert.equal(aNumero('$1,250.50'), 1250.5)
})

test('sucursal: por nombre corto, completo y ambigua', () => {
  assert.equal(detectarSucursal('pon 3 en Chalco', SEDES).sedes[0].id, 's5')
  assert.equal(detectarSucursal('en galerias', SEDES).sedes[0].id, 's3')
  // nombre exacto gana: «Sendero» elige la sede llamada así y no «Pie Clinic Sendero»
  const exacta = detectarSucursal('en sendero', [...SEDES, { id: 's9', nombre: 'Sendero' }])
  assert.deepEqual(exacta.sedes.map(s => s.id), ['s9'])
  // dos sedes con el mismo nombre corto y ninguna exacta: se pregunta
  const amb = detectarSucursal('en sendero', [...SEDES, { id: 's10', nombre: 'Pie Clinic Sendero' }])
  assert.ok(amb.sedes.length >= 2)
  assert.equal(detectarSucursal('en pie clinic sendero', [...SEDES, { id: 's9', nombre: 'Sendero' }]).sedes.length, 1)
  assert.equal(detectarSucursal('existencia en todas las sucursales', SEDES).todas, true)
})

test('cambiar precio', () => {
  let r = i('Cambia el precio de la faja dorsolumbar a $450')
  assert.equal(r.intencion, 'cambiar_precio'); assert.equal(r.params.producto, 'faja dorsolumbar'); assert.equal(r.params.precio, 450); assert.equal(r.params.sede_id, undefined)
  r = i('ponle precio de 1,250.50 a FA1 en Sendero')
  assert.equal(r.intencion, 'cambiar_precio'); assert.equal(r.params.precio, 1250.5); assert.equal(r.params.sede_id, 's2')
  r = i('el precio de FA1 en Centenario es 480')
  assert.equal(r.intencion, 'cambiar_precio'); assert.equal(r.params.producto, 'FA1'.toLowerCase()); assert.equal(r.params.precio, 480); assert.equal(r.params.sede_id, 's4')
  r = i('sube 10% el precio de las medias de compresión')
  assert.equal(r.intencion, 'cambiar_precio'); assert.equal(r.params.porcentaje, 10); assert.equal(r.params.producto, 'medias de compresión')
  r = i('cambia el precio del soporte de clavicula con velcro a trescientos cincuenta pesos')
  assert.equal(r.params.precio, 350); assert.equal(r.params.producto, 'soporte de clavicula con velcro')
})

test('existencia: fijar, sumar, restar', () => {
  let r = i('pon 12 piezas de faja dorsolumbar en Centenario')
  assert.deepEqual([r.intencion, r.params.producto, r.params.cantidad, r.params.modo, r.params.sede_id], ['fijar_existencia', 'faja dorsolumbar', 12, 'fijar', 's4'])
  r = i('agrega 5 rodilleras en Chalco')
  assert.deepEqual([r.intencion, r.params.producto, r.params.cantidad, r.params.modo, r.params.sede_id], ['fijar_existencia', 'rodilleras', 5, 'sumar', 's5'])
  r = i('resta dos de FA1 en Galerías')
  assert.deepEqual([r.params.producto, r.params.cantidad, r.params.modo, r.params.sede_id], ['fa1', 2, 'restar', 's3'])
  r = i('la existencia de la faja dorsolumbar en Patio es 7')
  assert.deepEqual([r.intencion, r.params.producto, r.params.cantidad, r.params.modo, r.params.sede_id], ['fijar_existencia', 'faja dorsolumbar', 7, 'fijar', 's1'])
  r = i('modifica la existencia de FA1 en Sendero a 3')
  assert.deepEqual([r.intencion, r.params.producto, r.params.cantidad, r.params.sede_id], ['fijar_existencia', 'fa1', 3, 's2'])
  r = i('deja el soporte de clavícula en 4 piezas en Chalco')
  assert.deepEqual([r.intencion, r.params.producto, r.params.cantidad, r.params.sede_id], ['fijar_existencia', 'soporte de clavícula', 4, 's5'])
  r = i('llegaron 10 pzas de regaton 22 mm a Patio')
  assert.deepEqual([r.params.producto, r.params.cantidad, r.params.modo, r.params.sede_id], ['regaton 22 mm', 10, 'sumar', 's1'])
})

test('alta de producto con características', () => {
  const r = i('Da de alta el producto Plantilla Gel Confort, línea Ortopedia, marca Medipar, talla 26, precio 320, costo 150, 5 piezas en Sendero mínimo 2')
  assert.equal(r.intencion, 'alta_producto')
  assert.equal(r.params.nombre, 'Plantilla Gel Confort')
  assert.equal(r.params.categoria, 'Ortopedia'); assert.equal(r.params.marca, 'Medipar'); assert.equal(r.params.talla, '26')
  assert.equal(r.params.precio, 320); assert.equal(r.params.costo, 150); assert.equal(r.params.existencia, 5); assert.equal(r.params.minimo, 2)
  assert.equal(r.params.sede_id, 's2')
  const h = i('habilita FA1 en Chalco con 3 piezas')
  assert.deepEqual([h.intencion, h.params.nombre, h.params.existencia, h.params.sede_id], ['alta_producto', 'FA1', 3, 's5'])
  const c = i('registra el producto Tobillera elástica código 7501234567890 a $199 en Patio')
  assert.deepEqual([c.params.nombre, c.params.codigo, c.params.precio, c.params.sede_id], ['Tobillera elástica', '7501234567890', 199, 's1'])
})

test('mínimo/máximo y edición de ficha', () => {
  let r = i('pon mínimo 3 y máximo 10 a la faja dorsolumbar en Centenario')
  assert.deepEqual([r.intencion, r.params.producto, r.params.minimo, r.params.maximo, r.params.sede_id], ['fijar_minmax', 'faja dorsolumbar', 3, 10, 's4'])
  r = i('cambia la marca de FA1 a Tynor')
  assert.deepEqual([r.intencion, r.params.producto, r.params.cambios], ['editar_producto', 'fa1', { marca: 'Tynor' }])
  r = i('cambia la línea de la faja dorsolumbar a Columna-Cadera')
  assert.deepEqual(r.params.cambios, { categoria: 'Columna-Cadera' })
  r = i('pausa el producto FA1')
  assert.deepEqual([r.intencion, r.params.producto, r.params.cambios], ['editar_producto', 'fa1', { estado: 'pausado' }])
})

test('consultas en lenguaje natural', () => {
  let r = i('¿cuántas fajas dorsolumbar hay en Chalco?')
  assert.deepEqual([r.intencion, r.params.producto, r.params.sede_id], ['consultar_existencia', 'fajas dorsolumbar', 's5'])
  r = i('existencia de FA1 en todas las sucursales')
  assert.deepEqual([r.intencion, r.params.producto, r.params.todas], ['consultar_existencia', 'fa1', true])
  r = i('¿cuánto cuesta la faja dorsolumbar?')
  assert.deepEqual([r.intencion, r.params.producto], ['consultar_precio', 'faja dorsolumbar'])
  r = i('¿cuántos productos hay en Centenario?')
  assert.deepEqual([r.intencion, r.params.que, r.params.sede_id], ['contar', 'productos', 's4'])
  r = i('cuántos registros tiene la sucursal Chalco')
  assert.deepEqual([r.intencion, r.params.que, r.params.sede_id], ['contar', 'productos', 's5'])
  assert.equal(i('productos sin existencia en Chalco').params.filtro, 'sin_existencia')
  assert.equal(i('¿qué está bajo el mínimo?').params.filtro, 'bajo_minimo')
  assert.equal(i('movimientos de FA1').intencion, 'ver_movimientos')
  assert.deepEqual([i('¿quién cambió el precio de FA1?').intencion, i('¿quién cambió el precio de FA1?').params.producto], ['quien_modifico', 'fa1'])
  assert.equal(i('¿quién es el responsable de Sendero?').intencion, 'responsable_sucursal')
  assert.equal(i('valor del inventario').intencion, 'valor_inventario')
  assert.equal(i('busca rodillera').intencion, 'ficha_producto')
  assert.equal(i('dime quién es FA1').intencion, 'ficha_producto')
  assert.equal(i('ayuda').intencion, 'ayuda')
  assert.equal(i('hola, ¿cómo estás?').intencion, 'desconocida')
})

test('faltantes y completar con la respuesta', () => {
  const r = i('pon 12 piezas de faja dorsolumbar')
  assert.equal(faltante(r), 'sucursal')
  const c = completarConRespuesta(r, 'sucursal', 'Chalco', SEDES)
  assert.equal(c.intento.params.sede_id, 's5'); assert.equal(faltante(c.intento), null)
  const p = i('cambia el precio de FA1')
  assert.equal(faltante(p), 'precio')
  assert.equal(completarConRespuesta(p, 'precio', 'cuatrocientos', SEDES).intento.params.precio, 400)
})

test('descripción de la propuesta', () => {
  const d = describirPropuesta({ intencion: 'fijar_existencia', params: { cantidad: 3, modo: 'sumar' } }, { producto: { nombre: 'FAJA', sku: 'FA1' }, sede: { nombre: 'Chalco' }, existenciaAntes: 4 })
  assert.equal(d.despues, 7)
  assert.match(d.lineas.join('\n'), /4 pzas → 7 pzas \(\+3\)/)
})
