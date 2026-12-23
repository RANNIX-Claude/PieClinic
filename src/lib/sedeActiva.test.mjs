import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolverSedeActiva } from './sedeActiva.js'

const A = { id: 'a' }, B = { id: 'b' }

test('con una sola sucursal, esa es la activa aunque no haya elegido ninguna o quede guardada otra', () => {
  assert.equal(resolverSedeActiva(null, [A]), 'a')
  assert.equal(resolverSedeActiva('b', [A]), 'a')
})
test('con varias, solo vale la elegida si es accesible; si no, todas', () => {
  assert.equal(resolverSedeActiva('b', [A, B]), 'b')
  assert.equal(resolverSedeActiva(null, [A, B]), null)
  assert.equal(resolverSedeActiva('z', [A, B]), null)
})
test('sin sucursales no hay activa', () => {
  assert.equal(resolverSedeActiva('a', []), null)
  assert.equal(resolverSedeActiva(null, undefined), null)
})
