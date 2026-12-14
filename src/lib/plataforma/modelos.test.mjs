import test from 'node:test'
import assert from 'node:assert/strict'
import { skuVariante, abrevVariante, nombreVariante, generarVariantes, compararTallas, ordenarTallas, validarAlta, agruparModelos, filtrarVariantes, matrizColorTalla, textoExistencia, totalVariante, rangoPrecios, unicos } from './modelos.js'

test('SKU: modelo, color a 3 letras y talla; sin acentos ni símbolos', () => {
  assert.equal(skuVariante('CONFORT 100', 'Negro', '26'), 'CONFORT100-NEG-26')
  assert.equal(skuVariante('Pisada-X', 'Café oscuro', '26.5'), 'PISADAX-CAF-26-5')
  assert.equal(skuVariante('P1', null, 'CH'), 'P1-CH')
  assert.equal(skuVariante('P1', 'Azul', null), 'P1-AZU')
  assert.equal(abrevVariante('Ñandú', 3), 'NAN')
})

test('nombre de la variante', () => {
  assert.equal(nombreVariante('Zapato Confort', 'Negro', '26'), 'Zapato Confort · Negro · 26')
  assert.equal(nombreVariante('Plantilla', null, '27'), 'Plantilla · 27')
})

test('tallas: números de menor a mayor, letras en su escala, letras antes que números', () => {
  assert.deepEqual(ordenarTallas(['27', '26', '26.5', 'G', 'CH', 'M', 'XG', '25']), ['CH', 'M', 'G', 'XG', '25', '26', '26.5', '27'])
  assert.ok(compararTallas('9', '10') < 0)
})

test('genera color × talla con SKU únicos aunque dos colores se abrevien igual', () => {
  const v = generarVariantes({ codigo: 'ZC1', ejeColor: true, ejeTalla: true, colores: ['Azul rey', 'Azul marino', 'azul rey'], tallas: ['26', '25'] })
  assert.equal(v.length, 4)                                        // 2 colores (sin repetir) × 2 tallas
  assert.deepEqual(v.map(x => x.talla), ['25', '26', '25', '26'])
  assert.equal(new Set(v.map(x => x.sku)).size, 4)
  assert.ok(v.some(x => x.sku === 'ZC1-AZU-25-2'))                 // el segundo «Azu» lleva sufijo
})

test('genera respetando SKU existentes y ejes', () => {
  const v = generarVariantes({ codigo: 'PL', ejeColor: false, ejeTalla: true, tallas: ['CH', 'M'], existentes: new Set(['pl-m']) })
  assert.deepEqual(v.map(x => x.sku), ['PL-CH', 'PL-M-2'])
  assert.equal(v[0].color, null)
})

test('valida el alta', () => {
  const ok = [{ color: 'Negro', talla: '26', sku: 'A-NEG-26' }]
  assert.deepEqual(validarAlta({ codigo: 'A', nombre: 'Zapato', ejeColor: true, ejeTalla: true, precioBase: '1200' }, ok), [])
  assert.ok(validarAlta({ codigo: '', nombre: '', ejeColor: false, ejeTalla: false }, []).length >= 4)
  assert.ok(validarAlta({ codigo: 'A', nombre: 'Z', ejeColor: true }, [{ sku: 'X' }, { sku: 'x' }]).some(m => /repetido/.test(m)))
  assert.ok(validarAlta({ codigo: 'A', nombre: 'Z', ejeColor: true, precioBase: '-3' }, ok).some(m => /precio base/.test(m)))
})

const fila = o => ({ modelo_id: 'm1', modelo_codigo: 'ZC1', modelo_nombre: 'Zapato Confort', marca: 'Pie', categoria: 'Calzado', producto_id: 'p1', sku: 'ZC1-NEG-26', codigo_barras: '2900000000011', color: 'Negro', talla: '26',
  nombre: 'Zapato Confort · Negro · 26', precio_lista: '1200', precio_hereda: true, sede_id: 's1', sede_nombre: 'Centenario', existencia: '3', minimo: '1', maximo: '6', ubicacion: 'A1', ...o })
const filas = [
  fila({}), fila({ sede_id: 's2', sede_nombre: 'Valle de Chalco', existencia: '7' }),
  fila({ producto_id: 'p2', sku: 'ZC1-NEG-27', talla: '27', existencia: '0' }), fila({ producto_id: 'p2', sku: 'ZC1-NEG-27', talla: '27', sede_id: 's2', sede_nombre: 'Valle de Chalco', existencia: '2' }),
  fila({ producto_id: 'p3', sku: 'ZC1-BEI-26', color: 'Beige', precio_lista: '1300', precio_hereda: false, sede_id: 's1', existencia: '4' }),
  fila({ producto_id: 'p4', sku: 'ZC1-BEI-27', color: 'Beige', talla: '27', sede_id: null, sede_nombre: null, existencia: null, minimo: null, maximo: null, ubicacion: null }),   // variante sin sucursal
]

test('agrupa en un modelo con sus sucursales y variantes ordenadas', () => {
  const g = agruparModelos(filas)
  assert.equal(g.length, 1)
  assert.equal(g[0].variantes.length, 4)
  assert.deepEqual(g[0].sedes.map(s => s.nombre), ['Centenario', 'Valle de Chalco'])
  assert.deepEqual(g[0].variantes.map(v => v.sku), ['ZC1-BEI-26', 'ZC1-BEI-27', 'ZC1-NEG-26', 'ZC1-NEG-27'])
  const neg26 = g[0].variantes.find(v => v.sku === 'ZC1-NEG-26')
  assert.deepEqual(neg26.porSede, { s1: 3, s2: 7 }); assert.equal(neg26.maximos.s1, 6); assert.equal(neg26.precio, 1200); assert.equal(totalVariante(neg26), 10)
  assert.equal(g[0].variantes.find(v => v.sku === 'ZC1-BEI-27').porSede.s1, undefined)
})

test('un producto sin modelo es su propio grupo', () => {
  const g = agruparModelos([fila({ modelo_id: null, modelo_codigo: 'PC0011', producto_id: 'x', sku: 'PC0011', color: null, talla: null })])
  assert.equal(g[0].clave, 'p:x'); assert.equal(g[0].codigo, 'PC0011')
})

test('texto de existencia por sucursal como lo quiere el dueño', () => {
  const g = agruparModelos(filas)[0]
  const neg26 = g.variantes.find(v => v.sku === 'ZC1-NEG-26')
  assert.equal(textoExistencia(neg26, g.sedes), 'Negro 26: 3 en Centenario + 7 en Valle de Chalco')
  assert.equal(textoExistencia(g.variantes.find(v => v.sku === 'ZC1-BEI-27'), g.sedes), 'Beige 27: sin existencia')
})

test('filtros por sucursal, color, talla y existencia', () => {
  const g = agruparModelos(filas)[0]
  assert.equal(filtrarVariantes(g.variantes, { color: 'Negro' }).length, 2)
  assert.equal(filtrarVariantes(g.variantes, { talla: '27' }).length, 2)
  assert.equal(filtrarVariantes(g.variantes, { sedeId: 's2' }).length, 2)               // solo las que se manejan en Chalco
  assert.equal(filtrarVariantes(g.variantes, { sedeId: 's1', soloConExistencia: true }).length, 2)   // Negro 26 y Beige 26
  assert.equal(filtrarVariantes(g.variantes, { color: 'Beige', talla: '27' }).length, 1)
})

test('matriz colores × tallas con totales, por red o por sucursal', () => {
  const g = agruparModelos(filas)[0]
  const m = matrizColorTalla(g.variantes)
  assert.deepEqual(m.colores, ['Beige', 'Negro']); assert.deepEqual(m.tallas, ['26', '27'])
  assert.equal(m.totalColor('Negro'), 12); assert.equal(m.totalTalla('26'), 14); assert.equal(m.total, 16)
  const c = matrizColorTalla(g.variantes, 's2')
  assert.equal(c.total, 9); assert.equal(c.celda('Negro', '26').porSede.s2, 7)
})

test('rango de precios y valores únicos', () => {
  assert.deepEqual(rangoPrecios(agruparModelos(filas)[0].variantes), { min: 1200, max: 1300 })
  assert.equal(rangoPrecios([{ precio: null }]), null)
  assert.deepEqual(unicos(['Negro', ' negro ', 'Beige', '']), ['Negro', 'Beige'])
})
