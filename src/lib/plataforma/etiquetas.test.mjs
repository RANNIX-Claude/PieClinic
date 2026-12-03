import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codigoEtiqueta, varianteTexto, armarEtiquetas, paginar, ean13Valido } from './etiquetas.js'

test('usa el código de barras del fabricante y, si no hay, el SKU en Code 128', () => {
  assert.deepEqual(codigoEtiqueta({ sku: '1121-BEI-CH', codigo_barras: '7707670406448' }), { valor: '7707670406448', formato: 'EAN13', origen: 'codigo_barras' })
  assert.deepEqual(codigoEtiqueta({ sku: '1122-BEI-CH', codigo_barras: null }), { valor: '1122-BEI-CH', formato: 'CODE128', origen: 'sku' })
  assert.equal(codigoEtiqueta({ sku: 'X', codigo_barras: '123' }).formato, 'CODE128')   // código corto o no EAN: Code 128
  assert.equal(codigoEtiqueta({}).valor, '')
  assert.equal(ean13Valido('7502249115901'), true); assert.equal(ean13Valido('7502249115900'), false)
})

test('texto de la variante', () => {
  assert.equal(varianteTexto({ modelo: '1122', color: 'Beige', talla: 'CH' }), 'Mod. 1122 · Beige · T. CH')
  assert.equal(varianteTexto({ talla: 'UNI' }), 'T. UNI')
})

test('arma una etiqueta por pieza, respeta los huecos iniciales y omite productos sin código', () => {
  const ps = [{ id: 'a', sku: 'A1' }, { id: 'b', sku: '', codigo_barras: '' }, { id: 'c', codigo_barras: '7502249115901' }]
  const { etiquetas, omitidos } = armarEtiquetas(ps, { a: 2, b: 5, c: 1 }, { saltar: 3 })
  assert.equal(etiquetas.length, 6); assert.equal(etiquetas.slice(0, 3).every(e => e === null), true)
  assert.equal(etiquetas[3].codigo.valor, 'A1'); assert.equal(etiquetas[5].codigo.formato, 'EAN13')
  assert.equal(omitidos, 1)
})

test('pagina según el formato', () => {
  const e = Array.from({ length: 65 }, (_, i) => i)
  assert.deepEqual(paginar(e, 'carta30').map(p => p.length), [30, 30, 5])
  assert.equal(paginar(e, 'rollo50x25').length, 65)
})

test('el código leído encuentra al producto por código de barras, SKU o clave alterna', async () => {
  const { productoCoincideCodigo, normalizarCodigo } = await import('./etiquetas.js')
  const p = { sku: 'FS899-UNI', codigo_barras: '750224909703', clave_alterna: 'ALT-9' }
  assert.equal(normalizarCodigo(' fs899-uni\r\n'), 'FS899-UNI')
  for (const c of ['750224909703', '0750224909703', 'fs899-uni', 'ALT-9']) assert.equal(productoCoincideCodigo(p, c), true, c)
  for (const c of ['75022490970', '', 'FS899']) assert.equal(productoCoincideCodigo(p, c), false, c)
})
