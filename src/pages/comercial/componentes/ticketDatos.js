// Carga los datos de un ticket (venta, líneas, pagos) para imprimirlo.
import QRCode from 'qrcode'
import { leer, leerUno, rpc } from '../../../lib/api'
import { promocionesDelTicket, urlDelQr } from '../../../lib/comercial/promocionesTicket'
import { ticketHtml, devolucionHtml, imprimirHtml } from './ticket'

export async function cargarTicket(ventaId) {
  const [v, l, p] = await Promise.all([
    leerUno('prp_ventas', { id: ventaId }),
    leer('prp_venta_lineas', { sedeCol: false, filtros: { venta_id: ventaId }, orden: { columna: 'orden' } }),
    leer('pagos', { sedeCol: false, filtros: { venta_id: ventaId }, orden: { columna: 'created_at' } }),
  ])
  const error = v.error ?? l.error ?? p.error
  return { venta: v.data, lineas: l.data, pagos: p.data, error }
}

/** Próximas citas del cliente, para imprimirlas en su ticket. Si no se pueden leer, el ticket sale igual sin ellas. */
async function proximasCitas(venta) {
  if (!venta.paciente_id || venta.estado === 'cancelada') return []
  const r = await leer('prp_agenda', { sedeCol: false, filtros: { paciente_id: venta.paciente_id, estado: ['por_confirmar', 'confirmada'], inicio: { gte: new Date().toISOString() } }, orden: { columna: 'inicio' }, limite: 6 }).catch(() => null)
  return r?.error ? [] : r?.data ?? []
}

/** Imprime el ticket (con marca «COPIA n» si es reimpresión). Devuelve false si el navegador bloqueó la ventana. */
export async function imprimirTicketDe(ventaId, { org, sede, copia } = {}) {
  const d = await cargarTicket(ventaId)
  if (d.error || !d.venta) return false
  // Logo de la clínica (si tiene) o el de la aplicación, con URL absoluta (la ventana del ticket no hereda la base de la página).
  const logo = org?.logo_url && /^https?:/.test(org.logo_url) ? org.logo_url : `${window.location.origin}${import.meta.env.BASE_URL}logo-ticket.png`
  // Parámetros de la sucursal que emitió la venta (URL del QR, leyenda, espacio de corte). Si no se pueden leer, el ticket sale con los valores por omisión.
  const sedeId = d.venta.sede_id ?? sede?.id
  const sedeDb = sedeId ? (await leerUno('sedes', { id: sedeId })).data : null
  const sedeTicket = { ...sede, ...(sedeDb ?? {}) }
  // Promociones vigentes (módulo de promociones, migración 334): hasta 2 por ticket. Es publicidad: si falla la consulta el ticket sale igual.
  const promos = (await leer('promociones', { sedeCol: false, filtros: { activa: true, imprimir_en_ticket: true }, limite: 100 }).catch(() => ({ data: [] }))).data
  const elegidas = promocionesDelTicket(promos, sedeId)
  const impresas = []
  for (const p of elegidas) {
    if (copia) { impresas.push(p); continue }   // una reimpresión muestra la promoción pero no cuenta otro impacto
    const r = await rpc('registrar_impacto_promocion', { p_promocion: p.id, p_venta: d.venta.id, p_sede: sedeId ?? null })
    if (r.data === true) impresas.push(p)
  }
  // El QR lleva a la URL que fijó el administrador para la sucursal; sin URL, al token de facturación (comportamiento anterior).
  const contenidoQr = urlDelQr(sedeTicket, d.venta) ?? (d.venta.qr_token ? String(d.venta.qr_token) : null)
  const qr = contenidoQr ? await QRCode.toDataURL(contenidoQr, { margin: 0, width: 240, errorCorrectionLevel: 'M' }).catch(() => null) : null
  return imprimirHtml(ticketHtml({ org, sede: sedeTicket, venta: d.venta, lineas: d.lineas, pagos: d.pagos, copia, logo, qr, promos: impresas, citas: await proximasCitas(d.venta) }))
}

/** Imprime el ticket de una devolución (o, con `soloMonedero`, el comprobante del abono al monedero) leyéndola por id de prp_devoluciones_ticket. */
export async function imprimirDevolucionDe(devId, { org, sede, soloMonedero = false, copia } = {}) {
  const { data: dev } = await leerUno('prp_devoluciones_ticket', { id: devId })
  if (!dev) return false
  const logo = org?.logo_url && /^https?:/.test(org.logo_url) ? org.logo_url : `${window.location.origin}${import.meta.env.BASE_URL}logo-ticket.png`
  const sedeDb = dev.sede_id ? (await leerUno('sedes', { id: dev.sede_id })).data : null
  return imprimirHtml(devolucionHtml({ org, sede: { ...sede, ...(sedeDb ?? {}) }, dev, logo, soloMonedero, copia }))
}
