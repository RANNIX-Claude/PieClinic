import test from 'node:test'
import assert from 'node:assert/strict'
import { convertirListaSuperConfort, tallaDeDescripcion, colorDeDescripcion } from './listaSuperConfort.js'
import { ean13Valido } from './importarProductos.js'

test('talla y color de la descripción', () => {
  assert.equal(tallaDeDescripcion('BASCULA DIGITAL UNITALLA'), 'Única'); assert.equal(tallaDeDescripcion('SOPORTE DORSO MED'), 'MD')
  assert.equal(tallaDeDescripcion('FAJA INGINAL GDE'), 'GD'); assert.equal(tallaDeDescripcion('FERULA GD/XG'), 'GD/XG')
  assert.equal(tallaDeDescripcion('PASTILLERO SEMANAL POR DIA'), null)
  assert.equal(colorDeDescripcion('COJIN DONA AZUL UNITALLA'), 'Azul'); assert.equal(colorDeDescripcion('CINTA COLOR AZUL CLARO'), 'Azul claro')
  assert.equal(colorDeDescripcion('BASCULA NEGRA PLASTICO'), 'Negro'); assert.equal(colorDeDescripcion('CAMILLA COLOR GIRS'), 'Gris'); assert.equal(colorDeDescripcion('RODILLERA ROM GD'), null)
})
test('ID = código de barras; sin código o repetido genera interno único', () => {
  const { variantes, observaciones } = convertirListaSuperConfort([
    { n: 10, modelo: 'SC-B01 ', desc: 'BASCULA  NEONATAL UNITALLA', cb: '7502276686641' },
    { n: 11, modelo: 'SC-B31E', desc: 'BASCULA NEGRA UNITALLA', cb: '7502276686641' },
    { n: 12, modelo: 'YK-BPW1', desc: 'BAUMANOMETRO MUÑECA UNITALLA', cb: 'X' },
    { n: 13, modelo: 'SC-FA', desc: 'FILTRO', cb: 'XXX' },
    { n: 14, modelo: 'BM-002', desc: '**SOPORTE PALMA CH', cb: '75022776680120' },
  ], 1000)
  assert.equal(variantes.length, 5)
  assert.equal(variantes[0].id, '7502276686641'); assert.equal(variantes[0].modelo, 'SC-B01'); assert.equal(variantes[0].nombre, 'BASCULA NEONATAL UNITALLA')
  assert.ok(variantes[1].generado && ean13Valido(variantes[1].id)); assert.ok(variantes[2].generado); assert.notEqual(variantes[2].id, variantes[3].id)
  assert.equal(variantes[4].id, '75022776680120'); assert.equal(variantes[4].talla, 'CH'); assert.equal(variantes[4].nombre, 'SOPORTE PALMA CH')
  assert.equal(new Set(variantes.map(v => v.id)).size, 5); assert.equal(observaciones.length, 4)
})

test('mismo modelo, color y talla: se distinguen por lo que cambia en la descripción', () => {
  const { variantes } = convertirListaSuperConfort([
    { n: 1, modelo: 'FG-006', desc: 'FER. DE DEDO STACK 1', cb: '7502276683107' },
    { n: 2, modelo: 'FG-006', desc: 'FER. DE DEDO STACK 2', cb: '7502276683114' },
    { n: 3, modelo: 'SC-108', desc: 'SILLA IGUAL', cb: '7502276683121' },
    { n: 4, modelo: 'SC-108', desc: 'SILLA IGUAL', cb: '7502276683138' },
  ], 5)
  assert.deepEqual(variantes.map(v => v.talla), ['1', '2', '(1)', '(2)'])
  assert.equal(new Set(variantes.map(v => `${v.modelo}|${v.talla}`)).size, 4)
})
