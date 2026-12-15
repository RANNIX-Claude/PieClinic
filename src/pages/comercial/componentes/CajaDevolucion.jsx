// Devolución desde un ticket COBRADO (migración 361): se eligen líneas y piezas, motivo obligatorio y destino (monedero del cliente, efectivo de caja o tarjeta pendiente
// de reembolso). Si es producto se marca si la pieza reingresa al inventario de la sucursal del ticket. Autoriza Administración: el dueño directo, el supervisor hasta su
// tope y los demás con la clave (PIN) de un supervisor o del dueño. El servidor hace todo en una sola operación; aquí solo se captura y se previsualiza.
import { useEffect, useMemo, useState } from 'react'
import { ShieldCheck, Wallet } from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../../../components/ui/Modal'
import { useApp } from '../../../context/AppContext'
import { moneda } from '../../../lib/formato'
import {
  DESTINOS_DEVOLUCION, lineasDevolucion, ligarClienteTicket, devolverTicket, seleccionDevolucion, payloadLineas, repartoDevolucion, requiereClave, validarDevolucion, etiquetaDestino,
} from '../../../lib/comercial/monedero'
import { textoError } from './comun'
import { imprimirDevolucionDe } from './ticketDatos'
import PacienteBuscador from './PacienteBuscador'
import { leer } from '../../../lib/api'

export default function CajaDevolucion({ venta, params, onClose, onHecha }) {
  const { perfil, organizacion, sedeActiva } = useApp()
  const rol = perfil?.rol
  const [d, setD] = useState(null)                 // { venta, lineas }
  const [sel, setSel] = useState({})               // { linea_id: { cantidad, reingresa } }
  const [destino, setDestino] = useState('monedero')
  const [motivo, setMotivo] = useState('')
  const [autorizador, setAutorizador] = useState('')
  const [pin, setPin] = useState('')
  const [forzarClave, setForzarClave] = useState(false)
  const [error, setError] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [hecho, setHecho] = useState(null)
  const [ligando, setLigando] = useState(false)     // ticket sin cliente: buscar o registrar al cliente para abonarle al monedero
  const [recarga, setRecarga] = useState(0)

  useEffect(() => {
    if (!venta?.id) return
    let vivo = true
    setD(null); setSel({}); setError(null); setHecho(null)
    lineasDevolucion(venta.id).then(({ data, error: err }) => {
      if (!vivo) return
      if (err) return setError(textoError(err))
      setD(data)
      setDestino(data?.venta?.paciente_id ? 'monedero' : 'efectivo')
    })
    return () => { vivo = false }
  }, [venta?.id, recarga])

  async function ligarCliente(p) {
    if (!p?.id) return
    setOcupado(true)
    const { data, error: err } = await ligarClienteTicket(venta.id, p.id, 'Devolución al monedero: el cliente se registró después de comprar como cliente general')
    setOcupado(false)
    if (err) return toast.error(textoError(err))
    toast.success(`Ticket ligado a ${data?.nombre ?? 'el cliente'}: ya puede recibir su devolución en el monedero`)
    setLigando(false); setRecarga(n => n + 1)
  }
  useEffect(() => { setAutorizador(a => a || params?.autorizadores?.[0]?.id || '') }, [params])

  const v = d?.venta
  const lineas = d?.lineas ?? []
  const { items, total } = useMemo(() => seleccionDevolucion(lineas, sel), [lineas, sel])
  const reparto = repartoDevolucion({ total, ventaTotal: v?.total, pagadoMonedero: v?.pagado_monedero, devueltoMonedero: v?.devuelto_monedero, destino })
  const sinCliente = !v?.paciente_id
  // el administrador autoriza solo; el supervisor hasta su tope (lo dice el servidor: si se pasa, pide la clave); operario y encargado siempre con clave
  const necesitaClave = rol === 'supervisor' ? forzarClave : requiereClave({ rol, total })
  const problema = validarDevolucion({ items, destino, motivo, sinCliente, repartoMonedero: reparto.monedero, necesitaClave, autorizador, pin })

  const marcar = (l, patch) => setSel(s => {
    const act = s[l.linea_id] ?? { cantidad: 0, reingresa: false }
    const nuevo = { ...act, ...patch }
    nuevo.cantidad = Math.max(0, Math.min(Number(nuevo.cantidad) || 0, Number(l.disponible)))
    return { ...s, [l.linea_id]: nuevo }
  })

  async function confirmar() {
    setOcupado(true); setError(null)
    const { data, error: err } = await devolverTicket({ ventaId: venta.id, lineas: payloadLineas(items), destino, motivo: motivo.trim(), autorizadorId: necesitaClave ? autorizador : null, pin: necesitaClave ? pin : null })
    setOcupado(false)
    if (err) return setError(textoError(err))
    if (!data?.ok) {
      setError(data?.mensaje || 'No se pudo registrar la devolución.')
      if (data?.error === 'requiere_clave' || data?.error === 'excede_tope_supervisor') setForzarClave(true)
      if (data?.error === 'clave_incorrecta' || data?.error === 'bloqueado') setPin('')
      return
    }
    let monedero_folio = null
    if (Number(data?.monto_monedero) > 0 && d?.venta?.paciente_id) {   // folio del monedero (453) para decírselo al cliente
      const m = await leer('prp_monedero_saldos', { sedeCol: false, filtros: { paciente_id: d.venta.paciente_id }, columnas: 'folio', limite: 1 })
      monedero_folio = m.data?.[0]?.folio ?? null
    }
    setPin(''); setHecho({ ...data, monedero_folio })
    toast.success('Devolución registrada')
    onHecha?.(data)
  }

  const th = { textAlign: 'left', fontSize: 11.5, color: 'var(--text-muted, #666)', fontWeight: 600, padding: '4px 6px', borderBottom: '1px solid var(--border)' }
  const td = { padding: '5px 6px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }
  return (
    <Modal open onClose={onClose} title={`Devolver del ticket ${venta?.folio ?? ''}`} size="wide" cerrarAlClicFuera={false}
      footer={hecho ? <><button type="button" className="btn o" onClick={async () => { if (!(await imprimirDevolucionDe(hecho.id, { org: organizacion, sede: sedeActiva }))) toast.error('No se pudo imprimir') }}>Imprimir devolución</button>{Number(hecho.monto_monedero) > 0 && <button type="button" className="btn o" onClick={() => imprimirDevolucionDe(hecho.id, { org: organizacion, sede: sedeActiva, soloMonedero: true })}>Imprimir comprobante de monedero</button>}<button type="button" className="btn" onClick={onClose}>Cerrar</button></> : <>
        <button type="button" className="btn o" onClick={onClose} disabled={ocupado}>Cancelar</button>
        <button type="button" className="btn red" disabled={!!problema || ocupado || !d} onClick={confirmar} title={problema ?? ''}>{ocupado ? 'Registrando…' : `Devolver ${moneda(total)}`}</button></>}>
      {!d && !error && <div className="text-muted">Cargando el ticket…</div>}
      {!d && error && <div className="text-red" role="alert">{error}</div>}
      {d && hecho && (
        <div role="status" style={{ display: 'grid', gap: 8, fontSize: 14 }}>
          <div><b>Devolución {hecho.folio} registrada por {moneda(hecho.monto_total)}.</b></div>
          {Number(hecho.monto_monedero) > 0 && <div><Wallet size={15} style={{ verticalAlign: -2 }} /> {moneda(hecho.monto_monedero)} abonados al monedero{hecho.monedero_folio ? <> <b>{hecho.monedero_folio}</b></> : ' del cliente'} (saldo: <b>{moneda(hecho.saldo_monedero)}</b>). {hecho.monedero_folio && 'Con ese folio paga en cualquier sucursal.'}</div>}
          {Number(hecho.monto_reembolso) > 0 && hecho.destino === 'efectivo' && <div>Entrega {moneda(hecho.monto_reembolso)} en efectivo: ya quedó como devolución en el corte de tu turno.</div>}
          {hecho.pendiente_tarjeta && <div>{moneda(hecho.monto_reembolso)} quedan <b>pendientes de reembolso a la tarjeta</b>: Administración lo confirma cuando se haga.</div>}
        </div>)}
      {d && !hecho && (
        <div style={{ display: 'grid', gap: 12 }}>
          <div>
            <div className="cj-sub" style={{ marginTop: 0 }}>1 · ¿Qué se devuelve?</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Concepto</th><th style={{ ...th, textAlign: 'right' }}>Vendido</th><th style={{ ...th, textAlign: 'right' }}>Ya devuelto</th><th style={{ ...th, textAlign: 'right' }}>Devolver</th><th style={th}>Pieza</th><th style={{ ...th, textAlign: 'right' }}>Monto</th></tr></thead>
              <tbody>
                {lineas.map(l => {
                  const s = sel[l.linea_id]; const cant = Number(s?.cantidad) || 0
                  const item = items.find(i => i.linea_id === l.linea_id)
                  return (
                    <tr key={l.linea_id} style={{ opacity: l.devolvible && Number(l.disponible) > 0 ? 1 : 0.55 }}>
                      <td style={td}>{l.descripcion}{!l.devolvible && <div className="text-muted" style={{ fontSize: 11.5 }}>No se devuelve desde aquí</div>}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{Number(l.cantidad)}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{Number(l.devuelta) || '—'}</td>
                      <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {l.devolvible && Number(l.disponible) > 0 ? <>
                          <button type="button" className="btn o" style={{ padding: '0 8px' }} onClick={() => marcar(l, { cantidad: cant - 1 })} aria-label={`Menos ${l.descripcion}`}>−</button>
                          <b style={{ display: 'inline-block', minWidth: 28, textAlign: 'center' }}>{cant}</b>
                          <button type="button" className="btn o" style={{ padding: '0 8px' }} onClick={() => marcar(l, { cantidad: cant + 1 })} aria-label={`Más ${l.descripcion}`}>+</button></> : '—'}
                      </td>
                      <td style={td}>{l.es_producto && cant > 0 ? <label style={{ fontSize: 12.5 }}><input type="checkbox" checked={!!s?.reingresa} onChange={e => marcar(l, { reingresa: e.target.checked })} /> Regresa al inventario de esta sucursal</label> : '—'}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{item ? moneda(item.monto) : '—'}</td>
                    </tr>)
                })}
              </tbody>
            </table>
            <div style={{ textAlign: 'right', fontSize: 15, marginTop: 6 }}>Total a devolver <b>{moneda(total)}</b></div>
          </div>

          <div className="grid2" style={{ gap: 12 }}>
            <div>
              <div className="cj-sub" style={{ marginTop: 0 }}>2 · ¿A dónde va el dinero?</div>
              <div style={{ display: 'grid', gap: 6 }}>
                {DESTINOS_DEVOLUCION.map(([k, nombre, ayuda]) => (
                  <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, opacity: k === 'monedero' && sinCliente ? 0.55 : 1 }}>
                    <input type="radio" name="destino-devolucion" checked={destino === k} disabled={k === 'monedero' && sinCliente} onChange={() => setDestino(k)} />
                    <span><b>{nombre}</b><span className="text-muted" style={{ display: 'block', fontSize: 12 }}>{k === 'monedero' && sinCliente ? 'El ticket no tiene cliente.' : ayuda}</span></span>
                  </label>))}
              </div>
              {sinCliente && (
                <div data-testid="ligar-cliente" style={{ marginTop: 8, padding: 8, border: '1px dashed var(--border, #ccc)', borderRadius: 8, fontSize: 12.5 }}>
                  {!ligando
                    ? <><span className="text-muted">Se cobró como cliente general. Para abonar al monedero, primero se registra el cliente. </span>
                        <button type="button" className="btn o sm" style={{ marginTop: 4 }} onClick={() => setLigando(true)} disabled={ocupado}><Wallet size={14} /> Registrar o buscar cliente</button></>
                    : <><div className="text-muted" style={{ marginBottom: 4 }}>Búscalo o dalo de alta (nombre y teléfono); el ticket quedará a su nombre.</div>
                        <PacienteBuscador autoFocus onElegir={ligarCliente} deshabilitado={ocupado} /></>}
                </div>)}
              {total > 0 && (
                <div className="text-muted" style={{ fontSize: 12.5, marginTop: 6 }}>
                  {reparto.monedero > 0 && <div>{moneda(reparto.monedero)} → monedero del cliente{destino !== 'monedero' ? ' (esa parte se pagó con monedero)' : ''}</div>}
                  {reparto.reembolso > 0 && <div>{moneda(reparto.reembolso)} → {etiquetaDestino(destino).toLowerCase()}</div>}
                </div>)}
            </div>
            <div>
              <div className="cj-sub" style={{ marginTop: 0 }}>3 · Motivo (obligatorio)</div>
              <input style={{ width: '100%' }} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Producto defectuoso, no le quedó, servicio no realizado…" aria-label="Motivo de la devolución" />
              {necesitaClave && (
                <div style={{ marginTop: 10 }}>
                  <div className="cj-sub" style={{ marginTop: 0 }}><ShieldCheck size={14} style={{ verticalAlign: -2 }} /> 4 · Autoriza Administración</div>
                  {(params?.autorizadores ?? []).length === 0
                    ? <div className="text-red" style={{ fontSize: 12.5 }}>No hay supervisores ni dueños con PIN para esta sucursal.</div>
                    : <>
                      <select value={autorizador} onChange={e => setAutorizador(e.target.value)} aria-label="Quién autoriza" style={{ width: '100%' }}>
                        {(params?.autorizadores ?? []).map(a => <option key={a.id} value={a.id}>{a.nombre} · {a.rol === 'administrador' ? 'dueño' : 'supervisor'}</option>)}
                      </select>
                      <input type="password" inputMode="numeric" autoComplete="off" style={{ width: '100%', marginTop: 6 }} placeholder="PIN personal de quien autoriza" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} aria-label="PIN de quien autoriza" /></>}
                </div>)}
            </div>
          </div>
          {error && <div className="text-red" role="alert" style={{ fontSize: 13 }}>{error}</div>}
        </div>)}
    </Modal>
  )
}
