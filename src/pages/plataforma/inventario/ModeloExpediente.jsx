// Expediente de un GRAN PRODUCTO (modelo): resumen y edición, variantes (SKU, código de barras, precio propio, pausar, agregar colores y tallas),
// INVENTARIO POR SUCURSAL de cada variante (existencia inicial, mínimo, máximo, ubicación), matriz de existencias color × talla y movimientos (kardex).
import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Pencil, Plus, Save, Layers, Package, Wallet } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda, fechaHora } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Tabs from '../../../components/ui/Tabs'
import DataTable from '../../../components/ui/DataTable'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import StatusBadge from '../../../components/ui/StatusBadge'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import EmptyState from '../../../components/ui/EmptyState'
import { agruparModelos, filtrarVariantes, matrizColorTalla, totalVariante, textoExistencia } from '../../../lib/plataforma/modelos'
import { colCosto, columnasVisibles } from '../../../lib/plataforma/visibilidadCostos'
import { useLectura, useAccion, msgError, BadgeExist, TIPO_MOV, num, qty } from './comun'
import { ChipsValores, useValoresVariante } from './ModeloNuevo'

export default function ModeloExpediente() {
  const { id } = useParams()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') || 'resumen'
  const { sedes } = useApp()
  const puede = usePermiso('modelos.editar')
  const verCostos = usePermiso('inventario.ver_costos')
  const m = useLectura('modelo', 'producto_modelos', { sedeCol: false, sedeId: null, filtros: { id } })
  const ex = useLectura('modelo-ex', 'prp_modelo_existencias', { sedeCol: false, sedeId: null, filtros: { modelo_id: id }, limite: 20000 })
  const [editar, setEditar] = useState(false)
  const [agregar, setAgregar] = useState(false)
  const [variante, setVariante] = useState(null)

  const modelo = m.filas[0]
  const g = useMemo(() => {
    const filas = ex.filas.map(r => ({ ...r, modelo_codigo: r.modelo, modelo_nombre: r.modelo_nombre }))
    return agruparModelos(filas)[0] ?? { variantes: [], sedes: [] }
  }, [ex.filas])
  const estados = useMemo(() => Object.fromEntries(ex.filas.map(r => [r.producto_id, r.producto_estado])), [ex.filas])
  const activas = g.variantes.filter(v => estados[v.producto_id] !== 'pausado')
  const total = activas.reduce((a, v) => a + totalVariante(v), 0)
  const valor = ex.filas.reduce((a, r) => a + num(r.valor), 0)

  if (m.cargando || ex.cargando) return <div className="pagina"><LoadingSpinner /></div>
  if (!modelo) return <div className="pagina"><EmptyState title="Modelo no encontrado" description="No existe o no pertenece a esta clínica." action={<button className="btn o" onClick={() => nav('/inventario/modelos')}>Volver a modelos</button>} /></div>

  return (
    <div className="pagina">
      <PageHeader titulo={`${modelo.codigo} · ${modelo.nombre}`} subtitulo={`${modelo.folio} · ${modelo.categoria}${modelo.marca ? ` · ${modelo.marca}` : ''} · varía por ${[modelo.eje_color && 'color', modelo.eje_talla && 'talla'].filter(Boolean).join(' y ')}`}
        acciones={<>
          <button className="btn o" onClick={() => nav('/inventario/modelos')}><ArrowLeft size={14} /> Modelos</button>
          {puede && <button className="btn" onClick={() => setEditar(true)} data-testid="editar-modelo"><Pencil size={14} /> Editar modelo</button>}
        </>} />
      <Tabs value={tab} onChange={t => setSp({ tab: t })} items={[
        { id: 'resumen', label: 'Resumen' }, { id: 'variantes', label: 'Variantes', badge: activas.length || null }, { id: 'inventario', label: 'Inventario por sucursal' },
        { id: 'existencias', label: 'Existencias color × talla' }, { id: 'movimientos', label: 'Movimientos' }]} />
      {tab === 'resumen' && (
        <>
          <div className="grid-kpis" style={{ marginBottom: 12 }}>
            <KPICard title="Variantes activas" value={activas.length} icon={Layers} />
            <KPICard title="Piezas en la red" value={qty(total)} icon={Package} color="var(--gold)" />
            <KPICard title="Precio base" value={modelo.precio_base == null ? 'sin precio' : moneda(modelo.precio_base)} subtitle="Lo heredan las variantes sin precio propio" icon={Wallet} color="var(--green)" />
            {verCostos && <KPICard title="Valor al costo" value={moneda(valor)} icon={Wallet} />}
          </div>
          <div className="card">
            <div className="grid2">
              {[['ID del modelo', modelo.codigo], ['Folio', modelo.folio], ['Nombre', modelo.nombre], ['Marca', modelo.marca], ['Línea', modelo.categoria], ['IVA', { exento: 'Exento', '16': '16 %', tasa0: 'Tasa 0' }[modelo.iva_tipo]],
                ['Descripción', modelo.descripcion], ['Estado', <StatusBadge key="e" estado={modelo.estado} variante={modelo.estado === 'activo' ? 'v' : 'n'} />]].map(([k, v]) =>
                <div key={k} className="field"><label>{k}</label><div style={{ fontSize: 13.5 }}>{v ?? '—'}</div></div>)}
            </div>
            {modelo.datos_prueba && <div style={{ color: 'var(--gold)', fontSize: 13, marginTop: 8 }}>Modelo de ejemplo sembrado para pruebas en QA.</div>}
          </div>
        </>)}
      {tab === 'variantes' && <Variantes {...{ g, estados, modelo, puede, setAgregar, setVariante }} />}
      {tab === 'inventario' && <InventarioSucursal {...{ modelo, g, estados, sedes, puede }} />}
      {tab === 'existencias' && <MatrizExistencias g={g} estados={estados} />}
      {tab === 'movimientos' && <Movimientos g={g} verCostos={verCostos} />}
      {editar && <ModalModelo modelo={modelo} onClose={() => setEditar(false)} />}
      {agregar && <ModalAgregar modelo={modelo} onClose={() => setAgregar(false)} />}
      {variante && <ModalVariante v={variante} modelo={modelo} onClose={() => setVariante(null)} />}
    </div>
  )
}

function Variantes({ g, estados, modelo, puede, setAgregar, setVariante }) {
  const cols = [
    { key: 'sku', label: 'SKU', render: v => <b>{v.sku}</b> },
    ...(modelo.eje_color ? [{ key: 'color', label: 'Color', filtro: true }] : []),
    ...(modelo.eje_talla ? [{ key: 'talla', label: 'Talla', filtro: true }] : []),
    { key: 'codigo_barras', label: 'Código de barras', render: v => v.codigo_barras ?? <span style={{ color: 'var(--muted)' }}>sin código</span> },
    { key: 'precio', label: 'Precio de lista', align: 'right', valor: v => v.precio ?? 0, render: v => (v.precio == null ? '—' : moneda(v.precio)) },
    { key: 'origen', label: 'Precio', valor: v => (v.hereda ? 'Hereda del modelo' : 'Propio'), filtro: true },
    { key: 'total', label: 'Existencia', align: 'right', valor: v => totalVariante(v), render: v => <b>{qty(totalVariante(v))}</b> },
    { key: 'estado', label: 'Estado', filtro: true, valor: v => estados[v.producto_id] ?? '', render: v => <StatusBadge estado={estados[v.producto_id]} variante={estados[v.producto_id] === 'pausado' ? 'n' : 'v'} /> },
    ...(puede ? [{ key: 'acc', label: '', sortable: false, exportar: false, render: v => <button className="btn o sm" onClick={e => { e.stopPropagation(); setVariante(v) }}>Editar</button> }] : []),
  ]
  return <DataTable columnas={cols} filas={g.variantes} exportarNombre={`variantes_${modelo.codigo}`} tamanoPagina={50} placeholderBusqueda="Buscar SKU, color o talla…"
    acciones={puede && <button className="btn" onClick={() => setAgregar(true)} data-testid="agregar-variantes"><Plus size={14} /> Agregar colores o tallas</button>}
    vacio={{ title: 'Sin variantes', description: 'Agrega colores o tallas para generar las variantes.' }} />
}

/** Alta de inventario por sucursal: una sucursal a la vez, una fila por variante. */
function InventarioSucursal({ modelo, g, estados, sedes, puede }) {
  const { correr, ocupado } = useAccion()
  const [sedeId, setSedeId] = useState(sedes[0]?.id ?? '')
  const [ed, setEd] = useState({})   // { producto_id: { existencia, minimo, maximo, ubicacion } } lo tocado
  const activas = g.variantes.filter(v => estados[v.producto_id] !== 'pausado')
  const set = (pid, k, val) => setEd(x => ({ ...x, [pid]: { ...x[pid], [k]: val } }))
  const valor = (v, k) => ed[v.producto_id]?.[k] ?? (k === 'existencia' ? '' : k === 'minimo' ? (sedeId in v.minimos ? String(v.minimos[sedeId]) : '') : k === 'maximo' ? (v.maximos[sedeId] == null ? '' : String(v.maximos[sedeId])) : (v.ubicaciones[sedeId] ?? ''))
  const tocadas = activas.filter(v => ed[v.producto_id] && Object.values(ed[v.producto_id]).some(x => x !== undefined))
  const invalida = tocadas.some(v => { const mi = valor(v, 'minimo'), ma = valor(v, 'maximo'); return (ma !== '' && num(ma) < num(mi)) || num(valor(v, 'existencia')) < 0 })

  const guardar = async () => {
    const lineas = tocadas.map(v => { const e = ed[v.producto_id]; const l = { producto_id: v.producto_id, sede_id: sedeId }
      if (e.existencia !== undefined && e.existencia !== '') l.existencia = num(e.existencia)
      if (e.minimo !== undefined && e.minimo !== '') l.minimo = num(e.minimo)
      if (e.maximo !== undefined) l.maximo = e.maximo === '' ? null : num(e.maximo)
      if (e.ubicacion !== undefined) l.ubicacion = e.ubicacion
      return l })
    const r = await correr(() => rpc('inventario_variantes_guardar', { p_modelo: modelo.id, p_lineas: lineas }), null)
    if (r) { toast.success(`${r.renglones} variante${r.renglones === 1 ? '' : 's'} guardada${r.renglones === 1 ? '' : 's'}${r.movimientos ? ` · ${r.movimientos} entrada${r.movimientos === 1 ? '' : 's'} al kardex` : ''}`); setEd({}) }
  }
  const aplicar = (k, val) => setEd(x => { const n = { ...x }; activas.forEach(v => { n[v.producto_id] = { ...n[v.producto_id], [k]: val } }); return n })

  return (
    <div className="card">
      <div className="toolbar" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <label style={{ fontSize: 13 }}>Sucursal<br /><select value={sedeId} onChange={e => { setSedeId(e.target.value); setEd({}) }} data-testid="inv-sede">{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
        {puede && <>
          <label style={{ fontSize: 13 }}>Mínimo a todas<br /><input type="number" min="0" style={{ width: 90 }} onChange={e => aplicar('minimo', e.target.value)} placeholder="—" /></label>
          <label style={{ fontSize: 13 }}>Máximo a todas<br /><input type="number" min="0" style={{ width: 90 }} onChange={e => aplicar('maximo', e.target.value)} placeholder="—" /></label>
        </>}
        <span style={{ color: 'var(--muted)', fontSize: 12, flex: 1 }}>La existencia que captures aquí es la inicial: entra al kardex como un ajuste de alta. Después la existencia solo cambia con compras, traspasos, ventas y conteos.</span>
      </div>
      <div className="tabla-wrap"><table data-testid="tabla-inventario-sede">
        <thead><tr><th>SKU</th>{modelo.eje_color && <th>Color</th>}{modelo.eje_talla && <th>Talla</th>}<th style={{ textAlign: 'right' }}>Existencia actual</th><th style={{ textAlign: 'right' }}>Existencia inicial a registrar</th><th style={{ textAlign: 'right' }}>Mínimo</th><th style={{ textAlign: 'right' }}>Máximo</th><th>Ubicación</th></tr></thead>
        <tbody>
          {activas.map(v => (
            <tr key={v.producto_id} style={{ background: ed[v.producto_id] ? 'color-mix(in srgb, var(--gold) 12%, transparent)' : undefined }}>
              <td>{v.sku}</td>{modelo.eje_color && <td>{v.color}</td>}{modelo.eje_talla && <td><b>{v.talla}</b></td>}
              <td style={{ textAlign: 'right' }}>{sedeId in v.porSede ? <b>{qty(v.porSede[sedeId])}</b> : <span style={{ color: 'var(--muted)' }}>no se maneja</span>}</td>
              {['existencia', 'minimo', 'maximo'].map(k => <td key={k} style={{ textAlign: 'right' }}><input type="number" min="0" disabled={!puede} style={{ width: 90, textAlign: 'right' }} value={valor(v, k)} onChange={e => set(v.producto_id, k, e.target.value)} aria-label={`${k} ${v.sku}`} /></td>)}
              <td><input disabled={!puede} style={{ width: 130 }} value={valor(v, 'ubicacion')} onChange={e => set(v.producto_id, 'ubicacion', e.target.value)} placeholder="Estante / bodega" aria-label={`ubicación ${v.sku}`} /></td>
            </tr>))}
          {!activas.length && <tr><td colSpan={8} style={{ color: 'var(--muted)' }}>El modelo no tiene variantes activas.</td></tr>}
        </tbody></table></div>
      {puede && <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
        <button className="btn" disabled={ocupado || !tocadas.length || invalida || !sedeId} onClick={guardar} data-testid="guardar-inventario"><Save size={14} /> {ocupado ? 'Guardando…' : `Guardar inventario de ${tocadas.length} variante${tocadas.length === 1 ? '' : 's'}`}</button>
        <button className="btn o" disabled={!tocadas.length} onClick={() => setEd({})}>Descartar</button>
        {invalida && <span style={{ color: 'var(--red)', fontSize: 12 }}>Revisa: el máximo no puede ser menor que el mínimo ni la existencia negativa.</span>}
      </div>}
    </div>
  )
}

export function MatrizExistencias({ g, estados = {} }) {
  const [sedeId, setSedeId] = useState('')
  const [color, setColor] = useState('')
  const [talla, setTalla] = useState('')
  const todas = g.variantes.filter(v => estados[v.producto_id] !== 'pausado')
  const colores = [...new Set(todas.map(v => v.color).filter(Boolean))], tallas = [...new Set(todas.map(v => v.talla).filter(Boolean))]
  const vars = filtrarVariantes(todas, { color, talla, sedeId })
  const mx = matrizColorTalla(vars, sedeId)
  const sedesVer = sedeId ? g.sedes.filter(s => s.id === sedeId) : g.sedes
  return (
    <div className="card">
      <div className="toolbar" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <label style={{ fontSize: 13 }}>Sucursal<br /><select value={sedeId} onChange={e => setSedeId(e.target.value)}><option value="">Todas</option>{g.sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
        <label style={{ fontSize: 13 }}>Color<br /><select value={color} onChange={e => setColor(e.target.value)}><option value="">Todos</option>{colores.map(c => <option key={c}>{c}</option>)}</select></label>
        <label style={{ fontSize: 13 }}>Talla<br /><select value={talla} onChange={e => setTalla(e.target.value)}><option value="">Todas</option>{tallas.map(c => <option key={c}>{c}</option>)}</select></label>
        <b style={{ marginLeft: 'auto' }}>Total: {qty(mx.total)} pzas</b>
      </div>
      <div className="tabla-wrap"><table>
        <thead><tr><th>Color \ Talla</th>{mx.tallas.map(t => <th key={t} style={{ textAlign: 'right' }}>{t || '—'}</th>)}<th style={{ textAlign: 'right' }}>Total</th></tr></thead>
        <tbody>
          {mx.colores.map(c => (
            <tr key={c}><td><b>{c || '—'}</b></td>
              {mx.tallas.map(t => { const v = mx.celda(c, t); const e = v ? totalVariante(v, sedeId) : null
                return <td key={t} style={{ textAlign: 'right', color: e == null ? 'var(--muted)' : e <= 0 ? 'var(--red)' : undefined }} title={v ? textoExistencia(v, sedesVer) : 'No existe esta variante'}>{e == null ? '·' : <b>{qty(e)}</b>}</td> })}
              <td style={{ textAlign: 'right' }}><b>{qty(mx.totalColor(c))}</b></td></tr>))}
          <tr className="tot"><td><b>Total</b></td>{mx.tallas.map(t => <td key={t} style={{ textAlign: 'right' }}><b>{qty(mx.totalTalla(t))}</b></td>)}<td style={{ textAlign: 'right' }}><b>{qty(mx.total)}</b></td></tr>
        </tbody></table></div>
      <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 6 }}>Pasa el cursor por una celda para ver el detalle por sucursal.</div>
    </div>
  )
}

function Movimientos({ g, verCostos }) {
  const ids = g.variantes.map(v => v.producto_id)
  const sku = Object.fromEntries(g.variantes.map(v => [v.producto_id, `${v.sku}${v.color || v.talla ? ` (${[v.color, v.talla].filter(Boolean).join(' ')})` : ''}`]))
  const k = useLectura('modelo-kardex', 'prp_kardex', { sedeId: null, sedeCol: false, filtros: { producto_id: ids }, orden: { columna: 'fecha', asc: false }, limite: 1000 }, ids.length > 0)
  const filas = k.filas.map(m => ({ ...m, variante: sku[m.producto_id], tipoTxt: TIPO_MOV[m.tipo] ?? m.tipo }))
  return <DataTable cargando={k.cargando} error={msgError(k.error)} filas={filas} exportarNombre="movimientos_modelo" tamanoPagina={30}
    columnas={columnasVisibles([
      { key: 'fecha', label: 'Fecha', render: m => fechaHora(m.fecha), valor: m => m.fecha }, { key: 'tipoTxt', label: 'Tipo', filtro: true }, { key: 'variante', label: 'Variante', filtro: true },
      { key: 'sede_nombre', label: 'Sede', filtro: true },
      { key: 'cantidad', label: 'Cant.', align: 'right', valor: m => num(m.cantidad), render: m => <b style={{ color: num(m.cantidad) < 0 ? 'var(--red)' : 'var(--green)' }}>{num(m.cantidad) > 0 ? '+' : ''}{qty(m.cantidad)}</b> },
      colCosto({ key: 'costo_unitario', label: 'Costo unit.', align: 'right', render: m => (m.costo_unitario == null ? '—' : moneda(m.costo_unitario)) }),
      { key: 'referencia_folio', label: 'Referencia', render: m => m.referencia_folio ?? m.referencia_tipo ?? '—' }, { key: 'nota', label: 'Nota' },
    ], verCostos)} vacio={{ title: 'Sin movimientos', description: 'Aún no hay entradas ni salidas de las variantes de este modelo.' }} />
}

function ModalModelo({ modelo, onClose }) {
  const { correr, ocupado } = useAccion()
  const [f, setF] = useState({ codigo: modelo.codigo, nombre: modelo.nombre, marca: modelo.marca ?? '', categoria: modelo.categoria, descripcion: modelo.descripcion ?? '', precio_base: modelo.precio_base ?? '', iva_tipo: modelo.iva_tipo, estado: modelo.estado, aplicar: false })
  const guardar = async () => {
    const ok = await correr(() => rpc('modelo_actualizar', { p_modelo: modelo.id, p_datos: { ...f, precio_base: f.precio_base === '' ? null : num(f.precio_base), aplicar_a_todas: f.aplicar } }), 'Modelo actualizado')
    if (ok) onClose()
  }
  const s = (k, v) => setF(x => ({ ...x, [k]: v }))
  return (
    <Modal open onClose={onClose} title={`Editar ${modelo.codigo}`} size="wide" footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn" disabled={ocupado} onClick={guardar}>Guardar</button></>}>
      <div className="grid2">
        <FormField label="ID del modelo" value={f.codigo} onChange={e => s('codigo', e.target.value)} />
        <FormField label="Nombre" value={f.nombre} onChange={e => s('nombre', e.target.value)} />
        <FormField label="Marca" value={f.marca} onChange={e => s('marca', e.target.value)} />
        <FormField label="Línea (categoría)" value={f.categoria} onChange={e => s('categoria', e.target.value)} />
        <FormField label="Precio base (IVA incluido)" type="number" min="0" value={f.precio_base} onChange={e => s('precio_base', e.target.value)} />
        <FormField label="Estado" as="select" value={f.estado} onChange={e => s('estado', e.target.value)} options={[{ value: 'activo', label: 'Activo' }, { value: 'pausado', label: 'Pausado (pausa todas sus variantes)' }]} />
      </div>
      <FormField label="Descripción" value={f.descripcion} onChange={e => s('descripcion', e.target.value)} />
      <label style={{ fontSize: 13, display: 'flex', gap: 6 }}><input type="checkbox" checked={f.aplicar} onChange={e => s('aplicar', e.target.checked)} /> Que TODAS las variantes hereden el precio base (quita los precios propios)</label>
      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Al cambiar el precio base se crea una versión nueva de precio en las variantes que lo heredan (el anterior queda en el histórico). Un producto que ya cambió de precio hoy no se puede cambiar otra vez el mismo día.</div>
    </Modal>
  )
}

function ModalAgregar({ modelo, onClose }) {
  const { correr, ocupado } = useAccion()
  const { colores: sc, tallas: st } = useValoresVariante()
  const [cols, setCols] = useState([]), [tals, setTals] = useState([])
  const guardar = async () => {
    const r = await correr(() => rpc('modelo_variantes_generar', { p_modelo: modelo.id, p_colores: cols, p_tallas: tals, p_barras: 'interno' }), null)
    if (r) { toast.success(`${r.creadas} variante${r.creadas === 1 ? '' : 's'} creada${r.creadas === 1 ? '' : 's'}${r.omitidas ? ` · ${r.omitidas} ya existían` : ''}`); onClose() }
  }
  return (
    <Modal open onClose={onClose} title={`Agregar variantes a ${modelo.codigo}`} size="wide" footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn" disabled={ocupado || (modelo.eje_color && !cols.length) || (modelo.eje_talla && !tals.length)} onClick={guardar} data-testid="generar-variantes">Generar las que faltan</button></>}>
      <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 8 }}>Se crean las combinaciones color × talla que aún no existen (cada una con su SKU y código de barras interno). Las que ya existen se omiten.</div>
      <div className="grid2">
        {modelo.eje_color && <ChipsValores etiqueta="Colores" valores={cols} onChange={setCols} sugerencias={sc} placeholder="Color y Enter" />}
        {modelo.eje_talla && <ChipsValores etiqueta="Tallas" valores={tals} onChange={setTals} sugerencias={st} placeholder="Talla y Enter" />}
      </div>
    </Modal>
  )
}

function ModalVariante({ v, modelo, onClose }) {
  const { correr, ocupado } = useAccion()
  const [f, setF] = useState({ sku: v.sku, codigo_barras: v.codigo_barras ?? '', precio: v.hereda ? '' : (v.precio ?? ''), color: v.color ?? '', talla: v.talla ?? '' })
  const s = (k, val) => setF(x => ({ ...x, [k]: val }))
  const guardar = async (extra = {}) => {
    const datos = { sku: f.sku, codigo_barras: f.codigo_barras || null, ...(modelo.eje_color ? { color: f.color } : {}), ...(modelo.eje_talla ? { talla: f.talla } : {}), ...extra }
    if (String(f.precio) !== String(v.hereda ? '' : (v.precio ?? ''))) datos.precio = f.precio === '' ? null : num(f.precio)
    const ok = await correr(() => rpc('variante_guardar', { p_producto: v.producto_id, p_datos: datos }), 'Variante guardada')
    if (ok) onClose()
  }
  return (
    <Modal open onClose={onClose} title={`Variante ${v.sku}`} size="wide" footer={<>
      <button className="btn o" onClick={onClose}>Cancelar</button>
      <button className="btn o" disabled={ocupado} onClick={() => guardar({ estado: 'pausado' })}>Pausar variante</button>
      <button className="btn" disabled={ocupado} onClick={() => guardar()}>Guardar</button></>}>
      <div className="grid2">
        <FormField label="SKU" value={f.sku} onChange={e => s('sku', e.target.value)} />
        <FormField label="Código de barras" value={f.codigo_barras} onChange={e => s('codigo_barras', e.target.value)} />
        {modelo.eje_color && <FormField label="Color" value={f.color} onChange={e => s('color', e.target.value)} />}
        {modelo.eje_talla && <FormField label="Talla" value={f.talla} onChange={e => s('talla', e.target.value)} />}
        <FormField label="Precio propio (vacío = hereda el del modelo)" type="number" min="0" value={f.precio} onChange={e => s('precio', e.target.value)} />
      </div>
    </Modal>
  )
}
