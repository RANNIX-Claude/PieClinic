import test from 'node:test'
import assert from 'node:assert/strict'
import { preciosLeidos, diferenciasDePrecio, diferenciasDeCaptura, filtrarDiferencias, precioValido, quitarDiferenciaPrecio, medidaTexto } from './diferenciaCapturas.js'

const etiqueta = { campo: 'precio', capturado: '1400', esperado: '100', mensaje: 'El precio que capturas ($1,400.00) no coincide con el de la etiqueta ($100.00 o $20.00 o $1,115.00 o' }
const sistema = { campo: 'precio', capturado: '600', esperado: '305', mensaje: 'El precio del anaquel ($600.00) no coincide con el del sistema ($305.00).' }
const talla = { campo: 'talla', capturado: 'GD', esperado: 'MD', mensaje: 'Talla distinta' }

const filas = [
  { id: 'a', producto_id: 'p1', sede_id: 's1', producto: 'Faja Dorso Lumbar', persona: 'María', precio_observado: 1400, inconsistencias: [etiqueta, talla] },
  { id: 'b', producto_id: 'p2', sede_id: 's2', producto: 'Gel antifaz', persona: 'Luis', precio_observado: 600, inconsistencias: JSON.stringify([sistema]) },
  { id: 'c', producto_id: 'p3', sede_id: 's1', producto: 'Collarín', persona: 'María', precio_observado: 350, inconsistencias: [talla] },
  { id: 'd', producto_id: 'p1', sede_id: 's2', producto: 'Faja Dorso Lumbar', persona: 'Luis', precio_observado: 1500, inconsistencias: [etiqueta] },
]

test('preciosLeidos: el primero es «esperado» y luego los demás del mensaje, sin repetir', () => {
  assert.deepEqual(preciosLeidos(etiqueta), [100, 20, 1115])
  assert.deepEqual(preciosLeidos({ esperado: '77', mensaje: 'sin lista' }), [77])
  assert.deepEqual(preciosLeidos(null), [])
})

test('diferenciasDePrecio: solo las de precio, con su tipo', () => {
  const d = diferenciasDePrecio(filas)
  assert.deepEqual(d.map(x => [x.id, x.tipo, x.capturado, x.esperado]), [['a', 'etiqueta', 1400, 100], ['b', 'sistema', 600, 305], ['d', 'etiqueta', 1400, 100]])
  assert.deepEqual(d[1].leidos, [])
})

test('filtrarDiferencias por sucursal, tipo y texto', () => {
  const d = diferenciasDePrecio(filas)
  assert.equal(filtrarDiferencias(d, { tipo: 'etiqueta' }).length, 2)
  assert.equal(filtrarDiferencias(d, { sede: 's2' }).length, 2)
  assert.deepEqual(filtrarDiferencias(d, { q: 'gel' }).map(x => x.id), ['b'])
  assert.deepEqual(filtrarDiferencias(d, { q: 'luis', tipo: 'etiqueta' }).map(x => x.id), ['d'])
})

test('precioValido acepta formatos comunes y rechaza cero o texto', () => {
  assert.equal(precioValido('1,400'), 1400)
  assert.equal(precioValido('$ 899.5'), 899.5)
  assert.equal(precioValido('0'), null)
  assert.equal(precioValido('abc'), null)
  assert.equal(precioValido(''), null)
})

test('quitarDiferenciaPrecio: todas las capturas del producto quedan con el precio y sin diferencia de precio', () => {
  const r = quitarDiferenciaPrecio(filas, 'p1', 1450)
  assert.equal(r[0].precio_observado, 1450)
  assert.deepEqual(r[0].inconsistencias.map(i => i.campo), ['talla'])
  assert.equal(r[0].con_inconsistencia, true)
  assert.equal(r[3].con_inconsistencia, false)
  assert.equal(r[1], filas[1])
  assert.equal(diferenciasDePrecio(r).length, 1)
})

test('diferenciasDeCaptura: toda captura que no cuadra, con qué dato y el precio aparte', () => {
  const d = diferenciasDeCaptura(filas)
  assert.deepEqual(d.map(x => x.id), ['a', 'b', 'c', 'd'])
  assert.deepEqual([...d[0].tipos].sort(), ['precio_etiqueta', 'talla'])
  assert.deepEqual([...d[1].tipos], ['precio_sistema'])
  assert.deepEqual([...d[2].tipos], ['talla'])
  assert.equal(d[2].tipoPrecio, null)
  assert.equal(d[1].tipoPrecio, 'sistema')
  assert.equal(d[0].dif.talla[0].esperado, 'MD')
  assert.deepEqual(filtrarDiferencias(d, { tipo: 'talla' }).map(x => x.id), ['a', 'c'])
  assert.deepEqual(filtrarDiferencias(d, { tipo: 'precio_sistema' }).map(x => x.id), ['b'])
  const sinPrecio = diferenciasDeCaptura(quitarDiferenciaPrecio(filas, 'p1', 1450))
  assert.deepEqual(sinPrecio.map(x => x.id), ['a', 'b', 'c'])
})

test('medidaTexto', () => {
  assert.equal(medidaTexto({ medida_ancho: 12, medida_alto: 30 }), '12 × 30 cm')
  assert.equal(medidaTexto({ medida_ancho: '12' }), '12 cm')
  assert.equal(medidaTexto({}), null)
})

test('opcionesFrecuentes: solo valores repetidos y sin basura de la foto, del más usado al menos usado', async () => {
  const { opcionesFrecuentes } = await import('./diferenciaCapturas.js')
  const v = ['CH', 'CH', 'CH', 'G', 'G', 'G', 'G', 'XG', 'XG', 'color) ROJO (4)', 'color) ROJO (4)', 'color) ROJO (4)', 'ESTE PRECIO', 'ESTE PRECIO', 'ESTE PRECIO', 'por pz', 'por pz', 'por pz', null, '']
  assert.deepEqual(opcionesFrecuentes(v), ['G', 'CH'])
  assert.deepEqual(opcionesFrecuentes(v, 2), ['G', 'CH', 'XG'])
})
