// Detalle de un ticket para validarlo: datos, conceptos, pagos con sus referencias (autorización, rastreo, voucher) y cuadre de importes.
import { useEffect, useState } from 'react'
import Modal from '../../../components/ui/Modal'
import StatusBadge from '../../../components/ui/StatusBadge'
import { fechaHora, moneda } from '../../../lib/formato'
import { suma, redondear } from '../../../lib/comercial/dinero'
import SubirComprobante, { verComprobante } from '../../finanzas/componentes/SubirComprobante'
import { cargarTicket, imprimirDevolucionDe } from './ticketDatos'
import { useApp } from '../../../context/AppContext'
import { leer, rpc } from '../../../lib/api'
import { etiquetaDestino, marcarReembolsada } from '../../../lib/comercial/monedero'
import toast from 'react-hot-toast'

const ETQ = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia SPEI', clip: 'Clip', gift_card: 'Gift card', cortesia: 'Cortesía', anticipo: 'Anticipo', monedero: 'Monedero' }
const ETQ_REF = { tarjeta: 'Autorización', transferencia: 'Clave de rastreo', clip: 'ID Clip', gift_card: 'Código', cortesia: 'Motivo' }
const th = { textAlign: 'left', fontSize: 11.5, color: 'var(--text-muted, #666)', fontWeight: 600, padding: '4px 6px', borderBottom: '1px solid var(--border)' }
const td = { padding: '5px 6px', fontSize: 13, borderBottom: '1px solid var(--border)' }
const der = { textAlign: 'right', whiteSpace: 'nowrap' }

function Cuadre({ ok, children }) {
  return <div style={{ fontSize: 12.5, color: ok ? 'var(--green, #1a7f4b)' : 'var(--red, #c0392b)', fontWeight: 600 }}>{ok ? '✔' : '⚠'} {children}</div>
}

export default function CajaTicketDetalle({ venta, onClose }) {
  const [d, setD] = useState(null)
  const { perfil, organizacion, sedeActiva } = useApp()
  const [devs, setDevs] = useState([])            // devoluciones del ticket (361)
  const [recarga, setRecarga] = useState(0)
  useEffect(() => {
    let vivo = true
    setD(null)
    if (venta) cargarTicket(venta.id).then(r => { if (vivo) setD(r) })
    return () => { vivo = false }
  }, [venta?.id])
  useEffect(() => {
    let vivo = true
    setDevs([])
    if (venta?.id) leer('prp_devoluciones_ticket', { sedeCol: false, filtros: { venta_id: venta.id }, orden: { columna: 'created_at', asc: false }, limite: 50 }).then(r => { if (vivo && !r.error) setDevs(r.data ?? []) })
    return () => { vivo = false }
  }, [venta?.id, recarga])
  // Nota en papel del ticket (451): folio y foto; se puede adjuntar después del cobro
  const [nota, setNota] = useState(null)
  useEffect(() => {
    let vivo = true
    setNota(null)
    if (venta?.id) leer('ventas', { sedeCol: false, filtros: { id: venta.id }, columnas: 'folio_nota,nota_foto_path,fecha_nota,sede_id', limite: 1 }).then(r => { if (vivo && !r.error) setNota(r.data?.[0] ?? {}) })
    return () => { vivo = false }
  }, [venta?.id, recarga])
  const adjuntarNota = async (folio, foto) => {
    const { error } = await rpc('venta_nota_adjuntar', { p_venta: venta.id, p_folio_nota: folio ?? null, p_foto: foto ?? null })
    if (error) return toast.error(error.message)
    toast.success('Nota en papel adjunta al ticket'); setRecarga(n => n + 1)
  }
  const reembolsar = async dv => {
    const ref = window.prompt('Referencia del reembolso a la tarjeta (autorización de la terminal o del banco):', '')
    if (ref === null) return
    const { error } = await marcarReembolsada(dv.id, ref)
    if (error) return toast.error(error.message)
    toast.success('Reembolso marcado como hecho'); setRecarga(n => n + 1)
  }

  const v = d?.venta ?? venta
  const lineas = d?.lineas ?? [], pagos = d?.pagos ?? []
  const sumaLineas = suma(lineas.map(l => l.importe))
  const sumaPagos = suma(pagos.map(p => p.monto))
  const cuadraLineas = d && Math.abs(redondear(sumaLineas) - redondear(Number(v?.total))) < 0.011
  const cuadraPagos = d && Math.abs(redondear(sumaPagos) - redondear(Number(v?.total))) < 0.011

  return (
    <Modal open={!!venta} onClose={onClose} title={`Ticket ${venta?.folio ?? ''}`} size="wide" footer={<button type="button" className="btn" onClick={onClose}>Cerrar</button>}>
      {!d && <div className="text-muted">Cargando detalle…</div>}
      {d?.error && <div className="text-red">No se pudo cargar el detalle: {d.error.message}</div>}
      {d && !d.error && v && (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 24px', fontSize: 13 }}>
            <span><b>Fecha:</b> {fechaHora(v.cobrada_en ?? v.created_at)}</span>
            <span><b>Estado:</b> <StatusBadge estado={v.estado} /></span>
            <span><b>Cajero:</b> {v.cajero_nombre ?? '—'}</span>
            <span><b>Cliente:</b> {v.paciente_nombre ?? 'Cliente general'}</span>
            <span><b>Atendió:</b> {v.podologo_nombre ?? '—'}</span>
            {v.motivo_cancelacion && <span className="text-red"><b>Cancelado:</b> {v.motivo_cancelacion}</span>}
          </div>
          {nota && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', fontSize: 13, background: 'var(--bg-soft, #f7f7fb)', padding: '6px 10px', borderRadius: 8 }} data-testid="ticket-nota-papel">
              <b>Nota en papel:</b>
              <span>{nota.folio_nota ? `folio ${nota.folio_nota}` : 'sin folio'}</span>
              {nota.nota_foto_path ? <button type="button" className="btn o sm" onClick={() => verComprobante(nota.nota_foto_path)}>Ver foto de la nota</button> : <span className="text-muted">sin foto</span>}
              <button type="button" className="btn ghost sm" onClick={() => { const f = window.prompt('Folio de la nota en papel:', nota.folio_nota ?? ''); if (f !== null && f.trim()) adjuntarNota(f.trim(), null) }}>{nota.folio_nota ? 'Corregir folio' : 'Capturar folio'}</button>
              <SubirComprobante carpeta={`notas-venta/${nota.sede_id}/${nota.fecha_nota ?? String(v.cobrada_en ?? v.created_at ?? '').slice(0, 10)}`} capture="environment"
                etiqueta={nota.nota_foto_path ? 'Cambiar foto' : 'Adjuntar foto de la nota'} onSubida={({ ruta }) => adjuntarNota(null, ruta)} />
            </div>
          )}

          <div>
            <h3 style={{ margin: '0 0 4px' }}>Conceptos</h3>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Concepto</th><th style={{ ...th, ...der }}>Cant.</th><th style={{ ...th, ...der }}>Precio</th><th style={{ ...th, ...der }}>Descuento</th><th style={{ ...th, ...der }}>Importe</th></tr></thead>
              <tbody>
                {lineas.map(l => (
                  <tr key={l.id}>
                    <td style={td}>{l.descripcion}{l.descuento_motivo ? <div className="text-muted" style={{ fontSize: 11.5 }}>Descuento: {l.descuento_motivo}</div> : null}</td>
                    <td style={{ ...td, ...der }}>{Number(l.cantidad)}</td>
                    <td style={{ ...td, ...der }}>{moneda(l.precio_unitario)}</td>
                    <td style={{ ...td, ...der }}>{Number(l.descuento) > 0 ? `-${moneda(l.descuento)}` : '—'}</td>
                    <td style={{ ...td, ...der }}>{moneda(l.importe)}</td>
                  </tr>))}
                {!lineas.length && <tr><td style={td} colSpan={5} className="text-muted">Sin conceptos.</td></tr>}
              </tbody>
            </table>
            <div style={{ textAlign: 'right', fontSize: 13, marginTop: 6 }}>
              <div>Subtotal {moneda(v.subtotal)}{Number(v.descuento_total) > 0 ? ` · Descuento -${moneda(v.descuento_total)}` : ''} · IVA incluido {moneda(v.iva_total)}</div>
              <div style={{ fontSize: 17, fontWeight: 700 }}>Total {moneda(v.total)}</div>
            </div>
          </div>

          <div>
            <h3 style={{ margin: '0 0 4px' }}>Pagos</h3>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Método</th><th style={th}>Referencia</th><th style={{ ...th, ...der }}>Monto</th><th style={{ ...th, ...der }}>Recibido</th><th style={{ ...th, ...der }}>Cambio</th><th style={th}>Voucher</th></tr></thead>
              <tbody>
                {pagos.map(p => (
                  <tr key={p.id}>
                    <td style={td}>{ETQ[p.metodo] ?? p.metodo}{p.ultimos4 ? ` ****${p.ultimos4}` : ''}</td>
                    <td style={td}>{p.referencia ? `${ETQ_REF[p.metodo] ?? 'Ref.'}: ${p.referencia}` : (['tarjeta', 'transferencia'].includes(p.metodo) ? <span className="text-red">sin referencia</span> : '—')}</td>
                    <td style={{ ...td, ...der }}>{moneda(p.monto)}</td>
                    <td style={{ ...td, ...der }}>{p.metodo === 'efectivo' && p.efectivo_recibido != null ? moneda(p.efectivo_recibido) : '—'}</td>
                    <td style={{ ...td, ...der }}>{Number(p.cambio) > 0 ? moneda(p.cambio) : '—'}</td>
                    <td style={td}>{p.comprobante_path ? <button type="button" className="btn o sm" onClick={() => verComprobante(p.comprobante_path)}>Ver foto</button> : (p.metodo === 'tarjeta' ? <span className="text-muted">sin foto</span> : '—')}</td>
                  </tr>))}
                {!pagos.length && <tr><td style={td} colSpan={6} className="text-muted">Sin pagos registrados.</td></tr>}
              </tbody>
            </table>
          </div>

          {devs.length > 0 && (
            <div>
              <h3 style={{ margin: '0 0 4px' }}>Devoluciones</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>Folio · fecha</th><th style={th}>Qué se devolvió</th><th style={th}>Destino</th><th style={th}>Motivo · autorizó</th><th style={{ ...th, ...der }}>Monto</th></tr></thead>
                <tbody>
                  {devs.map(dv => (
                    <tr key={dv.id}>
                      <td style={td}><b>{dv.folio}</b><div className="text-muted" style={{ fontSize: 11.5 }}>{fechaHora(dv.created_at)}</div><button type="button" className="btn o sm" onClick={async () => { if (!(await imprimirDevolucionDe(dv.id, { org: organizacion, sede: sedeActiva }))) toast.error('No se pudo imprimir la devolución') }}>Imprimir</button></td>
                      <td style={td}>{(dv.detalle ?? []).map(x => `${Number(x.cantidad)}× ${x.descripcion}${x.reingresa ? ' (regresó al inventario)' : ''}`).join(' · ')}</td>
                      <td style={td}>{Number(dv.monto_monedero) > 0 && <div>Monedero {moneda(dv.monto_monedero)}</div>}
                        {Number(dv.monto_reembolso) > 0 && <div>{etiquetaDestino(dv.destino)} {moneda(dv.monto_reembolso)}{dv.estado_reembolso === 'pendiente' ? <> · <b className="text-red">pendiente de reembolso</b>{perfil?.rol === 'administrador' && <> <button type="button" className="btn o sm" onClick={() => reembolsar(dv)}>Marcar reembolsado</button></>}</> : dv.estado_reembolso === 'reembolsado' ? ` · reembolsado${dv.referencia_reembolso ? ' (' + dv.referencia_reembolso + ')' : ''}` : ''}</div>}</td>
                      <td style={td}>{dv.motivo}<div className="text-muted" style={{ fontSize: 11.5 }}>{dv.autorizo_nombre ? `Autorizó ${dv.autorizo_nombre}` : ''}{dv.usuario_nombre ? ` · registró ${dv.usuario_nombre}` : ''}</div></td>
                      <td style={{ ...td, ...der }}>{moneda(dv.monto_total)}</td>
                    </tr>))}
                </tbody>
              </table>
            </div>)}

          {v.estado !== 'cancelada' && (
            <div>
              <Cuadre ok={cuadraLineas}>Conceptos {moneda(sumaLineas)} {cuadraLineas ? '= total del ticket' : `≠ total ${moneda(v.total)}`}</Cuadre>
              <Cuadre ok={cuadraPagos}>Pagos {moneda(sumaPagos)} {cuadraPagos ? '= total del ticket' : `≠ total ${moneda(v.total)}`}</Cuadre>
            </div>)}
        </div>)}
    </Modal>
  )
}
