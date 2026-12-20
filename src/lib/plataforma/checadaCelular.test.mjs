// Pruebas de la lógica del marcaje desde el celular (fase 2). Corren con: node --test src/lib/plataforma/checadaCelular.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { siguientesOperaciones, estadoUbicacion, nuevaMarca, encolar, leerCola, guardarCola, parametrosRpc, tipoErrorEnvio } from './checadaCelular.js'

test('secuencia: solo ofrece el siguiente paso válido', () => {
  assert.deepEqual(siguientesOperaciones([]), ['entrada'])
  assert.deepEqual(siguientesOperaciones(['entrada']), ['salida_comida', 'salida'])
  assert.deepEqual(siguientesOperaciones(['entrada', 'salida_comida']), ['regreso_comida'])
  assert.deepEqual(siguientesOperaciones(['entrada', 'salida_comida', 'regreso_comida']), ['salida'])
  assert.deepEqual(siguientesOperaciones(['entrada', 'salida']), [])
})

test('ubicación: dentro, fuera o sin ubicación', () => {
  assert.equal(estadoUbicacion({ distancia_m: 12, radio_m: 80 }), 'dentro')
  assert.equal(estadoUbicacion({ distancia_m: 489, radio_m: 80 }), 'fuera')
  assert.equal(estadoUbicacion({ distancia_m: null }), 'sin_ubicacion')
  assert.equal(estadoUbicacion({ distancia_m: 10, sin_ubicacion: true }), 'sin_ubicacion')
})

test('cola: encolar no duplica y guardar/leer es tolerante', () => {
  const m = nuevaMarca({ operacion: 'entrada', id: 'x1' })
  assert.equal(encolar([m], m).length, 1)
  assert.equal(encolar([], m).length, 1)
  const almacen = new Map()
  const fake = { getItem: k => almacen.get(k) ?? null, setItem: (k, v) => almacen.set(k, v) }
  guardarCola(fake, [m])
  assert.equal(leerCola(fake)[0].operacion, 'entrada')
  almacen.set('pc.checadas.pendientes', '{roto')
  assert.deepEqual(leerCola(fake), [])
})

test('parámetros de la RPC llevan la hora del teléfono y el indicador de diferida', () => {
  const m = nuevaMarca({ operacion: 'salida_comida', latitud: 19.4, longitud: -99.1, precision_m: 8, id: 'x2' })
  const p = parametrosRpc(m, { diferida: true })
  assert.equal(p.p_operacion, 'salida_comida')
  assert.equal(p.p_diferida, true)
  assert.ok(p.p_capturada_en)
})

test('error de envío: sin señal se queda en cola; rechazo de la base se descarta', () => {
  assert.equal(tipoErrorEnvio(null), 'ok')
  assert.equal(tipoErrorEnvio({ code: 'SIN_CONEXION' }), 'sin_señal')
  assert.equal(tipoErrorEnvio({ code: 'PF409', message: 'no puedes registrar' }), 'rechazada')
})
