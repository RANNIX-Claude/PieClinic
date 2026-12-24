// Motor común de las tablas dinámicas (Proveedores, Gastos y Recursos Humanos): se cruzan DIMENSIONES (por qué se agrupa)
// con MÉTRICAS (qué se mide), como en Excel. Lógica pura; la pantalla es components/ui/Analitica.jsx.
//   dimensión: { k, label, v: fila => valor }
//   métrica:   { k, label, tipo: 'num'|'moneda'|'pct'|'horas', agg: 'contar'|'suma'|'prom'|'max'|'distintos'|'calc', v: fila => valor, calc: valores => número }

export const SIN_DATO = '(sin dato)'
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const DIAS = ['1 lunes', '2 martes', '3 miércoles', '4 jueves', '5 viernes', '6 sábado', '7 domingo']

const numero = v => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v))
export const texto = v => { if (typeof v === 'boolean') return v ? 'Sí' : 'No'; const s = String(v ?? '').trim(); return s || SIN_DATO }

/** Dimensiones de tiempo a partir de una función que da la fecha (AAAA-MM-DD…) de la fila. */
export const mesDe = f => { const s = String(f ?? ''); return /^\d{4}-\d{2}/.test(s) ? `${s.slice(0, 7)} ${MESES[Number(s.slice(5, 7)) - 1]}` : SIN_DATO }
export const anioDe = f => (/^\d{4}/.test(String(f ?? '')) ? String(f).slice(0, 4) : SIN_DATO)
export const trimestreDe = f => { const s = String(f ?? ''); return /^\d{4}-\d{2}/.test(s) ? `${s.slice(0, 4)} T${Math.ceil(Number(s.slice(5, 7)) / 3)}` : SIN_DATO }
export const diaSemanaDe = f => { const s = String(f ?? '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return SIN_DATO; return DIAS[(new Date(`${s}T12:00:00Z`).getUTCDay() + 6) % 7] }
export const dimsTiempo = (fecha, sufijo = '') => [
  { k: 'mes', label: `Mes${sufijo}`, v: r => mesDe(fecha(r)) },
  { k: 'trimestre', label: `Trimestre${sufijo}`, v: r => trimestreDe(fecha(r)) },
  { k: 'anio', label: `Año${sufijo}`, v: r => anioDe(fecha(r)) },
]
/** Rango en que cae un número: rango([1000, 5000], moneda)(3200) → «2) 1,000 a 5,000». El número inicial conserva el orden. */
export const rango = (cortes, fmt = n => n.toLocaleString('es-MX')) => v => {
  const n = numero(v)
  if (n == null) return SIN_DATO
  const i = cortes.findIndex(c => n < c)
  if (i === 0) return `1) menos de ${fmt(cortes[0])}`
  if (i === -1) return `${cortes.length + 1}) ${fmt(cortes.at(-1))} o más`
  return `${i + 1}) ${fmt(cortes[i - 1])} a ${fmt(cortes[i])}`
}

const red = x => Math.round((x + Number.EPSILON) * 100) / 100

/** Todas las métricas sobre un conjunto de filas → { k: valor }. Sin datos: null en promedio, máximo y cálculo; 0 en suma y conteos. */
export function medir(filas, medidas) {
  const o = {}
  for (const m of medidas) {
    if (m.agg === 'calc') continue
    if (m.agg === 'contar') { o[m.k] = m.v ? filas.reduce((a, r) => a + (m.v(r) ? 1 : 0), 0) : filas.length; continue }
    if (m.agg === 'distintos') { const s = new Set(); for (const r of filas) { const v = m.v(r); if (v != null && v !== '') s.add(v) } o[m.k] = s.size; continue }
    let n = 0, suma = 0, max = null
    for (const r of filas) { const v = numero(m.v(r)); if (v == null) continue; n++; suma += v; if (max == null || v > max) max = v }
    o[m.k] = m.agg === 'max' ? max : m.agg === 'prom' ? (n ? red(suma / n) : null) : red(suma)
  }
  for (const m of medidas) if (m.agg === 'calc') { const v = m.calc(o); o[m.k] = v == null || !Number.isFinite(v) ? null : red(v) }
  return o
}

const orden = (a, b) => (a === SIN_DATO) - (b === SIN_DATO) || String(a).localeCompare(String(b), 'es', { numeric: true })

/**
 * Cruza los datos. filas: 1 o 2 dimensiones; columna: dimensión o null.
 * → { columnas, filas: [{ claves, datos, total, celdas: { col: valores }, datosCol: { col: filas } }], total }
 */
export function cruzar(datos, { filas, columna = null, medidas }) {
  const grupos = new Map(), cols = new Set()
  for (const r of datos) {
    const claves = filas.map(d => texto(d.v(r)))
    const llave = claves.join('\u0001')
    let g = grupos.get(llave)
    if (!g) grupos.set(llave, g = { claves, datos: [], datosCol: {} })
    g.datos.push(r)
    if (columna) { const c = texto(columna.v(r)); cols.add(c); (g.datosCol[c] ??= []).push(r) }
  }
  return {
    columnas: [...cols].sort(orden),
    filas: [...grupos.values()].map(g => ({ ...g, total: medir(g.datos, medidas), celdas: Object.fromEntries(Object.entries(g.datosCol).map(([c, rs]) => [c, medir(rs, medidas)])) }))
      .sort((a, b) => { for (let i = 0; i < a.claves.length; i++) { const o = orden(a.claves[i], b.claves[i]); if (o) return o } return 0 }),
    total: medir(datos, medidas),
  }
}

/** Filas dentro del periodo y con el valor elegido en la dimensión de filtro. */
export function filtrar(datos, { fecha, desde, hasta, dimension, valor } = {}) {
  return datos.filter(r => {
    if (fecha && (desde || hasta)) { const f = String(fecha(r) ?? '').slice(0, 10); if (!f || (desde && f < desde) || (hasta && f > hasta)) return false }
    return !dimension || !valor || texto(dimension.v(r)) === valor
  })
}
export const valoresDe = (datos, dimension) => (dimension ? [...new Set(datos.map(r => texto(dimension.v(r))))].sort(orden) : [])
