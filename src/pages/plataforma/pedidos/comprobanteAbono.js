// Comprobante impreso de un abono de pedido especial (80 mm): referencia el pedido, lo pedido, lo pagado y lo pendiente.
import { leer, leerUno } from '../../../lib/api'
import { comprobanteAbonoHtml, imprimirHtml } from '../../comercial/componentes/ticket'

/** Imprime el comprobante. `abono` = {folio, monto, metodo, pagado_en}; `pedido` = fila de prp_pedidos_especiales (con abonado/pendiente al día si se conocen). Devuelve false si el navegador bloqueó la ventana. */
export async function imprimirComprobanteAbono({ org, sede, pedido, abono, cajero, copia }) {
  const [l, s] = await Promise.all([
    leer('prp_pedido_lineas', { sedeCol: false, filtros: { pedido_id: pedido.id }, orden: { columna: 'orden' } }),
    pedido.sede_id ? leerUno('sedes', { id: pedido.sede_id }) : Promise.resolve({ data: null }),
  ])
  const logo = org?.logo_url && /^https?:/.test(org.logo_url) ? org.logo_url : `${window.location.origin}${import.meta.env.BASE_URL}logo-ticket.png`
  return imprimirHtml(comprobanteAbonoHtml({ org, sede: { ...sede, ...(s.data ?? {}) }, pedido, lineas: l.data ?? [], abono, cajero, logo, copia }))
}
