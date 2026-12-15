import test from 'node:test'
import assert from 'node:assert/strict'
import { faltantes, inconsistencias, tallaNormal, SIN_TALLA, horasDeProductividad, ritmo } from './capturaMovil.js'

test('producto nuevo: pide fotos, nombre y talla; el precio ya no (queda pendiente); medida y color son opcionales', () => {
  const f = faltantes({ nuevo: true, nombre: '', talla: '', categoria: '', precio: '', cantidad: '1' })
  assert.deepEqual(f, ['Paso 1: foto del frente', 'Paso 2: foto de atrás', 'Nombre del producto', `Talla (o «${SIN_TALLA}»)`, 'Categoría del producto'])
  assert.deepEqual(faltantes({ nuevo: true, archivo: {}, archivoAtras: {}, nombre: 'Crema', talla: SIN_TALLA, categoria: 'Ortopedia', precio: '120', cantidad: '3' }), [])
})

test('producto existente: piezas y foto; el precio es opcional', () => {
  assert.deepEqual(faltantes({ nuevo: false, cantidad: '2', precio: '' }), ['Foto del frente', 'Foto de atrás (etiqueta)'])
  assert.deepEqual(faltantes({ nuevo: false, cantidad: '2', precio: '', fotoPath: 'x' }), ['Foto de atrás (etiqueta)'])
  assert.deepEqual(faltantes({ nuevo: false, cantidad: '2', precio: '', fotoPath: 'x', fotoAtrasPath: 'y' }), [])
  assert.deepEqual(faltantes({ nuevo: false, cantidad: '', fotoPath: 'x', archivoAtras: {} }), ['Piezas que hay'])
})

test('tallas equivalentes', () => {
  assert.equal(tallaNormal('Mediana'), tallaNormal('M'))
  assert.equal(tallaNormal('GDE'), tallaNormal('g'))
  assert.equal(tallaNormal('Unitalla'), tallaNormal('Única'))
  assert.notEqual(tallaNormal('CH'), tallaNormal('G'))
})

test('existente: precio distinto y diferencia grande de piezas se avisan', () => {
  const r = inconsistencias({ nuevo: false, precio: '99', precioLista: 120, cantidad: '30', existenciaSistema: 4, ciego: false })
  assert.deepEqual(r.map(x => x.campo), ['precio', 'cantidad'])
  assert.equal(inconsistencias({ nuevo: false, precio: '120', precioLista: 120, cantidad: '30', existenciaSistema: 4, ciego: true }).length, 0)
  // sin precio en el sistema: el precio capturado es una propuesta, no una inconsistencia
  assert.equal(inconsistencias({ nuevo: false, precio: '900', precioLista: null, cantidad: '10', ciego: true }).length, 0)
})

test('nuevo: talla y precio contra lo leído de la etiqueta', () => {
  const lectura = { talla: 'M', precios: [{ monto: 250 }] }
  assert.equal(inconsistencias({ nuevo: true, talla: 'Mediana', precio: '250' }, lectura).length, 0)
  assert.deepEqual(inconsistencias({ nuevo: true, talla: 'G', precio: '199' }, lectura).map(x => x.campo), ['talla', 'precio'])
  assert.deepEqual(inconsistencias({ nuevo: true, talla: SIN_TALLA, precio: '250' }, lectura).map(x => x.campo), ['talla'])
  assert.equal(inconsistencias({ nuevo: true, talla: 'G', precio: '1' }, null).length, 0)
})

test('lo que la persona marca como «no coincide» entra a la lista', () => {
  const r = inconsistencias({ nuevo: false, precio: '', marcas: [{ campo: 'talla', nota: 'la etiqueta dice G' }] })
  assert.equal(r.length, 1)
  assert.match(r[0].mensaje, /Talla: no coincide.*dice G/)
})

test('productividad: escala por la hora más alta y ritmo por hora', () => {
  const h = horasDeProductividad({ horas: [{ hora: 8, n: 10, sucursal: 20 }, { hora: 9, n: 5, sucursal: 5 }] })
  assert.deepEqual(h.map(x => [x.hora, x.pct, x.pctSucursal]), [['8–9', 50, 100], ['9–10', 25, 25]])
  assert.equal(ritmo({ total: 60, primera: '2026-12-12T14:00:00Z', ultima: '2026-12-12T16:00:00Z' }), 30)
  assert.equal(ritmo({ total: 12, primera: '2026-12-12T14:00:00Z', ultima: '2026-12-12T14:10:00Z' }), 12)
})

import { marcasRevision } from './capturaMovil.js'
test('marcas de revisión: sin precio = pendiente; código que no valida = por confirmar; nombre en inglés', () => {
  const m = marcasRevision({ nuevo: true, precio: '', codigo: '502276687471', nombreOriginal: 'Wrist Support' })
  assert.deepEqual(m.map(x => x.campo), ['precio_pendiente', 'codigo', 'nombre_original'])
  assert.deepEqual(marcasRevision({ nuevo: true, precio: '650', codigo: '036000291452' }), [], 'UPC-A válido y con precio: nada que revisar')
  assert.deepEqual(marcasRevision({ nuevo: true, precio: '650', codigo: 'x', revision: [{ campo: 'precio_pendiente', mensaje: 'dudoso' }] }), [], 'si la persona escribió el precio, ya no está pendiente')
  assert.deepEqual(marcasRevision({ nuevo: false, precio: '' }), [])
})
