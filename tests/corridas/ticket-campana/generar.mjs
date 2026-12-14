// Renderiza un ticket de ejemplo con el código real (ticketHtml, QRCode, promocionesDelTicket). Uso: node tests/corridas/ticket-campana/generar.mjs
import fs from 'node:fs'
import QRCode from 'qrcode'
import { ticketHtml } from '../../../src/pages/comercial/componentes/ticket.js'
import { promocionesDelTicket, urlDelQr } from '../../../src/lib/comercial/promocionesTicket.js'

const dir = new URL('.', import.meta.url)
const logo = fs.readFileSync(new URL('logo.b64', dir), 'utf8')
const d0 = new Date(), hoy = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`   // fecha LOCAL (la de UTC puede ir un día adelante)
const sede = { id: 's1', nombre: 'Pie Clinic Centro', direccion: 'Av. Reforma 100, CDMX', telefono: '55 1234 5678',
  ticket_qr_url: 'https://pieclinic.mx/promociones?folio={folio}', ticket_qr_leyenda: 'Escanea y conoce nuestras promociones', ticket_espacio_corte: 6 }
const venta = { id: 'v1', folio: '01-261203-007', cobrada_en: new Date().toISOString(), cajero_nombre: 'Ana', paciente_nombre: 'Cliente general', subtotal: 689.66, descuento_total: 0, iva_total: 110.34, total: 800, qr_token: 'TKN-8F3A2C' }
const lineas = [{ descripcion: 'Consulta podológica', cantidad: 1, precio_unitario: 500, importe_bruto: 500, descuento: 0 }, { descripcion: 'Plantillas ortopédicas', cantidad: 1, precio_unitario: 300, importe_bruto: 300, descuento: 0 }]
const pagos = [{ metodo: 'efectivo', monto: 800, efectivo_recibido: 1000, cambio: 200 }]
const campanas = [{ id: 'c1', activa: true, imprimir_en_ticket: true, sede_id: null, nombre: 'Marca invitada', titulo: '2×1', subtitulo: 'EN CALZADO ORTOPÉDICO', texto: 'Presenta este ticket en tienda', codigo: 'PIE2X1', logo_data: logo, fecha_inicio: hoy, fecha_fin: '2026-12-31', dias_semana: [], hora_inicio: '00:00:00', hora_fin: '23:59:00', impresiones: 0 }]
const promos = promocionesDelTicket(campanas, sede.id)
const qr = await QRCode.toDataURL(urlDelQr(sede, venta), { margin: 0, width: 240, errorCorrectionLevel: 'M' })
fs.writeFileSync(new URL('ticket.html', dir), ticketHtml({ org: { nombre: 'Pie Clinic' }, sede, venta, lineas, pagos, qr, promos }))
console.log('campañas en el ticket:', promos.length, '· QR →', urlDelQr(sede, venta))
