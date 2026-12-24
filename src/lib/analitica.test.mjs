import test from 'node:test'
import assert from 'node:assert/strict'
import { cruzar, medir, filtrar, valoresDe, mesDe, trimestreDe, diaSemanaDe, rango, dimsTiempo, SIN_DATO } from './analitica.js'

const D = [
  { prov: 'Lab A', sede: 'Centro', fecha: '2026-11-03', piezas: 10, importe: 100, doc: 1 },
  { prov: 'Lab A', sede: 'Norte', fecha: '2026-12-01', piezas: 5, importe: 80, doc: 2 },
  { prov: 'Lab A', sede: 'Centro', fecha: '2026-12-01', piezas: 5, importe: 20, doc: 2 },
  { prov: '', sede: 'Centro', fecha: null, piezas: null, importe: 50, doc: 3 },
]
const prov = { k: 'prov', label: 'Proveedor', v: r => r.prov }, sede = { k: 'sede', label: 'Sucursal', v: r => r.sede }
const M = [{ k: 'n', agg: 'contar' }, { k: 'docs', agg: 'distintos', v: r => r.doc }, { k: 'piezas', agg: 'suma', v: r => r.piezas }, { k: 'importe', agg: 'suma', v: r => r.importe },
  { k: 'costo', agg: 'calc', calc: o => (o.piezas ? o.importe / o.piezas : null) }, { k: 'prom', agg: 'prom', v: r => r.piezas }]

test('agrupa, cuenta distintos y calcula sobre los totales', () => {
  const t = cruzar(D, { filas: [prov], medidas: M })
  assert.deepEqual(t.filas.map(f => f.claves[0]), ['Lab A', SIN_DATO])
  assert.deepEqual(t.filas[0].total, { n: 3, docs: 2, piezas: 20, importe: 200, costo: 10, prom: 6.67 })
  assert.equal(t.filas[1].total.costo, null)
  assert.equal(t.filas[1].total.prom, null)
  assert.equal(t.total.docs, 3)
})
test('cruza por columnas y las celdas suman el total de la fila', () => {
  const t = cruzar(D, { filas: [prov], columna: sede, medidas: M })
  assert.deepEqual(t.columnas, ['Centro', 'Norte'])
  assert.equal(t.filas[0].celdas.Centro.importe + t.filas[0].celdas.Norte.importe, t.filas[0].total.importe)
  assert.equal(t.filas[1].celdas.Norte, undefined)
})
test('dos dimensiones en filas', () => {
  assert.deepEqual(cruzar(D, { filas: [prov, sede], medidas: M }).filas.map(f => f.claves.join('/')), ['Lab A/Centro', 'Lab A/Norte', `${SIN_DATO}/Centro`])
})
test('filtra por periodo y por valor; lo que no tiene fecha sale al pedir periodo', () => {
  assert.equal(filtrar(D, { fecha: r => r.fecha, desde: '2026-12-01' }).length, 2)
  assert.equal(filtrar(D, { dimension: prov, valor: SIN_DATO }).length, 1)
  assert.deepEqual(valoresDe(D, sede), ['Centro', 'Norte'])
})
test('tiempo y rangos', () => {
  assert.equal(mesDe('2026-12-24'), '2026-12 dic'); assert.equal(mesDe(null), SIN_DATO)
  assert.equal(trimestreDe('2026-12-24'), '2026 T4')
  assert.equal(diaSemanaDe('2026-12-24'), '4 jueves')
  const r = rango([100, 500])
  assert.deepEqual([50, 100, 499, 500, null].map(r), ['1) menos de 100', '2) 100 a 500', '2) 100 a 500', '3) 500 o más', SIN_DATO])
  assert.equal(dimsTiempo(x => x.fecha).length, 3)
})
test('medir sin filas no truena', () => assert.equal(medir([], M).importe, 0))
