import { test } from 'node:test'
import assert from 'node:assert/strict'
import { opcionesCombo, valorDelCatalogo } from './catalogosClinicaPuro.js'

const tallas = [{ nombre: 'CH', descripcion: 'Chica' }, { nombre: 'MD', descripcion: 'Mediana' }, { nombre: 'Única', descripcion: null }]

test('opcionesCombo etiqueta con la descripción', () => {
  assert.deepEqual(opcionesCombo(tallas, 'CH').map(o => o.label), ['CH · Chica', 'MD · Mediana', 'Única'])
})
test('opcionesCombo conserva un valor viejo fuera de catálogo', () => {
  const o = opcionesCombo(tallas, 'talla 5')
  assert.equal(o[0].value, 'talla 5'); assert.match(o[0].label, /fuera de catálogo/); assert.equal(o.length, 4)
})
test('opcionesCombo no duplica por mayúsculas o acentos', () => {
  assert.equal(opcionesCombo(tallas, 'unica').length, 3)
})
test('valorDelCatalogo normaliza', () => {
  assert.equal(valorDelCatalogo(tallas, ' md '), 'MD'); assert.equal(valorDelCatalogo(tallas, 'XL'), null); assert.equal(valorDelCatalogo(tallas, ''), null)
})
