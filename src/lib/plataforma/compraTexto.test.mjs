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

// Texto real que tesseract sacó de las fotos de las facturas simuladas SC-1001…1006 (datos/pruebas_compras/ocr). Se compara contra su XML.
test('fotos reales de las facturas simuladas: renglones, UUID, RFC y subtotal', async () => {
  const fs = await import('node:fs'), raiz = new URL('../../../datos/pruebas_compras/', import.meta.url)
  const esperado = { 1001: 10, 1002: 5, 1003: 6, 1004: 6, 1005: 7, 1006: 7 }   // los que faltan son renglones que el OCR dejó ilegibles
  for (const [folio, minimo] of Object.entries(esperado)) {
    const xml = fs.readFileSync(new URL(`FACTURA_SIMULADA_SC-${folio}.xml`, raiz), 'utf8')
    const real = [...xml.matchAll(/NoIdentificacion="(\d+)" Cantidad="([\d.]+)".*?ValorUnitario="([\d.]+)" Importe="([\d.]+)"/g)].map(m => ({ cb: m[1], c: +m[2], vu: +m[3], imp: +m[4] }))
    const r = leerTextoFactura(fs.readFileSync(new URL(`ocr/__ocr_${folio}.txt`, raiz), 'utf8'))
    const bien = real.filter(x => r.conceptos.some(k => k.clave === x.cb && k.cantidad === x.c && Math.abs(k.valorUnitario - x.vu) < 0.01 && Math.abs(k.importe - x.imp) < 0.01))
    assert.ok(bien.length >= minimo, `SC-${folio}: ${bien.length} de ${real.length}`)
    assert.ok(r.conceptos.every(k => real.some(x => x.cb === k.clave)), `SC-${folio}: no inventa renglones`)
    assert.equal(r.uuid, xml.match(/UUID="([^"]+)"/)[1])
    assert.equal(r.emisor.rfc, 'SCO010101AB1'); assert.equal(r.receptor.rfc, 'PCL010101AB2')
    if (folio !== '1005') assert.equal(r.subtotal, Number(xml.match(/SubTotal="([\d.]+)"/)[1]))
    if (bien.length < real.length) assert.ok(r.advertencias.length > 0, `SC-${folio}: debe avisar que falta o no cuadra algo`)
  }
})
