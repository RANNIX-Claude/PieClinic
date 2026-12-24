// Lote y fecha de vencimiento de lo comprado (migración 610). Un renglón de compra puede traer varios lotes; sus piezas no pasan de lo comprado.
export const loteVacio = () => ({ numero_lote: '', caducidad: '', cantidad: '' })
const num = v => (v === '' || v == null ? null : Number(String(v).replace(/[,\s]/g, '')))
const tieneDato = l => !!(String(l?.numero_lote ?? '').trim() || l?.caducidad)

/** Lotes capturados, listos para la base. Las piezas vacías toman lo que falta por repartir. */
export function limpiarLotes(lotes, cantidad) {
  let resta = num(cantidad) ?? 0
  return (lotes ?? []).filter(tieneDato).map(l => {
    const c = num(l.cantidad) ?? resta
    resta = Math.round((resta - c) * 1000) / 1000
    return { numero_lote: String(l.numero_lote ?? '').trim().toUpperCase() || null, caducidad: l.caducidad || null, cantidad: c }
  })
}

/** Qué impide guardar los lotes de un renglón (null = nada). */
export function faltaEnLotes(lotes, cantidad, producto) {
  const total = num(cantidad) ?? 0
  const ls = limpiarLotes(lotes, cantidad)
  if (producto?.maneja_lote && (!ls.length || ls.some(l => !l.numero_lote))) return 'Falta el número de lote'
  if (producto?.maneja_caducidad && (!ls.length || ls.some(l => !l.caducidad))) return 'Falta la fecha de vencimiento'
  if (ls.some(l => !(l.cantidad > 0))) return 'Las piezas de cada lote deben ser más de cero'
  if (ls.reduce((a, l) => a + l.cantidad, 0) > total + 0.0005) return `Los lotes suman más de las ${total} piezas compradas`
  if (ls.some(l => l.caducidad && !/^20\d{2}-\d{2}-\d{2}$/.test(l.caducidad))) return 'Revisa el año de la fecha de vencimiento'
  return null
}

const MES = { ENE: 1, JAN: 1, FEB: 2, MAR: 3, ABR: 4, APR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DIC: 12, DEC: 12 }
const fin = (a, m) => `${a}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`
const anio = a => (String(a).length === 2 ? 2000 + Number(a) : Number(a))
function leerFecha(s) {
  let m = s.match(/^(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/)
  const armar = (a, me, d) => (me >= 1 && me <= 12 && d >= 1 && d <= Number(fin(a, me).slice(8)) ? `${a}-${String(me).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null)
  if (m) return armar(Number(m[1]), Number(m[2]), Number(m[3]))
  m = s.match(/^(\d{1,2})[-/. ]?([A-Z]{3})[A-Z]*[-/. ]?(20\d{2}|\d{2})(?!\d)/)
  if (m && MES[m[2]]) return armar(anio(m[3]), MES[m[2]], Number(m[1]))
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})(?!\d)/)
  if (m) return armar(anio(m[3]), Number(m[2]), Number(m[1]))
  m = s.match(/^([A-Z]{3})[A-Z]*[-/. ]?(20\d{2}|\d{2})(?!\d)/)      // solo mes y año: vence el último día
  if (m && MES[m[1]]) return fin(anio(m[2]), MES[m[1]])
  m = s.match(/^(\d{1,2})[-/.](20\d{2}|\d{2})(?!\d)/)
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return fin(anio(m[2]), Number(m[1]))
  return null
}
/** Lote y vencimiento escritos en la descripción de la factura («… LOTE: A123 CAD: 05/2027»). Es una sugerencia: se revisa en pantalla. */
export function lotesDeTexto(descripcion) {
  const s = String(descripcion ?? '').toUpperCase()
  const l = s.match(/\bLOTE?S?\s*[:.#]\s*([A-Z0-9][A-Z0-9/-]{1,24})|\bLOTE\s+((?=[A-Z-]*\d)[A-Z0-9][A-Z0-9/-]{1,24})/)
  const c = s.match(/\b(?:CADUCIDAD|CADUCA|CAD|VENCIMIENTO|VENCE|VENC|VTO|EXP)\b\s*[:.]*\s*([0-9A-Z][0-9A-Z/. -]{3,14})/)
  const lote = { numero_lote: l?.[1] ?? l?.[2] ?? '', caducidad: (c && leerFecha(c[1].trim())) || '', cantidad: '' }
  return tieneDato(lote) ? [lote] : []
}

/** Días → texto y color del aviso. */
export const SITUACION = { vencido: ['Vencido', 'r'], 30: ['Vence en 30 días', 'r'], 60: ['Vence en 60 días', 'a'], proximo: ['Por vencer', 'a'], vigente: ['Vigente', 'v'] }
export const textoDias = d => (d == null ? '—' : d < 0 ? `venció hace ${-d} día${d === -1 ? '' : 's'}` : d === 0 ? 'vence hoy' : d === 1 ? 'falta 1 día' : `faltan ${d} días`)
