// Por vencer (/proveedores/vencimientos): lotes comprados con fecha de vencimiento, del más urgente al más lejano. Vistas Grid, Mosaico y Analítica.
// Las piezas son «hasta N»: el sistema no descuenta por lote al vender, así que se muestra lo menor entre lo comprado y lo que hay hoy en el grupo.
// Solo administración (trae costos). Un lote revisado (retirado, devuelto, vendido) se marca con nota y sale de la lista.
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, CalendarClock, Check, Undo2, Wallet } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { usePermiso } from '../../../lib/permisos'
import { fecha, moneda } from '../../../lib/formato'
import { SITUACION, textoDias } from '../../../lib/plataforma/lotesCompra'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import DataTable from '../../../components/ui/DataTable'
import EmptyState from '../../../components/ui/EmptyState'
import FormField from '../../../components/ui/FormField'
import Modal from '../../../components/ui/Modal'
import Analitica from '../../../components/ui/Analitica'
import VistasConmutador from '../../../components/ui/VistasConmutador'
import { useLectura, useProveedores, useAccion, msgError, num, qty } from './comun'
import { useTemasProveedores } from './analiticaProveedores'

const COLOR = { r: 'var(--red)', a: 'var(--gold)', v: 'var(--green)' }
export const EtiquetaVence = ({ s }) => <span className={`bd ${SITUACION[s]?.[1] ?? 'n'}`}>{SITUACION[s]?.[0] ?? s}</span>

export default function Vencimientos() {
  const puede = usePermiso('inventario.ver_costos')
  return (
    <div className="pagina">
      <PageHeader titulo="Por vencer" subtitulo="Lotes comprados con fecha de vencimiento, del más urgente al más lejano." />
      {puede ? <ListaVencimientos /> : <div className="card">Solo administración: trae costos de compra.</div>}
    </div>)
}

/** También se usa en el expediente del proveedor (proveedorId), ahí sin analítica. */
export function ListaVencimientos({ proveedorId = null }) {
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const esAdmin = usePermiso('proveedores.editar')
  const { correr, ocupado } = useAccion()
  const v = useLectura(`venc-${proveedorId ?? 'todos'}`, 'prp_vencimientos', { sedeCol: false, filtros: proveedorId ? { proveedor_id: proveedorId } : undefined, orden: [{ columna: 'caducidad' }, { columna: 'id' }], limite: 10000 })
  const vista = sp.get('vista') ?? 'grid'
  const setVista = x => setSp(s => { const y = new URLSearchParams(s); if (x === 'grid') y.delete('vista'); else y.set('vista', x); return y }, { replace: true })
  const [sit, setSit] = useState('urgente')
  const [q, setQ] = useState('')
  const [atender, setAtender] = useState(null)
  const [nota, setNota] = useState('')
  const pendientes = useMemo(() => v.filas.filter(l => !l.atendido_en && num(l.piezas) > 0), [v.filas])
  const k = useMemo(() => {
    const de = f => { const x = pendientes.filter(f); return { n: x.length, piezas: x.reduce((a, l) => a + num(l.piezas), 0), valor: x.reduce((a, l) => a + num(l.piezas) * num(l.costo_unitario), 0) } }
    return { vencido: de(l => l.dias < 0), d30: de(l => l.dias >= 0 && l.dias <= 30), prox: de(l => l.dias > 30 && l.situacion !== 'vigente') }
  }, [pendientes])
  const filas = useMemo(() => {
    const t = q.trim().toLowerCase()
    return v.filas.filter(l => (sit === 'todos' || (sit === 'atendidos' ? !!l.atendido_en : !l.atendido_en && num(l.piezas) > 0 && (sit === 'urgente' ? l.situacion !== 'vigente' : l.situacion === sit)))
      && (!t || [l.producto_nombre, l.sku, l.numero_lote, l.proveedor_nombre, l.marca].some(x => String(x ?? '').toLowerCase().includes(t))))
  }, [v.filas, sit, q])
  const guardar = async () => { const r = await correr(() => rpc('compra_lote_atender', { p_lote: atender.id, p_nota: nota, p_deshacer: false }), 'Lote atendido'); if (r !== false) { setAtender(null); setNota('') } }
  const boton = l => (l.origen !== 'compra' || !esAdmin ? null : l.atendido_en
    ? <button type="button" className="btn o sm" disabled={ocupado} title={l.atendido_nota} onClick={e => { e.stopPropagation(); correr(() => rpc('compra_lote_atender', { p_lote: l.id, p_nota: null, p_deshacer: true }), 'Vuelve a la lista') }}><Undo2 size={12} /> Deshacer</button>
    : <button type="button" className="btn o sm" onClick={e => { e.stopPropagation(); setNota(''); setAtender(l) }}><Check size={12} /> Atender</button>)
  const abrir = l => (l.documento_id ? nav(`/compras/reporte?doc=${l.documento_id}`) : nav(`/inventario/producto/${l.producto_id}`))
  const cols = [
    { key: 'caducidad', label: 'Vence', render: l => <><b>{fecha(l.caducidad)}</b><div style={{ fontSize: 11, color: l.dias < 0 ? 'var(--red)' : 'var(--muted)' }}>{textoDias(l.dias)}</div></> },
    { key: 'situacion', label: 'Situación', filtro: true, valor: l => (l.atendido_en ? 'Atendido' : SITUACION[l.situacion]?.[0]), render: l => (l.atendido_en ? <><span className="bd n">Atendido</span><div style={{ fontSize: 11 }}>{l.atendido_nota}</div></> : <EtiquetaVence s={l.situacion} />) },
    { key: 'producto_nombre', label: 'Producto', render: l => <><b>{l.producto_nombre}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{[l.sku, l.marca, l.linea].filter(Boolean).join(' · ')}</div></> },
    { key: 'numero_lote', label: 'Lote', valor: l => l.numero_lote ?? '', render: l => l.numero_lote ?? '—' },
    ...(proveedorId ? [] : [{ key: 'proveedor_nombre', label: 'Proveedor', filtro: true }]),
    { key: 'sede_nombre', label: 'Entró en', filtro: true },
    { key: 'comprado', label: 'Compradas', align: 'right', valor: l => num(l.comprado), render: l => (l.comprado == null ? '—' : qty(l.comprado)) },
    { key: 'piezas', label: 'Pueden quedar', align: 'right', ayuda: 'Hasta cuántas piezas de ese lote pueden seguir en el grupo: lo menor entre lo comprado y la existencia de hoy.', valor: l => num(l.piezas), render: l => <b>{qty(l.piezas)}</b> },
    { key: 'valor', label: 'Valor a costo', align: 'right', valor: l => num(l.piezas) * num(l.costo_unitario), render: l => moneda(num(l.piezas) * num(l.costo_unitario)) },
    { key: 'compra', label: 'Compra', valor: l => `${l.folio ?? ''} ${l.fecha_compra ?? ''}`, render: l => <>{l.folio ?? '—'}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{l.fecha_compra ? fecha(l.fecha_compra) : ''}</div></> },
    { key: 'accion', label: '', exportar: false, sortable: false, render: boton },
  ]
  const filtro = <select value={sit} onChange={e => setSit(e.target.value)} aria-label="Situación"><option value="urgente">Vencido y por vencer</option><option value="vencido">Solo vencido</option><option value="30">Vence en 30 días</option><option value="vigente">Vigente</option><option value="atendidos">Atendidos</option><option value="todos">Todos los lotes</option></select>
  const conmutador = <VistasConmutador vista={vista} onVista={setVista} vistas={proveedorId ? ['grid', 'mosaico'] : undefined} />
  return (
    <>
      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Ya vencido" value={`${k.vencido.n} lote(s)`} icon={AlertTriangle} color="var(--red)" subtitle={`hasta ${qty(k.vencido.piezas)} piezas`} loading={v.cargando} />
        <KPICard title="Vence en 30 días" value={`${k.d30.n} lote(s)`} icon={CalendarClock} color="var(--red)" subtitle={`hasta ${qty(k.d30.piezas)} piezas`} loading={v.cargando} />
        <KPICard title="Siguientes en vencer" value={`${k.prox.n} lote(s)`} icon={CalendarClock} color="var(--gold)" subtitle={`hasta ${qty(k.prox.piezas)} piezas`} loading={v.cargando} />
        <KPICard title="Valor en riesgo (a costo)" value={moneda(k.vencido.valor + k.d30.valor + k.prox.valor)} icon={Wallet} loading={v.cargando} />
      </div>
      {vista === 'analitica' && !proveedorId ? <><div className="toolbar">{conmutador}</div><AnaliticaLotes /></>
        : vista === 'mosaico' ? <>
          <div className="toolbar"><input placeholder="Buscar producto, lote o proveedor…" value={q} onChange={e => setQ(e.target.value)} />{filtro}{conmutador}</div>
          {!filas.length ? <Vacio hay={v.filas.length > 0} error={v.error} /> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 12 }}>
            {filas.map(l => <div key={l.id} className="card" style={{ cursor: 'pointer', borderTop: `3px solid ${COLOR[SITUACION[l.situacion]?.[1]] ?? 'var(--border)'}`, display: 'grid', gap: 6, alignContent: 'start' }} onClick={() => abrir(l)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>{fecha(l.caducidad)}</b>{l.atendido_en ? <span className="bd n">Atendido</span> : <EtiquetaVence s={l.situacion} />}</div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{l.producto_nombre}</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>Lote {l.numero_lote ?? 'sin número'} · {textoDias(l.dias)}</div>
              <div style={{ fontSize: 12.5 }}>{l.proveedor_nombre ?? 'Sin proveedor'} · entró en {l.sede_nombre}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span>hasta <b>{qty(l.piezas)}</b> pza(s) · {moneda(num(l.piezas) * num(l.costo_unitario))}</span>{boton(l)}</div>
            </div>)}
          </div>}
        </> : <DataTable columnas={cols} filas={filas} cargando={v.cargando} error={msgError(v.error)} exportarNombre="por_vencer" placeholderBusqueda="Buscar producto, lote o proveedor…" onFila={abrir} acciones={<>{filtro}{conmutador}</>}
          vacio={v.filas.length ? { title: 'Nada en esta situación', description: 'Cambia el filtro para ver los demás lotes.' } : SIN} />}
      {atender && <Modal open onClose={() => setAtender(null)} title="Atender lote por vencer" footer={<><button className="btn o" onClick={() => setAtender(null)}>Cancelar</button><button className="btn" disabled={ocupado || nota.trim().length < 3} onClick={guardar}>Marcar como atendido</button></>}>
        <p style={{ marginTop: 0 }}><b>{atender.producto_nombre}</b> · lote {atender.numero_lote ?? 'sin número'} · vence {fecha(atender.caducidad)}</p>
        <FormField label="¿Qué se hizo con las piezas?" required as="textarea" value={nota} onChange={e => setNota(e.target.value)} placeholder="Se devolvieron al proveedor, se retiraron del anaquel, ya se vendieron…" />
        <p style={{ fontSize: 12, color: 'var(--muted)' }}>No descuenta existencias. Si se tiran piezas, regístralas en Mermas y conteos.</p>
      </Modal>}
    </>)
}
const SIN = { title: 'Aún no hay lotes con vencimiento', description: 'Captura el lote y la fecha de vencimiento al cargar una compra, o en el detalle de una compra ya registrada.' }
const Vacio = ({ hay, error }) => (error ? <EmptyState title="No se pudo cargar" description={msgError(error)} /> : hay ? <EmptyState title="Nada en esta situación" description="Cambia el filtro para ver los demás lotes." /> : <EmptyState {...SIN} />)
function AnaliticaLotes() {
  const { proveedores } = useProveedores()
  const temas = useTemasProveedores({ proveedores })
  return <Analitica temas={temas.filter(t => t.id === 'lotes')} nombre="lotes" />
}
