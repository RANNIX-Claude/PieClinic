// Vale de traspaso para imprimir en DOS copias en la misma hoja: la que se queda en la sucursal que envía y la que acompaña el paquete.
// Lleva folio, fecha y hora, origen → destino, para cuándo se requiere, la lista de productos (SKU, modelo, color, talla, cantidad), un QR con el folio
// (la sucursal que recibe lo escanea en Traspasos para abrir el traspaso y darle «Recibir») y espacio para la firma de quien entrega y de quien recibe.
// Se imprime dentro de <ImprimirHoja>. El vale firmado se fotografía y se sube como respaldo (RespaldosTraspaso).
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { fecha, fechaHora } from '../../../lib/formato'
import { qty } from './comun'

export const CODIGO_QR_TRASPASO = folio => `TRASPASO:${folio}`
/** Lee lo que dice un QR de vale (o un folio escrito) y devuelve el folio. */
export const folioDeCodigo = texto => String(texto ?? '').trim().replace(/^TRASPASO:/i, '').toUpperCase()

const copia = { pageBreakInside: 'avoid', borderBottom: '1px dashed #000', paddingBottom: 14, marginBottom: 14 }

export default function ValeTraspaso({ tr, lineas, mapa, personas = {} }) {
  const [qr, setQr] = useState('')
  useEffect(() => { let vivo = true; QRCode.toDataURL(CODIGO_QR_TRASPASO(tr.folio ?? ''), { margin: 1, width: 150 }).then(u => vivo && setQr(u)).catch(() => {}); return () => { vivo = false } }, [tr.folio])
  const total = lineas.reduce((a, l) => a + Number(l.cantidad_enviada ?? 0), 0)
  return (
    <>
      {['COPIA · SUCURSAL QUE ENVÍA', 'COPIA · ACOMPAÑA EL PAQUETE'].map(etiqueta => (
        <div key={etiqueta} style={copia}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 11, letterSpacing: 1 }}>{etiqueta}</div>
              <div style={{ fontSize: 20, fontWeight: 700 }}>Vale de traspaso {tr.folio}</div>
              <div style={{ fontSize: 13, marginTop: 4 }}><b>{tr.sede_origen}</b> → <b>{tr.sede_destino}</b></div>
              <div style={{ fontSize: 12, marginTop: 2 }}>
                {tr.enviado_en ? `Enviado: ${fechaHora(tr.enviado_en)}` : `Impreso: ${fechaHora(new Date().toISOString())}`}
                {tr.fecha_requerida ? ` · Requerido para: ${fecha(tr.fecha_requerida)}` : ''}{tr.transporte ? ` · Transporte: ${tr.transporte}` : ''}
              </div>
            </div>
            {qr && <div style={{ textAlign: 'center' }}><img src={qr} alt={`QR ${tr.folio}`} width={96} height={96} /><div style={{ fontSize: 10 }}>{tr.folio}</div></div>}
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8, fontSize: 12 }}>
            <thead><tr>{['#', 'SKU (ID)', 'Modelo', 'Color', 'Talla', 'Descripción', 'Cant.'].map(h => <th key={h} style={{ border: '1px solid #000', padding: '2px 4px', textAlign: h === 'Cant.' ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
            <tbody>
              {lineas.map((l, i) => { const p = mapa[l.producto_id] ?? {}; return (
                <tr key={l.id ?? i}>{[i + 1, p.sku, p.modelo, p.color, p.talla, p.nombre].map((v, j) => <td key={j} style={{ border: '1px solid #000', padding: '2px 4px' }}>{v ?? ''}</td>)}
                  <td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}><b>{qty(l.cantidad_enviada)}</b></td></tr>) })}
              <tr><td colSpan={6} style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}><b>Total de piezas</b></td><td style={{ border: '1px solid #000', padding: '2px 4px', textAlign: 'right' }}><b>{qty(total)}</b></td></tr>
            </tbody>
          </table>
          {tr.nota_solicitud && <div style={{ fontSize: 11, marginTop: 4 }}>Nota: {tr.nota_solicitud}</div>}
          {(personas.pidio || personas.autorizo || personas.lleva) && <div style={{ fontSize: 11, marginTop: 4 }}>
            {[personas.pidio && `Solicitó: ${personas.pidio}`, personas.autorizo && `Autorizó: ${personas.autorizo}`, personas.empaco && `Empacó: ${personas.empaco}`, personas.lleva && `Lo lleva: ${personas.lleva}`].filter(Boolean).join(' · ')}</div>}
          <div style={{ display: 'flex', gap: 24, marginTop: 26, fontSize: 12 }}>
            <div style={{ flex: 1 }}>{personas.envia && <div style={{ fontWeight: 700 }}>{personas.envia}</div>}<div style={{ borderTop: '1px solid #000', paddingTop: 2 }}>Entregó (nombre y firma) · {tr.sede_origen}</div></div>
            <div style={{ flex: 1 }}>{personas.recibe && <div style={{ fontWeight: 700 }}>{personas.recibe}</div>}<div style={{ borderTop: '1px solid #000', paddingTop: 2 }}>Recibió (nombre y firma) · {tr.sede_destino}</div></div>
            <div style={{ width: 120 }}><div style={{ borderTop: '1px solid #000', paddingTop: 2 }}>Fecha y hora</div></div>
          </div>
        </div>
      ))}
    </>
  )
}
