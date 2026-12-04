import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ordenarGaleria, moverImagen, siguienteOrden, rutaImagenProducto, validarArchivos, MAX_IMAGENES } from './galeria.js'

const imgs = [{ id: 'c', orden: 2 }, { id: 'p', orden: 0, principal: true }, { id: 'a', orden: 1 }, { id: 'd', orden: 3 }]

test('la principal va primero y luego el orden', () => {
  assert.deepEqual(ordenarGaleria(imgs).map(x => x.id), ['p', 'a', 'c', 'd'])
})

test('mover una adicional renumera solo lo que cambia; la principal no se mueve', () => {
  assert.deepEqual(moverImagen(imgs, 'c', -1), [{ id: 'c', orden: 1 }, { id: 'a', orden: 2 }])
  assert.deepEqual(moverImagen(imgs, 'a', -1), [])        // ya es la primera adicional
  assert.deepEqual(moverImagen(imgs, 'd', 1), [])         // ya es la última
  assert.deepEqual(moverImagen(imgs, 'p', 1), [])         // la principal no
})

test('orden y ruta de una imagen nueva', () => {
  assert.equal(siguienteOrden(imgs), 4); assert.equal(siguienteOrden([]), 1)
  assert.equal(rutaImagenProducto('org', 'prod', 2, 123), 'org/productos/prod/123-2.jpg')
})

test('solo imágenes, máximo de peso y cupo de la galería', () => {
  const f = (name, type, mb = 1) => ({ name, type, size: mb * 1024 * 1024 })
  const r = validarArchivos([f('a.jpg', 'image/jpeg'), f('b.pdf', 'application/pdf'), f('c.png', 'image/png', 20), f('d.webp', 'image/webp')], MAX_IMAGENES - 1)
  assert.deepEqual(r.aceptados.map(x => x.name), ['a.jpg'])
  assert.equal(r.rechazos.length, 3)
})
