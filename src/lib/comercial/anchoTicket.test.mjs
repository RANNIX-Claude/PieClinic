import test from 'node:test'
import assert from 'node:assert/strict'
import { anchoDeSede, cssAncho, nombreParaTicket } from './anchoTicket.js'

const CSS = '@page{size:80mm auto;margin:2mm}body{font:11.5px/1.4 x;width:72mm;margin:0 auto}.qr{width:30mm;height:30mm}'
test('ancho por sucursal: 80 por omisión, 58 si se configura', () => {
  assert.equal(anchoDeSede({}), 80); assert.equal(anchoDeSede(null), 80); assert.equal(anchoDeSede({ ticket_ancho_mm: 80 }), 80); assert.equal(anchoDeSede({ ticket_ancho_mm: 58 }), 58)
})
test('cssAncho: 80 no cambia; 58 angosta hoja y cuerpo', () => {
  assert.equal(cssAncho(CSS, 80), CSS)
  const c = cssAncho(CSS, 58)
  assert.ok(c.includes('size:58mm') && c.includes('width:46mm;margin:0') && !c.includes('72mm') && c.includes('width:28mm') && c.includes('@media screen{body{margin:0 auto}}'))
})
test('nombreParaTicket quita las claves del nombre sin tocar el resto', () => {
  assert.equal(nombreParaTicket('FEM2D-CH FERULA PARA MUÑECA - CH (Clave P/S 42241806)'), 'FEM2D-CH FERULA PARA MUÑECA - CH')
  assert.equal(nombreParaTicket('MANGA VERDE (Clave SAT 46182209) - Mercancía de importación'), 'MANGA VERDE - Mercancía de importación')
  assert.equal(nombreParaTicket('Estudio de la pisada'), 'Estudio de la pisada'); assert.equal(nombreParaTicket(null), '')
})
