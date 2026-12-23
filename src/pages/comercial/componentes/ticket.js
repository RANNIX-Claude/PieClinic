// Ticket imprimible de 80 mm (y corte de caja). Se arma como HTML y se imprime en una ventana aparte.
import { moneda, fechaHora, fechaLarga, hora } from '../../../lib/formato'
import { anchoDeSede, cssAncho, nombreParaTicket } from '../../../lib/comercial/anchoTicket'
import { espacioCorte } from '../../../lib/comercial/promocionesTicket'

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const fila = (izq, der, negrita) => `<div class="f${negrita ? ' b' : ''}"><span>${esc(izq)}</span><span>${esc(der)}</span></div>`
const ETQ_METODO = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', clip: 'Clip', gift_card: 'Gift card', cortesia: 'Cortesía', anticipo: 'Anticipo', monedero: 'Monedero' }

const CSS_80 = `@page{size:80mm auto;margin:2mm}*{box-sizing:border-box}body{font:11.5px/1.4 "Courier New",monospace;width:72mm;margin:0 auto;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.c{text-align:center}.f{display:flex;justify-content:space-between;gap:6px}.f span:first-child{flex:1;min-width:0;word-break:break-word}.f span:last-child{white-space:nowrap}.b{font-weight:700}hr{border:0;border-top:1px dashed #000;margin:6px 0}
.logo{display:block;margin:2px auto 4px;max-width:34mm;max-height:20mm;object-fit:contain}.nom{font-size:14px;font-weight:700;letter-spacing:.3px}.sm{font-size:10.5px}
.folio{text-align:center;font-size:13px;font-weight:700;margin:2px 0}.copia{border:2px solid #000;text-align:center;font-weight:700;margin:4px 0;padding:2px}
.tot{font-size:16px;font-weight:700;margin:3px 0}.det{font-size:10.5px;padding-left:10px}.qr{display:block;margin:6px auto 2px;width:30mm;height:30mm;image-rendering:pixelated}.tok{font-size:9px;word-break:break-all}
.promo{border:1px dashed #000;margin:6px 0;padding:4px;text-align:center}.promo .t{background:#000;color:#fff;font-size:18px;font-weight:700;padding:3px 0;margin:3px 0}.promo img{display:block;margin:3px auto;max-width:34mm;max-height:18mm;object-fit:contain}.promo .cod{border:1px dashed #000;font-size:14px;font-weight:700;margin:3px 6px;padding:1px}`

/** CSS del ticket según el ancho del papel de la sucursal (sedes.ticket_ancho_mm: 80 o 58). */
const css = sede => cssAncho(CSS_80, anchoDeSede(sede))

/** HTML del ticket. `copia` = 'COPIA 1' en reimpresiones (P-060). `logo` = URL absoluta del logo; `qr` = imagen (data URL) del QR del ticket. */
/** Referencia del pago bajo su renglón: autorización de la tarjeta y clave de rastreo de la transferencia (también Clip, gift card, cortesía). */
const ETQ_REF = { tarjeta: 'Autorización', transferencia: 'Rastreo', clip: 'ID Clip', gift_card: 'Código', cortesia: 'Motivo' }
const refPago = p => (p.referencia && ETQ_REF[p.metodo] ? `<div class="det">${ETQ_REF[p.metodo]}: ${esc(p.referencia)}</div>` : '')

/** Bloque de una promoción vigente (se imprime al pie, antes del QR). */
const promoHtml = p => `<div class="promo">${/^data:image\/(png|jpeg|webp);base64,/.test(p.logo_data ?? '') ? `<img src="${esc(p.logo_data)}" alt="">` : ''}${p.subtitulo ? `<div class="b">${esc(p.subtitulo)}</div>` : ''}<div class="t">${esc(p.titulo)}</div>${p.texto ? `<div class="b">${esc(p.texto)}</div>` : ''}${p.codigo ? `<div class="cod">${esc(p.codigo)}</div>` : ''}<div class="sm">Vigente hasta ${esc(String(p.fecha_fin).slice(0, 10).split('-').reverse().join('/'))}</div></div>`

/** «Usted tiene las siguientes citas»: día, hora y servicio; la sucursal solo si no es la del ticket. */
const citasHtml = (citas, sedeId) => (citas.length ? `<div class="c b">${citas.length === 1 ? 'USTED TIENE LA SIGUIENTE CITA' : 'USTED TIENE LAS SIGUIENTES CITAS'}</div>${citas.map(c => `<div class="b">${esc(fechaLarga(c.inicio).replace(/ de \d{4}$/, ''))} · ${esc(hora(c.inicio))} h</div><div class="det">${esc(c.servicio_nombre ?? '')}${c.sede_id && sedeId && c.sede_id !== sedeId ? ` · ${esc(c.sede_nombre ?? '')}` : ''}</div>`).join('')}<hr>` : '')

export function ticketHtml({ org, sede, venta, lineas, pagos, copia, logo, qr, promos = [], citas = [] }) {
  const total = Number(venta.total)
  const pagoLinea = p => fila(`${ETQ_METODO[p.metodo] ?? p.metodo}${p.ultimos4 ? ` ****${p.ultimos4}` : ''}`, (p.metodo === 'anticipo' ? '-' : '') + moneda(p.metodo === 'efectivo' && p.efectivo_recibido ? p.efectivo_recibido : p.monto))
  const cuerpo = [
    logo ? `<img class="logo" src="${esc(logo)}" alt="">` : '',
    `<div class="c nom">${esc((org?.nombre ?? '').toUpperCase())}</div>`,
    `<div class="c sm">${esc(sede?.nombre ?? venta.sede_nombre ?? '')}</div>`,
    sede?.direccion ? `<div class="c sm">${esc(sede.direccion)}</div>` : '',
    sede?.telefono ? `<div class="c sm">Tel. ${esc(sede.telefono)}</div>` : '',
    '<hr>',
    `<div class="folio">TICKET ${esc(venta.folio ?? '')}</div>`,
    `<div class="c sm">${esc(fechaHora(venta.cobrada_en ?? venta.created_at))}</div>`,
    `<div class="sm">Cajero: ${esc(venta.cajero_nombre ?? '')}</div>`,
    `<div class="sm">Cliente: ${esc(venta.paciente_nombre ?? "Cliente general")}</div>`,
    venta.podologo_nombre && !lineas.some(l => l.atendio_nombre) ? `<div class="sm">Atendió: ${esc(venta.podologo_nombre)}</div>` : '',
    copia ? `<div class="copia">${esc(copia)} — NO ES ORIGINAL</div>` : '',
    venta?.historica ? `<div class="copia">HISTÓRICO · nota del ${esc(String(venta.fecha_nota ?? '').split('-').reverse().join('/'))}</div>` : '',   // migración 430
    '<hr>',
    ...lineas.map(l => {
      const cant = Number(l.cantidad)
      return `${fila(nombreParaTicket(l.descripcion), moneda(l.importe_bruto).replace('$', ''))}${cant !== 1 ? `<div class="det">${cant} × ${moneda(l.precio_unitario).replace('$', '')}</div>` : ''}${l.atendio_nombre && l.tipo === 'servicio' ? `<div class="det">Atendió: ${esc(l.atendio_nombre)}</div>` : ''}${Number(l.descuento) > 0 ? fila('  descuento', '-' + moneda(l.descuento).replace('$', '')) : ''}`
    }),
    '<hr>',
    fila('Subtotal', moneda(venta.subtotal)),
    Number(venta.descuento_total) > 0 ? fila('Descuento', '-' + moneda(venta.descuento_total)) : '',
    fila('IVA incluido', moneda(venta.iva_total)),
    `<div class="f tot"><span>TOTAL</span><span>${moneda(total)}</span></div>`,
    '<hr>',
    ...pagos.map(p => pagoLinea(p) + refPago(p)),
    ...pagos.filter(p => Number(p.cambio) > 0).map(p => fila('Cambio', moneda(p.cambio), true)),
    '<hr>',
    citasHtml(citas, venta.sede_id ?? sede?.id),
    ...promos.map(promoHtml),
    qr ? `<img class="qr" src="${esc(qr)}" alt="QR del ticket">` : '',
    qr && sede?.ticket_qr_leyenda ? `<div class="c sm b">${esc(sede.ticket_qr_leyenda)}</div>` : '',
    venta.qr_token ? `<div class="c tok">${esc(venta.qr_token)}</div>` : '',
    '<div class="c sm">Para facturar presente este ticket</div>',
    '<div class="c b" style="margin-top:4px">¡Gracias por su visita!</div>',
    // Líneas en blanco después del QR: el papel avanza y libera la cuchilla sin cortar el código (n por sucursal).
    ...Array.from({ length: espacioCorte(sede) }, () => '<div>&nbsp;</div>'),
  ].join('')
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Ticket ${esc(venta.folio)}</title><style>${css(sede)}</style></head><body>${cuerpo}</body></html>`
}

/**
 * Comprobante de ABONO de un pedido especial (zapatos, plantillas…): referencia el pedido, lo que se pidió, lo pagado y lo que queda pendiente.
 * No es un ticket de venta (la venta se genera al entregar): sirve de constancia para el cliente.
 */
export function comprobanteAbonoHtml({ org, sede, pedido, lineas = [], abono, cajero, logo, copia }) {
  const parametros = l => (l.caracteristicas ?? []).map(c => c.frase).filter(Boolean).join('; ')
  const cuerpo = [
    logo ? `<img class="logo" src="${esc(logo)}" alt="">` : '',
    `<div class="c nom">${esc((org?.nombre ?? '').toUpperCase())}</div>`,
    `<div class="c sm">${esc(sede?.nombre ?? pedido.sede_nombre ?? '')}</div>`,
    sede?.direccion ? `<div class="c sm">${esc(sede.direccion)}</div>` : '',
    sede?.telefono ? `<div class="c sm">Tel. ${esc(sede.telefono)}</div>` : '',
    '<hr>',
    `<div class="folio">ABONO ${esc(abono.folio ?? '')}</div>`,
    `<div class="c sm b">${esc(pedido.tipo_etiqueta ?? 'PEDIDO ESPECIAL')}</div>`,
    `<div class="c sm">${esc(fechaHora(abono.pagado_en ?? new Date()))}</div>`,
    `<div class="sm">Cajero: ${esc(cajero ?? '')}</div>`,
    `<div class="sm">Cliente: ${esc(pedido.paciente_nombre ?? '')}</div>`,
    `<div class="sm b">${pedido.tipo_etiqueta ? 'Ticket' : 'Pedido'}: ${esc(pedido.folio ?? '')}</div>`,
    copia ? `<div class="copia">${esc(copia)} — NO ES ORIGINAL</div>` : '',
    '<hr>',
    ...lineas.map(l => `${fila(`${Number(l.cantidad)} × ${nombreParaTicket(l.descripcion)}`, moneda(l.importe).replace('$', ''))}${parametros(l) ? `<div class="det">${esc(parametros(l))}</div>` : ''}`),
    '<hr>',
    `<div class="f tot"><span>TOTAL</span><span>${moneda(pedido.total)}</span></div>`,
    fila(`Este abono (${ETQ_METODO[abono.metodo] ?? abono.metodo})`, moneda(abono.monto), true),
    fila('Total abonado', moneda(pedido.abonado ?? pedido.anticipo_monto)),
    `<div class="f tot"><span>PENDIENTE</span><span>${moneda(pedido.pendiente ?? pedido.saldo)}</span></div>`,
    '<hr>',
    pedido.fecha_prometida ? `<div class="c sm">${esc(pedido.etiqueta_fecha ?? 'Entrega prometida')}: ${esc(String(pedido.fecha_prometida).slice(0, 10).split('-').reverse().join('/'))}</div>` : '',
    `<div class="c sm">${esc(pedido.saldo_texto ?? 'El saldo se paga al recoger su pedido.')}</div>`,
    '<div class="c sm">Este comprobante no es una factura.</div>',
    '<div class="c b" style="margin-top:4px">¡Gracias por su preferencia!</div>',
    ...Array.from({ length: espacioCorte(sede) }, () => '<div>&nbsp;</div>'),
  ].join('')
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Abono ${esc(abono.folio)}</title><style>${css(sede)}</style></head><body>${cuerpo}</body></html>`
}

/**
 * Ticket de DEVOLUCIÓN (migración 361) con su folio propio, o —con `soloMonedero`— el comprobante del abono al monedero del cliente.
 * `dev` es una fila de prp_devoluciones_ticket (con `detalle`, saldos del monedero y datos de la sucursal). Dice a dónde fue el dinero:
 * monedero, efectivo entregado de la caja o reembolso a tarjeta (pendiente o ya hecho).
 */
export function devolucionHtml({ org, sede, dev, logo, copia, soloMonedero = false }) {
  const mon = Number(dev.monto_monedero) || 0, reem = Number(dev.monto_reembolso) || 0
  const destinoReem = dev.destino === 'efectivo' ? 'Efectivo entregado de la caja' : dev.estado_reembolso === 'reembolsado' ? 'Reembolso a tarjeta (hecho)' : 'Reembolso a tarjeta PENDIENTE'
  const cuerpo = [
    logo ? `<img class="logo" src="${esc(logo)}" alt="">` : '',
    `<div class="c nom">${esc((org?.nombre ?? '').toUpperCase())}</div>`,
    `<div class="c sm">${esc(sede?.nombre ?? dev.sede_nombre ?? '')}</div>`,
    (sede?.direccion ?? dev.sede_direccion) ? `<div class="c sm">${esc(sede?.direccion ?? dev.sede_direccion)}</div>` : '',
    (sede?.telefono ?? dev.sede_telefono) ? `<div class="c sm">Tel. ${esc(sede?.telefono ?? dev.sede_telefono)}</div>` : '',
    '<hr>',
    `<div class="folio">${soloMonedero ? 'ABONO A MONEDERO' : 'DEVOLUCIÓN'} ${esc(dev.folio ?? '')}</div>`,
    `<div class="c sm">${esc(fechaHora(dev.created_at))}</div>`,
    `<div class="sm">Ticket de origen: <b>${esc(dev.venta_folio ?? '')}</b>${dev.venta_cobrada_en ? ` (${esc(fechaHora(dev.venta_cobrada_en))})` : ''}</div>`,
    `<div class="sm">Cliente: ${esc(dev.cliente_nombre ?? 'Cliente general')}</div>`,
    `<div class="sm">Registró: ${esc(dev.usuario_nombre ?? '')}</div>`,
    `<div class="sm">Autorizó: ${esc(dev.autorizo_nombre ?? '')}</div>`,
    `<div class="sm">Motivo: ${esc(dev.motivo ?? '')}</div>`,
    copia ? `<div class="copia">${esc(copia)} — NO ES ORIGINAL</div>` : '',
    '<hr>',
    ...(soloMonedero ? [] : [
      ...(dev.detalle ?? []).map(x => `${fila(`${Number(x.cantidad)} × ${nombreParaTicket(x.descripcion)}`, moneda(x.monto).replace('$', ''))}${x.reingresa ? '<div class="det">La pieza regresó al inventario</div>' : ''}`),
      '<hr>',
      `<div class="f tot"><span>DEVUELTO</span><span>${moneda(dev.monto_total)}</span></div>`,
      mon > 0 ? fila('A monedero del cliente', moneda(mon)) : '',
      reem > 0 ? fila(destinoReem, moneda(reem)) : '',
      '<hr>',
    ]),
    mon > 0 ? [
      '<div class="c b">MONEDERO DEL CLIENTE</div>',
      dev.monedero_folio ? `<div class="folio">${esc(dev.monedero_folio)}</div>` : '',
      fila('Saldo anterior', moneda(dev.saldo_monedero_antes)),
      fila('Abono', '+' + moneda(mon), true),
      `<div class="f tot"><span>SALDO NUEVO</span><span>${moneda(dev.saldo_monedero_despues)}</span></div>`,
      '<div class="c sm">Para pagar con su monedero dé este folio en caja. Vale en todas las sucursales, no caduca y no se canjea por efectivo.</div>',
      '<hr>',
    ].join('') : '',
    '<div class="c sm">Este comprobante no es una factura ni una nota de crédito.</div>',
    '<br><div class="c">______________________<br>Firma del cliente</div>',
    ...Array.from({ length: espacioCorte(sede) }, () => '<div>&nbsp;</div>'),
  ].join('')
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${soloMonedero ? 'Abono' : 'Devolución'} ${esc(dev.folio)}</title><style>${css(sede)}</style></head><body>${cuerpo}</body></html>`
}

/** Vista previa de una campaña tal como sale al pie del ticket (para la pantalla de Promociones). */
export const promoVistaPreviaHtml = p => `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${css()}</style></head><body>${promoHtml(p)}</body></html>`

/** HTML del corte de caja del turno. */
export function corteHtml({ org, sede, turno, resumen, contado, diferencia, justificacion }) {
  const r = resumen
  const cuerpo = [
    `<div class="c b">${esc((org?.nombre ?? '').toUpperCase())}</div>`, `<div class="c">CORTE DE CAJA · ${esc(sede?.nombre ?? turno.sede_nombre ?? '')}</div>`,
    `<div class="c">${esc(turno.caja)} · ${esc(turno.nombre_turno ?? '')}</div>`, `<div class="c">${fechaHora(turno.apertura_en)} – ${fechaHora(turno.cierre_en ?? new Date())}</div>`,
    `<div>Cajero: ${esc(turno.cajero_nombre ?? '')}</div>`, '<hr>',
    fila('Fondo inicial', moneda(r.fondo_inicial)), fila('Efectivo', moneda(r.ventas_efectivo)), fila('Tarjeta', moneda(r.ventas_tarjeta)), fila('Transferencia', moneda(r.ventas_transferencia)),
    fila('Clip', moneda(r.ventas_clip)), fila('Gift card', moneda(r.ventas_gift_card)), fila('Monedero*', moneda(r.ventas_monedero ?? 0)), fila('Anticipos aplicados*', moneda(r.anticipos_aplicados)), fila('Cortesías', moneda(r.cortesias)),
    fila('Retiros / gastos', '-' + moneda(r.retiros)), fila('Cancelaciones efectivo', '-' + moneda(r.cancelaciones_efectivo)), '<hr>',
    fila('Ventas del turno', moneda(r.ventas_total), true), fila('Efectivo esperado', moneda(r.efectivo_esperado), true),
    contado != null ? fila('Efectivo contado', moneda(contado), true) : '', diferencia != null ? fila('Diferencia', moneda(diferencia), true) : '',
    justificacion ? `<div>Justificación: ${esc(justificacion)}</div>` : '', '<hr>', '<div>*No es dinero del turno.</div>', '<br><div class="c">______________________<br>Firma del cajero</div>',
  ].join('')
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Corte de caja</title><style>${css(sede)}</style></head><body>${cuerpo}</body></html>`
}

/** ¿Pantalla de celular o tableta? Ahí las ventanas emergentes se bloquean o salen recortadas: el ticket se muestra dentro de la propia aplicación. */
const esMovil = () => typeof window !== 'undefined' && (window.matchMedia?.('(max-width: 820px)').matches || window.matchMedia?.('(pointer: coarse)').matches)

/** Vista del ticket a pantalla completa (responsiva): se ve completo, con zoom para ajustarlo al ancho, y de ahí se imprime o se comparte. */
function verTicketEnPantalla(html) {
  const viewport = '<meta name="viewport" content="width=device-width,initial-scale=1">'
  const doc = html.replace('<head>', '<head>' + viewport).replace('</style>', '@media screen{html{background:#fff}body{width:'+(html.includes('size:58mm') ? '46' : '72')+'mm;max-width:100%;padding:10px 0 24px}}</style>')
  const cont = document.createElement('div')
  cont.setAttribute('role', 'dialog'); cont.setAttribute('aria-label', 'Ticket')
  cont.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#e5e7eb;display:flex;flex-direction:column'
  const barra = document.createElement('div')
  barra.style.cssText = 'display:flex;gap:8px;padding:10px;background:#111827;justify-content:space-between;align-items:center'
  const mkBtn = (txt, fondo) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.style.cssText = 'flex:1;min-height:44px;border:0;border-radius:8px;font:600 15px system-ui;color:#fff;background:' + fondo; return b }
  const bCerrar = mkBtn('Cerrar', '#4b5563'), bImprimir = mkBtn('Imprimir / compartir', '#0f766e')
  barra.append(bCerrar, bImprimir)
  const marco = document.createElement('iframe')
  marco.title = 'Ticket'; marco.srcdoc = doc
  marco.style.cssText = 'flex:1;width:100%;border:0;background:#fff;max-width:420px;margin:0 auto'
  cont.append(barra, marco); document.body.append(cont)
  const cerrar = () => { cont.remove(); document.removeEventListener('keydown', alTeclear) }
  const alTeclear = e => { if (e.key === 'Escape') cerrar() }
  document.addEventListener('keydown', alTeclear)
  bCerrar.onclick = cerrar
  bImprimir.onclick = () => { try { marco.contentWindow.focus(); marco.contentWindow.print() } catch { window.print() } }
  return true
}

/** Muestra el ticket: en celular o tableta, a pantalla completa dentro de la aplicación; en escritorio abre una ventana y lanza la impresión (debe llamarse desde un clic). */
export function imprimirHtml(html) {
  if (esMovil()) return verTicketEnPantalla(html)
  const w = window.open('', '_blank', 'width=380,height=640')
  if (!w) return verTicketEnPantalla(html)
  w.document.open(); w.document.write(html); w.document.close()
  w.focus()
  const imgs = () => Promise.all([...w.document.images].map(i => (i.complete ? null : new Promise(r => { i.onload = i.onerror = r }))))
  Promise.race([imgs(), new Promise(r => setTimeout(r, 2500))]).then(() => setTimeout(() => w.print(), 150))
  return true
}
