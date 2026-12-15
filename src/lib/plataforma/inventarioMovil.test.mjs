import test from 'node:test'
import assert from 'node:assert/strict'
import { porcentaje, resumenSucursal, totalesAvance, limpiarCodigo, validarCaptura, precioDifiere, compararNotaTicket, rutaFoto, enlaceRegistro, hojaExistente } from './inventarioMovil.js'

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

test('inconsistencias de la captura y filtro del levantamiento', async () => {
  const { inconsistenciasDe, tieneInconsistencia, filtrarLevantamiento } = await import('./inventarioMovil.js')
  const inc = [{ campo: 'precio', mensaje: 'no coincide', esperado: '350', capturado: '3500' }]
  assert.deepEqual(inconsistenciasDe(inc), [{ campo: 'precio', etiqueta: 'Precio', capturado: '3500', esperado: '350', mensaje: 'no coincide' }])
  assert.equal(inconsistenciasDe(JSON.stringify(inc)).length, 1)
  assert.deepEqual(inconsistenciasDe(null), [])
  assert.equal(inconsistenciasDe('no es json').length, 0)
  assert.equal(inconsistenciasDe([{ campo: 'color', mensaje: 'Gris' }])[0].etiqueta, 'Color')
  assert.equal(tieneInconsistencia({ con_inconsistencia: false, inconsistencias: [] }), false)
  assert.equal(tieneInconsistencia({ con_inconsistencia: true }), true)
  const lev = [
    { id: 1, sede_id: 'a', producto: 'Faja', persona: 'Luis', con_inconsistencia: true, inconsistencias: inc },
    { id: 2, sede_id: 'a', producto: 'Rodillera', persona: 'Irma', con_inconsistencia: true, inconsistencias: [{ campo: 'color', mensaje: 'x' }] },
    { id: 3, sede_id: 'b', producto: 'Plantilla', persona: 'María', nuevo: true, inconsistencias: [] },
  ]
  assert.deepEqual(filtrarLevantamiento(lev, { revisar: 'inconsistencia' }).map(x => x.id), [1, 2])
  assert.deepEqual(filtrarLevantamiento(lev, { revisar: 'precio' }).map(x => x.id), [1])
  assert.deepEqual(filtrarLevantamiento(lev, { revisar: 'nuevo' }).map(x => x.id), [3])
  assert.deepEqual(filtrarLevantamiento(lev, { sede: 'a', q: 'irma' }).map(x => x.id), [2])
  assert.equal(filtrarLevantamiento(lev).length, 3)
})

test('limpiarCodigo quita el prefijo de simbología del lector (]C1, ]E0)', () => {
  assert.equal(limpiarCodigo(']C17502276688799'), '7502276688799')
  assert.equal(limpiarCodigo(']E07502276688799 '), '7502276688799')
  assert.equal(limpiarCodigo('SKU-]C1'), 'SKU-]C1')
})
test('hojaExistente conserva piezas, precio y fotos de lo que se iba a dar de alta', () => {
  const d = { id: 'p1', nombre: 'Férula', precio_lista: 1000, ya_contado: null, precio_observado: null, foto_path: 'org/a.jpg' }
  const solo = hojaExistente(d, '7501')
  assert.equal(solo.cantidad, '1'); assert.equal(solo.precio, '1000'); assert.equal(solo.fotoPath, 'org/a.jpg'); assert.equal(solo.nuevo, false)
  const archivo = { name: 'f.jpg' }
  const h = hojaExistente(d, '501', { cantidad: '3', precio: '950', archivo, archivoAtras: null, fotoAtrasPath: null })
  assert.equal(h.cantidad, '3'); assert.equal(h.precio, '950'); assert.equal(h.archivo, archivo); assert.equal(h.fotoPath, null); assert.equal(h.id, 'p1')
  assert.equal(hojaExistente(d, '501', { cantidad: '2', precio: '' }).precio, '1000')
})
