// Comprobante de ANTICIPO de un ticket con saldo por cobrar (80 mm). Reusa el formato del comprobante de abono de pedidos.
import { leer, leerUno } from '../../../lib/api'
import { comprobanteAbonoHtml, imprimirHtml } from './ticket'

/** `r` = respuesta de anticipo_dejar_en_ticket; `lineas` = [{cantidad, descripcion, importe, caracteristicas:[{frase}]}]. */
export async function imprimirComprobanteAnticipo({ org, sede, cliente, r, lineas, cajero, copia }) {
  const logo = org?.logo_url && /^https?:/.test(org.logo_url) ? org.logo_url : `${window.location.origin}${import.meta.env.BASE_URL}logo-ticket.png`
  return imprimirHtml(comprobanteAbonoHtml({
    org, sede, lineas, cajero, logo, copia,
    pedido: { folio: r.ticket, paciente_nombre: cliente, total: r.total, abonado: r.abonado, pendiente: r.pendiente, fecha_prometida: r.fecha_saldo,
      tipo_etiqueta: 'SALDO POR COBRAR', etiqueta_fecha: 'Fecha del siguiente pago', saldo_texto: 'El saldo se paga al recoger su pedido o en la fecha indicada.' },
    abono: { folio: r.folio, monto: r.monto, metodo: r.metodo, pagado_en: new Date() },
  }))
}

/** Reimpresión desde «Por cobrar»: arma las líneas del ticket y el último anticipo desde la base. */
export async function reimprimirComprobanteCuenta({ org, fila, cajero }) {
  const [l, a, s] = await Promise.all([
    leer('prp_venta_lineas', { sedeCol: false, filtros: { venta_id: fila.venta_id }, orden: { columna: 'orden' } }),
    leer('prp_anticipos', { sedeCol: false, filtros: { venta_cuenta_id: fila.venta_id, estado: 'pagado' }, orden: { columna: 'pagado_en', asc: false }, limite: 1 }),
    leerUno('sedes', { id: fila.sede_id }),
  ])
  const u = a.data?.[0]
  if (!u) return false
  return imprimirComprobanteAnticipo({ org, sede: s.data, cliente: fila.paciente_nombre, cajero, lineas: (l.data ?? []).map(x => ({ cantidad: x.cantidad, descripcion: x.descripcion, importe: x.importe })),
    r: { ticket: fila.folio, folio: u.folio, total: fila.total, abonado: fila.abonado, pendiente: fila.saldo, fecha_saldo: fila.fecha_saldo, monto: u.monto, metodo: u.metodo }, copia: 'COPIA' })
}
