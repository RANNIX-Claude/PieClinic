// Ticket de traspaso en papel de 80 mm (la misma impresora del ticket de Caja). Sin dependencias del navegador (node --test).
// Lleva: folio, estado, sucursal que ENVÍA → sucursal que RECIBE, fechas (solicitud, envío, recepción), quién lo pidió, quién lo envía y quién lo recibe
// (con nombre; si todavía no se envía o no se recibe, queda la raya para el nombre), las piezas con SKU y variante, el total y las firmas, y el QR del folio
// que la sucursal destino escanea en Traspasos para abrirlo y darle «Recibir».

import { cssAncho, nombreParaTicket } from '../comercial/anchoTicket.js'

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const n = v => { const x = Number(v ?? 0); return Number.isInteger(x) ? String(x) : x.toFixed(2) }

export const ESTADO_TRASPASO = { solicitado: 'SOLICITADO', borrador: 'POR ENVIAR', enviado: 'EN TRÁNSITO', recibido_completo: 'RECIBIDO COMPLETO', recibido_con_diferencias: 'RECIBIDO CON DIFERENCIAS', cancelado: 'CANCELADO' }

/** Nombre para mostrar de un perfil ({ nombre, apellidos }). */
export const nombrePersona = p => (p ? [p.nombre, p.apellidos].filter(Boolean).join(' ').trim() : '')

/**
 * Quién intervino en el traspaso, a partir de la fila de `traspasos` y un mapa { id: perfil }.
 * Pidió: solicitado_por (cuando lo pidió la sucursal destino) o solicito_id (quien lo capturó). Envía: enviado_por o el responsable de envío.
 * Recibe: recibio_por (solo existe ya recibido).
 */
export function personasTraspaso(t, perfiles = {}) {
  const de = id => (id ? nombrePersona(perfiles[id]) : '')
  return { pidio: de(t?.solicitado_por) || de(t?.solicito_id), envia: de(t?.enviado_por) || de(t?.responsable_envio_id), recibe: de(t?.recibio_por), autorizo: de(t?.autorizado_por), empaco: de(t?.empacado_por), lleva: de(t?.responsable_envio_id) }
}

/**
 * HTML completo (documento) del ticket. `fechaHora` se recibe para usar el formato y la zona horaria de la clínica.
 * lineas: [{ producto_id, cantidad_enviada, cantidad_recibida }], mapa: { producto_id: { sku, nombre, modelo, color, talla } }.
 */
export function ticketTraspasoHtml({ org, tr, lineas = [], mapa = {}, personas = {}, qr = '', logo = '', fechaHora = v => String(v ?? ''), impreso = new Date().toISOString(), ancho = 80 }) {
  const recibido = /^recibido/.test(tr.estado ?? '')
  const fila = (a, b, neg) => `<div class="f${neg ? ' b' : ''}"><span>${esc(a)}</span><span>${esc(b)}</span></div>`
  const persona = (titulo, nombre, sede) => `<div class="p"><div class="sm">${esc(titulo)} · ${esc(sede)}</div>${nombre ? `<div class="b">${esc(nombre)}</div>` : '<div class="raya"></div><div class="sm">Nombre</div>'}<div class="firma"></div><div class="sm">Firma</div></div>`
  const piezas = lineas.reduce((a, l) => a + Number(l.cantidad_enviada ?? 0), 0)
  const recibidas = lineas.reduce((a, l) => a + Number(l.cantidad_recibida ?? l.cantidad_enviada ?? 0), 0)
  const renglones = lineas.map((l, i) => {
    const p = mapa[l.producto_id] ?? {}
    const variante = [p.modelo && `Mod. ${p.modelo}`, p.color, p.talla && `T. ${p.talla}`].filter(Boolean).join(' · ')
    const dif = recibido && l.cantidad_recibida != null && Number(l.cantidad_recibida) !== Number(l.cantidad_enviada) ? `<div class="det b">Recibidas: ${n(l.cantidad_recibida)}</div>` : ''
    return `${fila(`${i + 1}. ${nombreParaTicket(p.nombre) || 'Producto'}`, n(l.cantidad_enviada))}<div class="det">${esc(p.sku ?? '')}${variante ? ` · ${esc(variante)}` : ''}</div>${dif}`
  }).join('')
  const cuerpo = [
    logo ? `<img class="logo" src="${esc(logo)}" alt="">` : '',
    `<div class="c nom">${esc((org?.nombre ?? '').toUpperCase())}</div>`,
    `<div class="c b" style="margin-top:4px">TICKET DE TRASPASO</div>`,
    `<div class="folio">${esc(tr.folio ?? '')}</div>`,
    `<div class="copia">${esc(ESTADO_TRASPASO[tr.estado] ?? String(tr.estado ?? '').toUpperCase())}</div>`,
    '<hr>',
    `<div class="sm">DE (envía)</div><div class="b">${esc(tr.sede_origen)}</div>`,
    `<div class="sm" style="margin-top:3px">A (recibe)</div><div class="b">${esc(tr.sede_destino)}</div>`,
    '<hr>',
    tr.solicitado_en ? fila('Solicitado', fechaHora(tr.solicitado_en)) : '',
    tr.fecha_requerida ? fila('Requerido para', fechaHora(tr.fecha_requerida)) : '',
    fila('Enviado', tr.enviado_en ? fechaHora(tr.enviado_en) : '—'),
    fila('Recibido', tr.recibido_en ? fechaHora(tr.recibido_en) : '—'),
    tr.transporte ? fila('Transporte', tr.transporte) : '',
    personas.pidio ? fila('Lo pidió', personas.pidio) : '',
    '<hr>',
    fila('Producto', 'Cant.', true),
    renglones,
    '<hr>',
    fila(`Partidas: ${lineas.length}`, `Piezas: ${n(piezas)}`, true),
    recibido && recibidas !== piezas ? fila('Piezas recibidas', n(recibidas), true) : '',
    tr.nota_solicitud ? `<div class="sm">Nota: ${esc(tr.nota_solicitud)}</div>` : '',
    tr.comentarios ? `<div class="sm">${esc(tr.comentarios)}</div>` : '',
    '<hr>',
    persona('ENVÍA', personas.envia, tr.sede_origen),
    persona('RECIBE', personas.recibe, tr.sede_destino),
    qr ? `<img class="qr" src="${esc(qr)}" alt=""><div class="c sm">Escanéalo en Traspasos para recibir</div>` : '',
    `<div class="c sm" style="margin-top:4px">Impreso: ${esc(fechaHora(impreso))}</div>`,
  ].join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>Traspaso ${esc(tr.folio ?? '')}</title><style>${cssAncho(CSS_80, ancho)}</style></head><body>${cuerpo}</body></html>`
}

const CSS_80 = `@page{size:80mm auto;margin:2mm}*{box-sizing:border-box}body{font:11.5px/1.4 "Courier New",monospace;width:72mm;margin:0 auto;color:#000}
.c{text-align:center}.f{display:flex;justify-content:space-between;gap:6px}.f span:first-child{flex:1;min-width:0;word-break:break-word}.f span:last-child{white-space:nowrap}.b{font-weight:700}
hr{border:0;border-top:1px dashed #000;margin:6px 0}.logo{display:block;margin:2px auto 4px;max-width:34mm;max-height:20mm;object-fit:contain}.nom{font-size:14px;font-weight:700}
.sm{font-size:10.5px}.folio{text-align:center;font-size:15px;font-weight:700;margin:2px 0}.copia{border:2px solid #000;text-align:center;font-weight:700;margin:4px 0;padding:2px}
.det{font-size:10.5px;padding-left:10px}.p{margin:6px 0 8px}.raya{border-bottom:1px solid #000;height:16px}.firma{border-bottom:1px solid #000;height:26px}
.qr{display:block;margin:8px auto 2px;width:30mm;height:30mm;image-rendering:pixelated}`
