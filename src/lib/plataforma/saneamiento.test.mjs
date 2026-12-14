import test from 'node:test'
import assert from 'node:assert/strict'
import { discrepancia, precioSospechoso, estadisticasPrecio, posiblesDuplicados, reporteSaneamiento, filtrarMatriz, sugerirConservar, codigoCasiIgual, pendientePrecio } from './saneamiento.js'

const fila = (o) => ({ estado: 'provisional', sedes: [], ...o })
const S1 = 's1', S2 = 's2'

test('discrepancia: mismo producto con precios distintos entre sucursales, en pesos y porcentaje', () => {
  assert.deepEqual(discrepancia(fila({ sedes: [{ sede_id: S1, precio: 400 }, { sede_id: S2, precio: 450 }] })), { min: 400, max: 450, dif: 50, pct: 12.5, precios: [400, 450] })
  assert.equal(discrepancia(fila({ sedes: [{ sede_id: S1, precio: 400 }, { sede_id: S2, precio: '400' }] })), null)
  assert.equal(discrepancia(fila({ sedes: [{ sede_id: S1, precio: 400 }, { sede_id: S2, precio: null }] })), null)
})

test('precio sospechoso: el $25 de la muñequera WT-025, y $30 donde la mediana es de cientos', () => {
  const grupo = [350, 420, 380, 390].map((p, i) => fila({ id: 'g' + i, tipo_producto: 'Muñequera', precio_catalogo: p }))
  const stats = estadisticasPrecio(grupo)
  assert.match(precioSospechoso(fila({ tipo_producto: 'Muñequera', modelo: 'WT-025', precio_catalogo: 25 }), stats).motivo, /número del modelo/)
  assert.match(precioSospechoso(fila({ tipo_producto: 'Muñequera', precio_catalogo: 30 }), stats).motivo, /menor a \$50/)
  assert.equal(precioSospechoso(fila({ tipo_producto: 'Muñequera', precio_catalogo: 650 }), stats), null, '$650 está dentro del rango')
  assert.match(precioSospechoso(fila({ tipo_producto: 'Muñequera', precio_catalogo: 5000 }), stats).motivo, /por encima/)
})

test('duplicados: sin código por similitud de nombre + marca + modelo; mismo código no (ya es un renglón); distinta talla no', () => {
  const a = fila({ id: 'a', nombre: 'Plantilla GRUDUADO Adlon', marca: 'Adlon', modelo: 'PG-1', codigo: 'INT-1', sku: 'PROV-INT-1', codigo_estado: 'interno' })
  const b = fila({ id: 'b', nombre: 'Plantilla graduado adlon', marca: 'ADLON', modelo: 'pg-1', codigo: 'INT-2', sku: 'PROV-INT-2', codigo_estado: 'interno' })
  const c = fila({ id: 'c', nombre: 'Crema para pies', codigo: 'INT-3', codigo_estado: 'interno' })
  const d = fila({ id: 'd', nombre: 'Plantilla graduado adlon', marca: 'Adlon', modelo: 'PG-1', talla: 'G', codigo: 'INT-4', codigo_estado: 'interno' })
  const e = fila({ id: 'e', nombre: 'Plantilla graduado adlon', marca: 'Adlon', modelo: 'PG-1', talla: 'CH', codigo: 'INT-5', codigo_estado: 'interno' })
  const r = posiblesDuplicados([a, b, c])
  assert.equal(r.length, 1); assert.deepEqual([r[0].a.id, r[0].b.id], ['a', 'b']); assert.ok(r[0].motivos.includes('Misma marca') && r[0].motivos.includes('Mismo modelo'))
  assert.ok(!posiblesDuplicados([d, e]).length, 'distinta talla = distinto producto')
  const k1 = fila({ id: 'k1', nombre: 'Collar Miami J', marca: 'Medipar', sku: 'CAM-INF', codigo_estado: 'sin_codigo' }), k2 = fila({ id: 'k2', nombre: 'Collar Miami J', marca: 'Medipar', sku: 'CAM-GDE', codigo_estado: 'sin_codigo' })
  assert.ok(!posiblesDuplicados([k1, k2]).length, 'SKU de proveedor distinto = variante distinta')
  const v1 = fila({ id: 'v1', nombre: 'Rodillera', codigo: '7501031311309', codigo_estado: 'valido' }), v2 = fila({ id: 'v2', nombre: 'Rodillera', codigo: '7501031311309', codigo_estado: 'valido' })
  assert.ok(!posiblesDuplicados([v1, v2]).length)
  const p1 = fila({ id: 'p1', nombre: 'Faja', codigo: '502276687471', codigo_estado: 'por_confirmar' }), p2 = fila({ id: 'p2', nombre: 'Faja lumbar', codigo: '7502276687471', codigo_estado: 'valido' })
  assert.ok(codigoCasiIgual(p1.codigo, p2.codigo))
  assert.equal(posiblesDuplicados([p1, p2])[0].puntos, 90)
  assert.equal(sugerirConservar(p1, p2).id, 'p2', 'se conserva el del código válido')
})

test('reporte de saneamiento: sin precio, sospechoso, sin foto, código por confirmar con corrección y nombre con error', () => {
  const filas = [
    fila({ id: '1', nombre: 'Muñequera', modelo: 'WT-025', precio_catalogo: 25, codigo: '7501031311309', sedes: [{ sede_id: S1, precio: 25, foto: 'x' }] }),
    fila({ id: '2', nombre: 'PLANTILLA GRUDUADO paea pie', codigo: '502276687471', marca: 'Medix', sedes: [{ sede_id: S1, precio: null }] }),
    fila({ id: '3', nombre: 'Faja lumbar', codigo: '7502276681233', marca: 'Medix', precio_catalogo: 300, sedes: [{ sede_id: S1, precio: 300, foto: 'y' }, { sede_id: S2, precio: 350, foto: 'z' }] }),
  ]
  const r = reporteSaneamiento(filas)
  assert.deepEqual(r.sinPrecio.map(x => x.f.id), ['2'])
  assert.deepEqual(r.precioSospechoso.map(x => x.f.id), ['1'])
  assert.deepEqual(r.sinFoto.map(x => x.f.id), ['2'])
  assert.equal(r.codigos.length, 1); assert.equal(r.codigos[0].f.id, '2')
  assert.equal(r.nombres.find(x => x.f.id === '2').sugerencia, 'Plantilla Graduado para Pie')
  assert.deepEqual(r.discrepancias.map(x => x.f.id), ['3'])
  assert.equal(r.resumen.productos, 3)
  assert.equal(pendientePrecio(filas[0]), false)
})

test('filtros de la matriz: discrepancia, pendiente, sin foto, sucursal, capturó y texto sin acentos', () => {
  const filas = [
    fila({ id: '1', nombre: 'Muñequera', precio_catalogo: 300, creado_por: 'María', sedes: [{ sede_id: S1, precio: 300, foto: 'x', capturo: 'María' }, { sede_id: S2, precio: 320, foto: 'y', capturo: 'Luis' }] }),
    fila({ id: '2', nombre: 'Crema', creado_por: 'Luis', sedes: [{ sede_id: S2, precio: null, capturo: 'Luis' }] }),
  ]
  assert.deepEqual(filtrarMatriz(filas, { discrepancia: true }).map(f => f.id), ['1'])
  assert.deepEqual(filtrarMatriz(filas, { pendiente: true }).map(f => f.id), ['2'])
  assert.deepEqual(filtrarMatriz(filas, { sinFoto: true }).map(f => f.id), ['2'])
  assert.deepEqual(filtrarMatriz(filas, { sede: S1 }).map(f => f.id), ['1'])
  assert.deepEqual(filtrarMatriz(filas, { capturo: 'Luis' }).map(f => f.id), ['1', '2'])
  assert.deepEqual(filtrarMatriz(filas, { texto: 'MUNEQUERA' }).map(f => f.id), ['1'])
})
