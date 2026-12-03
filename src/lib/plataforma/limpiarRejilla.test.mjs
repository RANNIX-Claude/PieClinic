import { test } from 'node:test'
import assert from 'node:assert/strict'
import { limpiarRejilla } from './limpiarRejilla.js'

const imagen = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) })
const pintar = (img, x, y) => { const i = (y * img.width + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 0 }
const negro = (img, x, y) => img.data[(y * img.width + x) * 4] === 0

test('borra las líneas largas de la tabla y deja las letras', () => {
  const img = imagen(200, 300)
  for (let x = 0; x < 200; x++) pintar(img, x, 10)          // borde horizontal
  for (let y = 0; y < 300; y++) pintar(img, 5, y)           // borde vertical
  for (let y = 50; y < 60; y++) pintar(img, 100, y)         // trazo corto de una letra
  const r = limpiarRejilla(img)
  assert.equal(r.filas, 1); assert.equal(r.cols, 1)
  assert.equal(negro(img, 50, 10), false); assert.equal(negro(img, 5, 100), false)
  assert.equal(negro(img, 100, 55), true)
})
