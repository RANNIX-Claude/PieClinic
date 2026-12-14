import test from 'node:test'
import assert from 'node:assert/strict'
import { acomodarMayusculas, codigosDeTexto, nombresSugeridos, ean13Valido, preciosDeTexto, generarCodigoInterno } from './ocrProducto.js'

test('acomodarMayusculas baja el todo-mayúsculas y respeta el resto', () => {
  assert.equal(acomodarMayusculas('CREMA HIDRATANTE'), 'Crema hidratante')
  assert.equal(acomodarMayusculas('Crema Podal 50 g'), 'Crema Podal 50 g')
})
test('ean13Valido', () => {
  assert.equal(ean13Valido('7501031311309'), true)
  assert.equal(ean13Valido('7501031311308'), false)
})
test('codigosDeTexto junta dígitos separados y pone primero el EAN-13 válido', () => {
  const r = codigosDeTexto('LOTE 12345678\n7 501031 311309\nTel 55 1234 5678')
  assert.equal(r[0], '7501031311309')
  assert.ok(r.includes('12345678'))
})
test('nombresSugeridos prefiere el texto grande y seguro e ignora el ruido', () => {
  const lineas = [
    { text: 'Contenido neto 50 g', confidence: 90, altura: 14 },
    { text: 'CREMA PODAL', confidence: 92, altura: 60 },
    { text: 'Hidratante intensiva', confidence: 88, altura: 40 },
    { text: 'Lote 2345 Cad 12/27', confidence: 80, altura: 12 },
    { text: '7501031311309', confidence: 95, altura: 30 },
  ]
  const r = nombresSugeridos(lineas)
  assert.equal(r[0], 'Crema podal')
  assert.equal(r[1], 'Crema podal Hidratante intensiva')
  assert.ok(!r.some(n => /contenido|lote|7501/i.test(n)))
})
test('nombresSugeridos sin texto legible devuelve vacío', () => {
  assert.deepEqual(nombresSugeridos([{ text: '..', confidence: 30, altura: 20 }]), [])
  assert.deepEqual(nombresSugeridos(undefined), [])
})

test('preciosDeTexto lee el precio con signo de pesos y no confunde lotes ni códigos', () => {
  assert.deepEqual(preciosDeTexto('CREMA PODAL\n$ 185\nLote 2345\n7501031311309').map(p => p.monto), [185])
  assert.equal(preciosDeTexto('$1250.50')[0].monto, 1250.5)
  assert.equal(preciosDeTexto('Precio $1,250')[0].monto, 1250)
  assert.deepEqual(preciosDeTexto('Lote 2345\n7501031311309'), [])
  assert.equal(preciosDeTexto('Tobillera\n185')[0].monto, 185)
  assert.equal(preciosDeTexto('350 pesos')[0].monto, 350)
})
test('generarCodigoInterno da un EAN-13 válido que empieza con 2', () => {
  for (const semilla of [1, 123456789, Date.now()]) {
    const c = generarCodigoInterno(semilla, () => 0.5)
    assert.match(c, /^2\d{12}$/); assert.equal(ean13Valido(c), true)
  }
})
test('codigosDeTexto también reconoce códigos alfanuméricos de proveedor', () => {
  const r = codigosDeTexto('Collarín cervical\nSKU: T0COC05-3\nModelo SC-675')
  assert.ok(r.includes('T0COC05-3'))
  assert.ok(r.includes('SC-675'))
  assert.ok(!r.includes('COLLARÍN'))
})

test('nombresSugeridos prefiere el renglón en español cuando el empaque trae inglés y español', () => {
  const r = nombresSugeridos([
    { text: 'MAGNETIC SHOULDER SUPPORT', confidence: 92, altura: 44 },
    { text: 'SOPORTE PARA HOMBRO CON MAGNETICO', confidence: 88, altura: 30 },
  ])
  assert.match(r[0], /soporte para hombro/i)
})

import { atributosDeTexto, descripcionDeLineas, combinarLecturas } from './ocrProducto.js'
import { candidatosPrecio } from './textoProducto.js'
test('atributosDeTexto: talla, color y modelo de una etiqueta', () => {
  assert.deepEqual(atributosDeTexto('RODILLERA AJUSTABLE\nTalla: Mediana\nColor: Negro\nModelo: RK-200'), { talla: 'M', color: 'Negro', modelo: 'RK-200' })
  assert.equal(atributosDeTexto('Talla: G').talla, 'G')
  assert.equal(atributosDeTexto('SIZE: XL').talla, 'XG')
  assert.equal(atributosDeTexto('Talla chica').talla, 'CH')
  assert.equal(atributosDeTexto('TALLA ÚNICA').talla, 'Única')
  assert.equal(atributosDeTexto('Talla 27').talla, '27')
  assert.equal(atributosDeTexto('Color beige').color, 'Beige')
  assert.deepEqual(atributosDeTexto('crema hidratante 200 ml'), { talla: null, color: null, modelo: null })
})
test('descripcionDeLineas: junta renglones en español, sin precios ni repetidos', () => {
  const d = descripcionDeLineas(['RODILLERA AJUSTABLE DE NEOPRENO', 'Adjustable knee support for pain relief', '$450.00', 'Rodillera ajustable de neopreno', 'Soporte lateral con soporte'])
  assert.ok(d.includes('Rodillera ajustable de neopreno') && !d.includes('$') && !/knee support/i.test(d))
})
test('combinarLecturas: TODO sale de la primera foto; de las demás solo el código (regla del dueño)', () => {
  const frente = { nombres: ['MUÑEQUERA / WRIST SUPPORT'], candidatos: candidatosPrecio('MUÑEQUERA\nModelo WT-025\n$650'), atributos: { talla: null, color: 'Negro', modelo: 'WT-025' }, codigos: [], lineas: [], todas: [] }
  const atras = { nombres: ['Otro'], candidatos: candidatosPrecio('$399'), atributos: { talla: 'M', color: null, modelo: 'X-1' }, codigos: ['7501031311309'], texto: 'precio $399' }
  const r = combinarLecturas(frente, [atras])
  assert.equal(r.nombre, 'Muñequera'); assert.equal(r.precio.monto, 650, 'el precio es el de la primera foto, nunca el de la vuelta')
  assert.equal(r.talla, null, 'la talla de la vuelta no se toma'); assert.equal(r.modelo, 'WT-025'); assert.equal(r.color, 'Negro')
  assert.deepEqual(r.codigo, { valor: '7501031311309', fuente: 'otra foto' }, 'de la vuelta solo el código')
  const sinPrecio = combinarLecturas({ ...frente, candidatos: candidatosPrecio('MUÑEQUERA WT-025') }, [atras])
  assert.equal(sinPrecio.precio.monto, null, 'si la primera no trae precio, no se busca en las otras')
  assert.ok(sinPrecio.revision.some(x => x.campo === 'precio_pendiente'))
  const choca = combinarLecturas({ ...frente, codigos: ['036000291452'] }, [atras])
  assert.equal(choca.codigo.valor, '036000291452', 'manda el código de la primera'); assert.ok(choca.revision.some(x => x.campo === 'codigo'))
  const ingles = combinarLecturas({ ...frente, nombres: ['WRIST SUPPORT'] }, [])
  assert.equal(ingles.nombre, 'Muñequera'); assert.equal(ingles.nombreOriginal, 'WRIST SUPPORT'); assert.ok(ingles.revision.some(x => x.campo === 'nombre_original'))
})
