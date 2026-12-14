import test from 'node:test'
import assert from 'node:assert/strict'
import { sugerirZona, validarZona } from './zonaCuerpo.js'

test('zona del cuerpo por el nombre', () => {
  const z = n => sugerirZona(n)?.zona ?? null
  assert.equal(z('RODILLERA ELASTICA CON SOPORTE ROTULIANO'), 'Rodilla')
  assert.equal(z('Manga de compresión para rodilla'), 'Rodilla')
  assert.equal(z('Manga para brazo'), 'Brazo y codo')
  assert.equal(z('FAJA SACRO-LUMBAR REFORZADA DE 12" CH'), 'Columna y espalda')
  assert.equal(z('Faja inguinal con calzón'), 'Tórax y abdomen')
  assert.equal(z('ORTESIS PARA PIE Y TOBILLO IZQUIERDA'), 'Pie')
  assert.equal(z('Plantilla ortopédica'), 'Pie')
  assert.equal(z('BOTA CORTA WALKER NEUMATICA XG'), 'Pierna y tobillo')
  assert.equal(z('SOPORTE PARA MUÑECA IZQUIERDA EN NEOPRENO'), 'Muñeca y mano')
  assert.equal(z('Collarín cervical blando'), 'Cabeza y cuello')
  assert.equal(z('Andadera plegable'), 'Movilidad y traslado')
  assert.equal(z('Color piel unitalla'), null)
})

test('valida la zona capturada', () => {
  assert.equal(validarZona({ nombre: 'Rodillera', zona_cuerpo: '' }).estado, 'falta')
  assert.equal(validarZona({ nombre: 'Rodillera', zona_cuerpo: 'Rodilla' }).estado, 'ok')
  assert.equal(validarZona({ nombre: 'Rodillera', zona_cuerpo: 'Pie' }).sugerida, 'Rodilla')
})
