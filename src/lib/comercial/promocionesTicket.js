// Promociones al pie del ticket y destino del QR (migración 334). Lógica pura: se prueba con node --test.
export const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
export const ESPACIO_CORTE_DEFECTO = 10

const hhmm = t => String(t ?? '').slice(0, 5)
const aFecha = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** ¿La promoción aplica en este momento y sucursal? (misma regla que las campañas de IwolPark: vigencia, día, horario y cupo.) */
export function promocionAplica(p, sedeId, ahora = new Date()) {
  if (!p || !p.activa || !p.imprimir_en_ticket) return false
  if (p.sede_id && sedeId && p.sede_id !== sedeId) return false
  const hoy = aFecha(ahora)
  if (hoy < String(p.fecha_inicio).slice(0, 10) || hoy > String(p.fecha_fin).slice(0, 10)) return false
  if (p.dias_semana?.length && !p.dias_semana.includes(DIAS[ahora.getDay()])) return false
  const hora = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`
  if (hora < (hhmm(p.hora_inicio) || '00:00') || hora > (hhmm(p.hora_fin) || '23:59')) return false
  if (p.tope_impresiones && Number(p.impresiones ?? 0) >= Number(p.tope_impresiones)) return false
  return true
}

/** Promociones que salen en este ticket: primero las de la sucursal, luego las de todas; menos impresas primero (reparto parejo). */
export function promocionesDelTicket(lista, sedeId, ahora = new Date(), max = 2) {
  return (lista ?? [])
    .filter(p => promocionAplica(p, sedeId, ahora))
    .sort((a, b) => (b.sede_id ? 1 : 0) - (a.sede_id ? 1 : 0) || Number(a.impresiones ?? 0) - Number(b.impresiones ?? 0))
    .slice(0, max)
}

/** URL a la que lleva el QR: la de la sucursal con {folio} y {token} sustituidos; sin URL configurada devuelve null (el ticket usa el token de facturación). */
export function urlDelQr(sede, venta) {
  const base = String(sede?.ticket_qr_url ?? '').trim()
  if (!/^https?:\/\/\S+$/i.test(base)) return null
  return base.replace(/\{folio\}/g, encodeURIComponent(venta?.folio ?? '')).replace(/\{token\}/g, encodeURIComponent(venta?.qr_token ?? ''))
}

/** Líneas en blanco al final del ticket para que el papel avance y libere el corte. */
export function espacioCorte(sede) {
  const n = Number(sede?.ticket_espacio_corte)
  return Number.isInteger(n) && n >= 0 && n <= 30 ? n : ESPACIO_CORTE_DEFECTO
}

export const urlValida = u => u === '' || u == null || /^https?:\/\/\S+$/i.test(String(u).trim())

/** Estado de la campaña para la lista: apagada (no habilitada) · agotada (llegó a su tope) · programada (aún no inicia) · vencida · vigente. */
export function estadoPromocion(p, ahora = new Date()) {
  if (!p.activa || !p.imprimir_en_ticket) return 'apagada'
  const hoy = aFecha(ahora)
  if (hoy < String(p.fecha_inicio).slice(0, 10)) return 'programada'
  if (hoy > String(p.fecha_fin).slice(0, 10)) return 'vencida'
  if (p.tope_impresiones && Number(p.impresiones ?? 0) >= Number(p.tope_impresiones)) return 'agotada'
  return 'vigente'
}
