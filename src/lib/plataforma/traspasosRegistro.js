// Sección TRASPASOS (dic-2026): vistas por etapa, registro de lo que se movió por producto y traspasos en conflicto.
// Lógica pura (sin React ni base) para poder probarla: recibe filas de prp_traspasos y prp_traspaso_lineas.

/** Etapas del traspaso en el orden del proceso, con su etiqueta. */
export const ETAPAS = [
  ['solicitado', 'Solicitado (por autorizar)'],
  ['autorizado', 'Autorizado (por surtir)'],
  ['borrador', 'Surtido / empacado (por enviar)'],
  ['enviado', 'Enviado (en tránsito)'],
  ['recibido_completo', 'Recibido completo'],
  ['recibido_con_diferencias', 'Recibido con diferencias'],
  ['cancelado', 'Cancelado / rechazado'],
]
export const ETAPA_TXT = Object.fromEntries(ETAPAS)

/** Vistas del menú TRASPASOS (?vista=…): qué estados entran en cada una. */
export const VISTAS = {
  solicitudes: { titulo: 'Solicitudes de traspaso', sub: 'Pedidas por una sucursal; las autoriza la supervisora o un propietario', estados: ['solicitado'] },
  surtir: { titulo: 'Por surtir y enviar', sub: 'Autorizadas: la sucursal que tiene el producto lo surte, imprime el vale y lo envía', estados: ['autorizado', 'borrador'] },
  transito: { titulo: 'En tránsito', sub: 'Ya salieron del origen; la sucursal que pidió confirma de recibido partida por partida', estados: ['enviado'] },
  cerrados: { titulo: 'Traspasos cerrados', sub: 'Recibidos (completos o con diferencias) y cancelados', estados: ['recibido_completo', 'recibido_con_diferencias', 'cancelado'] },
}

/** Filtra los traspasos de una vista; sin vista (o desconocida) devuelve todos. */
export function filtrarVista(filas, vista) {
  const v = VISTAS[vista]
  return v ? filas.filter(f => v.estados.includes(f.estado)) : filas
}

const n = v => (v == null || v === '' ? 0 : Number(v))
const dias = (desde, hoy = Date.now()) => (desde ? Math.max(0, Math.floor((hoy - new Date(desde).getTime()) / 86400000)) : null)
const nombre = p => (p ? [p.nombre, p.apellidos].filter(Boolean).join(' ') : '')

/**
 * Registro de lo que se movió: una fila por producto de cada traspaso.
 * personas: { id: {nombre, apellidos} }; productos: { id: {nombre, sku, codigo_barras, talla, color} }.
 */
export function partidasRegistro(traspasos, lineas, productos = {}, personas = {}) {
  const porId = Object.fromEntries(traspasos.map(t => [t.id, t]))
  const filas = []
  for (const l of lineas) {
    const t = porId[l.traspaso_id]
    if (!t) continue
    const p = productos[l.producto_id] ?? {}
    const enviada = n(l.cantidad_enviada)
    const recibida = l.cantidad_recibida == null ? null : n(l.cantidad_recibida)
    const recibido = t.estado === 'recibido_completo' || t.estado === 'recibido_con_diferencias'
    filas.push({
      id: l.id, traspaso_id: t.id, folio: t.folio, estado: t.estado, etapa: ETAPA_TXT[t.estado] ?? t.estado,
      fecha: (t.enviado_en ?? t.fecha_envio ?? t.solicitado_en ?? t.created_at ?? '').slice(0, 10),
      solicitado_en: t.solicitado_en ?? t.created_at, enviado_en: t.enviado_en ?? null, recibido_en: t.recibido_en ?? null,
      solicito: nombre(personas[t.solicitado_por ?? t.solicito_id]) || '—',
      origen: t.sede_origen, destino: t.sede_destino,
      producto_id: l.producto_id, producto: p.nombre ?? '(producto)', sku: p.sku ?? p.codigo_barras ?? '',
      enviada, recibida: recibido ? (recibida ?? enviada) : recibida,
      faltante: recibido ? Math.max(0, enviada - (recibida ?? enviada)) : 0,
      pendiente: n(l.pendiente_diferencia), motivo: l.motivo_diferencia ?? '',
    })
  }
  return filas.sort((a, b) => String(b.solicitado_en ?? '').localeCompare(String(a.solicitado_en ?? '')) || String(a.folio).localeCompare(String(b.folio)))
}

/**
 * Traspasos en conflicto: partidas que llegaron incompletas y siguen sin aclararse (pendiente_diferencia > 0),
 * agrupadas por traspaso, con los días que llevan abiertas.
 */
export function conflictos(traspasos, lineas, productos = {}, hoy = Date.now()) {
  const porId = Object.fromEntries(traspasos.map(t => [t.id, t]))
  const grupos = new Map()
  for (const l of lineas) {
    const pend = n(l.pendiente_diferencia)
    const t = porId[l.traspaso_id]
    if (!t || pend <= 0 || t.estado !== 'recibido_con_diferencias') continue
    const g = grupos.get(t.id) ?? { id: t.id, folio: t.folio, origen: t.sede_origen, destino: t.sede_destino, recibido_en: t.recibido_en, dias: dias(t.recibido_en, hoy), partidas: [], piezas: 0 }
    const p = productos[l.producto_id] ?? {}
    g.partidas.push({ linea_id: l.id, producto: p.nombre ?? '(producto)', sku: p.sku ?? p.codigo_barras ?? '', enviada: n(l.cantidad_enviada), recibida: n(l.cantidad_recibida), resuelta: n(l.cantidad_resuelta), pendiente: pend, motivo: l.motivo_diferencia ?? '' })
    g.piezas += pend
    grupos.set(t.id, g)
  }
  return [...grupos.values()].sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0) || String(a.folio).localeCompare(String(b.folio)))
}

/**
 * Cifras de la franja de Traspasos sobre las filas YA filtradas. En una vista del menú solo salen sus etapas
 * (las demás darían siempre cero). «total» cuenta todo lo filtrado, también recibidos completos y cancelados.
 */
export function metricasTraspasos(filas, vista) {
  const estados = VISTAS[vista]?.estados
  const claves = ['solicitado', 'autorizado', 'borrador', 'enviado', 'recibido_con_diferencias'].filter(c => !estados || estados.includes(c))
  const cifra = (clave, fs) => ({ clave, cantidad: fs.length, unidades: fs.reduce((s, f) => s + n(f.unidades), 0), valor: fs.reduce((s, f) => s + n(f.valor_total), 0) })
  return [...claves.map(c => cifra(c, filas.filter(f => f.estado === c))), cifra('total', filas)]
}

/** Cifras de la sección: cuántos hay en cada etapa y cuántas piezas siguen en conflicto. */
export function resumenTraspasos(traspasos, lineas = []) {
  const r = Object.fromEntries(ETAPAS.map(([k]) => [k, 0]))
  for (const t of traspasos) if (t.estado in r) r[t.estado]++
  const abiertos = new Set(traspasos.filter(t => t.estado === 'recibido_con_diferencias').map(t => t.id))
  r.piezas_en_conflicto = lineas.filter(l => abiertos.has(l.traspaso_id)).reduce((s, l) => s + Math.max(0, n(l.pendiente_diferencia)), 0)
  r.en_conflicto = new Set(lineas.filter(l => abiertos.has(l.traspaso_id) && n(l.pendiente_diferencia) > 0).map(l => l.traspaso_id)).size
  return r
}
