import test from 'node:test'
import assert from 'node:assert/strict'
import { terminoServidor, coincideCliente, pareceFolioMonedero } from './buscarCliente.js'

test('folio de monedero', () => {
  assert.equal(pareceFolioMonedero('MON-000012'), true)
  assert.equal(pareceFolioMonedero('mon 12'), true)
  assert.equal(pareceFolioMonedero('Mónica'), false)
  assert.equal(pareceFolioMonedero('12'), false)
})

const laura = { nombre: 'Laura', apellido_paterno: 'Méndez Ruiz', nombre_completo: 'Laura Méndez Ruiz', telefono_celular: '5512345601' }
test('nombre completo, sin acentos y en desorden encuentra al cliente', () => {
  assert.equal(coincideCliente(laura, 'Laura Méndez Ruiz'), true)
  assert.equal(coincideCliente(laura, 'laura mendez'), true)
  assert.equal(coincideCliente(laura, 'Ruiz Laura'), true)
  assert.equal(coincideCliente(laura, 'Laura Pérez'), false)
})
test('teléfono con espacios', () => {
  assert.equal(coincideCliente(laura, '55 1234 5601'), true)
  assert.equal(terminoServidor('55 1234 5601'), '5512345601')
})
test('al servidor va la palabra más larga', () => {
  assert.equal(terminoServidor('Laura Méndez Ruiz'), 'Laura')   // sin acento: el servidor no los ignora
  assert.equal(terminoServidor('Méndez Núñez'), 'Méndez')
  assert.equal(terminoServidor('  '), '')
})
