// node --test src/lib/plataforma/tarifasPedido.test.mjs
// Los precios son los de la hoja del dueño (zapatos y tenis ortopédicos, diabéticos, arreglos, plantillas y otros): si cambia la hoja, cambia la migración 338 y esta prueba.
import test from 'node:test'
import assert from 'node:assert/strict'
import { familiasDisponibles, conceptosDe, pideTalla, variantesDe, buscarTarifa, precioDeTarifa, esCotizable, importeTarifa, descripcionDe, tallaEnRango, rangoTalla, tipoDeFamilia, CASO_ABIERTO } from './tarifasPedido.js'

const T = []
let o = 0
const add = (familia, concepto, variante, d, h, precio, extra = {}) => T.push({ id: `t${++o}`, familia, concepto, variante, talla_desde: d, talla_hasta: h, unidad: 'pieza', precio, liquida_100: false, orden: o, activa: true, ...extra })
for (const [d, h, a, b, c, e] of [[12, 14, 1750, 2350, 1970, 2570], [14.5, 17, 1850, 2450, 1970, 2570], [17.5, 21.5, 1950, 2550, 2040, 2640], [22, 25.5, 1980, 2580, 2080, 2680], [26, 28, 2100, 2700, null, null], [28.5, 30, 2100, 2700, null, null]]) {
  add('zapato_ortopedico', 'Zapato o tenis ortopédico', 'sin_adaptaciones', d, h, a); add('zapato_ortopedico', 'Zapato o tenis ortopédico', 'con_adaptaciones', d, h, b)
  if (c != null) { add('zapato_ortopedico', 'Zapato o tenis ortopédico', 'horma_inversa', d, h, c); add('zapato_ortopedico', 'Zapato o tenis ortopédico', 'horma_inversa_adaptaciones', d, h, e) }
}
for (const [d, h, a, b] of [[22, 24, 2300, 4600], [24.5, 25.5, 2300, 4600], [26, 28, 2950, 4800], [28.5, 30, 2950, 4800]]) {
  add('zapato_diabetico', 'Zapato para diabético', 'estandar', d, h, a); add('zapato_diabetico', 'Zapato para diabético', 'medidas_especiales', d, h, b)
}
add('arreglo', 'Virón y cuña', null, null, null, 600); add('arreglo', 'Compenso por centímetro', null, null, null, 750, { unidad: 'centimetro' }); add('arreglo', 'Cambio de suelas', null, null, null, 950)
add('plantilla', 'Plantilla de pelite', null, null, null, 1950); add('plantilla', 'Alce por centímetro', null, null, null, 500, { unidad: 'centimetro' })
add('otro', 'Plantilla con receta', null, null, null, null, { liquida_100: true }); add('otro', CASO_ABIERTO, null, null, null, null)

test('zapato ortopédico talla 26 con adaptaciones = $2,700; sin adaptaciones = $2,100 (la hoja del dueño)', () => {
  assert.equal(precioDeTarifa(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'con_adaptaciones', talla: 26 })), 2700)
  assert.equal(precioDeTarifa(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'sin_adaptaciones', talla: 26 })), 2100)
  assert.equal(precioDeTarifa(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'sin_adaptaciones', talla: 13 })), 1750)
})

test('los límites de cada rango pertenecen a su rango (14 es del primero, 14.5 del segundo)', () => {
  const p = talla => precioDeTarifa(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'sin_adaptaciones', talla }))
  assert.equal(p(12), 1750); assert.equal(p(14), 1750); assert.equal(p(14.5), 1850); assert.equal(p(17), 1850); assert.equal(p(17.5), 1950)
  assert.equal(p(21.5), 1950); assert.equal(p(22), 1980); assert.equal(p(25.5), 1980); assert.equal(p(26), 2100); assert.equal(p(28), 2100); assert.equal(p(28.5), 2100); assert.equal(p(30), 2100)
  assert.equal(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'sin_adaptaciones', talla: 11.5 }), null, 'fuera de la hoja no hay precio')
  assert.equal(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'sin_adaptaciones', talla: 30.5 }), null)
  assert.equal(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'sin_adaptaciones', talla: null }), null, 'sin talla no hay precio')
})

test('horma inversa solo existe hasta la talla 25.5; de la 26 en adelante «no aplica»', () => {
  assert.deepEqual(variantesDe(T, 'zapato_ortopedico', 'Zapato o tenis ortopédico', 24), ['sin_adaptaciones', 'con_adaptaciones', 'horma_inversa', 'horma_inversa_adaptaciones'])
  assert.deepEqual(variantesDe(T, 'zapato_ortopedico', 'Zapato o tenis ortopédico', 27), ['sin_adaptaciones', 'con_adaptaciones'])
  assert.equal(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'horma_inversa', talla: 27 }), null)
  assert.equal(precioDeTarifa(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'horma_inversa_adaptaciones', talla: 23 })), 2680)
})

test('zapato para diabético: estándar $2,300 / medidas especiales $4,600 (22–25.5) y $2,950 / $4,800 (26–30)', () => {
  const p = (variante, talla) => precioDeTarifa(buscarTarifa(T, { familia: 'zapato_diabetico', concepto: 'Zapato para diabético', variante, talla }))
  assert.equal(p('estandar', 23), 2300); assert.equal(p('medidas_especiales', 25), 4600); assert.equal(p('estandar', 27), 2950); assert.equal(p('medidas_especiales', 29), 4800)
  assert.equal(buscarTarifa(T, { familia: 'zapato_diabetico', concepto: 'Zapato para diabético', variante: 'estandar', talla: 20 }), null, 'el diabético empieza en la talla 22')
})

test('arreglos y plantillas no piden talla; los que se cobran por centímetro multiplican por la cantidad', () => {
  assert.equal(pideTalla(T, 'arreglo', 'Virón y cuña'), false); assert.equal(pideTalla(T, 'zapato_ortopedico', 'Zapato o tenis ortopédico'), true)
  assert.equal(precioDeTarifa(buscarTarifa(T, { familia: 'arreglo', concepto: 'Virón y cuña' })), 600)
  const compenso = buscarTarifa(T, { familia: 'arreglo', concepto: 'Compenso por centímetro' })
  assert.equal(importeTarifa(compenso, 2), 1500, '2 cm × $750')
  assert.equal(importeTarifa(buscarTarifa(T, { familia: 'plantilla', concepto: 'Alce por centímetro' }), 1.5), 750)
  assert.equal(descripcionDe(compenso, { cantidad: 2 }), 'Compenso por centímetro · 2 cm')
})

test('caso abierto y «liquida al 100 %»: sin precio, lo fija el propietario', () => {
  const abierto = buscarTarifa(T, { familia: 'otro', concepto: CASO_ABIERTO })
  assert.equal(esCotizable(abierto), true); assert.equal(importeTarifa(abierto, 1), null)
  const receta = buscarTarifa(T, { familia: 'otro', concepto: 'Plantilla con receta' })
  assert.equal(receta.liquida_100, true); assert.equal(esCotizable(receta), true)
  assert.equal(esCotizable(buscarTarifa(T, { familia: 'arreglo', concepto: 'Cambio de suelas' })), false)
})

test('familias, conceptos y descripción de la partida', () => {
  assert.deepEqual(familiasDisponibles(T), ['zapato_ortopedico', 'zapato_diabetico', 'arreglo', 'plantilla', 'otro'])
  assert.deepEqual(conceptosDe(T, 'arreglo'), ['Virón y cuña', 'Compenso por centímetro', 'Cambio de suelas'])
  assert.equal(descripcionDe(buscarTarifa(T, { familia: 'zapato_ortopedico', concepto: 'Zapato o tenis ortopédico', variante: 'con_adaptaciones', talla: 26 }), { talla: 26 }), 'Zapato o tenis ortopédico · talla 26 · Con adaptaciones')
  assert.equal(rangoTalla({ talla_desde: 22, talla_hasta: 25.5 }), '22 – 25.5'); assert.equal(tallaEnRango({ talla_desde: 22, talla_hasta: 25.5 }, 25.6), false)
  assert.deepEqual(['zapato_ortopedico', 'zapato_diabetico', 'plantilla', 'arreglo', 'otro'].map(tipoDeFamilia), ['zapato', 'zapato', 'plantilla', 'aditamento', 'otro'])
  const baja = [{ ...T[0], activa: false }]
  assert.deepEqual(familiasDisponibles(baja), [], 'una tarifa desactivada no se ofrece')
})
