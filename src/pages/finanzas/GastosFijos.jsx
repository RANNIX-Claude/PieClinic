// Gastos fijos (/gastos/fijos): renta, luz, internet y todo lo que se paga cada cierto tiempo (gastos_recurrentes).
// «Registrar pago» abre la captura de gastos ya llena; al guardar, la próxima fecha avanza sola (migración 611).
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { AlertTriangle, CalendarClock, Check, Pencil, Plus, Wallet } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { usePermiso } from '../../lib/permisos'
import { actualizar, insertar } from '../../lib/api'
import { moneda, fecha } from '../../lib/formato'
import { parametrosFinanzas } from '../../lib/finanzas/constantes.js'
import PageHeader from '../../components/ui/PageHeader'
import KPICard from '../../components/ui/KPICard'
import DataTable from '../../components/ui/DataTable'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import { ModalGasto, METODOS_PAGO } from './Gastos.jsx'
import { useVista, hoy, mensajeError } from './componentes/comunes.jsx'

export const FRECUENCIAS = { semanal: ['Semanal', 52 / 12], quincenal: ['Quincenal', 2], mensual: ['Mensual', 1], bimestral: ['Bimestral', 0.5], anual: ['Anual', 1 / 12] }
const mensual = g => Number(g.monto) * (FRECUENCIAS[g.frecuencia]?.[1] ?? 1)

export default function GastosFijos() {
  const { sedes, sedeActivaId, organizacion, rol } = useApp()
  const qc = useQueryClient()
  const puede = usePermiso('finanzas.editar')
  const fijos = useVista('fijos', 'prp_gastos_recurrentes', { sedeCol: false, orden: { columna: 'proxima_fecha' }, limite: 1000 })
  const grupos = useVista('grupos', 'grupos_gasto', { sedeCol: false, filtros: { activo: true }, orden: [{ columna: 'orden' }], limite: 100 })
  const conceptos = useVista('conceptos', 'prp_conceptos_gasto', { sedeCol: false, orden: [{ columna: 'orden' }], limite: 1000 })
  const provs = useVista('prov', 'prp_proveedores', { sedeCol: false, columnas: 'id,nombre,activo', filtros: { activo: true }, orden: [{ columna: 'nombre' }], limite: 3000 })
  const fondos = useVista('fondos-activos', 'fondos_revolventes', { filtros: { activo: true }, limite: 50 })
  const [editar, setEditar] = useState(null)
  const [pagar, setPagar] = useState(null)
  const invalidar = () => qc.invalidateQueries({ queryKey: ['finanzas'] })
  const h = hoy()
  const en7 = new Date(new Date(`${h}T12:00:00`).getTime() + 7 * 864e5).toISOString().slice(0, 10)
  const filas = useMemo(() => fijos.filas.filter(g => !sedeActivaId || !g.sede_id || g.sede_id === sedeActivaId), [fijos.filas, sedeActivaId])
  const act = filas.filter(g => g.activo)
  const vencidos = act.filter(g => g.proxima_fecha < h), pronto = act.filter(g => g.proxima_fecha >= h && g.proxima_fecha <= en7)
  const suma = xs => xs.reduce((a, g) => a + Number(g.monto), 0)
  const registrar = g => setPagar({ recurrente_id: g.id, fecha: g.proxima_fecha > h ? h : g.proxima_fecha, sede_id: g.sede_id ?? undefined, compartido: !g.sede_id, proveedor_id: g.proveedor_id, proveedor_texto: g.proveedor_id ? '' : g.concepto, grupo_id: g.grupo_id, concepto_id: g.concepto_id, metodo_pago: g.metodo_pago, total: Number(g.monto) || '', descripcion: g.concepto })
  const cols = [
    { key: 'proxima_fecha', label: 'Próximo pago', render: g => (g.activo ? <b style={{ color: g.proxima_fecha < h ? 'var(--red)' : g.proxima_fecha <= en7 ? 'var(--gold)' : undefined }}>{fecha(g.proxima_fecha)}{g.proxima_fecha < h ? ' · atrasado' : ''}</b> : <span className="bd n">Suspendido</span>) },
    { key: 'concepto', label: 'Gasto', render: g => <><b>{g.concepto}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{[g.grupo_nombre, g.concepto_nombre].filter(Boolean).join(' · ')}</div></> },
    { key: 'sede', label: 'Sucursal', filtro: true, valor: g => g.sede_nombre ?? 'Compartido (clínica)' },
    { key: 'proveedor_nombre', label: 'Proveedor', render: g => g.proveedor_nombre ?? '—' },
    { key: 'frecuencia', label: 'Frecuencia', filtro: true, valor: g => FRECUENCIAS[g.frecuencia]?.[0] },
    { key: 'monto', label: 'Importe', align: 'right', valor: g => Number(g.monto), render: g => moneda(g.monto) },
    { key: 'ultima_generada', label: 'Último registrado', render: g => (g.ultima_generada ? fecha(g.ultima_generada) : '—') },
    { key: 'acc', label: '', exportar: false, sortable: false, render: g => puede && <span style={{ display: 'inline-flex', gap: 4 }}>{g.activo && <button type="button" className="btn sm" onClick={() => registrar(g)}><Check size={12} /> Registrar pago</button>}<button type="button" className="btn o sm" title="Editar" onClick={() => setEditar(g)}><Pencil size={12} /></button></span> },
  ]
  return (
    <div className="pagina">
      <PageHeader titulo="Gastos fijos" subtitulo="Renta, luz, internet y lo que se paga cada cierto tiempo. Regístralo una vez y aquí ves qué toca pagar."
        acciones={puede && <button type="button" className="btn" onClick={() => setEditar({})}><Plus size={14} /> Nuevo gasto fijo</button>} />
      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Atrasados" value={String(vencidos.length)} subtitle={moneda(suma(vencidos))} color="var(--red)" icon={AlertTriangle} loading={fijos.cargando} />
        <KPICard title="Tocan en 7 días" value={String(pronto.length)} subtitle={moneda(suma(pronto))} color="var(--gold)" icon={CalendarClock} loading={fijos.cargando} />
        <KPICard title="Costo fijo mensual" value={moneda(act.reduce((a, g) => a + mensual(g), 0))} subtitle={`${act.length} activos, llevados a mes`} icon={Wallet} loading={fijos.cargando} />
      </div>
      <DataTable columnas={cols} filas={filas} cargando={fijos.cargando} error={fijos.error} exportarNombre="gastos_fijos" placeholderBusqueda="Buscar gasto o proveedor…"
        vacio={{ title: 'Sin gastos fijos', description: 'Agrega la renta, la luz y los demás pagos de cada sucursal.' }} />
      {editar && <ModalFijo base={editar} onClose={() => setEditar(null)} onListo={() => { setEditar(null); invalidar() }} sedes={sedes} sedeActivaId={sedeActivaId} grupos={grupos.filas} conceptos={conceptos.filas} provs={provs.filas} />}
      {pagar && <ModalGasto base={pagar} onClose={() => setPagar(null)} onListo={invalidar} sedes={sedes} sedeActivaId={sedeActivaId} grupos={grupos.filas} conceptos={conceptos.filas} provs={provs.filas} fondos={fondos.filas} params={parametrosFinanzas(organizacion)} esAdmin={rol === 'administrador'} puedeCapturar={puede} />}
    </div>
  )
}

function ModalFijo({ base, onClose, onListo, sedes, sedeActivaId, grupos, conceptos, provs }) {
  const [f, setF] = useState({ concepto: base.concepto ?? '', grupo_id: base.grupo_id ?? '', concepto_id: base.concepto_id ?? '', sede_id: base.id ? (base.sede_id ?? 'todas') : (sedeActivaId ?? ''), proveedor_id: base.proveedor_id ?? '', monto: base.monto ?? '', metodo_pago: base.metodo_pago ?? 'transferencia', frecuencia: base.frecuencia ?? 'mensual', proxima_fecha: base.proxima_fecha ?? hoy(), fecha_fin: base.fecha_fin ?? '', activo: base.activo ?? true, notas: base.notas ?? '' })
  const [ocupado, setOcupado] = useState(false)
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const falta = !f.concepto.trim() ? 'Escribe el nombre del gasto' : !f.grupo_id ? 'Elige el grupo' : !f.sede_id ? 'Elige la sucursal' : !(Number(f.monto) >= 0) || f.monto === '' ? 'Captura el importe' : !f.proxima_fecha ? 'Falta la próxima fecha' : f.fecha_fin && f.fecha_fin < (base.fecha_inicio ?? f.proxima_fecha) ? 'La fecha final es anterior al inicio' : null
  const guardar = async () => {
    if (falta) return toast.error(falta)
    setOcupado(true)
    const cambioFecha = f.proxima_fecha !== base.proxima_fecha
    const fila = { concepto: f.concepto.trim(), grupo_id: f.grupo_id, concepto_id: f.concepto_id || null, sede_id: f.sede_id === 'todas' ? null : f.sede_id, proveedor_id: f.proveedor_id || null, monto: Number(f.monto), metodo_pago: f.metodo_pago, frecuencia: f.frecuencia,
      proxima_fecha: f.proxima_fecha, ...(cambioFecha || !base.id ? { dia_del_mes: Number(f.proxima_fecha.slice(8, 10)) } : {}), fecha_fin: f.fecha_fin || null, activo: f.activo, notas: f.notas.trim() || null, ...(base.id ? {} : { fecha_inicio: f.proxima_fecha }) }
    const r = base.id ? await actualizar('gastos_recurrentes', base.id, fila) : await insertar('gastos_recurrentes', fila)
    setOcupado(false)
    if (r.error) return toast.error(mensajeError(r.error))
    toast.success('Gasto fijo guardado.'); onListo()
  }
  return (
    <Modal open onClose={onClose} size="wide" cerrarAlClicFuera={false} title={base.id ? 'Editar gasto fijo' : 'Nuevo gasto fijo'} footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn" disabled={ocupado} onClick={guardar}>Guardar</button></>}>
      <div className="grid2">
        <FormField label="Nombre del gasto" required value={f.concepto} onChange={e => set('concepto', e.target.value)} placeholder="Renta del local, luz…" />
        <FormField label="Sucursal" required><select value={f.sede_id} onChange={e => set('sede_id', e.target.value)}><option value="">— elige —</option><option value="todas">Compartido (toda la clínica)</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></FormField>
        <FormField label="Grupo" required as="select" value={f.grupo_id} onChange={e => setF(x => ({ ...x, grupo_id: e.target.value, concepto_id: '' }))} options={grupos.map(g => ({ value: g.id, label: g.nombre }))} />
        <FormField label="Concepto" as="select" value={f.concepto_id} onChange={e => set('concepto_id', e.target.value)} placeholder="— Sin concepto —" options={conceptos.filter(c => c.grupo_id === f.grupo_id && (c.activo || c.id === f.concepto_id)).map(c => ({ value: c.id, label: c.nombre }))} />
        <FormField label="Importe (con IVA)" required type="number" min="0" step="0.01" value={f.monto} onChange={e => set('monto', e.target.value)} hint="Si cambia cada vez, pon un aproximado; se corrige al registrar el pago." />
        <FormField label="Frecuencia" required as="select" value={f.frecuencia} onChange={e => set('frecuencia', e.target.value)} options={Object.entries(FRECUENCIAS).map(([value, [label]]) => ({ value, label }))} />
        <FormField label="Próximo pago" required type="date" value={f.proxima_fecha} onChange={e => set('proxima_fecha', e.target.value)} />
        <FormField label="Termina el" type="date" value={f.fecha_fin} onChange={e => set('fecha_fin', e.target.value)} hint="Vacío = sin fecha final" />
        <FormField label="Proveedor" as="select" value={f.proveedor_id} onChange={e => set('proveedor_id', e.target.value)} placeholder="— Sin proveedor —" options={provs.map(p => ({ value: p.id, label: p.nombre }))} />
        <FormField label="Método de pago" as="select" value={f.metodo_pago} onChange={e => set('metodo_pago', e.target.value)} options={METODOS_PAGO.filter(m => ['transferencia', 'tarjeta_clinica'].includes(m.value))} />
      </div>
      <FormField label="Notas" value={f.notas} onChange={e => set('notas', e.target.value)} />
      <label style={{ fontSize: 13 }}><input type="checkbox" checked={f.activo} onChange={e => set('activo', e.target.checked)} /> Activo</label>
    </Modal>)
}
