// Cobro de un pedido especial en Caja: ABONO (puede haber varios antes de entregar; el primero que cubre el anticipo mínimo libera el pedido al proveedor)
// y ENTREGA con cobro del SALDO (todos los abonos se aplican al ticket como pago «anticipo»).
// Lo usan la pantalla Pedidos y la pestaña «Pedidos» de Caja. Escribe solo por RPC (pedido_cobrar_abono / pedido_entregar): exigen turno abierto del cajero.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Trash2, Printer } from 'lucide-react'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import { useApp } from '../../../context/AppContext'
import { moneda } from '../../../lib/formato'
import { redondear } from '../../../lib/comercial/dinero'
import { situacionAbonos, motivoAbonoInvalido } from '../../../lib/plataforma/pedidosEspeciales'
import { useAccionPedido, useTurnoAbierto } from './comun'
import { imprimirComprobanteAbono } from './comprobanteAbono'

const METODOS = [{ value: 'efectivo', label: 'Efectivo' }, { value: 'tarjeta', label: 'Tarjeta' }, { value: 'transferencia', label: 'Transferencia' }, { value: 'clip', label: 'Clip (terminal)' }]
const Fila = ({ k, v, fuerte }) => <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, ...(fuerte ? { fontWeight: 700, borderTop: '1px solid var(--border)', marginTop: 6, paddingTop: 6 } : {}) }}><span>{k}</span><span>{v}</span></div>

function AvisoTurno({ turno, cargando }) {
  if (cargando || turno) return null
  return <div className="card" role="alert" style={{ borderLeft: '4px solid var(--red)', marginBottom: 10, fontSize: 13 }}>No tienes un turno de caja abierto en esta sucursal. <Link to="/caja">Abre tu turno en Caja</Link> y vuelve a intentarlo.</div>
}

/** modo «abono» o «entrega»: `pedido` = fila de prp_pedidos_especiales. */
export default function ModalCobroPedido({ modo, pedido, onClose, onListo }) {
  const { organizacion, user, perfil } = useApp()
  const { correr, ocupado } = useAccionPedido()
  const { turno, cargando } = useTurnoAbierto(pedido?.sede_id)
  const sit = situacionAbonos({ total: pedido?.total, abonado: pedido?.anticipo_monto, minimo: pedido?.anticipo_minimo })
  const sugerido = sit.faltaParaLiberar > 0 ? sit.faltaParaLiberar : sit.pendiente
  const [monto, setMonto] = useState(String(sugerido || ''))
  const [metodo, setMetodo] = useState('efectivo')
  const [ref, setRef] = useState('')
  const [recibido, setRecibido] = useState('')
  const [hecho, setHecho] = useState(null)
  const saldo = Number(pedido?.saldo ?? 0)
  const [pagos, setPagos] = useState(() => [{ metodo: 'efectivo', monto: String(saldo || ''), recibido: '' }])
  const sumaPagos = redondear(pagos.reduce((s, p) => s + (Number(p.monto) || 0), 0))
  const cambio = Number(recibido) - Number(monto)
  const errorAbono = motivoAbonoInvalido({ monto, pendiente: sit.pendiente })
  const quedaFaltando = Number(monto) > 0 && Number(monto) < sit.faltaParaLiberar - 0.004 ? redondear(sit.faltaParaLiberar - Number(monto)) : 0

  const cobrarAbono = async () => {
    const r = await correr('pedido_cobrar_abono', { p_pedido: pedido.id, p_monto: Number(monto), p_metodo: metodo, p_referencia: ref || null, p_efectivo_recibido: metodo === 'efectivo' && recibido ? Number(recibido) : null }, 'Abono registrado')
    if (r) { setHecho(r); onListo?.(r) }
  }
  const imprimir = () => imprimirComprobanteAbono({
    org: organizacion, pedido: { ...pedido, abonado: hecho.abonado, pendiente: hecho.pendiente, total: hecho.total }, cajero: perfil?.nombre ?? user?.email,
    abono: { folio: hecho.folio, monto: hecho.monto, metodo: hecho.metodo, pagado_en: new Date() },
  })
  const entregar = async () => {
    const lista = pagos.filter(p => Number(p.monto) > 0).map(p => ({ metodo: p.metodo, monto: Number(p.monto), ...(p.metodo === 'efectivo' && p.recibido ? { efectivo_recibido: Number(p.recibido) } : {}) }))
    const r = await correr('pedido_entregar', { p_pedido: pedido.id, p_pagos: lista }, 'Pedido entregado y saldo cobrado')
    if (r) { onListo?.(r); onClose() }
  }
  const setPago = (i, c) => setPagos(ps => ps.map((p, j) => (j === i ? { ...p, ...c } : p)))

  if (modo === 'abono' && hecho) {
    return (
      <Modal open onClose={onClose} size="sm" title="Abono registrado" footer={<><button className="btn o" onClick={imprimir}><Printer size={14} /> Imprimir comprobante</button><button className="btn" onClick={onClose}>Listo</button></>}>
        <div className="card" style={{ marginBottom: 10 }}>
          <Fila k="Comprobante" v={<b>{hecho.folio}</b>} /><Fila k={`Pedido ${hecho.pedido}`} v={`Total ${moneda(hecho.total)}`} />
          <Fila k="Este abono" v={moneda(hecho.monto)} /><Fila k="Total abonado" v={moneda(hecho.abonado)} /><Fila k="Pendiente" v={moneda(hecho.pendiente)} fuerte />
        </div>
        {hecho.cambio != null && hecho.cambio >= 0 && <div style={{ fontSize: 14, marginBottom: 6 }}>Cambio a entregar: <b>{moneda(hecho.cambio)}</b></div>}
        <div style={{ fontSize: 13 }}>{hecho.liberado ? 'El anticipo mínimo está cubierto: el pedido ya puede pedirse al proveedor.' : `Todavía falta ${moneda(Math.max(Number(hecho.anticipo_minimo) - Number(hecho.abonado), 0))} para liberar el pedido al proveedor.`}</div>
      </Modal>)
  }

  return (
    <Modal open onClose={onClose} size="sm" title={modo === 'abono' ? `Cobrar abono · ${pedido?.folio}` : `Entregar ${pedido?.folio} y cobrar el saldo`} cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={onClose}>Cancelar</button>
        {modo === 'abono'
          ? <button className="btn" disabled={ocupado || !turno || !!errorAbono || (metodo === 'efectivo' && recibido !== '' && cambio < 0)} onClick={cobrarAbono}>Cobrar {moneda(Number(monto) || 0)}</button>
          : <button className="btn" disabled={ocupado || !turno || Math.abs(sumaPagos - saldo) > 0.005} onClick={entregar}>{saldo > 0 ? `Cobrar ${moneda(saldo)} y entregar` : 'Entregar (sin saldo)'}</button>}</>}>
      <AvisoTurno turno={turno} cargando={cargando} />
      {modo === 'abono' ? (
        <>
          <div className="card" style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}><b>{pedido.paciente_nombre}</b> · <span className="text-muted">{pedido.producto}</span></div>
            <Fila k="Total del pedido (aprobado)" v={moneda(sit.total)} /><Fila k="Ya abonado" v={moneda(sit.abonado)} />
            <Fila k="Anticipo mínimo para pedirlo al proveedor" v={moneda(sit.minimo)} />
            <Fila k="Pendiente por pagar" v={moneda(sit.pendiente)} fuerte />
          </div>
          <FormField label="Monto del abono" type="number" min="0" step="0.01" value={monto} onChange={e => setMonto(e.target.value)} required
            hint={errorAbono ?? (quedaFaltando > 0 ? `Con este abono aún faltarán ${moneda(quedaFaltando)} para liberar el pedido` : Number(monto) > 0 ? `Después quedan ${moneda(Math.max(sit.pendiente - Number(monto), 0))} pendientes` : undefined)} />
          <FormField label="Método de pago" as="select" value={metodo} onChange={e => setMetodo(e.target.value)} options={METODOS} />
          {metodo === 'efectivo'
            ? <FormField label="Efectivo recibido" type="number" min="0" step="0.01" value={recibido} onChange={e => setRecibido(e.target.value)} hint={recibido !== '' ? (cambio >= 0 ? `Cambio ${moneda(cambio)}` : 'No cubre el abono') : 'Opcional: para calcular el cambio'} />
            : <FormField label="Referencia / autorización" value={ref} onChange={e => setRef(e.target.value)} />}
          <div className="text-muted" style={{ fontSize: 12 }}>Puede haber varios abonos antes de entregar. Se imprime un comprobante ligado al pedido; el efectivo entra al corte del turno.</div>
        </>
      ) : (
        <>
          <div className="card" style={{ marginBottom: 10, fontSize: 13 }}>
            <Fila k="Total del pedido" v={<b>{moneda(pedido.total)}</b>} />
            <Fila k={`Abonos aplicados (${pedido.abonos ?? 0})`} v={<b>−{moneda(pedido.anticipo_monto)}</b>} />
            <Fila k="Saldo a cobrar" v={moneda(saldo)} fuerte />
          </div>
          {saldo > 0 && pagos.map((p, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr auto', gap: 6, alignItems: 'end', marginBottom: 6 }}>
              <FormField label={i === 0 ? 'Método' : undefined} as="select" value={p.metodo} onChange={e => setPago(i, { metodo: e.target.value })} options={METODOS} />
              <FormField label={i === 0 ? 'Monto' : undefined} type="number" min="0" step="0.01" value={p.monto} onChange={e => setPago(i, { monto: e.target.value })} />
              {pagos.length > 1 ? <button type="button" className="btn o sm" aria-label="Quitar pago" onClick={() => setPagos(ps => ps.filter((_, j) => j !== i))}><Trash2 size={13} /></button> : <span />}
              {p.metodo === 'efectivo' && <div style={{ gridColumn: '1 / -1' }}><FormField label="Efectivo recibido" type="number" min="0" step="0.01" value={p.recibido} onChange={e => setPago(i, { recibido: e.target.value })} hint={p.recibido !== '' && Number(p.monto) > 0 ? (Number(p.recibido) >= Number(p.monto) ? `Cambio ${moneda(Number(p.recibido) - Number(p.monto))}` : 'No cubre el monto') : undefined} /></div>}
            </div>))}
          {saldo > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button type="button" className="btn o sm" onClick={() => setPagos(ps => [...ps, { metodo: 'tarjeta', monto: String(Math.max(redondear(saldo - sumaPagos), 0)), recibido: '' }])}><Plus size={13} /> Dividir pago</button>
            <span style={{ fontSize: 13 }} className={Math.abs(sumaPagos - saldo) > 0.005 ? 'text-red' : undefined}>Suman {moneda(sumaPagos)} de {moneda(saldo)}</span></div>}
          <div className="text-muted" style={{ fontSize: 12, marginTop: 8 }}>Se genera el ticket de la entrega (con las características del producto especial) con los abonos aplicados; la pieza sale del inventario de la sucursal y el pedido se cierra.</div>
        </>
      )}
    </Modal>
  )
}
