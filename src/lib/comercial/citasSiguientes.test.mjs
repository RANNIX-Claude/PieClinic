import test from 'node:test'
import assert from 'node:assert/strict'
import { reglaCitas, textoRegla, formularioDeRegla, reglaDeFormulario, sumarMeses, fechasCitas, seriesDelTicket, mejorHorario } from './citasSiguientes.js'

const ext = { id: 'x', nombre: 'Extracción', requiere_seguimiento: true, regla_seguimiento: { citas: 3, cada: 1, unidad: 'dias', servicio_id: 'c', sin_costo: true } }
const corte = { id: 'q', nombre: 'Corte', requiere_seguimiento: true, regla_seguimiento: { citas: 1, cada: 1, unidad: 'meses' } }
const cur = { id: 'c', nombre: 'Curación' }

test('la regla solo agenda si está completa y activa', () => {
  assert.deepEqual(reglaCitas(ext), { citas: 3, cada: 1, unidad: 'dias', servicio_id: 'c', sin_costo: true })
  assert.equal(reglaCitas(corte).servicio_id, 'q')
  assert.equal(reglaCitas({ ...ext, requiere_seguimiento: false }), null)
  for (const r of [null, {}, { curaciones: 4, intervalo: 'diario' }, { citas: 0, cada: 1, unidad: 'dias' }, { citas: 13, cada: 1, unidad: 'dias' }, { citas: 2, cada: 0, unidad: 'dias' }, { citas: 2, cada: 1, unidad: 'x' }])
    assert.equal(reglaCitas({ ...ext, regla_seguimiento: r }), null)
})
test('texto de la regla', () => {
  assert.equal(textoRegla(reglaCitas(ext)), '3 citas, cada día')
  assert.equal(textoRegla(reglaCitas(corte)), '1 cita, al mes')
  assert.equal(textoRegla({ citas: 2, cada: 15, unidad: 'dias' }), '2 citas, cada 15 días')
})
test('fechas: diarias cruzando de año, y mensuales sin saltarse de mes', () => {
  assert.deepEqual(fechasCitas(reglaCitas(ext), '2026-12-30'), ['2026-12-31', '2027-01-01', '2027-01-02'])
  assert.deepEqual(fechasCitas({ citas: 2, cada: 1, unidad: 'semanas' }, '2026-12-23'), ['2026-12-30', '2027-01-06'])
  assert.deepEqual(fechasCitas({ citas: 2, cada: 1, unidad: 'meses' }, '2027-01-31'), ['2027-02-28', '2027-03-31'])
  assert.equal(sumarMeses('2026-12-23', 1), '2027-01-23')
})
test('formulario: propone lo anterior diario, conserva lo informativo y valida', () => {
  assert.equal(formularioDeRegla({ curaciones: 4, intervalo: 'diario consecutivo' }).seg_citas, 4)
  assert.equal(formularioDeRegla({ recurrente: '4-6 semanas' }).seg_citas, '')
  const base = { requiere_seguimiento: true, seg_cada: '1', seg_unidad: 'dias', seg_servicio: 'c', seg_sin_costo: true }
  assert.deepEqual(reglaDeFormulario({ ...base, seg_citas: '3' }, { curaciones: 4, intervalo: 'diario' }).regla, { citas: 3, cada: 1, unidad: 'dias', servicio_id: 'c', sin_costo: true })
  assert.deepEqual(reglaDeFormulario({ ...base, seg_citas: '' }, { recurrente: '4-6 semanas', citas: 2, cada: 1 }).regla, { recurrente: '4-6 semanas' })
  assert.deepEqual(reglaDeFormulario({ ...base, requiere_seguimiento: false, seg_citas: '3' }).regla, {})
  assert.ok(reglaDeFormulario({ ...base, seg_citas: '20' }).error && reglaDeFormulario({ ...base, seg_citas: '2', seg_cada: '0' }).error && reglaDeFormulario({ ...base, seg_citas: '1.5' }).error)
})
test('series del ticket: una por servicio, sin productos ni servicios sin regla', () => {
  const s = seriesDelTicket([{ tipo: 'servicio', servicio_id: 'x', atendio_id: 'p1' }, { tipo: 'servicio', servicio_id: 'x' }, { tipo: 'servicio', servicio_id: 'c' }, { tipo: 'producto', producto_id: 'z' }, { tipo: 'servicio', servicio_id: 'q' }], [ext, corte, cur])
  assert.deepEqual(s.map(x => [x.clave, x.servicio.id, x.podologoId]), [['x', 'c', 'p1'], ['q', 'q', null]])
  assert.equal(seriesDelTicket([{ tipo: 'servicio', servicio_id: 'x' }], [ext])[0].servicio.id, 'x')
})
test('horario más cercano: hora, luego podólogo preferido, luego menos carga', () => {
  const sl = [{ podologo_id: 'a', inicio: 600, carga: 0 }, { podologo_id: 'b', inicio: 600, carga: 3 }, { podologo_id: 'a', inicio: 630, carga: 0 }]
  assert.equal(mejorHorario(sl, 605, x => x, 'b').podologo_id, 'b')
  assert.equal(mejorHorario(sl, 605, x => x).podologo_id, 'a')
  assert.equal(mejorHorario(sl, 700, x => x).inicio, 630)
  assert.equal(mejorHorario([], 600, x => x), null)
})
