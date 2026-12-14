import test from 'node:test'
import assert from 'node:assert/strict'
import { cruceSucursales, pasaCruce } from './coincidencias.js'

const F = [
  { sede_id: 'cen', producto_id: 'a', producto_estado: 'activo' },
  { sede_id: 'pab', producto_id: 'a', producto_estado: 'activo' },
  { sede_id: 'cen', producto_id: 'b', producto_estado: 'provisional' },
  { sede_id: 'cen', producto_id: 'c', producto_estado: 'activo' },
  { sede_id: 'pab', producto_id: 'd', producto_estado: 'provisional' },
  { sede_id: 'pab', producto_id: 'd', producto_estado: 'provisional' },   // dos renglones del mismo producto cuentan una vez
]

test('cuenta capturó, coinciden y solo aquí (con nuevos) por producto distinto', () => {
  const c = cruceSucursales(F)
  const cen = c.sedes.find(s => s.sede_id === 'cen'), pab = c.sedes.find(s => s.sede_id === 'pab')
  assert.deepEqual([cen.capturo, cen.solo, cen.soloNuevos], [3, 2, 1])
  assert.deepEqual([pab.capturo, pab.solo, pab.soloNuevos], [2, 1, 1])
  assert.deepEqual(c.parejas, [{ a: 'cen', b: 'pab', productos: 1 }])
})

test('la selección filtra los renglones', () => {
  const c = cruceSucursales(F)
  const ver = sel => F.filter(f => pasaCruce(f, sel, c.porProducto)).map(f => `${f.sede_id}:${f.producto_id}`)
  assert.deepEqual(ver({ tipo: 'coinciden', a: 'cen', b: 'pab' }), ['cen:a', 'pab:a'])
  assert.deepEqual(ver({ tipo: 'solo', a: 'cen' }), ['cen:b', 'cen:c'])
  assert.deepEqual(ver({ tipo: 'capturo', a: 'pab' }), ['pab:a', 'pab:d', 'pab:d'])
  assert.equal(ver(null).length, F.length)
})
