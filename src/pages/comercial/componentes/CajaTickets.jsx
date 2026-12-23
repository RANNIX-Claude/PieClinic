// Pestaña «Tickets del día»: lista, reimpresión marcada «copia», cancelación con motivo, retomar cuentas abiertas y facturar.
import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { fechaHora, hoyISO, moneda } from '../../../lib/formato'
import DataTable from '../../../components/ui/DataTable'
import StatusBadge from '../../../components/ui/StatusBadge'
import KPICard from '../../../components/ui/KPICard'
import ConfirmDialog from '../../../components/ui/ConfirmDialog'
import { suma } from '../../../lib/comercial/dinero'
import { busquedaValida, coincideTicket, filtrosTicket } from '../../../lib/comercial/buscarTicket'
import { imprimirTicketDe } from './ticketDatos'
import { useLeer, AvisoError, textoError, rangoDias } from './comun'
import CajaCancelacion from './CajaCancelacion'
import CajaTicketDetalle from './CajaTicketDetalle'
import CajaDevolucion from './CajaDevolucion'
import { cancelacionRequiere, cancelacionesPendientes, parametrosCaja, PARAMETROS_CAJA_OMISION } from '../../../lib/comercial/cajaControl'

const TOPE_BUSQUEDA = 1000

export default function CajaTickets({ turno, onCambio, onRetomar }) {
  const { organizacion, sedeActiva, sedeActivaId } = useApp()
  const qc = useQueryClient()
  const puedeCancelar = usePermiso('ventas.cancelar')
  const [dia, setDia] = useState(hoyISO())
  const [texto, setTexto] = useState('')                            // cliente o folio: busca en todas las fechas de esta sucursal
  const [buscado, setBuscado] = useState('')
  useEffect(() => { const t = setTimeout(() => setBuscado(texto.trim()), 350); return () => clearTimeout(t) }, [texto])
  const buscando = busquedaValida(buscado)
  const [cancelar, setCancelar] = useState(null)
  const [detalle, setDetalle] = useState(null)                       // ticket cuyo detalle se consulta para validarlo
  const [ocupado, setOcupado] = useState(false)
  const [params, setParams] = useState(PARAMETROS_CAJA_OMISION)   // controles de Caja (Etapa 1): cancelación con bloqueo, motivos y autorizadores
  const [devolver, setDevolver] = useState(null)                   // ticket cobrado del que se devuelve (361)
  const [validar, setValidar] = useState(null)                    // ticket cuya cancelación se valida con pieza, foto y clave
  const [pendientes, setPendientes] = useState([])
  const [r0, r1] = rangoDias(dia, dia)
  const dia_ = useLeer('tickets-dia', 'prp_ventas', { filtros: { created_at: { gte: r0, lte: r1 } }, orden: { columna: 'created_at', asc: false }, limite: 500 })
  const abiertos = useLeer('tickets-abiertos', 'prp_ventas', { filtros: { estado: ['por_cobrar', 'cuenta_abierta'] }, orden: { columna: 'created_at', asc: false }, limite: 100 })
  const hallados = useLeer('tickets-buscar', 'prp_ventas', { filtros: buscando ? filtrosTicket(buscado) : {}, orden: { columna: 'created_at', asc: false }, limite: TOPE_BUSQUEDA }, buscando)
  const encontrados = useMemo(() => (buscando ? hallados.filas.filter(v => coincideTicket(v, buscado)) : []), [hallados.filas, buscando, buscado])
  const filas = [...abiertos.filas.filter(a => !dia_.filas.some(d => d.id === a.id)), ...dia_.filas]
  const cobradas = filas.filter(v => ['cobrada', 'por_facturar', 'facturada'].includes(v.estado))
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['comercial'] }); onCambio?.() }

  const copia = async v => {
    const { data, error } = await rpc('reimprimir_ticket', { p_venta: v.id })
    if (error) return toast.error(textoError(error))
    if (!(await imprimirTicketDe(v.id, { org: organizacion, sede: sedeActiva, copia: data }))) toast.error('El navegador bloqueó la ventana de impresión')
    refrescar()
  }
  useEffect(() => {
    if (!sedeActivaId || !navigator.onLine) return
    parametrosCaja(sedeActivaId).then(r => { if (r.data) setParams(r.data) })
  }, [sedeActivaId])
  // cancelaciones que esperan respuesta del módulo: la pieza NO ha vuelto al inventario (se consulta cada 10 s; el servidor vence las que pasaron su espera)
  useEffect(() => {
    if (!sedeActivaId || !params.cancelacion_con_bloqueo || !navigator.onLine) { setPendientes([]); return }
    let vivo = true
    const cargar = () => cancelacionesPendientes(sedeActivaId).then(r => { if (vivo && Array.isArray(r.data)) setPendientes(r.data) })
    cargar(); const t = setInterval(cargar, 10000)
    return () => { vivo = false; clearInterval(t) }
  }, [sedeActivaId, params.cancelacion_con_bloqueo, validar])
  // «Cancelar»: un ticket con piezas pasa por la validación del módulo (si está activa en la sucursal); uno sin piezas se cancela como siempre
  const iniciarCancelacion = async v => {
    if (params.cancelacion_con_bloqueo && ['cobrada', 'por_facturar'].includes(v.estado) && navigator.onLine) {
      const { data } = await cancelacionRequiere(v.id)
      if (data?.requiere) return setValidar(v)
    }
    setCancelar(v)
  }
  const confirmarCancelar = async motivo => {
    setOcupado(true)
    const { error } = await rpc('cancelar_venta', { p_venta: cancelar.id, p_motivo: motivo })
    setOcupado(false); setCancelar(null)
    if (error) toast.error(textoError(error)); else { toast.success('Ticket cancelado'); refrescar() }
  }

  const columnas = [
    { key: 'folio', label: 'Ticket', render: v => <>{v.folio}{v.historica && <span className="bd a" style={{ marginLeft: 6 }} title={`Nota del ${fechaHora(v.fecha_nota)}, anterior al arranque: no movió existencias ni entra al corte`}>Histórico</span>}</> }, { key: 'created_at', label: 'Hora', render: v => fechaHora(v.cobrada_en ?? v.created_at), valor: v => v.cobrada_en ?? v.created_at },
    { key: 'paciente_nombre', label: 'Paciente', render: v => v.paciente_nombre ?? 'Mostrador' }, { key: 'podologo_nombre', label: 'Atendió' },
    { key: 'cajero_nombre', label: 'Cajero', filtro: true }, { key: 'num_lineas', label: 'Conceptos', align: 'right' },
    { key: 'descuento_total', label: 'Descuento', align: 'right', render: v => (Number(v.descuento_total) ? moneda(v.descuento_total) : '—') },
    { key: 'total', label: 'Total', align: 'right', render: v => moneda(v.total), valor: v => Number(v.total) },
    { key: 'estado', label: 'Estado', render: v => <StatusBadge estado={v.estado} />, filtro: true },
    { key: 'tipo_venta', label: 'Tipo', valor: v => (v.historica ? 'Histórico' : 'Normal'), render: v => (v.historica ? 'Histórico' : 'Normal'), filtro: true },   // migración 430: ventas incluye ambos, filtrable
    { key: 'acc', label: 'Acciones', sortable: false, exportar: false, render: v => (
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        <button className="btn o" onClick={() => setDetalle(v)}>Detalle</button>
        {['por_cobrar', 'cuenta_abierta'].includes(v.estado) && <button className="btn" onClick={() => onRetomar(v.id)}>Retomar</button>}
        {['cobrada', 'por_facturar', 'facturada'].includes(v.estado) && <button className="btn o" onClick={() => copia(v)}>Reimprimir (copia)</button>}
        {puedeCancelar && ['cobrada', 'por_facturar'].includes(v.estado) && <button className="btn o" onClick={() => setDevolver(v)}>Devolver</button>}
        {puedeCancelar && v.estado !== 'cancelada' && <button className="btn red" onClick={() => iniciarCancelacion(v)}>Cancelar</button>}
        {v.estado === 'cancelada' && <span className="text-muted" style={{ fontSize: 12 }}>{v.motivo_cancelacion}</span>}
      </div>) },
  ]
  return (
    <div>
      <div className="grid-kpis" style={{ marginBottom: 10 }}>
        <KPICard title="Tickets cobrados" value={cobradas.length} loading={dia_.cargando} />
        <KPICard title="Vendido" value={moneda(suma(cobradas.map(v => v.total)))} color="var(--green)" loading={dia_.cargando} />
        <KPICard title="Cuentas abiertas" value={abiertos.filas.length} color="var(--gold)" loading={abiertos.cargando} />
        <KPICard title="Cancelados" value={filas.filter(v => v.estado === 'cancelada').length} color="var(--red)" loading={dia_.cargando} />
      </div>
      <div className="toolbar" style={{ marginBottom: 8 }}>
        <input type="search" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar compra por cliente o folio (cualquier fecha)…" aria-label="Buscar ticket por cliente o folio" style={{ flex: '1 1 280px', maxWidth: 420, padding: '8px 10px' }} />
        <label style={{ fontSize: 13 }}>Día <input type="date" value={dia} onChange={e => { if (e.target.value) { setDia(e.target.value); setTexto(''); setBuscado('') } }} /></label>
        {turno && <span className="text-muted" style={{ fontSize: 12.5 }}>Tu turno: {turno.caja} · {turno.num_ventas} tickets</span>}</div>
      {pendientes.length > 0 && (
        <div className="cj-hecho-off" role="status" style={{ background: '#FFF4D6', border: '1px solid #E5B93C', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 8 }}>
          {pendientes.length} cancelación(es) esperan validación — la pieza todavía NO vuelve al inventario y la venta sigue firme: {pendientes.map(p => <button key={p.id} type="button" className="btn o" style={{ marginLeft: 6, padding: '1px 8px' }} onClick={() => setValidar({ id: p.venta_id, folio: p.ticket, sede_id: p.sucursal_id })}>{p.ticket} · {p.estado === 'pendiente_de_validacion' ? 'vencida' : 'validar'}</button>)}
        </div>)}
      <AvisoError error={buscando ? hallados.error : dia_.error ?? abiertos.error} titulo={buscando ? 'No se pudo buscar' : 'No se pudieron cargar los tickets'} />
      {buscando && !hallados.cargando && !hallados.error && (
        <div role="status" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, marginBottom: 8 }}>
          <span><b>{encontrados.length}</b> {encontrados.length === 1 ? 'ticket' : 'tickets'} de «{buscado}» en esta sucursal, de cualquier fecha.{hallados.filas.length >= TOPE_BUSQUEDA ? ' Hay muchos: escribe también el apellido.' : ''}</span>
          <button type="button" className="btn o sm" onClick={() => { setTexto(''); setBuscado('') }}>Volver al día</button>
        </div>)}
      <div className="card" style={{ padding: 0 }}>
        <DataTable columnas={columnas} filas={buscando ? encontrados : filas} cargando={buscando ? hallados.cargando : dia_.cargando} exportarNombre={buscando ? 'tickets-busqueda' : `tickets-${dia}`}
          vacio={buscando ? { title: 'Sin tickets con ese cliente o folio', description: 'Si compró sin dar su nombre, búscalo por folio o por día. Si compró en otra sucursal, se busca desde esa sucursal.' } : { title: 'Sin tickets', description: 'No hay tickets en este día.' }} />
      </div>
      <ConfirmDialog open={!!cancelar} titulo={`Cancelar ticket ${cancelar?.folio ?? ''}`} peligro pedirMotivo ocupado={ocupado} textoConfirmar="Cancelar ticket"
        mensaje="El ticket no se borra: queda cancelado con su motivo, se revierten inventario y comisiones y los anticipos vuelven a estar disponibles. Si tiene CFDI vigente, cancélalo o acredítalo primero. Tras cerrar el turno solo Administración puede cancelar."
        onConfirm={confirmarCancelar} onCancel={() => setCancelar(null)} />
      <CajaTicketDetalle venta={detalle} onClose={() => setDetalle(null)} />
      {devolver && <CajaDevolucion venta={devolver} params={params} onClose={() => setDevolver(null)} onHecha={refrescar} />}
      {validar && <CajaCancelacion venta={validar} params={params} onClose={() => setValidar(null)} onResuelta={refrescar} />}
    </div>
  )
}
