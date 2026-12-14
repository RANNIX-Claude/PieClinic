import test from 'node:test'
import assert from 'node:assert/strict'
import { parecidoNombre, digitosDistintos, calificar, equivalenciasSucursales, tallaCampo } from './equivalencias.js'

const P = (id, nombre, sede, extra = {}) => ({ id, nombre, estado: 'activo', sedes: [{ sede_id: sede, precio: extra.precio ?? null, piezas: 1 }], ...extra })

test('el nombre casa por palabras significativas y primeras letras', () => {
  assert.equal(parecidoNombre('FAJA INGUINAL CON CALZÓN', 'Faja inguinal con calzon').sim, 1)
  assert.equal(parecidoNombre('Rodilleras elásticas', 'RODILLERA ELASTICA').sim, 1)
  assert.equal(parecidoNombre('Faja inguinal', 'Codera elástica').primera, false)
  assert.equal(parecidoNombre('Tobillera elástica CH', 'Tobillera elástica GDE').tallaDistinta, true)
})

test('cuenta dígitos distintos solo entre códigos numéricos del mismo largo', () => {
  assert.equal(digitosDistintos('7502276688379', '7502276378379'), 2)
  assert.equal(digitosDistintos('INT-ABC', '7502276378379'), null)
})

test('califica: mismo nombre y precio sin código del proveedor es pareja fuerte; talla distinta se descarta', () => {
  const a = P('a', 'Faja inguinal con calzón', 'cen', { codigo: 'INT-MXMJ', precio: 450 })
  const b = P('b', 'FAJA INGUINAL CON CALZON', 'pab', { codigo: 'INT-MXMH', precio: 450 })
  const c = calificar(a, b, 'cen', 'pab')
  assert.ok(c.puntos >= 85, `puntos ${c.puntos}`)
  assert.ok(c.motivos.includes('Mismo precio'))
  assert.equal(calificar(P('x', 'Tobillera CH', 'cen'), P('y', 'Tobillera GDE', 'pab'), 'cen', 'pab'), null)
})

test('solo cruza lo exclusivo de cada sucursal y marca la mejor pareja uno a uno', () => {
  const filas = [
    P('a1', 'Faja inguinal con calzón', 'cen', { precio: 450 }),
    P('a2', 'Faja inguinal con calzón', 'cen', { precio: 460 }),
    P('b1', 'Faja inguinal con calzon', 'pab', { precio: 450 }),
    { id: 'z', nombre: 'Faja inguinal con calzón', estado: 'activo', sedes: [{ sede_id: 'cen' }, { sede_id: 'pab' }] },   // ya coincide: no entra
    P('c1', 'Codera elástica', 'pab', { precio: 300 }),
  ]
  const r = equivalenciasSucursales(filas, 'cen', 'pab')
  assert.ok(r.every(p => p.a.id !== 'z' && p.b.id !== 'z'))
  assert.equal(r[0].a.id, 'a1'); assert.equal(r[0].b.id, 'b1'); assert.equal(r[0].mejor, true)
  assert.equal(r.find(p => p.a.id === 'a2').mejor, false)
  assert.ok(!r.some(p => p.b.id === 'c1'))
})

test('tallas escritas distinto son la misma; variantes de código consecutivo no se proponen', () => {
  assert.equal(tallaCampo('XXL'), tallaCampo('XXG'))
  assert.equal(tallaCampo('Sin talla'), '')
  const ch = P('x', 'Soporte muñeca neopreno', 'cen', { codigo: '7502013191834', precio: 800 })
  const xg = P('y', 'Soporte muñeca neopreno', 'pab', { codigo: '7502013191865', precio: 800 })
  assert.equal(calificar(ch, xg, 'cen', 'pab'), null)
  assert.equal(calificar(P('i', 'Codera izq', 'cen'), P('d', 'Codera der', 'pab'), 'cen', 'pab'), null)
})
