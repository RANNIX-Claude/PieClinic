// Tablero de avance del inventario inicial (migración 433, RPC inv_avance_tablero). Lógica pura sobre `serie`:
// renglones ya sumados en el servidor por sucursal × persona × día × hora (capturas, productos, piezas, monto, con_foto, nuevos, con_inconsistencia).
const n = v => Number(v ?? 0)

/** Filtra la serie por sucursal, persona y rango de días (YYYY-MM-DD, inclusive). */
export function filtrarSerie(serie, { sede = '', persona = '', desde = '', hasta = '' } = {}) {
  return (serie ?? []).filter(r => (!sede || r.sede_id === sede) && (!persona || r.persona_id === persona)
    && (!desde || String(r.dia) >= desde) && (!hasta || String(r.dia) <= hasta))
}

const vacio = () => ({ capturas: 0, productos: 0, piezas: 0, monto: 0, con_foto: 0, nuevos: 0, con_inconsistencia: 0 })
const sumar = (a, r) => { for (const k of Object.keys(vacio())) a[k] += n(r[k]); return a }

/** Totales de la serie filtrada (productos = suma por renglón: un producto contado en dos horas cuenta dos veces; para «productos distintos» usar `sedes`). */
export const totalesSerie = serie => (serie ?? []).reduce(sumar, vacio())

/** Por persona (y su sucursal principal): totales, % con foto, días trabajados, primera y última hora con captura. Ordenado por capturas. */
export function porPersona(serie) {
  const m = new Map()
  for (const r of serie ?? []) {
    const k = r.persona_id ?? r.persona
    const x = m.get(k) ?? { persona_id: r.persona_id, persona: r.persona, ...vacio(), dias: new Set(), sedes: new Map(), ultima: '', primera: '' }
    sumar(x, r)
    x.dias.add(String(r.dia))
    x.sedes.set(r.sede_id, (x.sedes.get(r.sede_id) ?? 0) + n(r.capturas))
    const t = `${r.dia} ${String(r.hora).padStart(2, '0')}`
    if (!x.ultima || t > x.ultima) x.ultima = t
    if (!x.primera || t < x.primera) x.primera = t
    m.set(k, x)
  }
  return [...m.values()].map(x => ({
    ...x, dias: x.dias.size, sede_id: [...x.sedes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    pctFoto: x.capturas ? Math.round((x.con_foto / x.capturas) * 100) : 0,
    porDia: x.dias.size ? Math.round(x.capturas / x.dias.size) : 0,
  })).sort((a, b) => b.capturas - a.capturas || a.persona.localeCompare(b.persona, 'es'))
}

/** Días consecutivos entre el primero y el último con captura (para que la curva no salte días sin trabajo). */
export function diasEntre(desde, hasta) {
  if (!desde || !hasta) return []
  const out = [], d = new Date(`${desde}T12:00:00Z`), fin = new Date(`${hasta}T12:00:00Z`)
  for (let i = 0; d <= fin && i < 400; i++) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1) }
  return out
}

/**
 * Curva de avance: por día, lo capturado ese día y el ACUMULADO por sucursal (campo = capturas | piezas | monto).
 * Devuelve [{ dia, total, acumulado, [sede_id]: acumulado de esa sucursal, [`d_${sede_id}`]: del día }].
 */
export function curvaAvance(serie, campo = 'capturas') {
  const dias = [...new Set((serie ?? []).map(r => String(r.dia)))].sort()
  const todos = diasEntre(dias[0], dias[dias.length - 1])
  const sedes = [...new Set((serie ?? []).map(r => r.sede_id))]
  const porDia = new Map(todos.map(d => [d, Object.fromEntries(sedes.map(s => [s, 0]))]))
  for (const r of serie ?? []) porDia.get(String(r.dia))[r.sede_id] += n(r[campo])
  const acum = Object.fromEntries(sedes.map(s => [s, 0]))
  let total = 0
  return todos.map(dia => {
    const fila = { dia }
    let delDia = 0
    for (const s of sedes) { const v = porDia.get(dia)[s]; acum[s] += v; delDia += v; fila[s] = acum[s]; fila[`d_${s}`] = v }
    total += delDia
    return { ...fila, delDia, acumulado: total }
  })
}

/** Mapa de calor: capturas por día de la semana (0 = domingo) × hora. Devuelve { celdas: {`${dow}-${hora}`: n}, max, horas: [min..max] }. */
export function mapaCalor(serie) {
  const celdas = {}
  let max = 0, hMin = 24, hMax = -1
  for (const r of serie ?? []) {
    const dow = new Date(`${r.dia}T12:00:00Z`).getUTCDay(), h = n(r.hora)
    const k = `${dow}-${h}`
    celdas[k] = (celdas[k] ?? 0) + n(r.capturas)
    max = Math.max(max, celdas[k]); hMin = Math.min(hMin, h); hMax = Math.max(hMax, h)
  }
  const horas = hMax < 0 ? [] : Array.from({ length: hMax - hMin + 1 }, (_, i) => hMin + i)
  return { celdas, max, horas }
}

/** Avance de cada sucursal contra el catálogo y estado del semáforo: verde ≥ 80 %, ámbar ≥ 30 %, rojo < 30 %, gris sin captura. */
export function avanceSucursal(s, catalogo) {
  const pct = catalogo ? Math.min(100, Math.round((n(s.productos) / catalogo) * 1000) / 10) : 0
  const pctFoto = n(s.capturas) ? Math.round((n(s.con_foto) / n(s.capturas)) * 100) : 0
  const color = !n(s.capturas) ? 'gris' : pct >= 80 ? 'verde' : pct >= 30 ? 'ambar' : 'rojo'
  return { pct, pctFoto, color }
}

// Letrero de cada sucursal. «autorizado» = el inventario inicial ya entró a la existencia.
export function estadoSucursal(s) {
  if (!Number(s?.capturas)) return { texto: 'SIN CAPTURA', tono: 'gris' }
  const pend = Number(s.complemento_pendientes ?? 0)
  if (s.estado === 'autorizado') return pend ? { texto: `APLICADO · ${pend} POR AUTORIZAR`, tono: 'ambar' } : { texto: 'APLICADO', tono: 'verde' }
  return s.captura_cerrada_en ? { texto: 'CAPTURA CERRADA', tono: 'verde' } : { texto: 'EN CAPTURA', tono: 'ambar' }
}
