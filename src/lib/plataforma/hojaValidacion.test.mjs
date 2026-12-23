import test from 'node:test'
import assert from 'node:assert/strict'
import { gruposHoja, htmlHojaValidacion, svgBarras, svgQr, textoCriteriosHoja, CRITERIOS_HOJA, valoresHoja } from './hojaValidacion.js'

const F = [
  { id: 1, nombre: 'Silla B', sku: 'S2', codigo_barras: '7502249113396', categoria: 'Movilidad', tipo_producto: 'Silla de ruedas', existencia: 2, precio: 3000, con_foto: true },
  { id: 2, nombre: 'bastón', sku: 'B1', categoria: 'MOVILIDAD', tipo_producto: 'Bastón', existencia: 5, precio: 300, con_foto: false, modelo: 'X', color: 'Negro' },
  { id: 3, nombre: 'Árnica <gel>', sku: 'A1', categoria: null, tipo_producto: null, existencia: -1, precio: null, con_foto: false },
]
test('agrupa por tipo en orden alfabético y deja al final lo que no tiene', () => {
  assert.deepEqual(gruposHoja(F).map(g => [g.nombre, g.piezas]), [['Bastón', 5], ['Silla de ruedas', 2], ['Sin tipo asignado', -1]])
})
test('la misma línea con otras mayúsculas es una sola', () => {
  assert.deepEqual(valoresHoja(F, 'linea'), ['Movilidad'])
  assert.deepEqual(gruposHoja(F, { agrupar: 'linea', linea: 'movilidad' }).map(g => g.filas.map(f => f.id)), [[2, 1]])
})
test('filtra por foto y ordena por precio; sin precio va al final en ambos sentidos', () => {
  const ids = c => gruposHoja(F, { agrupar: '', ...c }).flatMap(g => g.filas.map(f => f.id))
  assert.deepEqual(ids({ foto: 'con' }), [1]); assert.deepEqual(ids({ foto: 'sin' }), [3, 2])
  assert.deepEqual(ids({ orden: 'mayor' }), [1, 2, 3]); assert.deepEqual(ids({ orden: 'menor' }), [2, 1, 3])
})
test('la hoja lleva QR y barras por producto, escapa el texto y dice los criterios', () => {
  const h = htmlHojaValidacion({ grupos: gruposHoja(F), sede: 'Centenario', criterios: textoCriteriosHoja(CRITERIOS_HOJA), logo: 'x.png' })
  assert.equal(h.match(/class="qr"/g).length, 3); assert.equal(h.match(/class="cb"/g).length, 3)
  assert.match(h, /Árnica &lt;gel&gt;/); assert.match(h, /Sin precio/); assert.match(h, /Modelo <b>X<\/b> · Color <b>Negro<\/b>/); assert.match(h, /3 productos · 6 piezas/); assert.match(h, /src="x.png"/)
})
test('un código imposible no rompe la hoja', () => { assert.equal(svgBarras({ valor: 'ñandú', formato: 'CODE128' }), ''); assert.equal(svgQr(''), '') })
