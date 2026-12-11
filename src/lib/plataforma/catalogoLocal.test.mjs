import test from 'node:test'
import assert from 'node:assert/strict'
import { indexarCatalogo, buscarEnCatalogo, buscarPorNombreLocal, esErrorDeRed, resultadoDeSincronizacion, recientesConPendientes } from './catalogoLocal.js'

const cat = [
  { i: '1', n: 'Plantilla ortopédica', c: '7501234567890', s: 'PL-01', a: null, p: 350 },
  { i: '2', n: 'Crema hidratante', c: '0012345', s: 'CR-02', a: 'ALT-9', p: 120 },
  { i: '3', n: 'Crema provisional', c: 'INT-X', s: 'PROV-INT-X', e: true },
  { i: '4', n: 'Crema activa', c: 'INT-X', s: 'CA-1' },
]
test('busca por código de barras, SKU y clave alterna', () => {
  const ix = indexarCatalogo(cat)
  assert.equal(buscarEnCatalogo(ix, '7501234567890').i, '1')
  assert.equal(buscarEnCatalogo(ix, 'PL-01').i, '1')
  assert.equal(buscarEnCatalogo(ix, 'ALT-9').i, '2')
  assert.equal(buscarEnCatalogo(ix, 'no-existe'), null)
})
test('sin coincidencia exacta, compara sin ceros a la izquierda', () => {
  const ix = indexarCatalogo(cat)
  assert.equal(buscarEnCatalogo(ix, '12345').i, '2')
  assert.equal(buscarEnCatalogo(ix, '000012345').i, '2')
  assert.equal(buscarEnCatalogo(ix, '0000'), null)
})
test('el producto activo gana sobre el provisional con el mismo código', () => {
  assert.equal(buscarEnCatalogo(indexarCatalogo(cat), 'INT-X').i, '4')
})
test('búsqueda por nombre: 3 letras, sin acentos, todas las palabras', () => {
  assert.equal(buscarPorNombreLocal(cat, 'ab').length, 0)
  assert.equal(buscarPorNombreLocal(cat, 'ortope plan')[0].i, '1')
  assert.equal(buscarPorNombreLocal(cat, 'crema').length, 3)
  assert.equal(buscarPorNombreLocal(cat, 'crema', 2).length, 2)
})
test('errores de red se reintentan; los del servidor no', () => {
  assert.ok(esErrorDeRed('Failed to fetch') && esErrorDeRed('HTTP 520'))
  assert.ok(!esErrorDeRed('el precio debe ser mayor que cero'))
  assert.deepEqual(resultadoDeSincronizacion({ tipo: 'guardar' }, null), { quitar: true })
  assert.deepEqual(resultadoDeSincronizacion({ tipo: 'guardar' }, { message: 'Failed to fetch' }), { reintentar: true })
  assert.equal(resultadoDeSincronizacion({ tipo: 'guardar' }, { message: 'producto inexistente' }).error, 'producto inexistente')
})
test('producto nuevo que "ya existe": si ya se había enviado antes cuenta como enviado', () => {
  assert.deepEqual(resultadoDeSincronizacion({ tipo: 'nuevo', intentos: 1 }, { message: 'ese código ya existe en el catálogo' }), { quitar: true })
  assert.match(resultadoDeSincronizacion({ tipo: 'nuevo', intentos: 0 }, { message: 'ese código ya existe en el catálogo' }).error, /por nombre/)
})
test('lo pendiente va primero y sustituye al mismo producto del servidor', () => {
  const r = recientesConPendientes([{ id: 'a', producto: 'X', producto_id: 'p1' }, { id: 'b', producto: 'Y', producto_id: 'p2' }],
    [{ id: 'q1', tipo: 'guardar', producto: 'p1', nombre: 'X', cantidad: 5, creado: '2026-12-11T10:00:00Z' }])
  assert.equal(r.length, 2); assert.equal(r[0].pendiente, true); assert.equal(r[0].cantidad, 5); assert.equal(r[1].id, 'b')
})
