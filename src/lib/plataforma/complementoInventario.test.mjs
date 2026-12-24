import test from 'node:test'
import assert from 'node:assert/strict'
import { hojaComplemento, hojaNuevaComplemento, argumentosAplicar, resumenAplicado } from './complementoInventario.js'
import { faltantes, errorFormato, inconsistencias } from './capturaMovil.js'

const D = { id: 'p1', nombre: 'Bastón', precio_lista: 300, existencia_sistema: 0, estado: 'activo', categoria: 'Movilidad', atributos: {}, fotos: { frente: 'f.jpg' } }

test('producto del catálogo sin piezas aquí: listo para aplicar, sin exigir foto si ya tiene', () => {
  const h = hojaComplemento(D, { codigo: '75', clave: 'k' })
  assert.deepEqual([h.cantidad, h.precio, h.directo, h.nuevo], ['1', '300', true, false])
  assert.deepEqual(faltantes(h), []); assert.equal(errorFormato(h), null); assert.deepEqual(inconsistencias(h), [])
  assert.deepEqual(faltantes({ ...h, fotos: {} }), ['Foto del frente'])
  assert.deepEqual(faltantes({ ...h, precio: '' }), ['Precio de venta'])
  assert.match(errorFormato({ ...h, cantidad: '1.5' }), /entero/)
})
test('si ya había piezas, parte de ellas y cambiarlas pide confirmar; lo mismo el precio', () => {
  const h = hojaComplemento({ ...D, existencia_sistema: 4 }, { clave: 'k' })
  assert.equal(h.cantidad, '4'); assert.deepEqual(inconsistencias(h), [])
  assert.match(inconsistencias({ ...h, cantidad: '5' })[0].mensaje, /hay 4 registradas y quedarán 5/)
  assert.match(inconsistencias({ ...h, precio: '350' })[0].mensaje, /TODAS las sucursales/)
  assert.equal(inconsistencias(hojaComplemento({ ...D, existencia_sistema: -2 }, { clave: 'k' })).length, 1)
})
test('provisional sin clasificar pide categoría; clasificado no', () => {
  const h = hojaComplemento({ ...D, estado: 'provisional', categoria: 'Por clasificar' }, { clave: 'k' })
  assert.deepEqual(faltantes(h), ['Categoría del producto']); assert.deepEqual(faltantes({ ...h, categoria: 'Movilidad' }), [])
  assert.deepEqual(faltantes(hojaComplemento({ ...D, estado: 'provisional' }, { clave: 'k' })), [])
})
test('argumentos: existente manda lo que vio y el código por ligar; nuevo manda sus datos', () => {
  const a = argumentosAplicar(hojaComplemento({ ...D, existencia_sistema: 4 }, { clave: 'k', ligar: '99' }), { sede: 's' })
  assert.deepEqual([a.p_producto, a.p_antes, a.p_piezas, a.p_precio, a.p_datos.ligar_codigo], ['p1', 4, 4, 300, '99'])
  const h = { ...hojaNuevaComplemento('123', 'Silla', 'k2'), talla: 'M', categoria: 'Movilidad', precio: '2500', cantidad: '3', ancho: '' }
  assert.deepEqual(faltantes(h), ['Paso 1: foto del frente', 'Paso 2: foto de atrás'])
  const b = argumentosAplicar(h, { sede: 's', frente: 'x', confirmado: true })
  assert.deepEqual([b.p_producto, b.p_antes, b.p_piezas, b.p_datos.nombre, b.p_datos.ancho, b.p_confirmo_nuevo], [null, 0, 3, 'Silla', null, true])
  assert.equal(b.p_observaciones.length, 1)   // código que no cumple EAN: queda anotado, no detiene
})
test('elegir un parecido conserva piezas, precio y fotos ya capturadas', () => {
  const foto = {}, h = hojaComplemento({ ...D, existencia_sistema: 2 }, { clave: 'k', previo: { cantidad: '7', precio: '310', archivo: foto } })
  assert.deepEqual([h.cantidad, h.precio, h.archivo === foto], ['7', '310', true])
})
test('el mensaje dice qué quedó', () => {
  assert.equal(resumenAplicado({ nombre: 'Bastón', piezas: 1, antes: 0, nuevo: false }, 'Centro'), 'Aplicado. «Bastón» quedó con 1 pieza en Centro.')
  assert.match(resumenAplicado({ nombre: 'Silla', codigo: '2', piezas: 3, antes: 0, nuevo: true }, 'Centro'), /se agregó al catálogo \(código 2\) y quedó con 3 piezas/)
})
