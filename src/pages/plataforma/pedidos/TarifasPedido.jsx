// Tarifas de pedidos especiales (migración 338): la hoja de precios de zapatos, plantillas y arreglos ortopédicos como PARÁMETROS.
// Solo el administrador la edita; recepción y podología solo ven el precio resultante al solicitar un pedido. Cada cambio de precio queda en un historial.
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, DatabaseZap, History } from 'lucide-react'
import { leer, rpc } from '../../../lib/api'
import PageHeader from '../../../components/ui/PageHeader'
import Tabs from '../../../components/ui/Tabs'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import EmptyState from '../../../components/ui/EmptyState'
import { moneda, fechaHora } from '../../../lib/formato'
import { useDatos, errMsg } from '../admin/comun'
import { FAMILIAS, VARIANTES, UNIDADES, etiquetaVariante, rangoTalla, ordenarTarifas } from '../../../lib/plataforma/tarifasPedido'

const MATRIZ = ['zapato_ortopedico', 'zapato_diabetico']   // se capturan como la hoja: talla en filas, variante en columnas
const VACIA = familia => ({ id: null, familia, concepto: '', variante: '', talla_desde: '', talla_hasta: '', unidad: 'pieza', precio: '', liquida_100: false, nota: '', activa: true })

export default function TarifasPedido() {
  const qc = useQueryClient()
  const q = useDatos(['pedido-tarifas-admin'], () => leer('pedido_tarifas', { sedeCol: false, orden: { columna: 'orden' }, limite: 2000 }))
  const hq = useDatos(['pedido-tarifas-hist'], () => leer('pedido_tarifas_hist', { sedeCol: false, orden: { columna: 'en', asc: false }, limite: 30 }))
  const [familia, setFamilia] = useState('zapato_ortopedico')
  const [f, setF] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [verHist, setVerHist] = useState(false)
  const todas = useMemo(() => ordenarTarifas(q.data?.data ?? []), [q.data])
  const filas = todas.filter(t => t.familia === familia)
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['pedido-tarifas-admin'] }); qc.invalidateQueries({ queryKey: ['pedido-tarifas-hist'] }); qc.invalidateQueries({ queryKey: ['pedido-tarifas'] }) }

  const guardar = async (datos, ok = 'Tarifa guardada') => {
    setOcupado(true)
    const r = await rpc('pedido_tarifa_guardar', { p: datos })
    setOcupado(false)
    if (r.error) { toast.error(errMsg(r.error)); return false }
    toast.success(ok); refrescar(); return true
  }
  const cargarBase = async () => {
    setOcupado(true); const r = await rpc('pedido_tarifas_cargar_base', {}); setOcupado(false)
    if (r.error) toast.error(errMsg(r.error)); else { toast.success(`Tarifas base cargadas (${r.data} renglones)`); refrescar() }
  }
  const precioCelda = async (t, valor) => {
    const v = valor === '' ? null : Number(valor)
    if ((t.precio == null ? null : Number(t.precio)) === v) return
    if (v != null && !(v >= 0)) { toast.error('El precio no puede ser negativo'); return }
    await guardar({ id: t.id, precio: v }, 'Precio actualizado')
  }

  // matriz: filas = rangos de talla; columnas = variantes presentes
  const matriz = useMemo(() => {
    if (!MATRIZ.includes(familia)) return null
    const rangos = [...new Map(filas.map(t => [`${t.talla_desde}-${t.talla_hasta}`, t])).values()]
    const variantes = [...new Set(filas.map(t => t.variante))].sort((a, b) => Object.keys(VARIANTES).indexOf(a) - Object.keys(VARIANTES).indexOf(b))
    return { rangos, variantes }
  }, [filas, familia])

  const Celda = ({ t }) => (t
    ? <input type="number" min="0" step="1" defaultValue={t.precio ?? ''} key={`${t.id}-${t.precio}`} disabled={ocupado} aria-label={`${t.concepto} ${rangoTalla(t)} ${etiquetaVariante(t.variante)}`}
        onBlur={e => precioCelda(t, e.target.value)} style={{ width: 96, textAlign: 'right', opacity: t.activa ? 1 : 0.5 }} />
    : <span className="text-muted" style={{ fontSize: 12 }}>no aplica</span>)

  return (
    <div className="pagina">
      <PageHeader titulo="Tarifas de pedidos especiales" subtitulo="Precios de zapatos, plantillas y arreglos ortopédicos por talla y variante. Al solicitar un pedido, el precio sale de aquí."
        acciones={<>
          <button className="btn o" onClick={() => setVerHist(v => !v)}><History size={14} /> Historial de cambios</button>
          <button className="btn" onClick={() => setF(VACIA(familia))}><Plus size={14} /> Nueva tarifa</button>
        </>} />
      <div className="card text-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>Edita el precio directamente en la tabla (se guarda al salir de la casilla). Un precio vacío significa «lo fija el propietario al aprobar el pedido». «Se liquida al 100 %» exige el pago completo antes de pedir al proveedor.</div>
      {!q.isLoading && (q.data?.data ?? []).length === 0 && (
        <EmptyState title="Aún no hay tarifas" description="Carga la hoja de precios base (zapatos, diabéticos, arreglos, plantillas y otros) y ajústala."
          action={<button className="btn" disabled={ocupado} onClick={cargarBase}><DatabaseZap size={14} /> Cargar tarifas base</button>} />)}
      {(q.data?.data ?? []).length > 0 && (
        <>
          <Tabs value={familia} onChange={setFamilia} items={Object.entries(FAMILIAS).map(([id, label]) => ({ id, label, badge: todas.filter(t => t.familia === id).length || null }))} />
          <div className="card" style={{ marginTop: 10, overflowX: 'auto' }}>
            {matriz ? (
              <table className="tabla" style={{ width: '100%', fontSize: 13.5 }}>
                <thead><tr><th style={{ textAlign: 'left' }}>Talla</th>{matriz.variantes.map(v => <th key={v} style={{ textAlign: 'right' }}>{etiquetaVariante(v)}</th>)}<th /></tr></thead>
                <tbody>
                  {matriz.rangos.map(r => (
                    <tr key={`${r.talla_desde}-${r.talla_hasta}`}>
                      <td><b>{rangoTalla(r)}</b></td>
                      {matriz.variantes.map(v => <td key={v} style={{ textAlign: 'right' }}><Celda t={filas.find(t => t.variante === v && Number(t.talla_desde) === Number(r.talla_desde) && Number(t.talla_hasta) === Number(r.talla_hasta))} /></td>)}
                      <td />
                    </tr>))}
                </tbody>
              </table>
            ) : (
              <table className="tabla" style={{ width: '100%', fontSize: 13.5 }}>
                <thead><tr><th style={{ textAlign: 'left' }}>Concepto</th><th>Por</th><th style={{ textAlign: 'right' }}>Precio</th><th>Liquida al 100 %</th><th>Vigente</th><th style={{ textAlign: 'left' }}>Nota</th><th /></tr></thead>
                <tbody>
                  {filas.map(t => (
                    <tr key={t.id} style={{ opacity: t.activa ? 1 : 0.55 }}>
                      <td><b>{t.concepto}</b></td><td style={{ textAlign: 'center' }}>{UNIDADES[t.unidad] ?? t.unidad}</td>
                      <td style={{ textAlign: 'right' }}><Celda t={t} /></td>
                      <td style={{ textAlign: 'center' }}><input type="checkbox" checked={t.liquida_100} disabled={ocupado} aria-label={`${t.concepto}: se liquida al 100 %`} onChange={e => guardar({ id: t.id, liquida_100: e.target.checked }, 'Tarifa actualizada')} /></td>
                      <td style={{ textAlign: 'center' }}><input type="checkbox" checked={t.activa} disabled={ocupado} aria-label={`${t.concepto}: vigente`} onChange={e => guardar({ id: t.id, activa: e.target.checked }, e.target.checked ? 'Tarifa activada' : 'Tarifa desactivada')} /></td>
                      <td className="text-muted" style={{ fontSize: 12 }}>{t.nota}</td>
                      <td><button className="btn o sm" onClick={() => setF({ ...t, variante: t.variante ?? '', talla_desde: t.talla_desde ?? '', talla_hasta: t.talla_hasta ?? '', precio: t.precio ?? '', nota: t.nota ?? '' })}>Editar</button></td>
                    </tr>))}
                  {filas.length === 0 && <tr><td colSpan={7} className="text-muted" style={{ padding: 12 }}>Sin tarifas en esta familia.</td></tr>}
                </tbody>
              </table>)}
          </div>
        </>)}
      {verHist && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginBottom: 6 }}>Últimos cambios de precio</h3>
          {(hq.data?.data ?? []).length === 0 && <div className="text-muted" style={{ fontSize: 13 }}>Sin cambios registrados.</div>}
          {(hq.data?.data ?? []).map(h => (
            <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '3px 0', borderBottom: '1px dashed var(--border)', flexWrap: 'wrap' }}>
              <span>{fechaHora(h.en)} · <b>{h.concepto}</b>{h.variante ? ` · ${etiquetaVariante(h.variante)}` : ''}{h.talla_desde != null ? ` · talla ${rangoTalla(h)}` : ''}</span>
              <span>{h.accion === 'precio' ? `${h.precio_anterior == null ? 'sin precio' : moneda(h.precio_anterior)} → ${h.precio_nuevo == null ? 'sin precio' : moneda(h.precio_nuevo)}` : h.accion}</span></div>))}
        </div>)}

      {f && (
        <Modal open onClose={() => setF(null)} title={f.id ? 'Editar tarifa' : 'Nueva tarifa'} size="sm" cerrarAlClicFuera={false}
          footer={<><button className="btn o" onClick={() => setF(null)}>Cancelar</button>
            <button className="btn" disabled={ocupado || !f.concepto.trim() || ((f.talla_desde === '') !== (f.talla_hasta === ''))} onClick={async () => {
              const ok = await guardar({ ...(f.id ? { id: f.id } : { familia: f.familia }), concepto: f.concepto.trim(), variante: f.variante || null, talla_desde: f.talla_desde === '' ? null : Number(f.talla_desde), talla_hasta: f.talla_hasta === '' ? null : Number(f.talla_hasta),
                unidad: f.unidad, precio: f.precio === '' ? null : Number(f.precio), liquida_100: f.liquida_100, nota: f.nota || null, activa: f.activa })
              if (ok) setF(null)
            }}>Guardar</button></>}>
          {!f.id && <FormField label="Familia" as="select" value={f.familia} onChange={e => setF({ ...f, familia: e.target.value })} options={Object.entries(FAMILIAS).map(([value, label]) => ({ value, label }))} />}
          <FormField label="Concepto" required value={f.concepto} onChange={e => setF({ ...f, concepto: e.target.value })} placeholder="Virón y cuña, Plantilla de piel…" />
          <div className="grid2">
            <FormField label="Variante (opcional)" as="select" value={f.variante} onChange={e => setF({ ...f, variante: e.target.value })} options={Object.entries(VARIANTES).map(([value, label]) => ({ value, label }))} placeholder="Ninguna" />
            <FormField label="Se cobra por" as="select" value={f.unidad} onChange={e => setF({ ...f, unidad: e.target.value })} options={Object.entries(UNIDADES).map(([value, label]) => ({ value, label }))} />
          </div>
          <div className="grid2">
            <FormField label="Talla desde" type="number" min="0" step="0.5" value={f.talla_desde} onChange={e => setF({ ...f, talla_desde: e.target.value })} />
            <FormField label="Talla hasta" type="number" min="0" step="0.5" value={f.talla_hasta} onChange={e => setF({ ...f, talla_hasta: e.target.value })} />
          </div>
          <FormField label="Precio" type="number" min="0" step="0.01" value={f.precio} onChange={e => setF({ ...f, precio: e.target.value })} hint="Vacío = lo fija el propietario al aprobar" />
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, margin: '4px 0' }}><input type="checkbox" checked={f.liquida_100} onChange={e => setF({ ...f, liquida_100: e.target.checked })} /> Se liquida al 100 % antes de pedirlo</label>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, margin: '4px 0' }}><input type="checkbox" checked={f.activa} onChange={e => setF({ ...f, activa: e.target.checked })} /> Vigente</label>
          <FormField label="Nota" as="textarea" rows={2} value={f.nota} onChange={e => setF({ ...f, nota: e.target.value })} />
        </Modal>)}
    </div>
  )
}
