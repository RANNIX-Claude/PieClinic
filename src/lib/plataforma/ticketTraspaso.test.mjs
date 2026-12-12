import { test } from 'node:test'
import assert from 'node:assert/strict'
import { personasTraspaso, ticketTraspasoHtml, nombrePersona } from './ticketTraspaso.js'

const perfiles = { u1: { nombre: 'Ana', apellidos: 'López' }, u2: { nombre: 'Beto', apellidos: null }, u3: { nombre: 'Carla', apellidos: 'Ruiz' } }

test('quién pidió, envía y recibe', () => {
  assert.equal(nombrePersona(perfiles.u2), 'Beto')
  assert.deepEqual(personasTraspaso({ solicitado_por: 'u1', solicito_id: 'u2', enviado_por: 'u2', recibio_por: 'u3' }, perfiles), { pidio: 'Ana López', envia: 'Beto', recibe: 'Carla Ruiz', autorizo: '', empaco: '', lleva: '' })
  // sin solicitud de la sucursal destino: quien lo capturó; sin envío: el responsable de envío; sin recepción: vacío (raya para escribir)
  assert.deepEqual(personasTraspaso({ solicito_id: 'u2', responsable_envio_id: 'u1' }, perfiles), { pidio: 'Beto', envia: 'Ana López', recibe: '', autorizo: '', empaco: '', lleva: 'Ana López' })
  // 380: quién autorizó, empacó y lo lleva
  assert.deepEqual(personasTraspaso({ solicitado_por: 'u1', autorizado_por: 'u3', empacado_por: 'u2', responsable_envio_id: 'u3' }, perfiles), { pidio: 'Ana López', envia: 'Carla Ruiz', recibe: '', autorizo: 'Carla Ruiz', empaco: 'Beto', lleva: 'Carla Ruiz' })
})

test('el ticket lleva origen, destino, fechas, personas, piezas y firmas', () => {
  const html = ticketTraspasoHtml({
    org: { nombre: 'Pie Clinic' },
    tr: { folio: 'TR-0007', estado: 'recibido_con_diferencias', sede_origen: 'Centenario', sede_destino: 'Patio Valle de Chalco', enviado_en: '2026-12-03T10:00:00Z', recibido_en: '2026-12-03T15:00:00Z' },
    lineas: [{ producto_id: 'p1', cantidad_enviada: 5, cantidad_recibida: 4 }, { producto_id: 'p2', cantidad_enviada: 2 }],
    mapa: { p1: { sku: '1121-BEI-CH', nombre: 'Media <dama>', modelo: '1121', color: 'Beige', talla: 'CH' }, p2: { sku: 'X2', nombre: 'Plantilla' } },
    personas: { envia: 'Beto', recibe: 'Carla Ruiz' }, fechaHora: v => `F(${v})`,
  })
  for (const t of ['TICKET DE TRASPASO', 'TR-0007', 'Centenario', 'Patio Valle de Chalco', 'RECIBIDO CON DIFERENCIAS', 'F(2026-12-03T10:00:00Z)', 'F(2026-12-03T15:00:00Z)',
    'Beto', 'Carla Ruiz', 'Mod. 1121 · Beige · T. CH', 'Piezas: 7', 'Recibidas: 4', 'Piezas recibidas', 'ENVÍA', 'RECIBE', 'Firma', '80mm']) assert.ok(html.includes(t), t)
  assert.ok(html.includes('Media &lt;dama&gt;'))   // escapa el texto
})

test('sin recibir: deja la raya para el nombre de quien recibe', () => {
  const html = ticketTraspasoHtml({ tr: { folio: 'TR-1', estado: 'enviado', sede_origen: 'A', sede_destino: 'B' }, personas: { envia: 'Beto' } })
  assert.ok(html.includes('EN TRÁNSITO')); assert.equal((html.match(/class="raya"/g) ?? []).length, 1)
})
