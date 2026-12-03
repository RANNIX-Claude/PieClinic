import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leerTextoFactura, leerTablaCompra, lineasDePdf, numero } from './compraTexto.js'

const OCR = `FACTURA SIMULADA PARA PRUEBAS · SIN VALIDEZ FISCAL
SUPER CONFORT (SIMULADO)
RFC: SCO010101AB1
Factura: SC-1001 · Fecha: 2026-12-03 · UUID: 5C0F0000-0000-4000-8000-000000001001
Cliente: PIE CLINIC (SIMULADO) · RFC: PCL010101AB2
| Código | Descripción | Cantidad | Precio unitario | Importe |
| 7502249115901 | RODILLERA DEPORTIVA AIR PRO CON SOPORTE ROTULIANO NARANJA NEON M | 20 | 79.74 | 1594.80 |
7707670406172 MEDIAS AL MUSLO UNISEX OPACAS ALTA COMPRESION 20-30 mmHg SAHARA XL 20 196.12 3922.40
Subtotal 5517.20
IVA 16% 882.75
Total 6399.95`

test('lee renglones, encabezado y totales del texto de una factura', () => {
  const r = leerTextoFactura(OCR)
  assert.equal(r.ok, true)
  assert.equal(r.conceptos.length, 2)
  assert.deepEqual(r.conceptos.map(c => c.clave), ['7502249115901', '7707670406172'])
  assert.equal(r.conceptos[1].cantidad, 20)
  assert.equal(r.conceptos[1].costoUnitario, 196.12)
  assert.match(r.conceptos[1].descripcion, /^MEDIAS AL MUSLO .* SAHARA XL$/)
  assert.equal(r.emisor.rfc, 'SCO010101AB1')
  assert.equal(r.uuid, '5C0F0000-0000-4000-8000-000000001001')
  assert.equal(r.fecha, '2026-12-03')
  assert.equal(r.serie, 'SC'); assert.equal(r.folio, '1001')
  assert.equal(r.subtotal, 5517.2); assert.equal(r.iva, 882.75); assert.equal(r.total, 6399.95)
  assert.equal(r.advertencias.length, 0)
})

test('avisa cuando cantidad × precio no da el importe y cuando falta un renglón', () => {
  const r = leerTextoFactura('ALMOHADA ROYAL 20 495.69 9000.00\nSubtotal 9913.80')
  assert.equal(r.conceptos.length, 1)
  assert.equal(r.conceptos[0].clave, '')
  assert.equal(r.advertencias.length, 2)
})

test('sin renglones reconocibles no inventa nada', () => {
  const r = leerTextoFactura('texto borroso sin números')
  assert.equal(r.ok, false); assert.equal(r.conceptos.length, 0)
})

test('números con formato de factura', () => {
  assert.equal(numero('$1,594.80'), 1594.8); assert.equal(numero('1.594,80'), 1594.8); assert.equal(numero('1594,80'), 1594.8); assert.equal(numero(''), null)
})

test('tabla de Excel con encabezados', () => {
  const r = leerTablaCompra([[], ['Código', 'Descripción', 'Cantidad', 'Precio unitario', 'Importe'], ['7502249116557', 'ALMOHADA ELITE', 20, 390.09, 7801.8], ['', '', '', '', '']])
  assert.equal(r.ok, true); assert.equal(r.conceptos.length, 1)
  assert.equal(r.conceptos[0].clave, '7502249116557'); assert.equal(r.conceptos[0].costoUnitario, 390.09)
})

test('tabla sin precio unitario lo calcula del importe', () => {
  const r = leerTablaCompra([['Clave', 'Producto', 'Piezas', 'Importe'], ['X1', 'MEDIA', 4, 100]])
  assert.equal(r.conceptos[0].valorUnitario, 25)
})

test('agrupa el texto de pdf.js en líneas de arriba a abajo', () => {
  const t = lineasDePdf([{ str: '20', transform: [0, 0, 0, 0, 300, 500] }, { str: 'MEDIA', transform: [0, 0, 0, 0, 100, 501] }, { str: 'Total', transform: [0, 0, 0, 0, 10, 100] }])
  assert.equal(t, 'MEDIA 20\nTotal')
})

test('corrige números que el OCR leyó mal y la O del UUID', () => {
  const r = leerTextoFactura('UUID: 5COF0000-0000-4000-8000-000000001001\n7502249116861 ALMOHADA ROYAL 20 495.69 13.80\n7502249115901 RODILLERA 20 7974 1594.80')
  assert.equal(r.uuid, '5C0F0000-0000-4000-8000-000000001001')
  assert.equal(r.conceptos[0].importe, 9913.8); assert.equal(r.conceptos[0].costoUnitario, 495.69)
  assert.equal(r.conceptos[1].valorUnitario, 79.74); assert.equal(r.conceptos[1].costoUnitario, 79.74)
  assert.equal(r.advertencias.length, 2)
})
