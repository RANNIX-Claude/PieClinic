// Lógica del expediente del proveedor y de la hoja de egresos a proveedores (migración 397). Sin React: se prueba con node --test.

const n = v => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v))
const r2 = v => Math.round(v * 100) / 100

/** Tipos de documento del proveedor (deben coincidir con el check de proveedor_documentos.tipo). */
export const TIPOS_DOC_PROVEEDOR = {
  contrato: 'Contrato', convenio: 'Convenio', constancia_fiscal: 'Constancia de situación fiscal', opinion_cumplimiento: 'Opinión de cumplimiento (32-D)',
  acta_constitutiva: 'Acta constitutiva', poder_representante: 'Poder del representante', identificacion: 'Identificación del representante',
  comprobante_domicilio: 'Comprobante de domicilio', estado_cuenta_bancario: 'Estado de cuenta (CLABE)', cotizacion: 'Cotización', lista_precios: 'Lista de precios',
  factura: 'Factura de compra', nota_compra: 'Nota de compra', comprobante_pago: 'Comprobante de pago', garantia: 'Garantía', otro: 'Otro',
}
/** Agrupación para el filtro de la pestaña Documentos. */
export const GRUPOS_DOC = {
  contratos: ['contrato', 'convenio'],
  legales: ['constancia_fiscal', 'opinion_cumplimiento', 'acta_constitutiva', 'poder_representante', 'identificacion', 'comprobante_domicilio', 'estado_cuenta_bancario'],
  comerciales: ['cotizacion', 'lista_precios', 'garantia'],
  compras: ['factura', 'nota_compra'],
  pagos: ['comprobante_pago'],
}
/** Documentación que se le pide a todo proveedor (para el semáforo de «expediente completo»). */
export const DOCS_REQUERIDOS = ['constancia_fiscal', 'opinion_cumplimiento', 'comprobante_domicilio', 'estado_cuenta_bancario']

export const VIGENCIA = { vigente: 'Vigente', por_vencer: 'Por vencer', vencido: 'Vencido', por_iniciar: 'Por iniciar', sin_vigencia: 'Sin vigencia' }

/** Estado de vigencia de un documento a una fecha (mismo criterio que la vista prp_proveedor_documentos). */
export function vigenciaDe({ vigente_desde, vigente_hasta }, hoy, diasAviso = 30) {
  if (!vigente_hasta) return 'sin_vigencia'
  if (vigente_hasta < hoy) return 'vencido'
  if (vigente_desde && vigente_desde > hoy) return 'por_iniciar'
  const lim = new Date(`${hoy}T12:00:00Z`); lim.setUTCDate(lim.getUTCDate() + diasAviso)
  if (vigente_hasta <= lim.toISOString().slice(0, 10)) return 'por_vencer'
  return 'vigente'
}

/** Qué documentos requeridos faltan o están vencidos. */
export function faltantesExpediente(docs, hoy) {
  const vivos = new Set(docs.filter(d => vigenciaDe(d, hoy) !== 'vencido').map(d => d.tipo))
  return DOCS_REQUERIDOS.filter(t => !vivos.has(t))
}

/**
 * Estado de cuenta: ordena cargos (cuentas por pagar) y abonos (pagos) por fecha y calcula el saldo corrido.
 * Si se da `desde`, lo anterior se resume en un renglón de «saldo inicial».
 */
export function estadoCuenta(movs, { desde, hasta } = {}) {
  const orden = [...movs].sort((a, b) => (a.fecha === b.fecha ? (a.movimiento === b.movimiento ? String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) : a.movimiento === 'cargo' ? -1 : 1) : a.fecha < b.fecha ? -1 : 1))
  let saldo = 0; let cargos = 0; let abonos = 0
  const filas = []
  let inicial = 0
  for (const m of orden) {
    if (hasta && m.fecha > hasta) continue
    const c = n(m.cargo); const a = n(m.abono)
    if (desde && m.fecha < desde) { inicial = r2(inicial + c - a); saldo = inicial; continue }
    saldo = r2(saldo + c - a); cargos = r2(cargos + c); abonos = r2(abonos + a)
    filas.push({ ...m, cargo: c, abono: a, saldo })
  }
  return { inicial, filas, cargos, abonos, final: r2(inicial + cargos - abonos) }
}

/** Primer día del mes de una fecha ISO y último día del mismo mes. */
export function rangoMes(periodo) {
  const [y, m] = periodo.split('-').map(Number)
  const fin = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  return { desde: `${periodo}-01`, hasta: fin }
}

/** Cifras de la hoja de egresos: total, número de pagos, proveedores, por forma de pago, sin conciliar y pagados tarde. */
export function resumenEgresos(pagos) {
  const porForma = {}
  const provs = new Set()
  let total = 0; let sinConciliar = 0; let tarde = 0; let sinComprobante = 0
  for (const p of pagos) {
    const m = n(p.monto)
    total += m; provs.add(p.proveedor_id)
    porForma[p.forma_pago] = r2((porForma[p.forma_pago] ?? 0) + m)
    if (!p.conciliado) sinConciliar += m
    if (p.pagado_tarde) tarde += 1
    if (!n(p.comprobantes)) sinComprobante += 1
  }
  return { total: r2(total), pagos: pagos.length, proveedores: provs.size, porForma, sinConciliar: r2(sinConciliar), tarde, sinComprobante }
}

/** Hoja de egresos agrupada por proveedor (renglón por proveedor con total, pagos, última fecha). Ordenada de mayor a menor. */
export function egresosPorProveedor(pagos) {
  const m = new Map()
  for (const p of pagos) {
    const k = p.proveedor_id
    const x = m.get(k) ?? { proveedor_id: k, proveedor_nombre: p.proveedor_nombre, proveedor_clave: p.proveedor_clave, proveedor_categoria: p.proveedor_categoria, total: 0, pagos: 0, facturas: new Set(), ultimo: null }
    x.total = r2(x.total + n(p.monto)); x.pagos += 1
    if (p.cuenta_pagar_id) x.facturas.add(p.cuenta_pagar_id)
    if (!x.ultimo || p.fecha > x.ultimo) x.ultimo = p.fecha
    m.set(k, x)
  }
  const tot = [...m.values()].reduce((a, x) => a + x.total, 0)
  return [...m.values()].map(x => ({ ...x, id: x.proveedor_id, facturas: x.facturas.size, participacion: tot ? Math.round(x.total / tot * 1000) / 10 : 0 })).sort((a, b) => b.total - a.total)
}

/** Egresos por mes (para la mini serie de la hoja): [{ periodo, total }] ordenado. */
export function egresosPorMes(pagos) {
  const m = {}
  for (const p of pagos) { const k = String(p.fecha).slice(0, 7); m[k] = r2((m[k] ?? 0) + n(p.monto)) }
  return Object.keys(m).sort().map(periodo => ({ periodo, total: m[periodo] }))
}
