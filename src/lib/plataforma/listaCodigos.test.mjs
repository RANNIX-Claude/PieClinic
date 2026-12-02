import test from 'node:test'
import assert from 'node:assert/strict'
import { convertirListaCodigos, colorDeDescripcion } from './listaCodigos.js'

const ort = (o = {}) => ({ _hoja: 'ORTOPEDIA', linea: 'A', modelo: 'A01', talla: 'CH', 'descripción': 'SOPORTE ABDOMINAL', 'código': '7502249090000', precio: 344, ...o })

test('ortopedia: SKU modelo-talla, línea por hoja, marca Tynor y precio', () => {
  const { variantes, observaciones } = convertirListaCodigos([ort(), ort({ talla: 'M', 'código': '7502249090017' })])
  assert.equal(variantes.length, 2); assert.equal(observaciones.length, 0)
  assert.deepEqual([variantes[0].sku, variantes[0].modelo, variantes[0].talla, variantes[0].categoria, variantes[0].marca, variantes[0].precio, variantes[0].codigo_barras], ['A01-CH', 'A01', 'CH', 'Ortopedia', 'Tynor', 344, '7502249090000'])
})

test('deportiva: el color sale de la descripción y el modelo con espacio se limpia en el SKU', () => {
  const { variantes } = convertirListaCodigos([{ _hoja: 'DEPORTIVA', linea: 'DEPORTIVA', modelo: '101 N', talla: 'CH', 'descripción': 'RODILLERA DEPORTIVA AIR PRO NARANJA NEON', codigo: '7502249115895', precio: 185 }])
  assert.equal(variantes[0].sku, '101N-CH'); assert.equal(variantes[0].modelo, '101 N'); assert.equal(variantes[0].color, 'Naranja neón'); assert.equal(variantes[0].categoria, 'Deportiva')
})

test('medivaric: el modelo se separa de color y talla y el SKU es el Modelo Tynor', () => {
  const { variantes } = convertirListaCodigos([{ _hoja: 'MEDIVARIC', 'modelo tynor': '1111-BEI-CH', 'modelo medivaric': '1111p0108', talla: 'CH', 'descripción': '1111p0108 PANTIMEDIA DAMA TRANSPARENTE BEIGE CH', 'código': '7707670405540', precio: 250 }])
  const v = variantes[0]
  assert.deepEqual([v.sku, v.modelo, v.color, v.talla, v.marca, v.categoria], ['1111-BEI-CH', '1111', 'Beige', 'CH', 'Medivaric', 'Medias de compresión'])
  assert.equal(v.nombre, 'PANTIMEDIA DAMA TRANSPARENTE BEIGE CH')
})

test('observaciones: sin código, sin precio, código repetido y SKU repetido', () => {
  const { variantes, observaciones } = convertirListaCodigos([ort(), ort({ talla: 'M' }), ort({ talla: 'G', 'código': null, precio: null }), ort({ talla: 'XL', 'código': '7502249090031' }), ort({ talla: 'XL', 'código': '7502249090048' })])
  const motivos = observaciones.map(o => o.motivo).join(' | ')
  assert.match(motivos, /repetido \(ya lo tiene A01-CH\)/); assert.match(motivos, /sin código de barras/); assert.match(motivos, /sin precio/); assert.match(motivos, /SKU repetido/)
  assert.equal(variantes.find(v => v.talla === 'M').codigo_barras, null)
  assert.equal(variantes.filter(v => v.sku.startsWith('A01-XL')).length, 2)
  assert.equal(new Set(variantes.map(v => v.sku)).size, variantes.length)
})

test('líneas sueltas de ortopedia conservan su nombre', () => {
  const { variantes } = convertirListaCodigos([ort({ linea: 'OXIMETROS', modelo: 'OX1', talla: 'UNI', 'descripción': 'OXIMETRO DE PULSO' })])
  assert.equal(variantes[0].categoria, 'Oxímetros')
  assert.equal(colorDeDescripcion('FAJA SIN COLOR'), null)
})
