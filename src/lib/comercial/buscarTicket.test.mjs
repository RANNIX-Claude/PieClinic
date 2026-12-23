import test from 'node:test'
import assert from 'node:assert/strict'
import { busquedaValida, coincideTicket, filtrosTicket } from './buscarTicket.js'

const v = { folio: 'CEN-TKT-000123', paciente_nombre: 'Claudia Méndez Muñoz' }
const pasa = (texto, nombre) => new RegExp(filtrosTicket(texto).paciente_nombre.regexIMatch, 'i').test(nombre)

test('por nombre: con o sin acentos, en cualquier orden', () => {
  for (const t of ['claudia', 'Mendez', 'MÉNDEZ claudia', 'munoz', 'Muñoz']) {
    assert.ok(pasa(t, v.paciente_nombre), t); assert.ok(coincideTicket(v, t), t)
  }
  assert.ok(pasa('Méndez', 'Claudia Mendez'))
  assert.equal(coincideTicket(v, 'Claudia Pérez'), false)
  assert.equal(coincideTicket({ folio: 'X-1', paciente_nombre: null }, 'claudia'), false)
})
test('por folio: completo o solo el número', () => {
  assert.deepEqual(filtrosTicket('000123'), { folio: { ilike: '%000123%' } })
  assert.ok(coincideTicket(v, 'cen-tkt-000123')); assert.ok(coincideTicket(v, '123'))
  assert.equal(coincideTicket(v, '124'), false)
})
test('no busca con una sola letra ni manda signos al servidor', () => {
  assert.equal(busquedaValida(' a '), false); assert.equal(busquedaValida('.*'), false); assert.equal(busquedaValida('an'), true)
  assert.equal(filtrosTicket('(jose.*').paciente_nombre.regexIMatch, 'j[oóòöô]s[eéèëê]')
})
