import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizarTexto, tituloEspanol, erroresOrtografia, corregirOrtografia, nombreEspanol, limpiarNombre, gtinValido, estadoCodigo, sugerirCodigo, candidatosPrecio, elegirPrecio } from './textoProducto.js'

test('normaliza sin acentos ni mayúsculas', () => {
  assert.equal(normalizarTexto('Muñequera  ELÁSTICA / Wrist'), 'munequera elastica wrist')
})

test('tipo título en español, respetando códigos, tallas y unidades', () => {
  assert.equal(tituloEspanol('RODILLERA PARA DOLOR DE RODILLA 12CM'), 'Rodillera para Dolor de Rodilla 12cm')
  assert.equal(tituloEspanol('MUÑEQUERA WT-025 talla M'), 'Muñequera WT-025 Talla M')
})

test('ortografía: casos reales de producción (GRUDUADO, paea)', () => {
  assert.deepEqual(erroresOrtografia('PLANTILLA GRUDUADO paea pie'), [{ palabra: 'GRUDUADO', sugerencia: 'graduado' }, { palabra: 'paea', sugerencia: 'para' }])
  assert.equal(corregirOrtografia('PLANTILLA GRUDUADO paea pie'), 'PLANTILLA GRADUADO para pie')
  assert.deepEqual(erroresOrtografia('Rodillera elástica para dolor'), [], 'sin falsos positivos en un nombre correcto')
  assert.deepEqual(erroresOrtografia('Rodilera'), [{ palabra: 'Rodilera', sugerencia: 'rodillera' }])
  assert.deepEqual(erroresOrtografia('Adlon Medix'), [], 'marcas desconocidas no se tocan')
})

test('nombre en español: bilingüe toma el español; solo inglés se traduce y guarda el original', () => {
  assert.deepEqual(nombreEspanol('Muñequera / Wrist Support'), { nombre: 'Muñequera', original: null })
  assert.deepEqual(nombreEspanol('WRIST SUPPORT | MUÑEQUERA'), { nombre: 'MUÑEQUERA', original: null })
  assert.deepEqual(nombreEspanol('Wrist Support'), { nombre: 'Muñequera', original: 'Wrist Support', traducido: true })
  assert.equal(nombreEspanol('Heel spur gel pads for the feet').traducir, true, 'sin frase conocida no se inventa: se marca para traducir')
  const x = nombreEspanol('Bunion night splint for the toe')
  assert.equal(x.original, 'Bunion night splint for the toe')
  const l = limpiarNombre('PLANTILLA GRUDUADO / GRADUATED INSOLE')
  assert.equal(l.nombre, 'Plantilla Graduado'); assert.equal(l.original, null); assert.equal(l.correcciones.length, 1)
})

test('código: EAN-13 y UPC-A válidos; el UPC de Adlon (12 dígitos) es correcto', () => {
  assert.equal(gtinValido('7501031311309'), true)
  assert.equal(gtinValido('036000291452'), true)
  assert.equal(gtinValido('036000291453'), false)
  assert.deepEqual(estadoCodigo('036000291452'), { estado: 'valido', tipo: 'UPC-A' })
  assert.deepEqual(estadoCodigo('INT-0001', 'PROV-INT-0001'), { estado: 'interno', tipo: 'Interno' })
  assert.equal(estadoCodigo('SC-675').estado, 'sku')
  assert.equal(estadoCodigo('12345').estado, 'por_confirmar')
})

test('código: PROV-502276687471 perdió el 7 inicial (sus hermanos empiezan con 750227668)', () => {
  const cuerpo = '750227668747'
  const bueno = cuerpo + ((10 - ([...cuerpo].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10)
  const roto = bueno.slice(1)   // 12 dígitos sin el 7
  assert.equal(gtinValido(roto) && roto.length === 12, false, 'el de 12 no valida como UPC-A')
  const hermanos = ['7502276681233', '7502276682001'].map(h => h.slice(0, 12) + ((10 - ([...h.slice(0, 12)].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10))
  const s = sugerirCodigo(roto, hermanos)
  assert.equal(s.sugerencia, bueno)
  assert.match(s.motivo, /falta el 7 inicial/)
  assert.equal(sugerirCodigo('7501031311309', hermanos), null, 'un código válido no se toca')
})

test('precio: el caso de la muñequera — $650 escrito a mano gana a «WT-025»', () => {
  const r = elegirPrecio(candidatosPrecio('MUÑEQUERA / WRIST SUPPORT\nModelo WT-025\nTalla M\n$650'))
  assert.equal(r.monto, 650); assert.equal(r.confianza, 'alta'); assert.equal(r.pendiente, false)
  // sin signo de pesos: el número del modelo NUNCA es candidato
  assert.ok(!candidatosPrecio('MUÑEQUERA WT-025').some(c => c.monto === 25))
  assert.ok(!candidatosPrecio('Rodillera 20% descuento talla 28 12cm 7501031311309').length, 'porcentaje, talla, medida y código no son precio')
})

test('precio: dos candidatos o baja confianza = pendiente de revisión (no se asigna)', () => {
  const dos = elegirPrecio(candidatosPrecio('$350\n$420'))
  assert.equal(dos.monto, null); assert.equal(dos.pendiente, true); assert.match(dos.motivo, /2 posibles precios/)
  const suelto = elegirPrecio(candidatosPrecio('Tobillera ajustable 185 neopreno'))
  assert.equal(suelto.monto, null); assert.equal(suelto.confianza, 'baja')
  const etiqueta = elegirPrecio(candidatosPrecio('Tobillera\n185'))
  assert.equal(etiqueta.monto, 185); assert.equal(etiqueta.confianza, 'media', 'el número solo en su renglón (etiqueta adherible) se toma, por confirmar')
  assert.equal(elegirPrecio(candidatosPrecio('')).confianza, 'ninguna')
  assert.equal(elegirPrecio(candidatosPrecio('Precio: 1,250.00')).monto, 1250)
})
