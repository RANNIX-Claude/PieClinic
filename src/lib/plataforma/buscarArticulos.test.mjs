import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizarBusqueda, puedeBuscar, textoConteo, textoExplorar, moverResaltado, enPartidas, restante, agregarPartida, topePartida, parecidosCatalogo, faltaAltaTraspaso } from './buscarArticulos.js'

test('normaliza minúsculas, acentos y ñ', () => {
  assert.equal(normalizarBusqueda('  Férula ORTOPÉDICA Niño '), 'ferula ortopedica nino')
  assert.equal(normalizarBusqueda(null), '')
})

test('mínimo 2 caracteres', () => {
  assert.equal(puedeBuscar(''), false)
  assert.equal(puedeBuscar(' a '), false)
  assert.equal(puedeBuscar('ab'), true)
})

test('texto del conteo', () => {
  assert.equal(textoConteo(0), '')
  assert.equal(textoConteo(1), '1 artículo encontrado')
  assert.equal(textoConteo(2), '2 artículos encontrados')
  assert.equal(textoConteo(85, 20), '85 artículos encontrados · mostrando los primeros 20')
})

test('flechas dan la vuelta y sin resultados no hay selección', () => {
  assert.equal(moverResaltado(-1, 0, 1), -1)
  assert.equal(moverResaltado(-1, 3, 1), 0)
  assert.equal(moverResaltado(-1, 3, -1), 2)
  assert.equal(moverResaltado(2, 3, 1), 0)
  assert.equal(moverResaltado(0, 3, -1), 2)
})

test('agregar suma si ya está (mismo producto y lote) y no duplica', () => {
  let l = []
  let r = agregarPartida(l, { producto_id: 'A', lote_id: '', cantidad: 1 }, 5); assert.equal(r.error, null); l = r.lineas
  r = agregarPartida(l, { producto_id: 'A', lote_id: null, cantidad: 2 }, 5); l = r.lineas
  assert.equal(l.length, 1); assert.equal(l[0].cantidad, 3)
  r = agregarPartida(l, { producto_id: 'B', lote_id: '', cantidad: 1 }, 2); l = r.lineas
  assert.deepEqual(l.map(x => x.producto_id), ['A', 'B'])
})

test('lotes distintos son partidas distintas, pero la existencia es del producto', () => {
  let l = agregarPartida([], { producto_id: 'A', lote_id: 'L1', cantidad: 2 }, 3).lineas
  l = agregarPartida(l, { producto_id: 'A', lote_id: 'L2', cantidad: 1 }, 3).lineas
  assert.equal(l.length, 2); assert.equal(enPartidas(l, 'A'), 3)
  const r = agregarPartida(l, { producto_id: 'A', lote_id: 'L1', cantidad: 1 }, 3)
  assert.ok(r.error); assert.equal(r.lineas, l)
})

test('no deja pasar de la existencia del origen', () => {
  const l = [{ producto_id: 'A', lote_id: '', cantidad: 2 }]
  const r = agregarPartida(l, { producto_id: 'A', lote_id: '', cantidad: 1 }, 2)
  assert.match(r.error, /todas las piezas/); assert.equal(r.lineas, l)
  const r2 = agregarPartida(l, { producto_id: 'A', lote_id: '', cantidad: 5 }, 4)
  assert.match(r2.error, /Solo quedan 2/)
  assert.ok(agregarPartida([], { producto_id: 'A', lote_id: '', cantidad: 0 }, 4).error)
  assert.equal(restante(4, l, 'A'), 2)
})

test('tope de una partida considera las otras del mismo producto', () => {
  const l = [{ producto_id: 'A', lote_id: 'L1', cantidad: 2 }, { producto_id: 'A', lote_id: 'L2', cantidad: 1 }, { producto_id: 'B', lote_id: '', cantidad: 9 }]
  assert.equal(topePartida(l, 0, 5), 4)
  assert.equal(topePartida(l, 1, 5), 3)
  assert.equal(topePartida(l, 2, 7), 7)
})

test('texto de la lista sin escribir (explorar)', () => {
  assert.equal(textoExplorar(0), '')
  assert.equal(textoExplorar(1), '1 artículo con existencia')
  assert.equal(textoExplorar(417, 20), '417 artículos con existencia · escribe para buscar')
  assert.equal(textoExplorar(8, 8), '8 artículos con existencia')
})

test('parecidos del catálogo: código exacto primero, todas las palabras, sin pausados', () => {
  const cat = [
    { id: 1, estado: 'activo', sku: 'A1', codigo_barras: '7501', nombre: 'Férula nocturna chica' },
    { id: 2, estado: 'sin_existencia', sku: 'A2', codigo_barras: '7502', nombre: 'Férula nocturna grande' },
    { id: 3, estado: 'pausado', sku: 'A3', codigo_barras: '7503', nombre: 'Férula nocturna vieja' },
  ]
  assert.deepEqual(parecidosCatalogo(cat, { nombre: 'nocturna FERULA' }).map(p => p.id), [1, 2])
  assert.deepEqual(parecidosCatalogo(cat, { nombre: 'ferula', codigo: '7502' }).map(p => p.id), [2, 1])
  assert.deepEqual(parecidosCatalogo(cat, { nombre: 'fe' }), [])
  assert.deepEqual(parecidosCatalogo(cat, {}), [])
})

test('alta desde traspaso: datos obligatorios', () => {
  const f = { nombre: 'Bastón', categoria: 'Ortopedia', precio: '100', piezas: '2', motivo: 'Producto omitido' }
  assert.equal(faltaAltaTraspaso(f), null)
  assert.match(faltaAltaTraspaso({ ...f, precio: '' }), /precio/)
  assert.match(faltaAltaTraspaso({ ...f, piezas: '1.5' }), /piezas/)
  assert.match(faltaAltaTraspaso({ ...f, piezas: '' }), /piezas/)
  assert.match(faltaAltaTraspaso({ ...f, motivo: ' x ' }), /motivo/)
  assert.equal(faltaAltaTraspaso({ piezas: 1, motivo: 'Producto omitido' }, true), null)
})
