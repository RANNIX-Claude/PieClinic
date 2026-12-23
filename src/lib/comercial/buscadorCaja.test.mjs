import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buscarProductosCaja, catalogoCaja, productoPorEnter, motivoSinPiezas, piezasPedidas, seOfreceAqui, preciosDeSede, textoExistencia, existenciasEnOtras, textoOtras } from './buscadorCaja.js'

const P = [
  { id: 'r', nombre: 'RECIPIENTE CON TAPA PARA SILLA COMODO L35', sku: 'L50-UNI' },
  { id: 'a', nombre: 'Silla cómodo 3 en 1 gris', sku: 'T-7103-A' },
  { id: 'b', nombre: 'SILLA COMODO CROMADA ALTURA AJUSTABLE', sku: 'L35-UNI' },
  { id: 'c', nombre: 'Silla de ruedas 18" negra', sku: 'T-WXC18N', folio: 'PR-00077' },
]
const ids = (t, ex, max) => buscarProductosCaja(P, t, ex, max).filas.map(p => p.id)

test('primero lo que empieza con lo escrito; el recipiente para silla queda al final', () => assert.deepEqual(ids('SILLA'), ['a', 'b', 'c', 'r']))
test('dentro del mismo grupo, primero lo que hay en la sucursal; tener piezas no adelanta a una peor coincidencia', () =>
  assert.deepEqual(ids('silla', p => ({ c: 2, r: 9 }[p.id] ?? 0)), ['c', 'a', 'b', 'r']))
test('sin piezas aquí, va antes lo que hay en otra sucursal; lo que hay aquí sigue primero', () =>
  assert.deepEqual(buscarProductosCaja(P, 'silla', p => (p.id === 'b' ? 1 : 0), 8, p => (p.id === 'c' ? [{ sede: 'X', piezas: 2 }] : [])).filas.map(p => p.id), ['b', 'c', 'a', 'r']))
test('solo lo de la sucursal: lo que aquí no hay no sale, pero se cuenta', () => {
  const ver = (o, alcance) => { const r = buscarProductosCaja(P, 'silla', p => ({ b: 1 }[p.id] ?? 0), 8, o, alcance); return [r.filas.map(p => p.id), r.total, r.fuera, r.agotados] }
  const enC = p => (p.id === 'c' ? [{ sede: 'X', piezas: 2 }] : [])
  assert.deepEqual(ver(enC, 'aqui'), [['b'], 1, 1, 2])
  assert.deepEqual(ver(enC, 'red'), [['b', 'c'], 2, 0, 2])
  assert.deepEqual(ver(() => null, 'aqui'), [['b'], 1, 3, 0])   // sin respuesta de las otras sucursales no se afirma que no hay
})
test('sin dato de existencia no se esconde nada; lo que es sobre pedido siempre sale; los negativos no', () => {
  assert.equal(buscarProductosCaja(P, 'silla', () => null, 8, () => [], 'aqui').fuera, 0)
  assert.deepEqual([seOfreceAqui({ tipo: 'por_encargo' }, 0), seOfreceAqui({ tipo: 'venta' }, 0), seOfreceAqui({ tipo: 'venta' }, -1)], [true, false, false])
})
test('sin existencia no se vende: dice por qué y dónde hay; ni más piezas de las que hay', () => {
  const p = { nombre: 'Silla', tipo: 'venta' }
  assert.equal(motivoSinPiezas(p, 0, 1, [{ sede: 'Sendero', piezas: 2 }]), '«Silla»: no hay existencia en esta sucursal. Hay 2 en Sendero.')
  assert.equal(motivoSinPiezas(p, 2, 3), '«Silla»: solo hay 2 pzas en esta sucursal.')
  assert.deepEqual([motivoSinPiezas(p, 2, 2), motivoSinPiezas(p, null, 9), motivoSinPiezas({ ...p, tipo: 'por_encargo' }, 0), motivoSinPiezas(p, -3, 0)], [null, null, null, null])
})
test('piezas pedidas: suma renglones del mismo producto y no cuenta lo que ya traía la cuenta retomada', () =>
  assert.deepEqual(piezasPedidas([{ tipo: 'producto', producto_id: 'a', cantidad: 2 }, { tipo: 'producto', producto_id: 'a', cantidad: '1' }, { tipo: 'producto', producto_id: 'b', cantidad: 3, previa: 2 }, { tipo: 'servicio', cantidad: 5 }]), { a: 3, b: 1 }))
test('existencias en otras sucursales: sin la propia, sin ceros ni negativos, de más a menos', () => {
  const red = { sedes: [{ id: 1, nombre: 'Centenario (matriz)' }, { id: 2, nombre: 'Pie Clinic Pabellón del Valle' }, { id: 3, nombre: 'Pie Clinic Chalco Centro' }, { id: 4, nombre: 'Sendero' }],
    filas: [{ producto_id: 'a', sede_id: 1, existencia: 9 }, { producto_id: 'a', sede_id: 3, existencia: 1 }, { producto_id: 'a', sede_id: 2, existencia: '2' }, { producto_id: 'a', sede_id: 4, existencia: 1 }, { producto_id: 'b', sede_id: 2, existencia: -1 }] }
  const m = existenciasEnOtras(red, 1)
  assert.deepEqual(Object.keys(m), ['a'])
  assert.equal(textoOtras(m.a), '2 en Pabellón del Valle · 1 en Chalco Centro · y en 1 más')
  assert.deepEqual([existenciasEnOtras(null, 1), textoOtras(undefined)], [{}, ''])
})
test('código exacto primero, aunque otro empiece igual', () => {
  assert.deepEqual(ids('l35-uni'), ['b'])
  assert.deepEqual(ids('l35'), ['b', 'r'])
})
test('varias palabras en cualquier orden, sin acentos', () => assert.deepEqual(ids('comodo cromada silla'), ['b']))
test('por folio parcial', () => assert.deepEqual(ids('00077'), ['c']))
test('menos de dos letras no busca; se recorta pero dice cuántos hay; no altera la lista recibida', () => {
  const antes = P.map(p => p.id)
  assert.deepEqual(ids('s'), [])
  const r = buscarProductosCaja(P, 'silla', () => null, 2)
  assert.deepEqual([r.filas.length, r.total], [2, 4])
  buscarProductosCaja(P, 'silla', p => (p.id === 'c' ? 1 : 0))
  assert.deepEqual(P.map(p => p.id), antes)
})
test('precio de la sucursal: el vigente más reciente', () =>
  assert.deepEqual(preciosDeSede([{ item_id: 'a', vigente_desde: '2026-12-01', precio: '100' }, { item_id: 'a', vigente_desde: '2026-12-20', precio: '120.50' }, { item_id: 'b', vigente_desde: '2026-12-02', precio: 9 }]), { a: 120.5, b: 9 }))
test('existencia: sin dato no es cero', () => {
  assert.deepEqual([null, 0, -1, 1, 3].map(x => textoExistencia(x).texto), ['Existencia sin dato', 'Sin existencia', 'Sin existencia', '1 pza', '3 pzas'])
})

test('ventana Producto: sin texto lista todo; busca sin acentos ni orden; filtra y cuenta lo que aquí no hay', () => {
  const V = { tipo: '', marca: '', color: '', talla: '' }, ex = p => ({ a: 1, b: 2 }[p.id] ?? 0)
  const otras = p => (p.id === 'r' ? [{ sede: 'X', piezas: 4 }] : [])
  const ver = (t, f, alcance) => { const r = catalogoCaja(P, t, { ...V, ...f }, ex, otras, alcance); return [r.filas.map(p => p.id), r.fuera, r.agotados] }
  assert.deepEqual(ver('', {}, 'aqui'), [['a', 'b'], 1, 1])
  assert.deepEqual(ver('', {}, 'todo'), [['r', 'a', 'b', 'c'], 0, 0])
  assert.deepEqual(ver('comodo silla', {}, 'aqui'), [['a', 'b'], 1, 0])
  assert.deepEqual(ver('pr-00077', {}, 'red'), [[], 0, 1])
  const Q = [{ id: 1, nombre: 'Bastón', marca: 'Speedy' }, { id: 2, nombre: 'Bastón T', marca: 'Tynor' }]
  assert.deepEqual(catalogoCaja(Q, 'baston', { ...V, marca: 'Speedy' }).filas.map(p => p.id), [1])
  assert.equal(catalogoCaja(Q, 'baston', { ...V, marca: 'Speedy' }).base.length, 2)
})
test('Enter: gana el código exacto; si no, el único resultado; con varios no elige', () => {
  assert.equal(productoPorEnter(P, 'l35-uni').id, 'b')
  assert.equal(productoPorEnter([P[0]], 'recip').id, 'r')
  assert.equal(productoPorEnter(P, 'silla'), null)
})
