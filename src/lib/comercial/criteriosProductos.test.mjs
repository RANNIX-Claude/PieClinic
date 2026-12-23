import { test } from 'node:test'
import assert from 'node:assert/strict'
import { busquedaRapida, CRITERIOS_VACIOS, sugerirTipo, metricas, filtrar, opcionesCascada, aplicados, desdeURL, aURL } from './criteriosProductos.js'

const P = [
  { id: 1, nombre: 'Rodillera articulada', categoria: 'Rodilla', marca: 'Medipar', color: 'Negro', talla: 'UNIVERSAL', estado: 'activo', precio_lista: 450 },
  { id: 2, nombre: 'Rodillera elástica', categoria: 'Rodilla', marca: 'Medipar', color: 'Beige', talla: 'M', estado: 'activo', precio_lista: 0 },
  { id: 3, nombre: 'Férula de codo', categoria: 'Férulas', marca: 'Life', color: 'Negro', talla: 'UNIVERSAL', estado: 'pausado', precio_lista: 300, precio_por_sede: true },
  { id: 4, nombre: 'Media de compresión', categoria: 'Medias de compresión', marca: 'Life', color: 'Beige', talla: 'G', estado: 'provisional', precio_lista: 820 },
]
const EX = { 1: 5, 2: 0, 3: 2, 4: 0 }
const SEDE = { 1: 0, 3: 2 }
const PROV = { 1: ['Ortopedia del Norte'], 2: ['Ortopedia del Norte', 'Distribuidora Sur'], 4: ['Distribuidora Sur'] }
const ctx = { existencia: p => EX[p.id], existenciaSede: p => SEDE[p.id] ?? 0, proveedores: p => PROV[p.id] ?? [] }
const C = o => ({ ...CRITERIOS_VACIOS, ...o })
const ids = c => filtrar(P, c, ctx).map(p => p.id)

test('por omisión deja fuera solo los pausados', () => assert.deepEqual(ids(C()), [1, 2, 4]))
test('texto: todas las palabras, sin acentos ni mayúsculas, en cualquier campo', () => {
  assert.deepEqual(ids(C({ texto: 'rodi uni' })), [1])
  assert.deepEqual(ids(C({ texto: 'FERULA', estatus: '' })), [3])
  assert.deepEqual(ids(C({ texto: 'medipar beige' })), [2])
})
test('línea, marca, color y talla combinados', () => {
  assert.deepEqual(ids(C({ linea: 'rodilla', color: 'negro' })), [1])
  assert.deepEqual(ids(C({ marca: 'Life', estatus: '' })), [3, 4])
})
test('estatus', () => {
  assert.deepEqual(ids(C({ estatus: 'pausado' })), [3])
  assert.deepEqual(ids(C({ estatus: 'provisional' })), [4])
  assert.deepEqual(ids(C({ estatus: '' })), [1, 2, 3, 4])
})
test('existencia total y en la sucursal activa', () => {
  assert.deepEqual(ids(C({ existencia: 'con', estatus: '' })), [1, 3])
  assert.deepEqual(ids(C({ existencia: 'sin' })), [2, 4])
  assert.deepEqual(ids(C({ existencia: 'sede', estatus: '' })), [3])
})
test('precio de lista y rango', () => {
  assert.deepEqual(ids(C({ precio: 'sin' })), [2])
  assert.deepEqual(ids(C({ precioMin: '400', precioMax: '900' })), [1, 4])
  assert.deepEqual(ids(C({ precioSede: 'si', estatus: '' })), [3])
})
test('opciones en cascada: solo valores que existen dentro de los demás criterios, con conteo', () => {
  const tallas = opcionesCascada(P, C({ texto: 'rodi' }), ctx, 'talla')
  assert.deepEqual(tallas, [{ valor: 'M', n: 1 }, { valor: 'UNIVERSAL', n: 1 }])
  // La propia lista no se filtra a sí misma: con talla elegida siguen apareciendo las demás tallas de lo que queda.
  assert.equal(opcionesCascada(P, C({ talla: 'M' }), ctx, 'talla').length, 3)
  // El valor elegido se conserva aunque ya no tenga productos.
  assert.deepEqual(opcionesCascada(P, C({ texto: 'media', linea: 'Rodilla' }), ctx, 'linea').find(o => o.valor === 'Rodilla'), { valor: 'Rodilla', n: 0 })
})
test('URL: ida y vuelta, y compatibilidad con ?categoria=', () => {
  const c = C({ texto: 'rodi', talla: 'UNIVERSAL', estatus: '' })
  const o = aURL(c)
  assert.deepEqual(o, { q: 'rodi', talla: 'UNIVERSAL', estatus: '' })
  assert.deepEqual(desdeURL(new URLSearchParams(o)), c)
  assert.equal(desdeURL(new URLSearchParams('categoria=Férulas')).linea, 'Férulas')
  assert.deepEqual(aplicados(C()), [])
})

test('proveedor: un producto con varios proveedores cuenta en cada uno, y las tallas se acotan a ese proveedor', () => {
  assert.deepEqual(ids(C({ proveedor: 'distribuidora sur' })), [2, 4])
  assert.deepEqual(opcionesCascada(P, C(), ctx, 'proveedor'), [{ valor: 'Distribuidora Sur', n: 2 }, { valor: 'Ortopedia del Norte', n: 2 }])
  assert.deepEqual(opcionesCascada(P, C({ proveedor: 'Ortopedia del Norte' }), ctx, 'talla').map(o => o.valor), ['M', 'UNIVERSAL'])
})
test('métricas del universo filtrado', () => {
  const m = metricas(filtrar(P, C(), ctx), { ...ctx, precio: p => p.precio_lista })
  assert.deepEqual(m, { productos: 3, conExistencia: 1, sinExistencia: 2, piezas: 5, sinPrecio: 1, valorVenta: 2250 })
})
test('departamento (catálogo de la organización) en cascada', () => {
  const D = { 1: 'Ortopedia', 2: 'Ortopedia', 3: 'Ortopedia', 4: 'Podología' }
  const cx = { ...ctx, departamento: p => D[p.id] }
  assert.deepEqual(filtrar(P, C({ departamento: 'podologia' }), cx).map(p => p.id), [4])
  assert.deepEqual(opcionesCascada(P, C({ marca: 'Medipar' }), cx, 'departamento'), [{ valor: 'Ortopedia', n: 2 }])
})

test('tipo de producto: filtro en cascada y sugerencia por nombre', () => {
  const PT = P.map(p => ({ ...p, tipo_producto: { 1: 'Rodillera', 2: 'Rodillera', 3: 'Férula', 4: 'Media de compresión' }[p.id] }))
  assert.deepEqual(filtrar(PT, C({ tipo: 'rodillera' }), ctx).map(p => p.id), [1, 2])
  assert.deepEqual(opcionesCascada(PT, C({ marca: 'Life' }), ctx, 'tipo').map(o => o.valor), ['Media de compresión'])
  const T = [
    { id: 'f', nombre: 'Faja', palabras_clave: ['faja', 'lumbar'], orden: 5 },
    { id: 'm', nombre: 'Media de compresión', palabras_clave: ['media', 'pantimedia', 'compresion'], orden: 13 },
    { id: 's', nombre: 'Silla de ruedas', palabras_clave: ['silla de ruedas'], orden: 1 },
    { id: 'x', nombre: 'Inactivo', palabras_clave: ['faja'], orden: 0, activo: false },
  ]
  assert.equal(sugerirTipo({ nombre: 'FAJA SACRO LUMBAR K-050' }, T).tipo.id, 'f')
  assert.equal(sugerirTipo({ nombre: 'Pantimedia dama transparente 8-15 mmHg' }, T).tipo.id, 'm')
  assert.equal(sugerirTipo({ nombre: 'Silla de Ruedas plegable' }, T).tipo.id, 's')
  assert.equal(sugerirTipo({ nombre: 'Intermedia desfajada' }, T), null)   // solo al inicio de palabra
  assert.equal(sugerirTipo({ nombre: 'Rodillera' }, T), null)
})

test('sugerencia: gana la palabra que aparece primero en el nombre; en empate, la más larga', () => {
  const T = [
    { id: 'r', nombre: 'Rodillera', palabras_clave: ['rodillera'], orden: 7 },
    { id: 'm', nombre: 'Media de compresión', palabras_clave: ['media', 'compresion'], orden: 13 },
    { id: 'c', nombre: 'Calzado', palabras_clave: ['bota', 'zapato'], orden: 15 },
    { id: 'w', nombre: 'Bota walker', palabras_clave: ['bota walker', 'walker'], orden: 24 },
    { id: 'k', nombre: 'Compresa', palabras_clave: ['compresa'], orden: 23 },
    { id: 'g', nombre: 'Cuidado del pie', palabras_clave: ['gel'], orden: 20 },
  ]
  assert.equal(sugerirTipo({ nombre: 'RODILLERA DEPORTIVA DE COMPRESIÓN Y AJUSTE EN 8' }, T).tipo.id, 'r')
  assert.equal(sugerirTipo({ nombre: 'BOTA WALKER NEUMÁTICA GRADUADA ALTA' }, T).tipo.id, 'w')
  assert.equal(sugerirTipo({ nombre: 'BOTA de piel' }, T).tipo.id, 'c')
  assert.equal(sugerirTipo({ nombre: 'COMPRESA DE GEL FRIO/CALIENTE' }, T).tipo.id, 'k')
})

test('búsqueda rápida: parte del nombre, plural, acentos, código de barras y SKU; el código exacto va primero', () => {
  const F = [
    { id: 1, nombre: 'Venda para rodillera', sku: 'V-1', codigo_barras: '7500330000001' },
    { id: 2, nombre: 'RODILLERA ELÁSTICA', sku: '0331', codigo_barras: '7502276682340', talla: 'MD' },
    { id: 3, nombre: 'Protector de ducha', sku: '0330', codigo_barras: '7502276682339' },
    { id: 4, nombre: 'Talón de gel', sku: 'T-4' },
  ]
  const ids = t => busquedaRapida(F, t).map(p => p.id)
  assert.deepEqual(ids('rodill'), [2, 1])
  assert.deepEqual(ids('Rodilleras'), [2, 1])
  assert.deepEqual(ids('elastica rodillera'), [2])
  assert.deepEqual(ids('talones'), [4])
  assert.deepEqual(ids('0330'), [3, 1])
  assert.deepEqual(ids('7502276682339'), [3])
  assert.deepEqual(ids('750227'), [2, 3])
  assert.deepEqual(ids('zapato'), [])
  assert.equal(busquedaRapida(F, '  '), F)
})

test('búsqueda rápida de Caja: las palabras cuentan desde su inicio, los códigos por cualquier parte', () => {
  const F = [
    { id: 1, nombre: 'RODILLERA CORTA ABIERTA DE 2 BANDAS', sku: 'KN-021' },
    { id: 2, nombre: 'Andadera plegable (aluminio)', sku: 'L37-UNI', codigo_barras: '7502276682340' },
    { id: 3, nombre: 'Faja sacro-lumbar', sku: 'F-3' },
  ]
  const ids = t => busquedaRapida(F, t, { inicio: true }).map(p => p.id)
  assert.deepEqual(ids('ANDA'), [2])
  assert.deepEqual(ids('banda'), [1])
  assert.deepEqual(ids('alumin anda'), [2])
  assert.deepEqual(ids('lumbar'), [3])
  assert.deepEqual(ids('sacro-lumbar'), [3])
  assert.deepEqual(ids('6682340'), [2])
  assert.deepEqual(ids('kn-021'), [1])
  assert.deepEqual(ids('dillera'), [1])   // nada empieza así: busca como siempre
  assert.deepEqual(busquedaRapida(F, 'anda').map(p => p.id), [2, 1])   // el catálogo no cambia
})
