import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolverSedeActiva, alcanceExistencia } from './sedeActiva.js'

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

test('el letrero de existencia dice de qué sucursales son las piezas', () => {
  const C = { id: 'c', nombre: 'Centenario' }, P = { id: 'p', nombre: 'Pabellón' }
  assert.equal(alcanceExistencia([C], ['c']), 'solo en Centenario')
  assert.equal(alcanceExistencia([C, P], ['c', 'p']), 'en tus 2 sucursales')
  assert.equal(alcanceExistencia([C, P], []), 'en todas las sucursales')
  assert.equal(alcanceExistencia([C, P], null, 'Pabellón'), 'solo en Pabellón')
})
