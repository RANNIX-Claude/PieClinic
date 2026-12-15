// VENTAS › Notas de venta del día › reporte de una sucursal y una fecha (migración 450).
// Captura de notas de venta y de cargo; «Revisar y aplicar» muestra lo que se va a mover (inventario, ingresos, abonos y gastos) y las alertas,
// y al confirmar lo aplica una sola vez. El reporte queda imprimible con las fotos como respaldo.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, ClipboardCheck, Pencil, Plus, Receipt, Trash2, Ban, AlertTriangle, Info, ShieldAlert } from 'lucide-react'
import toast from 'react-hot-toast'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Modal from '../../../components/ui/Modal'
import ConfirmDialog from '../../../components/ui/ConfirmDialog'
import StatusBadge from '../../../components/ui/StatusBadge'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import ImprimirHoja from '../../../components/ui/ImprimirHoja'
import { rpc } from '../../../lib/api'
import { moneda, fechaLarga, fechaHora } from '../../../lib/formato'
import {
  notaVacia, cargoVacio, notaDesdeDetalle, agruparAlertas, ESTADO_NOTA, ESTADO_CARGO, VARIANTE_NOTA, CRUCE,
} from '../../../lib/comercial/notasVenta'
import { EditorNota, EditorCargo, FotoGuardada, RUBROS } from './Editores'

const mayusInicial = t => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t)

const n = v => Number(v ?? 0)
const qty = v => Number(v ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 3 })
const FORMA = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' }
const rubro = c => RUBROS.find(r => r[0] === c)?.[1] ?? c

function Alertas({ alertas, compacto }) {
  const g = agruparAlertas(alertas)
  const fila = (lista, Icono, color) => lista.map((t, i) => <div key={color + i} style={{ display: 'flex', gap: 6, color, fontSize: 12.5, marginTop: 2 }}><Icono size={13} style={{ flexShrink: 0, marginTop: 2 }} />{t}</div>)
  if (compacto) {
    const b = g.bloquea.length, a = g.aviso.length
    return <span style={{ fontSize: 12 }}>{b > 0 && <b style={{ color: 'var(--red)' }}>{b} bloquea </b>}{a > 0 && <span style={{ color: '#b45309' }}>{a} aviso(s)</span>}{!b && !a && <span style={{ color: 'var(--muted)' }}>—</span>}</span>
  }
  return <>{fila(g.bloquea, ShieldAlert, 'var(--red)')}{fila(g.aviso, AlertTriangle, '#b45309')}{fila(g.info, Info, 'var(--muted)')}</>
}

/** Vista previa «¿es correcto?»: qué va a hacer el sistema con cada pendiente. */
function ModalAplicar({ abierto, det, onCerrar, onAplicado }) {
  const [aplicando, setAplicando] = useState(false)
  if (!det) return null
  const pv = det.previa
  const notas = pv.notas.filter(x => x.estado === 'capturada')
  const cargos = pv.cargos.filter(x => x.estado === 'capturado')
  const byId = Object.fromEntries(det.notas.map(x => [x.id, x]))
  const cargoId = Object.fromEntries(det.cargos.map(x => [x.id, x]))
  const salidas = notas.flatMap(x => x.movimientos)
  const ingresos = notas.flatMap(x => x.ingresos).reduce((m, i) => ({ ...m, [i.forma]: n(m[i.forma]) + n(i.importe) }), {})
  async function aplicar() {
    setAplicando(true)
    const { data, error } = await rpc('nv_aplicar', { p_reporte: det.reporte.id })
    setAplicando(false)
    if (error) return toast.error(error.message, { duration: 8000 })
    toast.success(`Aplicado: ${data.notas_aplicadas} nota(s), ${data.notas_conciliadas} conciliada(s) con Caja, ${data.movimientos} salida(s) de inventario, ${data.cargos_aplicados} cargo(s)`, { duration: 6000 })
    onAplicado?.()
  }
  return (
    <Modal open={abierto} onClose={onCerrar} size="wide" title="¿Es correcto? Esto es lo que se va a aplicar"
      footer={<>
        <button className="btn o" onClick={onCerrar} disabled={aplicando}>Corregir antes</button>
        <button className="btn" onClick={aplicar} disabled={aplicando || pv.bloqueados > 0} data-testid="confirmar-aplicar">
          {aplicando ? 'Aplicando…' : pv.bloqueados > 0 ? `Hay ${pv.bloqueados} pendiente(s) que bloquean` : 'Sí, es correcto: aplicar'}</button>
      </>}>
      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Notas por aplicar" value={notas.length} subtitle={`${notas.filter(x => x.modo === 'concilia').length} ya estaban en Caja (solo se concilian)`} />
        <KPICard title="Salidas de inventario" value={salidas.length} subtitle={`${qty(salidas.reduce((s, m) => s - n(m.cantidad), 0))} pieza(s)`} />
        <KPICard title="Entra" value={moneda(Object.values(ingresos).reduce((a, b) => a + b, 0))} subtitle={Object.entries(ingresos).map(([f, v]) => `${FORMA[f]} ${moneda(v)}`).join(' · ') || '—'} />
        <KPICard title="Sale (cargos)" value={moneda(cargos.reduce((s, c) => s + n(c.monto), 0))} subtitle={`${cargos.length} nota(s) de cargo`} color="var(--amber, #d97706)" />
      </div>
      {pv.bloqueados > 0 && <div className="card" style={{ background: '#fef2f2', color: 'var(--red)', marginBottom: 10, fontSize: 13 }}><ShieldAlert size={15} style={{ verticalAlign: -3 }} /> Corrige lo marcado en rojo; mientras tanto no se aplica nada.</div>}

      {notas.map(x => {
        const nota = byId[x.id]
        return (
          <div key={x.id} className="card" style={{ marginBottom: 8, borderLeft: `4px solid ${x.alertas.some(a => a.nivel === 'bloquea') ? 'var(--red)' : x.modo === 'concilia' ? '#2563eb' : 'var(--accent)'}` }} data-testid="previa-nota">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div><b>Nota {x.folio}</b> · {moneda(x.total)}{nota?.cliente ? ` · ${nota.cliente}` : ''}</div>
              <div>{x.modo === 'concilia' ? <StatusBadge estado="conciliada" label="Solo se concilia con Caja" variante="b" /> : <StatusBadge estado="aplica" label="Se aplica" variante="m" />}
                <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 6 }}>{CRUCE[x.cruce] ?? x.cruce}</span></div>
            </div>
            {x.movimientos.length > 0 && (
              <table style={{ fontSize: 12.5, marginTop: 6 }}><thead><tr><th>Sale del inventario</th><th style={{ textAlign: 'right' }}>Piezas</th><th style={{ textAlign: 'right' }}>Existencia</th></tr></thead>
                <tbody>{x.movimientos.map((m, i) => <tr key={i}><td>{m.producto}</td><td style={{ textAlign: 'right' }}>{qty(-n(m.cantidad))}</td>
                  <td style={{ textAlign: 'right', color: n(m.existencia_despues) < 0 ? 'var(--red)' : undefined }}>{qty(m.existencia_antes)} → <b>{qty(m.existencia_despues)}</b></td></tr>)}</tbody></table>)}
            {x.ingresos.length > 0 && <div style={{ fontSize: 12.5, marginTop: 6 }}>Ingresa: {x.ingresos.map(i => `${FORMA[i.forma]} ${moneda(i.importe)}`).join(' · ')}{n(x.iva) > 0 ? ` (IVA ${moneda(x.iva)})` : ''}</div>}
            <Alertas alertas={x.alertas} />
          </div>)
      })}
      {cargos.map(x => {
        const k = cargoId[x.id]
        return (
          <div key={x.id} className="card" style={{ marginBottom: 8, borderLeft: `4px solid ${x.alertas.some(a => a.nivel === 'bloquea') ? 'var(--red)' : '#d97706'}` }}>
            <div><b>{x.tipo === 'pago_proveedor' ? 'Pago a proveedor' : 'Gasto'}</b> · {moneda(x.monto)} · {k?.concepto}{x.proveedor ? ` · ${x.proveedor}` : ''}</div>
            {x.efecto?.efecto === 'abono' && <div style={{ fontSize: 12.5, marginTop: 4 }}>Abona la cuenta <b>{x.efecto.cuenta}</b>: saldo {moneda(x.efecto.saldo_antes)} → <b>{moneda(x.efecto.saldo_despues)}</b> (pago en efectivo de la sucursal)</div>}
            {x.efecto?.efecto === 'gasto' && <div style={{ fontSize: 12.5, marginTop: 4 }}>Registra un gasto «{rubro(x.efecto.rubro)}» pagado con efectivo de la sucursal</div>}
            <Alertas alertas={x.alertas} />
          </div>)
      })}
    </Modal>
  )
}

/** Hoja imprimible del reporte del día (respaldo para la sucursal y los dueños). */
function HojaReporte({ det }) {
  const r = det.reporte, t = det.previa.totales
  return (
    <div style={{ fontSize: 12 }}>
      <h2 style={{ margin: '0 0 4px' }}>Reporte de ventas · {r.sede}</h2>
      <div style={{ marginBottom: 8 }}>{mayusInicial(fechaLarga(r.fecha))}</div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }} border="1" cellPadding="4">
        <thead><tr><th>Folio</th><th>Cliente</th><th>Detalle</th><th>Efectivo</th><th>Tarjeta</th><th>Transf.</th><th>Total</th><th>Estado</th></tr></thead>
        <tbody>{det.notas.map(x => <tr key={x.id} style={{ textDecoration: x.estado === 'anulada' ? 'line-through' : undefined }}>
          <td>{x.folio}</td><td>{x.cliente ?? ''}</td><td>{x.renglones.map(g => `${qty(g.cantidad)} ${g.nombre ?? g.texto}`).join('; ')}</td>
          <td align="right">{moneda(x.pago_efectivo)}</td><td align="right">{moneda(x.pago_tarjeta)}</td><td align="right">{moneda(x.pago_transferencia)}</td>
          <td align="right"><b>{moneda(x.total)}</b></td><td>{ESTADO_NOTA[x.estado]}</td></tr>)}</tbody>
      </table>
      {det.cargos.length > 0 && <>
        <h3 style={{ margin: '10px 0 4px' }}>Notas de cargo</h3>
        <table style={{ width: '100%', borderCollapse: 'collapse' }} border="1" cellPadding="4">
          <thead><tr><th>Tipo</th><th>Proveedor</th><th>Concepto</th><th>Comprobante</th><th>Monto</th><th>Estado</th></tr></thead>
          <tbody>{det.cargos.map(k => <tr key={k.id}><td>{k.tipo === 'pago_proveedor' ? 'Pago a proveedor' : 'Gasto'}</td><td>{k.proveedor ?? ''}</td><td>{k.concepto}</td>
            <td>{k.folio_comprobante ?? ''}</td><td align="right">{moneda(k.monto)}</td><td>{ESTADO_CARGO[k.estado]}</td></tr>)}</tbody>
        </table></>}
      <table style={{ marginTop: 10 }} cellPadding="3"><tbody>
        <tr><td>Ventas</td><td align="right"><b>{moneda(t.ventas)}</b></td></tr>
        <tr><td>Efectivo / Tarjeta / Transferencia</td><td align="right">{moneda(t.efectivo)} / {moneda(t.tarjeta)} / {moneda(t.transferencia)}</td></tr>
        <tr><td>Notas de cargo pagadas en efectivo</td><td align="right">−{moneda(t.cargos)}</td></tr>
        <tr><td><b>Efectivo a entregar</b></td><td align="right"><b>{moneda(t.efectivo_a_entregar)}</b></td></tr>
        {t.efectivo_contado != null && <tr><td>Efectivo entregado · diferencia</td><td align="right">{moneda(t.efectivo_contado)} · {moneda(t.diferencia_efectivo)}</td></tr>}
      </tbody></table>
      <div style={{ marginTop: 30, display: 'flex', justifyContent: 'space-around' }}><span>________________________<br />Entrega (sucursal)</span><span>________________________<br />Recibe</span></div>
    </div>
  )
}

export default function ReporteDia() {
  const { id } = useParams()
  const nav = useNavigate()
  const [det, setDet] = useState(null)
  const [error, setError] = useState(null)
  const [editNota, setEditNota] = useState(null)
  const [editCargo, setEditCargo] = useState(null)
  const [verPrevia, setVerPrevia] = useState(false)
  const [anular, setAnular] = useState(null)       // { tipo: 'nota'|'cargo', id, etiqueta }
  const [borrar, setBorrar] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [efectivo, setEfectivo] = useState('')

  const cargar = useCallback(async () => {
    const { data, error: e } = await rpc('nv_reporte_detalle', { p_reporte: id })
    if (e) { setError(e.message); return }
    setDet(data); setEfectivo(data.reporte.efectivo_contado ?? '')
  }, [id])
  useEffect(() => { cargar() }, [cargar])

  const pvNota = useMemo(() => Object.fromEntries((det?.previa.notas ?? []).map(x => [x.id, x])), [det])
  const pvCargo = useMemo(() => Object.fromEntries((det?.previa.cargos ?? []).map(x => [x.id, x])), [det])

  if (error) return <div className="pagina"><div className="card" style={{ color: 'var(--red)' }}>{error}</div></div>
  if (!det) return <div className="pagina"><LoadingSpinner /></div>
  const r = det.reporte, t = det.previa.totales, puede = det.puede, revisado = !!r.revisado_en

  async function guardarEfectivo() {
    const { error: e } = await rpc('nv_reporte_actualizar', { p_reporte: r.id, p_efectivo_contado: efectivo === '' ? null : Number(efectivo), p_comentario: r.comentario })
    if (e) return toast.error(e.message)
    toast.success('Efectivo entregado guardado'); cargar()
  }
  async function confirmarAnular(motivo) {
    setOcupado(true)
    const { error: e } = await rpc(anular.tipo === 'nota' ? 'nv_nota_anular' : 'nv_cargo_anular', anular.tipo === 'nota' ? { p_nota: anular.id, p_motivo: motivo } : { p_cargo: anular.id, p_motivo: motivo })
    setOcupado(false)
    if (e) return toast.error(e.message)
    toast.success(`${anular.etiqueta} anulada`); setAnular(null); cargar()
  }
  async function confirmarBorrar() {
    setOcupado(true)
    const { error: e } = await rpc(borrar.tipo === 'nota' ? 'nv_nota_eliminar' : 'nv_cargo_eliminar', borrar.tipo === 'nota' ? { p_nota: borrar.id } : { p_cargo: borrar.id })
    setOcupado(false)
    if (e) return toast.error(e.message)
    setBorrar(null); cargar()
  }
  async function revisar(quitar) {
    const { error: e } = await rpc('nv_revisar', { p_reporte: r.id, p_nota: null, p_quitar: !!quitar })
    if (e) return toast.error(e.message)
    toast.success(quitar ? 'Se quitó la revisión' : 'Reporte marcado como revisado'); cargar()
  }

  return (
    <div className="pagina">
      <PageHeader titulo={`Notas de venta · ${r.sede}`} subtitulo={<span><span>{mayusInicial(fechaLarga(r.fecha))}</span>{revisado ? ` · revisado por ${r.revisado_por_nombre ?? '—'} el ${fechaHora(r.revisado_en)}` : ''}</span>}
        acciones={<>
          <button className="btn o" onClick={() => nav(`/notas-venta?mes=${r.fecha.slice(0, 7)}`)}><ArrowLeft size={15} /> Calendario</button>
          <ImprimirHoja titulo={`Reporte de ventas ${r.sede} ${r.fecha}`} entidad="nv_reportes" entidadId={r.id} sedeId={r.sede_id} etiqueta="Imprimir reporte"><HojaReporte det={det} /></ImprimirHoja>
          {puede.capturar && <button className="btn o" onClick={() => setEditCargo(cargoVacio())}><Receipt size={15} /> Nota de cargo</button>}
          {puede.capturar && <button className="btn o" onClick={() => setEditNota(notaVacia())} data-testid="nueva-nota"><Plus size={15} /> Nota de venta</button>}
          {puede.aplicar && det.previa.pendientes > 0 && <button className="btn" onClick={() => setVerPrevia(true)} data-testid="revisar-aplicar"><ClipboardCheck size={15} /> Revisar y aplicar ({det.previa.pendientes})</button>}
          {puede.revisar && !revisado && det.previa.pendientes === 0 && (det.notas.length > 0 || det.cargos.length > 0) && <button className="btn" onClick={() => revisar(false)}><CheckCircle2 size={15} /> Marcar revisado</button>}
          {puede.revisar && revisado && <button className="btn ghost" onClick={() => revisar(true)}>Quitar revisión</button>}
        </>} />

      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Ventas del día" value={moneda(t.ventas)} subtitle={`${det.notas.filter(x => x.estado !== 'anulada').length} nota(s)`} />
        <KPICard title="Efectivo" value={moneda(t.efectivo)} subtitle={`Tarjeta ${moneda(t.tarjeta)} · Transf. ${moneda(t.transferencia)}`} color="var(--green, #059669)" />
        <KPICard title="Notas de cargo" value={moneda(t.cargos)} subtitle={`${det.cargos.filter(k => k.estado !== 'anulado').length} cargo(s)`} color="var(--amber, #d97706)" />
        <KPICard title="Efectivo a entregar" value={moneda(t.efectivo_a_entregar)} color="var(--accent)"
          subtitle={t.diferencia_efectivo != null ? `Entregado ${moneda(t.efectivo_contado)} · diferencia ${moneda(t.diferencia_efectivo)}` : 'Captura abajo lo que se entrega'} />
      </div>

      {det.previa.pendientes > 0 && (
        <div className="card" style={{ marginBottom: 12, background: '#fffbeb', fontSize: 13 }}>
          <AlertTriangle size={15} color="#b45309" style={{ verticalAlign: -3 }} /> Hay <b>{det.previa.pendientes}</b> pendiente(s) por aplicar
          {det.previa.bloqueados > 0 && <>, <b style={{ color: 'var(--red)' }}>{det.previa.bloqueados} con algo que corregir</b></>}.
          {puede.aplicar ? ' Pulsa «Revisar y aplicar» para ver lo que se va a mover y confirmarlo.' : ' El encargado, la supervisora o un propietario lo aplica.'}
        </div>)}

      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Notas de venta</div>
        {!det.notas.length ? <div style={{ color: 'var(--muted)', fontSize: 13 }}>Aún no hay notas en este reporte.</div> : (
          <div className="tabla-wrap"><table data-testid="tabla-notas">
            <thead><tr><th>Folio</th><th>Detalle</th><th style={{ textAlign: 'right' }}>Total</th><th>Pago</th><th>Estado</th><th>Revisión</th><th>Foto</th><th /></tr></thead>
            <tbody>{det.notas.map(x => {
              const p = pvNota[x.id]
              return (
                <tr key={x.id} style={{ opacity: x.estado === 'anulada' ? 0.55 : 1 }}>
                  <td><b>{x.folio}</b>{x.cliente && <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{x.cliente}</div>}</td>
                  <td style={{ fontSize: 12.5 }}>{x.renglones.map(g => <div key={g.id}>{qty(g.cantidad)} × {g.nombre ?? <i style={{ color: g.tipo === 'otro' ? 'var(--muted)' : 'var(--red)' }}>{g.texto}</i>} <span style={{ color: 'var(--muted)' }}>{moneda(g.precio_unitario)}</span></div>)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{moneda(x.total)}</td>
                  <td style={{ fontSize: 12 }}>{[['efectivo', x.pago_efectivo], ['tarjeta', x.pago_tarjeta], ['transferencia', x.pago_transferencia]].filter(([, v]) => n(v) > 0).map(([f, v]) => <div key={f}>{FORMA[f]} {moneda(v)}</div>)}</td>
                  <td><StatusBadge estado={x.estado} label={ESTADO_NOTA[x.estado]} variante={VARIANTE_NOTA[x.estado]} />
                    {(p?.cruce || x.cruce) && x.estado !== 'anulada' && <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{CRUCE[p?.cruce ?? x.cruce]}</div>}
                    {x.estado === 'anulada' && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{x.anulada_motivo}</div>}</td>
                  <td>{x.estado === 'capturada' ? <Alertas alertas={p?.alertas ?? []} compacto /> : <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{x.aplicada_por_nombre ? `por ${x.aplicada_por_nombre}` : ''}</span>}</td>
                  <td><FotoGuardada ruta={x.foto_path} alto={40} /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {x.estado === 'capturada' && puede.capturar && <>
                      <button className="btn ghost sm" title="Editar" onClick={() => setEditNota(notaDesdeDetalle(x))}><Pencil size={14} /></button>
                      <button className="btn ghost sm" title="Borrar" onClick={() => setBorrar({ tipo: 'nota', id: x.id, etiqueta: `la nota ${x.folio}` })}><Trash2 size={14} /></button></>}
                    {x.estado !== 'capturada' && x.estado !== 'anulada' && puede.anular && <button className="btn ghost sm" title="Anular" onClick={() => setAnular({ tipo: 'nota', id: x.id, etiqueta: `Nota ${x.folio}` })}><Ban size={14} /></button>}
                  </td>
                </tr>)
            })}</tbody>
          </table></div>)}
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Notas de cargo (pagado con el efectivo de la sucursal)</div>
        {!det.cargos.length ? <div style={{ color: 'var(--muted)', fontSize: 13 }}>Sin notas de cargo.</div> : (
          <div className="tabla-wrap"><table>
            <thead><tr><th>Tipo</th><th>Concepto</th><th>Proveedor / rubro</th><th style={{ textAlign: 'right' }}>Monto</th><th>Estado</th><th>Revisión</th><th>Foto</th><th /></tr></thead>
            <tbody>{det.cargos.map(k => (
              <tr key={k.id} style={{ opacity: k.estado === 'anulado' ? 0.55 : 1 }}>
                <td>{k.tipo === 'pago_proveedor' ? 'Pago a proveedor' : 'Gasto'}</td>
                <td>{k.concepto}{k.folio_comprobante && <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Comprobante {k.folio_comprobante}</div>}</td>
                <td style={{ fontSize: 12.5 }}>{k.proveedor ?? ''}{k.cuenta ? <div style={{ color: 'var(--muted)' }}>Cuenta {k.cuenta}</div> : k.tipo === 'gasto' ? rubro(k.grupo_clave ?? 'otros') : ''}</td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{moneda(k.monto)}</td>
                <td><StatusBadge estado={k.estado} label={ESTADO_CARGO[k.estado]} variante={VARIANTE_NOTA[k.estado]} />{k.estado === 'anulado' && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{k.anulado_motivo}</div>}</td>
                <td>{k.estado === 'capturado' ? <Alertas alertas={pvCargo[k.id]?.alertas ?? []} compacto /> : null}</td>
                <td><FotoGuardada ruta={k.foto_path} alto={40} /></td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {k.estado === 'capturado' && puede.capturar && <>
                    <button className="btn ghost sm" title="Editar" onClick={() => setEditCargo({ ...cargoVacio(), ...k, proveedor_id: k.proveedor_id ?? '', cuenta_pagar_id: k.cuenta_pagar_id ?? '', grupo_clave: k.grupo_clave ?? 'otros', folio_comprobante: k.folio_comprobante ?? '' })}><Pencil size={14} /></button>
                    <button className="btn ghost sm" title="Borrar" onClick={() => setBorrar({ tipo: 'cargo', id: k.id, etiqueta: 'la nota de cargo' })}><Trash2 size={14} /></button></>}
                  {k.estado === 'aplicado' && puede.anular && <button className="btn ghost sm" title="Anular" onClick={() => setAnular({ tipo: 'cargo', id: k.id, etiqueta: 'Nota de cargo' })}><Ban size={14} /></button>}
                </td>
              </tr>))}</tbody>
          </table></div>)}
      </div>

      <div className="card form-suelto" style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label style={{ maxWidth: 240 }}>Efectivo que entrega la sucursal
          <input type="number" min="0" step="0.01" value={efectivo} onChange={e => setEfectivo(e.target.value)} disabled={!puede.capturar} /></label>
        {puede.capturar && <button className="btn o" onClick={guardarEfectivo}>Guardar</button>}
        <div style={{ fontSize: 13, color: 'var(--muted)' }}>Debe entregar {moneda(t.efectivo_a_entregar)}
          {t.diferencia_efectivo != null && <> · diferencia <b style={{ color: Math.abs(n(t.diferencia_efectivo)) >= 0.5 ? 'var(--red)' : 'var(--green, #047857)' }}>{moneda(t.diferencia_efectivo)}</b></>}</div>
      </div>

      <EditorNota abierto={!!editNota} inicial={editNota} reporte={r} onCerrar={() => setEditNota(null)}
        onGuardada={otra => { setEditNota(otra ? notaVacia() : null); cargar() }} />
      <EditorCargo abierto={!!editCargo} inicial={editCargo} reporte={r} onCerrar={() => setEditCargo(null)} onGuardado={() => { setEditCargo(null); cargar() }} />
      <ModalAplicar abierto={verPrevia} det={det} onCerrar={() => setVerPrevia(false)} onAplicado={() => { setVerPrevia(false); cargar() }} />
      <ConfirmDialog open={!!anular} titulo={`Anular ${anular?.etiqueta?.toLowerCase() ?? ''}`} peligro pedirMotivo ocupado={ocupado} textoConfirmar="Anular"
        mensaje={anular?.tipo === 'nota' ? 'Se devuelve al inventario lo que salió y se registra el reembolso del ingreso. Queda en la bitácora con tu nombre y el motivo.'
          : 'Si fue un pago a proveedor, se deshace el abono a la cuenta por pagar; el gasto queda anulado. Queda el motivo.'}
        onConfirm={confirmarAnular} onCancel={() => setAnular(null)} />
      <ConfirmDialog open={!!borrar} titulo="Borrar" mensaje={`¿Borrar ${borrar?.etiqueta}? Aún no se había aplicado.`} peligro ocupado={ocupado} textoConfirmar="Borrar"
        onConfirm={confirmarBorrar} onCancel={() => setBorrar(null)} />
    </div>
  )
}
