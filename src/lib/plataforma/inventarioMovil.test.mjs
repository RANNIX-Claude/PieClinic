import test from 'node:test'
import assert from 'node:assert/strict'
import { porcentaje, resumenSucursal, totalesAvance, limpiarCodigo, validarCaptura, precioDifiere, compararNotaTicket, rutaFoto, enlaceRegistro } from './inventarioMovil.js'

test('porcentaje con topes y sin catálogo', () => {
  assert.equal(porcentaje(50, 200), 25)
  assert.equal(porcentaje(300, 200), 100)
  assert.equal(porcentaje(5, 0), 0)
  assert.equal(porcentaje(null, 10), 0)
})

test('resumen de sucursal: listo para aprobar solo con avance, fotos y sin precios pendientes', () => {
  const base = { conteo_id: 'c', estado: 'borrador', catalogo: 100, contados: 97, con_foto: 96, nuevos: 2, precios_pendientes: 0, personas_activas: 2, personas_pendientes: 1 }
  const r = resumenSucursal(base)
  assert.equal(r.pctContado, 97); assert.equal(r.faltan, 3); assert.equal(r.sinFoto, 1); assert.equal(r.listo, true)
  assert.equal(resumenSucursal({ ...base, precios_pendientes: 3 }).listo, false)
  assert.equal(resumenSucursal({ ...base, contados: 50, con_foto: 50 }).listo, false)
  assert.equal(resumenSucursal({ ...base, con_foto: 40 }).listo, false)
  assert.equal(resumenSucursal({ ...base, estado: 'autorizado' }).listo, false)
  assert.equal(resumenSucursal({ catalogo: 100 }).sinConteo, true)
})

test('totales del grupo ignoran sucursales sin conteo o ya aprobadas en el porcentaje general', () => {
  const t = totalesAvance([
    { conteo_id: 'a', estado: 'borrador', catalogo: 100, contados: 50, con_foto: 50, nuevos: 1, precios_pendientes: 2, personas_pendientes: 1 },
    { conteo_id: 'b', estado: 'autorizado', catalogo: 100, contados: 100, con_foto: 100 },
    { catalogo: 100 },
  ])
  assert.equal(t.sucursales, 3); assert.equal(t.aprobadas, 1); assert.equal(t.pctGeneral, 50)
  assert.equal(t.nuevos, 1); assert.equal(t.preciosPendientes, 2); assert.equal(t.personasPendientes, 1)
})

test('limpiar código y validar captura', () => {
  assert.equal(limpiarCodigo(' 750 123\n'), '750123')
  assert.equal(validarCaptura({ cantidad: '', foto: 'x' }), 'Escribe cuántas piezas hay.')
  assert.equal(validarCaptura({ cantidad: '-1', foto: 'x' }), 'La cantidad no puede ser negativa.')
  assert.equal(validarCaptura({ cantidad: '3', precio: '0', foto: 'x' }), 'El precio debe ser mayor que cero.')
  assert.equal(validarCaptura({ cantidad: '3', foto: null }), 'Falta la foto del producto.')
  assert.equal(validarCaptura({ cantidad: '0', precio: '', foto: 'x' }), null)
  assert.equal(validarCaptura({ cantidad: '3', foto: null, exigirFoto: false }), null)
})

test('precio observado: difiere solo más de 0.5 % o si no hay vigente', () => {
  assert.equal(precioDifiere(450, 450), false)
  assert.equal(precioDifiere(451, 450), false)
  assert.equal(precioDifiere(480, 450), true)
  assert.equal(precioDifiere(480, null), true)
  assert.equal(precioDifiere('', 450), false)
})

test('nota contra ticket', () => {
  assert.equal(compararNotaTicket({ montoNota: '800', montoTicket: '800', notaFoto: 'a', ticketFoto: 'b' }), 'cuadra')
  assert.equal(compararNotaTicket({ montoNota: '800', montoTicket: '750', notaFoto: 'a', ticketFoto: 'b' }), 'diferencia')
  assert.equal(compararNotaTicket({ montoNota: '800', montoTicket: '800', notaFoto: 'a', ticketFoto: null }), 'incompleto')
  assert.equal(compararNotaTicket({ montoNota: '', montoTicket: '800', notaFoto: 'a', ticketFoto: 'b' }), 'incompleto')
})

test('rutas y enlaces', () => {
  assert.equal(rutaFoto('org', 'sede', 'productos', 'Foto Caja 1.JPG'), 'org/sede/productos/foto-caja-1.jpg')
  assert.equal(enlaceRegistro('https://pieclinic.netlify.app/', 'abc'), 'https://pieclinic.netlify.app/app/registro-inventario?liga=abc')
})
