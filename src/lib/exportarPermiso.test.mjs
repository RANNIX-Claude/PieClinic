import { test } from 'node:test'
import assert from 'node:assert/strict'
import { puedeExportar } from './exportarPermiso.js'

test('Operario y Podólogo no exportan; Administrador, Supervisor y Encargado sí', () => {
  for (const r of ['operario', 'recepcion', 'podologo']) assert.equal(puedeExportar(r), false, r)
  for (const r of ['administrador', 'supervisor', 'encargado']) assert.equal(puedeExportar(r), true, r)
  assert.equal(puedeExportar(null), false)
})
