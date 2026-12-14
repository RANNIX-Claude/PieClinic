import test from 'node:test'
import assert from 'node:assert/strict'
import { tallaCanonica, tallasEnTexto, coloresEnTexto, marcasDelCatalogo, marcaEnTexto, validarAtributos, resumen } from './atributosProducto.js'

test('talla: formas escritas a mano → catálogo', () => {
  assert.equal(tallaCanonica('G'), 'GD'); assert.equal(tallaCanonica('XXL'), 'XXG'); assert.equal(tallaCanonica('MED'), 'MD')
  assert.equal(tallaCanonica('UNI'), 'Única'); assert.equal(tallaCanonica('PEDIÁTRICO'), null)
})

test('talla en la descripción, sin confundir gramos ni «pie único»', () => {
  assert.deepEqual(tallasEnTexto('RODILLERA ELÁSTICA CHICA'), ['CH'])
  assert.deepEqual(tallasEnTexto('SMNI-XG SOPORTE PARA MUÑECA - XG'), ['XG'])
  assert.deepEqual(tallasEnTexto('Faja extra grande'), ['XG'])
  assert.deepEqual(tallasEnTexto('Gel 500 g'), [])
  assert.deepEqual(tallasEnTexto('ADULTO PIE GRANDE UNICO'), ['Única'])
  assert.deepEqual(tallasEnTexto('Tobillera CH/MD'), ['CH', 'MD'])
  assert.deepEqual(tallasEnTexto('SOM-MD SOPORTE PARA MUSLO - MD (Clave P/S 42241705)'), ['MD'])
  assert.deepEqual(tallasEnTexto('Suspensorio talla M'), ['MD'])
  assert.deepEqual(tallasEnTexto('Faja lumbar G'), ['GD'])
})

test('color en la descripción', () => {
  assert.deepEqual(coloresEnTexto('RODILLERA DEPORTIVA NEGRA MD'), ['Negro'])
  assert.deepEqual(coloresEnTexto('Media azul marino'), ['Azul marino'])
})

test('marcas: la forma más usada manda y se juntan errores de una letra', () => {
  const m = marcasDelCatalogo([...Array(5)].map(() => ({ marca: 'Medipar' })).concat([{ marca: 'MEDIPAR' }, { marca: 'TECHNO' }, { marca: 'TECHNO' }, { marca: 'TECHONO' }]))
  assert.equal(m.canonica('MEDIPAR'), 'Medipar'); assert.equal(m.canonica('TECHONO'), 'TECHNO')
  assert.equal(marcaEnTexto('Faja lumbar MEDIPAR talla G', m), 'Medipar')
  const r = marcasDelCatalogo([{ marca: 'Rehab' }])
  assert.equal(marcaEnTexto('PELOTA DE REHABILITACION', r), null)
})

test('valida contra lo capturado', () => {
  const m = marcasDelCatalogo([{ marca: 'Super Confort' }, { marca: 'Super Confort' }])
  const v = validarAtributos({ nombre: 'RODILLERA CHICA NEGRA SUPER CONFORT', talla: 'MD', color: '', marca: 'SUPER CONFORT' }, m)
  assert.equal(v.talla.estado, 'distinta'); assert.equal(v.talla.sugerida, 'CH')
  assert.equal(v.color.estado, 'falta'); assert.equal(v.color.sugerida, 'Negro')
  assert.equal(v.marca.estado, 'formato'); assert.equal(v.marca.sugerida, 'Super Confort')
  assert.equal(resumen(v), 'distinta')
  const f = validarAtributos({ nombre: 'Faja lumbar', talla: 'G' }, m)
  assert.equal(f.talla.estado, 'formato'); assert.equal(f.talla.sugerida, 'GD')
})
