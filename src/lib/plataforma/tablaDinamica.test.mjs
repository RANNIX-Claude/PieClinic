import test from 'node:test'
import assert from 'node:assert/strict'
import { hechos, dinamica, precioCompra, criteriosCatalogo, SIN_DATO } from './tablaDinamica.js'

const P = [
  { id: 'a', marca: 'Tynor', categoria: 'Ortopedia', zona_cuerpo: 'Rodilla', precio_lista: 100, costo_promedio: 50, estado: 'activo' },
  { id: 'b', marca: 'Tynor', categoria: 'Ortopedia', zona_cuerpo: 'Pie', precio_lista: 200, costo_promedio: 0, estado: 'activo' },
  { id: 'c', marca: 'Medipar', categoria: 'Fajas', zona_cuerpo: null, precio_lista: 300, costo_promedio: 100, estado: 'activo' },
]
const E = [
  { producto_id: 'a', sede_id: 's1', existencia: 2 }, { producto_id: 'a', sede_id: 's2', existencia: 3 },
  { producto_id: 'b', sede_id: 's1', existencia: 1 },
]
const costoDe = precioCompra({ comprasDe: new Map([['b', { ultimoCosto: 80 }]]) })
const ventaDe = p => p.precio_lista

test('hechos: universo de una sucursal o todas, por sucursal y solo con existencia', () => {
  assert.equal(hechos(P, E).find(h => h.p.id === 'a').piezas, 5)
  assert.equal(hechos(P, E, { sede: 's2' }).find(h => h.p.id === 'a').piezas, 3)
  assert.equal(hechos(P, E, { sede: 's2', soloConExistencia: true }).length, 1)
  const ps = hechos(P, E, { porSucursal: true })
  assert.equal(ps.filter(h => h.p.id === 'a').length, 2); assert.equal(ps.find(h => h.p.id === 'c').sede, null)
})

test('precio de compra: nota > proveedor > costo promedio', () => {
  assert.equal(costoDe(P[0]), 50); assert.equal(costoDe(P[1]), 80); assert.equal(precioCompra()(P[1]), null)
})

test('agrupa con contador, piezas, compra, venta y margen', () => {
  const d = dinamica(hechos(P, E), { filas: ['marca'], costoDe, ventaDe })
  const t = d.filas.find(f => f.claves[0] === 'Tynor').total
  assert.equal(t.productos, 2); assert.equal(t.piezas, 6); assert.equal(t.compra, 330); assert.equal(t.venta, 700); assert.equal(t.utilidad, 370)
  assert.equal(d.total.productos, 3)
  const sinCosto = dinamica(hechos([{ id: 'x', precio_lista: 100 }], [{ producto_id: 'x', sede_id: 's1', existencia: 2 }]), { filas: ['marca'], costoDe: () => null, ventaDe })
  assert.equal(sinCosto.total.margen, null); assert.equal(sinCosto.total.utilidad, null); assert.equal(sinCosto.total.sinCosto, 1)
  const z = dinamica(hechos(P, E), { filas: ['zona'], costoDe, ventaDe })
  assert.equal(z.filas.at(-1).claves[0], SIN_DATO)   // «sin dato» al final
})

test('columnas cruzadas y sucursal como dimensión', () => {
  const d = dinamica(hechos(P, E, { porSucursal: true }), { filas: ['marca'], columna: 'sucursal', ctx: { sedeNombre: id => ({ s1: 'Centenario', s2: 'Pabellón' })[id] }, costoDe, ventaDe })
  assert.deepEqual(d.columnas, ['(sin existencia)', 'Centenario', 'Pabellón'])
  const ty = d.filas.find(f => f.claves[0] === 'Tynor')
  assert.equal(ty.celdas.Centenario.piezas, 3); assert.equal(ty.celdas['Pabellón'].piezas, 3); assert.equal(ty.total.productos, 2)
})

test('de una fila a los criterios del catálogo', () => {
  assert.deepEqual(criteriosCatalogo(['marca', 'comprado'], ['Tynor', 'Sí']), { estatus: '', marca: 'Tynor', compra: 'si' })
  assert.deepEqual(criteriosCatalogo(['zona'], [SIN_DATO]), { estatus: '' })
})
