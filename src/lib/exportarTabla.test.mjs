import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aCSV, htmlPdf, nombreArchivo } from './exportarTabla.js'

test('CSV: BOM, comillas, comas, saltos y acentos', () => {
  const csv = aCSV(['Nombre', 'Precio'], [['Plantilla "Pro", niño', 450.5], ['Línea\nnueva', null]])
  assert.ok(csv.startsWith('\uFEFF'))
  assert.equal(csv.slice(1), 'Nombre,Precio\r\n"Plantilla ""Pro"", niño",450.5\r\n"Línea\nnueva",')
})

test('PDF: título, criterios, conteo, escape de HTML y horizontal con muchas columnas', () => {
  const h = htmlPdf({ titulo: 'Catálogo <x>', columnas: ['A', 'B'], filas: [[1234.5, 'a&b']], criterios: 'Tipo: Faja', organizacion: 'Pie Clinic' })
  assert.match(h, /Catálogo &lt;x&gt;/); assert.match(h, /Tipo: Faja/); assert.match(h, /1 registro\b/); assert.match(h, /a&amp;b/)
  assert.match(h, /size: letter;/)
  assert.match(htmlPdf({ titulo: 't', columnas: [1, 2, 3, 4, 5, 6, 7].map(String), filas: [] }), /letter landscape/)
})

test('booleanos como Sí/No', () => {
  assert.equal(aCSV(['x'], [[true], [false]]).slice(1), 'x\r\nSí\r\nNo')
})

test('nombre de archivo sin acentos ni espacios', () => {
  assert.equal(nombreArchivo('Catálogo de productos'), 'catalogo-de-productos')
  assert.equal(nombreArchivo(''), 'datos')
})

test('PDF: precio en pesos y renglón de totales', () => {
  const h = htmlPdf({ titulo: 'X', columnas: ['Producto', 'Total', 'Precio'], filas: [['A', 3, 800], ['B', 4, null]], moneda: [false, false, true], totales: [null, 7, null] })
  assert.match(h, /\$800\.00/); assert.match(h, /<tr class="t"><td>Total<\/td><td class="n">7<\/td><td><\/td><\/tr>/)
  assert.doesNotMatch(htmlPdf({ titulo: 'X', columnas: ['A'], filas: [['a']] }), /class="t"/)
})
