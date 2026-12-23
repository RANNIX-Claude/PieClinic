// Citas siguientes de un servicio: cuántas se agendan al cobrarlo, cada cuánto y con qué servicio (extracción de uña = 3 curaciones diarias; corte = 1 al mes).
// Es un PARÁMETRO del servicio (servicios.requiere_seguimiento + servicios.regla_seguimiento); lo fija Administración en «Catálogo de servicios».
//   regla_seguimiento = { citas: 3, cada: 1, unidad: 'dias' | 'semanas' | 'meses', servicio_id: uuid | null, sin_costo: true }
// Las reglas anteriores ({ curaciones, intervalo }) eran informativas: no agendan hasta que Administración guarde el número de citas.
export const UNIDADES = [['dias', 'día(s)'], ['semanas', 'semana(s)'], ['meses', 'mes(es)']]
export const MAX_CITAS = 12
/** Días que se recorre una cita cuando la sucursal no tiene horario ese día. */
export const DIAS_RECORRER = 6

const entero = v => (Number.isInteger(Number(v)) && String(v ?? '').trim() !== '' ? Number(v) : 0)

/** Regla lista para agendar, o null si el servicio no agenda citas solo. */
export function reglaCitas(servicio) {
  const r = servicio?.regla_seguimiento
  if (!servicio?.requiere_seguimiento || !r) return null
  const citas = entero(r.citas), cada = entero(r.cada)
  if (citas < 1 || citas > MAX_CITAS || cada < 1 || !UNIDADES.some(u => u[0] === r.unidad)) return null
  return { citas, cada, unidad: r.unidad, servicio_id: r.servicio_id || servicio.id, sin_costo: !!r.sin_costo }
}

/** «3 citas, cada día» · «1 cita, al mes» · «2 citas, cada 15 días». */
export function textoRegla(r) {
  if (!r) return ''
  const una = { dias: 'día', semanas: 'semana', meses: 'mes' }[r.unidad], n = `${r.citas} ${r.citas === 1 ? 'cita' : 'citas'}`
  const plural = r.unidad === 'dias' ? 'días' : r.unidad
  if (r.cada === 1) return r.citas === 1 ? `${n}, ${r.unidad === 'dias' ? 'al día siguiente' : r.unidad === 'semanas' ? 'a la semana' : 'al mes'}` : `${n}, cada ${una}`
  return r.citas === 1 ? `${n}, a ${r.unidad === 'semanas' ? 'las' : 'los'} ${r.cada} ${plural}` : `${n}, cada ${r.cada} ${plural}`
}

/** Campos del formulario del servicio a partir de lo guardado (una regla anterior diaria se propone, pero no se activa sola). */
export function formularioDeRegla(regla) {
  const r = regla ?? {}, diaria = /^diari/i.test(String(r.intervalo ?? ''))
  return { seg_citas: r.citas ?? (diaria ? r.curaciones ?? '' : ''), seg_cada: r.cada ?? 1, seg_unidad: r.unidad ?? 'dias', seg_servicio: r.servicio_id ?? '', seg_sin_costo: r.sin_costo ?? diaria }
}

/** Regla a guardar. Sin número de citas conserva lo que ya había, como información. → { regla } o { error } */
export function reglaDeFormulario(f, anterior = {}) {
  const { citas: _a, cada: _b, unidad: _c, servicio_id: _d, sin_costo: _e, ...resto } = anterior ?? {}
  if (!f.requiere_seguimiento) return { regla: {} }
  if (String(f.seg_citas ?? '').trim() === '' || Number(f.seg_citas) === 0) return { regla: resto }
  const citas = entero(f.seg_citas), cada = entero(f.seg_cada)
  if (citas < 1 || citas > MAX_CITAS) return { error: `Las citas siguientes van de 1 a ${MAX_CITAS}` }
  if (cada < 1 || cada > 365) return { error: 'Escribe cada cuánto son las citas (1 o más)' }
  const { curaciones: _f, intervalo: _g, ...otros } = resto
  return { regla: { ...otros, citas, cada, unidad: f.seg_unidad, servicio_id: f.seg_servicio || null, sin_costo: !!f.seg_sin_costo } }
}

const p2 = n => String(n).padStart(2, '0')
const iso = d => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`
export const sumarDias = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
/** Suma meses sin saltarse de mes: 31 de enero + 1 mes = 28 de febrero. */
export function sumarMeses(dia, n) {
  const [a, m, d] = dia.split('-').map(Number), ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0, 12))
  return iso(new Date(Date.UTC(ultimo.getUTCFullYear(), ultimo.getUTCMonth(), Math.min(d, ultimo.getUTCDate()), 12)))
}

/** Fechas ('YYYY-MM-DD') de las citas a partir del día de la atención. */
export function fechasCitas(regla, desde) {
  return Array.from({ length: regla.citas }, (_, i) => {
    const n = regla.cada * (i + 1)
    return regla.unidad === 'meses' ? sumarMeses(desde, n) : sumarDias(desde, regla.unidad === 'semanas' ? n * 7 : n)
  })
}

/** Series por agendar de un ticket: una por servicio con regla, aunque esté en varias líneas. */
export function seriesDelTicket(lineas, servicios) {
  const vistos = new Set(), series = []
  for (const l of lineas ?? []) {
    if (l.tipo !== 'servicio' || !l.servicio_id || vistos.has(l.servicio_id)) continue
    vistos.add(l.servicio_id)
    const s = (servicios ?? []).find(x => x.id === l.servicio_id), regla = reglaCitas(s)
    if (!regla) continue
    const cita = servicios.find(x => x.id === regla.servicio_id) ?? s   // el servicio de seguimiento se dio de baja: se agenda el mismo
    series.push({ clave: s.id, nombre: s.nombre, regla, servicio: cita, podologoId: l.atendio_id || null })
  }
  return series
}

/**
 * Horario libre más cercano a la hora pedida (minutos del día). slots = [{ podologo_id, cabina_id, inicio, fin, carga }];
 * a la misma distancia gana el podólogo preferido y luego el de menos carga. minutosDe convierte el instante a minutos de la clínica.
 */
export function mejorHorario(slots, minutos, minutosDe, preferido = null) {
  let mejor = null
  for (const s of slots ?? []) {
    const c = [Math.abs(minutosDe(s.inicio) - minutos), s.podologo_id === preferido ? 0 : 1, Number(s.carga) || 0]
    const dif = mejor && (c[0] - mejor.c[0] || c[1] - mejor.c[1] || c[2] - mejor.c[2])
    if (!mejor || dif < 0) mejor = { s, c }
  }
  return mejor?.s ?? null
}
