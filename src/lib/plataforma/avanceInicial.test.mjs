import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filtrarSerie, totalesSerie, porPersona, curvaAvance, mapaCalor, diasEntre, avanceSucursal, estadoSucursal } from './avanceInicial.js'

const S = [
  { sede_id: 'A', persona_id: 'm', persona: 'María', dia: '2026-12-10', hora: 10, capturas: 10, productos: 10, piezas: 12, monto: 1000, con_foto: 10, nuevos: 2, con_inconsistencia: 1 },
  { sede_id: 'A', persona_id: 'm', persona: 'María', dia: '2026-12-12', hora: 18, capturas: 5, productos: 5, piezas: 5, monto: 500, con_foto: 4, nuevos: 0, con_inconsistencia: 0 },
  { sede_id: 'B', persona_id: 'l', persona: 'Luis', dia: '2026-12-12', hora: 18, capturas: 20, productos: 20, piezas: 200, monto: 9000, con_foto: 20, nuevos: 5, con_inconsistencia: 0 },
]

test('filtra por sucursal, persona y fechas', () => {
  assert.equal(filtrarSerie(S, { sede: 'A' }).length, 2)
  assert.equal(filtrarSerie(S, { persona: 'l' }).length, 1)
  assert.equal(filtrarSerie(S, { desde: '2026-12-11' }).length, 2)
  assert.equal(filtrarSerie(S, { hasta: '2026-12-10' }).length, 1)
})
test('totales', () => {
  assert.deepEqual(totalesSerie(S), { capturas: 35, productos: 35, piezas: 217, monto: 10500, con_foto: 34, nuevos: 7, con_inconsistencia: 1 })
})
test('por persona: orden, días, % con foto, sucursal y última hora', () => {
  const p = porPersona(S)
  assert.deepEqual(p.map(x => x.persona), ['Luis', 'María'])
  const m = p[1]
  assert.equal(m.dias, 2); assert.equal(m.pctFoto, 93); assert.equal(m.sede_id, 'A'); assert.equal(m.ultima, '2026-12-12 18'); assert.equal(m.porDia, 8)
})
test('curva de avance acumulada con días sin captura en medio', () => {
  assert.deepEqual(diasEntre('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  const c = curvaAvance(S, 'capturas')
  assert.deepEqual(c.map(x => x.dia), ['2026-12-10', '2026-12-11', '2026-12-12'])
  assert.deepEqual(c.map(x => x.acumulado), [10, 10, 35])
  assert.deepEqual(c.map(x => x.A), [10, 10, 15])
  assert.equal(c[2].d_B, 20)
})
test('mapa de calor por día de la semana y hora', () => {
  const m = mapaCalor(S)
  assert.equal(m.celdas['6-18'], 25)   // 2026-12-12 es sábado
  assert.equal(m.max, 25)
  assert.deepEqual([m.horas[0], m.horas[m.horas.length - 1]], [10, 18])
})
test('semáforo de avance por sucursal', () => {
  assert.deepEqual(avanceSucursal({ productos: 90, capturas: 90, con_foto: 45 }, 100), { pct: 90, pctFoto: 50, color: 'verde' })
  assert.equal(avanceSucursal({ productos: 10, capturas: 10 }, 100).color, 'rojo')
  assert.equal(avanceSucursal({ productos: 0, capturas: 0 }, 100).color, 'gris')
})

test('letrero de la sucursal: autorizado = aplicado; avisa la complementaria por autorizar', () => {
  assert.equal(estadoSucursal({ capturas: 0 }).texto, 'SIN CAPTURA')
  assert.equal(estadoSucursal({ capturas: 5, estado: 'borrador' }).texto, 'EN CAPTURA')
  assert.equal(estadoSucursal({ capturas: 5, estado: 'borrador', captura_cerrada_en: 'x' }).texto, 'CAPTURA CERRADA')
  assert.deepEqual(estadoSucursal({ capturas: 5, estado: 'autorizado', complemento_pendientes: 0 }), { texto: 'APLICADO', tono: 'verde' })
  assert.equal(estadoSucursal({ capturas: 5, estado: 'autorizado', complemento_pendientes: 2 }).texto, 'APLICADO · 2 POR AUTORIZAR')
})
