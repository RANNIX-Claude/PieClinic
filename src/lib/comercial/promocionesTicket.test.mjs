import test from 'node:test'
import assert from 'node:assert/strict'
import { estadoPromocion, promocionAplica, promocionesDelTicket, urlDelQr, espacioCorte, urlValida } from './promocionesTicket.js'

const base = { activa: true, imprimir_en_ticket: true, sede_id: null, fecha_inicio: '2026-12-01', fecha_fin: '2026-12-31', dias_semana: [], hora_inicio: '00:00:00', hora_fin: '23:59:00', tope_impresiones: null, impresiones: 0 }
const jue = new Date(2026, 11, 3, 10, 30)   // jueves 3-dic-2026

test('vigencia, día, horario y cupo', () => {
  assert.equal(promocionAplica(base, 's1', jue), true)
  assert.equal(promocionAplica({ ...base, fecha_fin: '2026-12-02' }, 's1', jue), false)
  assert.equal(promocionAplica({ ...base, fecha_inicio: '2026-12-04' }, 's1', jue), false)
  assert.equal(promocionAplica({ ...base, dias_semana: ['Lun'] }, 's1', jue), false)
  assert.equal(promocionAplica({ ...base, dias_semana: ['Jue'] }, 's1', jue), true)
  assert.equal(promocionAplica({ ...base, hora_inicio: '11:00', hora_fin: '12:00' }, 's1', jue), false)
  assert.equal(promocionAplica({ ...base, tope_impresiones: 5, impresiones: 5 }, 's1', jue), false)
  assert.equal(promocionAplica({ ...base, activa: false }, 's1', jue), false)
  assert.equal(promocionAplica({ ...base, imprimir_en_ticket: false }, 's1', jue), false)
})

test('sucursal: la propia o todas', () => {
  assert.equal(promocionAplica({ ...base, sede_id: 's2' }, 's1', jue), false)
  assert.equal(promocionAplica({ ...base, sede_id: 's1' }, 's1', jue), true)
})

test('orden y máximo por ticket', () => {
  const l = [{ ...base, id: 'a', impresiones: 9 }, { ...base, id: 'b', impresiones: 1 }, { ...base, id: 'c', sede_id: 's1', impresiones: 50 }]
  assert.deepEqual(promocionesDelTicket(l, 's1', jue).map(p => p.id), ['c', 'b'])
  assert.equal(promocionesDelTicket(l, 's1', jue, 1).length, 1)
})

test('URL del QR', () => {
  assert.equal(urlDelQr({ ticket_qr_url: 'https://x.mx/promos?t={token}&f={folio}' }, { folio: '01-261203-001', qr_token: 'abc' }), 'https://x.mx/promos?t=abc&f=01-261203-001')
  assert.equal(urlDelQr({ ticket_qr_url: '' }, {}), null)
  assert.equal(urlDelQr({ ticket_qr_url: 'javascript:alert(1)' }, {}), null)
  assert.equal(urlValida('https://a.mx'), true); assert.equal(urlValida('a.mx'), false); assert.equal(urlValida(''), true)
})

test('espacio de corte', () => {
  assert.equal(espacioCorte({}), 10); assert.equal(espacioCorte({ ticket_espacio_corte: 0 }), 0); assert.equal(espacioCorte({ ticket_espacio_corte: 12 }), 12); assert.equal(espacioCorte({ ticket_espacio_corte: 99 }), 10)
})

test('estado de la campaña', () => {
  assert.equal(estadoPromocion(base, jue), 'vigente')
  assert.equal(estadoPromocion({ ...base, activa: false }, jue), 'apagada')
  assert.equal(estadoPromocion({ ...base, imprimir_en_ticket: false }, jue), 'apagada')
  assert.equal(estadoPromocion({ ...base, fecha_inicio: '2026-12-10' }, jue), 'programada')
  assert.equal(estadoPromocion({ ...base, fecha_fin: '2026-12-02' }, jue), 'vencida')
  assert.equal(estadoPromocion({ ...base, tope_impresiones: 3, impresiones: 3 }, jue), 'agotada')
})
