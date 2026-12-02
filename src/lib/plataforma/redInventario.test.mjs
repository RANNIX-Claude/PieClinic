import test from 'node:test'
import assert from 'node:assert/strict'
import { agruparRed } from './redInventario.js'

const fila = (o) => ({ producto_id: 'p1', sku: 'SCN1-CH', modelo: 'SCN1', color: null, talla: 'CH', nombre: 'SOPORTE PARA CODO', marca: 'MEDIPAR', categoria: 'Codo', codigo_barras: null, precio_lista: '199.52', sede_id: 's1', sede_nombre: 'Centenario', existencia: '3.000', ...o })

test('agrupa variantes por modelo y suma existencia por sucursal', () => {
  const g = agruparRed([
    fila({}), fila({ sede_id: 's2', sede_nombre: 'Chalco', existencia: '2' }),
    fila({ producto_id: 'p2', sku: 'SCN1-M', talla: 'M', existencia: '5' }), fila({ producto_id: 'p2', sku: 'SCN1-M', talla: 'M', sede_id: 's2', existencia: '0' }),
  ])
  assert.equal(g.length, 1); assert.equal(g[0].modelo, 'SCN1'); assert.equal(g[0].variantes.length, 2)
  assert.deepEqual(g[0].variantes[0].porSede, { s1: 3, s2: 2 }); assert.equal(g[0].variantes[1].porSede.s1, 5); assert.equal(g[0].variantes[0].precio, 199.52)
})

test('un producto sin modelo es su propio grupo', () => {
  const g = agruparRed([fila({ modelo: null, producto_id: 'x', sku: 'PC0011' }), fila({ modelo: 'A01', producto_id: 'y', sku: 'A01-CH' })])
  assert.equal(g.length, 2); assert.equal(g[0].modelo, 'PC0011')
})
