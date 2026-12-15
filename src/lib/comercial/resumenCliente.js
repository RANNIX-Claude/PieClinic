// Cifras de la ficha del cliente. «Total gastado» es NETO: lo cobrado en sus tickets menos lo que se le devolvió de esos tickets (a monedero, efectivo o
// tarjeta). Antes sumaba el ticket completo aunque se hubiera devuelto (una compra de $1,000 devuelta al monedero y luego usada contaba dos veces).
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const r2 = n => Math.round(n * 100) / 100

/** ventas: filas de prp_ventas; devoluciones: filas de prp_devoluciones_ticket; cobradas: estados que cuentan como cobrados. */
export function resumenCompras(ventas, devoluciones, cobradas) {
  const cob = (ventas ?? []).filter(v => cobradas.includes(v.estado))
  const ids = new Set(cob.map(v => v.id))
  const bruto = r2(cob.reduce((a, v) => a + num(v.total), 0))
  const devuelto = r2((devoluciones ?? []).filter(d => ids.has(d.venta_id)).reduce((a, d) => a + num(d.monto_total), 0))
  const fechas = cob.map(v => v.cobrada_en ?? v.created_at).filter(Boolean).sort()
  return { tickets: cob.length, bruto, devuelto, total: r2(bruto - devuelto), primera: fechas[0], ultima: fechas.at(-1) }
}
