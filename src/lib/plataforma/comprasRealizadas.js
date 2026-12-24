// Compras realizadas: lógica pura (sin React ni red). Junta las facturas y notas cargadas con las órdenes de compra ya recibidas,
// filtra y agrupa por mes o por proveedor. Pruebas: comprasRealizadas.test.mjs
const n = v => { const x = Number(v); return Number.isFinite(x) ? x : 0 }
const plano = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const folioLimpio = s => plano(s).replace(/[^a-z0-9]/g, '')
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
export const SIN_PROVEEDOR = 'Sin proveedor registrado'

/** ¿La fecha es creíble? Una captura como 0026-12-22 o una fecha futura se marca para revisarla. */
export const fechaCreible = (f, hoy) => /^\d{4}-\d{2}-\d{2}/.test(f ?? '') && f.slice(0, 10) >= '2000-01-01' && (!hoy || f.slice(0, 10) <= hoy)

/**
 * Lista única de compras, de la más reciente a la más antigua (las de fecha dudosa, al final).
 * Una orden recibida cuya factura ya se cargó (mismo proveedor y folio) no se repite: se queda la factura, que trae el documento.
 */
export function unirCompras({ documentos = [], ordenes = [], recepciones = [], hoy } = {}) {
  const facturas = new Set(documentos.filter(d => d.folio && d.proveedor_id).flatMap(d => [`${d.proveedor_id}|${folioLimpio(d.folio)}`, `${d.proveedor_id}|${folioLimpio(`${d.serie ?? ''}${d.folio}`)}`]))
  const recs = {}
  for (const r of recepciones) (recs[r.oc_id] ??= []).push(r)
  const deDocs = documentos.map(d => ({
    id: `d:${d.id}`, tipo: 'documento', ref: d.id, fecha: d.fecha, folio: d.folio ? `${d.serie ?? ''}${d.folio}` : null, proveedor_id: d.proveedor_id ?? null,
    proveedor: d.proveedor_nombre || SIN_PROVEEDOR, sede_id: d.sede_id, sede: d.sede_nombre, renglones: n(d.renglones), piezas: n(d.piezas),
    total: n(d.total) || n(d.subtotal), archivo: d.archivo_path || null, estado_pago: d.estado_pago ?? null,
  }))
  const deOrdenes = ordenes.filter(o => ['recibida', 'recibida_parcial'].includes(o.estado)).flatMap(o => {
    const rs = recs[o.id] ?? [], conFactura = rs.filter(r => r.factura_numero)
    if (conFactura.length && conFactura.every(r => facturas.has(`${o.proveedor_id}|${folioLimpio(r.factura_numero)}`))) return []
    return [{
      id: `o:${o.id}`, tipo: 'orden', ref: o.id, fecha: (rs.map(r => r.fecha).filter(Boolean).sort()[0] ?? o.fecha)?.slice(0, 10), folio: o.folio, proveedor_id: o.proveedor_id ?? null,
      proveedor: o.proveedor_nombre || SIN_PROVEEDOR, sede_id: o.sede_id, sede: o.sede_nombre, renglones: n(o.partidas), piezas: null,
      total: n(o.total), archivo: null, estado_pago: null,
    }]
  })
  return [...deDocs, ...deOrdenes].map(c => ({ ...c, fechaDudosa: !fechaCreible(c.fecha, hoy) }))
    .sort((a, b) => a.fechaDudosa - b.fechaDudosa || String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')) || a.proveedor.localeCompare(b.proveedor, 'es'))
}

/** Filtra. `textoDetalle` = { idCompra: 'nombres y claves de sus productos' } para buscar también dentro del detalle. */
export function filtrarCompras(compras, { texto = '', desde = '', hasta = '', sede = '', proveedor = '', documento = '' } = {}, textoDetalle = {}) {
  const palabras = plano(texto).split(/\s+/).filter(Boolean)
  return compras.filter(c => (!desde || c.fecha >= desde) && (!hasta || c.fecha <= hasta) && (!sede || c.sede_id === sede)
    && (!proveedor || (c.proveedor_id ?? c.proveedor) === proveedor) && (!documento || (documento === 'con') === !!c.archivo)
    && (!palabras.length || (t => palabras.every(p => t.includes(p)))(plano(`${c.proveedor} ${c.folio ?? ''} ${c.sede ?? ''} ${textoDetalle[c.id] ?? ''}`))))
}

/** Agrupa por 'mes' (conserva el orden de la lista) o por 'proveedor' (alfabético, sin proveedor al final), con cifras por grupo. */
export function agruparCompras(compras, por = 'mes') {
  const m = new Map()
  for (const c of compras) {
    const clave = por === 'proveedor' ? (c.proveedor_id ?? c.proveedor) : c.fechaDudosa ? 'dudosa' : c.fecha.slice(0, 7)
    const titulo = por === 'proveedor' ? c.proveedor : c.fechaDudosa ? 'Fecha por revisar' : `${MESES[+c.fecha.slice(5, 7) - 1]} ${c.fecha.slice(0, 4)}`
    const g = m.get(clave) ?? { clave, titulo, proveedor_id: por === 'proveedor' ? c.proveedor_id : null, compras: [], total: 0 }
    g.compras.push(c); g.total = Math.round((g.total + c.total) * 100) / 100
    m.set(clave, g)
  }
  const grupos = [...m.values()]
  return por === 'proveedor' ? grupos.sort((a, b) => (a.titulo === SIN_PROVEEDOR) - (b.titulo === SIN_PROVEEDOR) || a.titulo.localeCompare(b.titulo, 'es')) : grupos
}

/** Cómo se abre el documento: 'imagen' (dentro de la pantalla), 'otro' (pestaña nueva) o null si no hay. */
export const tipoDocumento = ruta => (!ruta ? null : /\.(jpe?g|png|webp|gif)$/i.test(ruta) ? 'imagen' : 'otro')
