import test from 'node:test'
import assert from 'node:assert/strict'
import { limpiarLotes, faltaEnLotes, lotesDeTexto, textoDias } from './lotesCompra.js'

test('un lote sin piezas toma todas; el segundo, lo que falta', () => {
  assert.deepEqual(limpiarLotes([{ numero_lote: ' a1 ', caducidad: '2027-05-31', cantidad: '' }], '10'), [{ numero_lote: 'A1', caducidad: '2027-05-31', cantidad: 10 }])
  assert.deepEqual(limpiarLotes([{ numero_lote: 'A', cantidad: '4' }, { numero_lote: 'B', cantidad: '' }, {}], 10).map(l => l.cantidad), [4, 6])
})
test('qué falta', () => {
  assert.equal(faltaEnLotes([], 5, {}), null)
  assert.match(faltaEnLotes([], 5, { maneja_lote: true }), /lote/)
  assert.match(faltaEnLotes([{ numero_lote: 'A' }], 5, { maneja_caducidad: true }), /vencimiento/)
  assert.match(faltaEnLotes([{ numero_lote: 'A', cantidad: 6 }], 5, {}), /suman más/)
  assert.match(faltaEnLotes([{ numero_lote: 'A', cantidad: 5 }, { numero_lote: 'B' }], 5, {}), /más de cero/)
  assert.match(faltaEnLotes([{ caducidad: '0027-01-01' }], 5, {}), /año/)
})
test('lee lote y vencimiento de la descripción', () => {
  assert.deepEqual(lotesDeTexto('CREMA 60G LOTE: AB-123 CAD: 05/2027'), [{ numero_lote: 'AB-123', caducidad: '2027-05-31', cantidad: '' }])
  assert.equal(lotesDeTexto('Gel Lote 45X9 vence 15/03/2027')[0].caducidad, '2027-03-15')
  assert.equal(lotesDeTexto('Gel cad. feb-28')[0].caducidad, '2028-02-29')
  assert.equal(lotesDeTexto('Gel exp 2027-02-31').length, 0)
  assert.deepEqual(lotesDeTexto('Lote de vendas elásticas'), [])
  assert.deepEqual(lotesDeTexto(null), [])
})
test('días en palabras', () => assert.deepEqual([-1, 0, 1, 20, null].map(textoDias), ['venció hace 1 día', 'vence hoy', 'falta 1 día', 'faltan 20 días', '—']))
