import test from 'node:test'
import assert from 'node:assert/strict'
import { mapearColumnas, leerMonto, planearCatalogo, planearPrecios, ean13Valido, generarCodigoInterno, fechaNuevoPrecio } from './importarProductos.js'

const cat = [
  { id: '11111111-1111-4111-8111-111111111111', sku: 'A-1', nombre: 'Uno', codigo_barras: '7502249000011', categoria: 'Ortopedia', iva_tipo: '16', precio: 100 },
  { id: '22222222-2222-4222-8222-222222222222', sku: 'B-2', nombre: 'Dos', codigo_barras: null, categoria: 'General', iva_tipo: '16', precio: 200 },
]
const cols = ['ID producto', 'Nombre', 'Código de barras', 'Precio de venta']

test('columnas por sinónimos', () => {
  const m = mapearColumnas(['SKU', 'Descripción', 'EAN', 'Precio venta'])
  assert.deepEqual(m, { id: 'SKU', nombre: 'Descripción', codigo_barras: 'EAN', precio: 'Precio venta' })
})
test('montos', () => {
  assert.equal(leerMonto('$1,234.50'), 1234.5); assert.equal(leerMonto('1.234,50'), 1234.5); assert.equal(leerMonto('99,5'), 99.5)
  assert.equal(leerMonto(''), null); assert.equal(leerMonto('abc'), null)
})
test('código interno es EAN-13 válido', () => assert.ok(ean13Valido(generarCodigoInterno(12345))))
test('catálogo: crea con código generado único, actualiza y detecta duplicados', () => {
  const filas = [
    { 'ID producto': 'N-1', Nombre: 'Nuevo', 'Código de barras': '', 'Precio de venta': '50' },
    { 'ID producto': 'N-2', Nombre: 'Nuevo 2', 'Código de barras': '', 'Precio de venta': '' },
    { 'ID producto': 'A-1', Nombre: 'Uno renombrado', 'Código de barras': '', 'Precio de venta': '120' },
    { 'ID producto': 'N-3', Nombre: 'Choca', 'Código de barras': '7502249000011', 'Precio de venta': '1' },
    { 'ID producto': 'N-1', Nombre: 'Repetido', 'Código de barras': '', 'Precio de venta': '1' },
    { 'ID producto': 'N-4', Nombre: '', 'Código de barras': '', 'Precio de venta': '1' },
    { 'ID producto': 'B-2', Nombre: '', 'Código de barras': '', 'Precio de venta': '200' },
  ]
  const p = planearCatalogo(filas, cols, cat)
  const [a, b, c, d, e, f, g] = p.filas
  assert.equal(a.accion, 'crear'); assert.ok(a.generado); assert.ok(ean13Valido(a.datos.codigo_barras))
  assert.notEqual(a.datos.codigo_barras, b.datos.codigo_barras)
  assert.equal(c.accion, 'actualizar'); assert.equal(c.datos.cambio.nombre, 'Uno renombrado'); assert.equal(c.precio.nuevo, 120)
  assert.equal(d.accion, 'error'); assert.match(d.error, /ya lo tiene/)
  assert.match(e.error, /repetido/); assert.match(f.error, /sin nombre/)
  assert.equal(g.accion, 'sin_cambios')
  assert.deepEqual(p.resumen, { total: 7, crear: 2, actualizar: 1, sin_cambios: 1, errores: 3, avisos: 2 })
})
test('catálogo sin columna ID', () => assert.deepEqual(planearCatalogo([], ['Nombre'], cat).faltan, ['id']))
test('precios: llave por ID, no crea, avisa variaciones grandes', () => {
  const p = planearPrecios([
    { 'ID producto': 'a-1', 'Precio de venta': '$110' },
    { 'ID producto': 'B-2', 'Precio de venta': '200' },
    { 'ID producto': 'X-9', 'Precio de venta': '5' },
    { 'ID producto': '22222222-2222-4222-8222-222222222222', 'Precio de venta': '900' },
    { 'ID producto': 'A-1', 'Precio de venta': '1' },
  ], ['ID producto', 'Precio de venta'], cat)
  assert.deepEqual(p.filas.map(f => f.accion), ['actualizar', 'sin_cambios', 'error', 'actualizar', 'error'])
  assert.equal(p.filas[0].productoId, cat[0].id); assert.ok(p.filas[3].avisos.length)
})
test('fecha de precio nuevo', () => {
  assert.equal(fechaNuevoPrecio({ vigente_desde: '2026-01-01' }, '2026-12-04'), '2026-12-04')
  assert.equal(fechaNuevoPrecio({ vigente_desde: '2026-12-04' }, '2026-12-04'), '2026-12-05')
})
