// Inventario inicial · CONSOLIDADO del grupo (Administración y supervisión): el 100 % de lo capturado por las sucursales, con piezas, precio y monto en pesos.
// «Aplicar» consolida: aprueba los precios propuestos (catálogo), cierra las zonas y mete la existencia a cada sucursal (inventario_sede). Una sucursal con
// productos provisionales sin completar no se aplica (se pide completarlos en «Productos provisionales»). Migración 365.
// VALIDAR (migración 423): clic en una fila abre «Validar captura» (ValidarCaptura.jsx): fotos, datos y precio de lo que capturó el operario;
// el administrador (o la supervisora en sus sucursales, sin cambiar precio) lo palomea y en ese momento entra al inventario de la sucursal.
// Un provisional se completa ahí mismo. «Más datos del producto» abre el editor completo del catálogo (EditorProducto).
// «Aplicar» por PRODUCTO (401): su precio propuesto pasa al catálogo y lo contado entra a la existencia de esa sucursal, sin esperar a la sucursal completa.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Search, CheckCircle2, AlertTriangle } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda, fechaHora } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import { useConfirmacion } from '../../../components/ui/ConfirmDialog'
import Modal from '../../../components/ui/Modal'
import { MOTIVOS } from './PorAclarar'
import { useLectura, msgError } from './comun'
import { EditorProducto } from '../../comercial/Catalogo'
import ValidarCaptura from './ValidarCaptura'
import { useApp } from '../../../context/AppContext'
import { cruceSucursales, pasaCruce } from '../../../lib/plataforma/coincidencias'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const sinAcentos = t => (t ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const num = v => Number(v ?? 0)
const CTL = { border: '1px solid #d1d5db', borderRadius: 8, padding: '8px 10px', background: '#fff' }
const ESTADO = { borrador: 'Por aplicar', capturado: 'Por aplicar', autorizado: 'Aplicado' }
const aplicadoTxt = f => (f.conteo_estado === 'autorizado' || f.aplicado ? 'Aplicado' : f.producto_estado === 'provisional' ? 'Por completar' : 'Por validar')
const COLS_SEDE = [
  columna('nombre', 'Sucursal', s => s.nombre), columna('estado', 'Estado', s => ESTADO[s.estado] ?? s.estado),
  columna('productos', 'Productos', s => s.productos, { align: 'right' }), columna('piezas', 'Piezas', s => s.piezas, { align: 'right' }),
  columna('importe', 'Valor venta', s => s.importe, { align: 'right' }), columna('costo', 'Valor costo', s => s.costo, { align: 'right' }),
  columna('provisionales', 'Provisionales', s => s.provisionales, { align: 'right' }),
]
const COLS_DETALLE = [
  columna('sede', 'Sucursal', f => f.sede_nombre), columna('capturo', 'Capturó', f => f.capturado_por),
  columna('fecha', 'Fecha y hora de captura', f => f.capturado_en, { texto: v => fechaHora(v) }),
  columna('producto', 'Producto', f => f.nombre), columna('tipo', 'Estado del producto', f => (f.producto_estado === 'provisional' ? 'Provisional' : 'Activo')),
  columna('piezas', 'Piezas', f => num(f.piezas), { align: 'right' }), columna('precio', 'Precio', f => (f.precio_aplicar != null ? num(f.precio_aplicar) : null), { align: 'right' }),
  columna('importe', 'Importe', f => num(f.importe), { align: 'right' }), columna('existencia', 'Existencia hoy', f => num(f.existencia_sistema), { align: 'right' }),
  columna('aplicado', 'Validación', aplicadoTxt, { align: 'center' }),
]

export default function InventarioInicial() {
  const esAdmin = usePermiso('inventario.autorizar')
  const { confirmar, dialogo } = useConfirmacion()
  const q = useLectura('inventario-inicial', 'prp_inventario_inicial', { sedeId: null, sedeCol: false, orden: [{ columna: 'sede_nombre' }, { columna: 'nombre' }], limite: 20000 })
  const aclarar = useLectura('inv-por-aclarar', 'prp_inv_por_aclarar', { sedeId: null, sedeCol: false, limite: 5000 })   // 501: productos marcados «por aclarar»
  const marcados = useMemo(() => new Set(aclarar.filas.filter(a => a.estado === 'pendiente').map(a => `${a.conteo_id}:${a.producto_id}`)), [aclarar.filas])
  const nAclarar = marcados.size
  const [marcar, setMarcar] = useState(null)       // { f, motivo, nota }: marcar un renglón «por aclarar»
  const [sede, setSede] = useState('')
  const [texto, setTexto] = useState('')
  const [vista, setVista] = useState('sucursal')   // sucursal | producto
  const [ocupado, setOcupado] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [soloPendientes, setSoloPendientes] = useState(false)
  const [editar, setEditar] = useState(null)     // producto_id abierto en el editor completo del producto
  const [validar, setValidar] = useState(null)   // renglón (sucursal × producto) abierto en «Validar captura»
  const { rol } = useApp()
  const puedeValidar = rol === 'administrador' || rol === 'supervisor'
  const esAdministrador = rol === 'administrador'

  const sedes = useMemo(() => {
    const m = new Map()
    for (const f of q.filas) {
      const s = m.get(f.sede_id) ?? { id: f.sede_id, nombre: f.sede_nombre, productos: 0, piezas: 0, importe: 0, costo: 0, provisionales: 0, aclarar: 0, aplicados: 0, estado: f.conteo_estado }
      s.productos++; if (f.aplicado) s.aplicados++; s.piezas += num(f.piezas); s.importe += num(f.importe); s.costo += num(f.importe_costo)
      if (f.producto_estado === 'provisional' && !marcados.has(`${f.conteo_id}:${f.producto_id}`)) s.provisionales++
      if (marcados.has(`${f.conteo_id}:${f.producto_id}`)) s.aclarar++
      m.set(f.sede_id, s)
    }
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [q.filas, marcados])

  const [cruce, setCruce] = useState(null)       // botones de selección: { tipo: 'capturo'|'solo'|'coinciden', a, b? }
  const base = useMemo(() => {
    const t = sinAcentos(texto.trim())
    return q.filas.filter(f => (!soloPendientes || (f.conteo_estado !== 'autorizado' && !f.aplicado)) && (!t || sinAcentos(`${f.nombre} ${f.sku} ${f.codigo_barras} ${f.categoria} ${f.marca} ${f.capturado_por ?? ''}`).includes(t)))
  }, [q.filas, texto, soloPendientes])
  const cruzado = useMemo(() => cruceSucursales(base), [base])
  const filas = useMemo(() => base.filter(f => (!sede || f.sede_id === sede) && pasaCruce(f, cruce, cruzado.porProducto)), [base, sede, cruce, cruzado])
  const elegir = sel => { setSede(''); setCruce(c => (c && sel && c.tipo === sel.tipo && c.a === sel.a && c.b === sel.b ? null : sel)) }
  const esSel = sel => !!cruce && cruce.tipo === sel.tipo && cruce.a === sel.a && cruce.b === sel.b

  const tot = useMemo(() => ({
    productos: new Set(filas.map(f => f.producto_id)).size, piezas: filas.reduce((s, f) => s + num(f.piezas), 0),
    importe: filas.reduce((s, f) => s + num(f.importe), 0), costo: filas.reduce((s, f) => s + num(f.importe_costo), 0),
  }), [filas])

  // Consolidado por producto: una fila por producto con las piezas de cada sucursal.
  const porProducto = useMemo(() => {
    const m = new Map()
    for (const f of filas) {
      const p = m.get(f.producto_id) ?? { id: f.producto_id, nombre: f.nombre, sku: f.sku, categoria: f.categoria, estado: f.producto_estado, precio: f.precio_aplicar, piezas: 0, importe: 0, porSede: {} }
      p.piezas += num(f.piezas); p.importe += num(f.importe); p.porSede[f.sede_id] = (p.porSede[f.sede_id] ?? 0) + num(f.piezas)
      m.set(f.producto_id, p)
    }
    return [...m.values()].sort((a, b) => b.importe - a.importe)
  }, [filas])

  const sedesVis = useMemo(() => sedes.filter(s => !sede || s.id === sede), [sedes, sede])
  const colsProducto = useMemo(() => [
    columna('producto', 'Producto', p => p.nombre), columna('tipo', 'Estado del producto', p => (p.estado === 'provisional' ? 'Provisional' : 'Activo')),
    ...sedesVis.map(x => columna(`s_${x.id}`, x.nombre, p => p.porSede[x.id] ?? null, { align: 'right' })),
    columna('piezas', 'Total pzas', p => p.piezas, { align: 'right' }), columna('precio', 'Precio', p => (p.precio != null ? num(p.precio) : null), { align: 'right' }),
    columna('importe', 'Importe', p => p.importe, { align: 'right' }),
  ], [sedesVis])
  const tSede = useTablaOrdenable(sedes, COLS_SEDE)
  const tDet = useTablaOrdenable(filas, COLS_DETALLE)
  const tProd = useTablaOrdenable(porProducto, colsProducto)
  const visDet = tDet.visibles, visProd = tProd.visibles

  const pendientes = sedes.filter(s => s.estado !== 'autorizado')
  const bloqueadas = pendientes.filter(s => s.provisionales > 0)
  const aplicar = async (sedeId = null) => {
    const destino = sedeId ? sedes.find(s => s.id === sedeId) : null
    const lista = destino ? [destino] : pendientes
    const ok = await confirmar({
      titulo: destino ? `Aplicar el inventario de ${destino.nombre}` : 'Aplicar el inventario inicial de todas las sucursales',
      mensaje: `Se aplicarán ${lista.length} sucursal(es) por ${moneda(lista.reduce((s, x) => s + x.importe, 0))}: se actualizan los precios del catálogo con los propuestos, se cierran las zonas y la existencia entra al inventario de cada sucursal. Lo que no se contó y tenga existencia queda en cero. Esto no se puede deshacer (los ajustes quedan en movimientos).`,
      textoConfirmar: 'Aplicar',
    })
    if (!ok) return
    setOcupado(true)
    try {
      const { data, error } = await rpc('inventario_inicial_aplicar', { p_sede: sedeId })
      if (error) throw new Error(msgError(error))
      setResultado(data?.sedes ?? [])
      const buenas = (data?.sedes ?? []).filter(x => x.estado === 'aplicada').length
      toast.success(`Sucursales aplicadas: ${buenas}`)
      await q.refrescar()
    } catch (e) { toast.error(e.message) } finally { setOcupado(false) }
  }

  const celdaAplicar = f => {
    if (marcados.has(`${f.conteo_id}:${f.producto_id}`)) return <Link to="/inventario/por-aclarar" style={{ fontSize: 12, color: '#b45309', fontWeight: 600 }}>Por aclarar</Link>
    if (f.conteo_estado === 'autorizado') return <span style={{ fontSize: 12, color: '#15803d' }}>Aplicado</span>
    if (f.aplicado) return <span style={{ fontSize: 12, color: '#15803d' }} title={f.aplicado_en ? new Date(f.aplicado_en).toLocaleString('es-MX') : ''}><CheckCircle2 size={13} style={{ verticalAlign: -2 }} /> Aplicado</span>
    if (!puedeValidar) return null
    return <>
      {esAdministrador && <button className="btn sm o" disabled={ocupado} style={{ marginRight: 4 }} onClick={() => setMarcar({ f, motivo: f.producto_estado === 'provisional' ? 'producto_nuevo' : 'sin_precio', nota: '' })} title="No se puede resolver ahora: déjalo pendiente sin bloquear a la sucursal">Por aclarar</button>}
      <button className="btn sm" disabled={ocupado} onClick={() => setValidar(f)} title="Ver fotos, datos y precio; si está bien, validarlo"><CheckCircle2 size={13} style={{ verticalAlign: -2 }} /> {f.producto_estado === 'provisional' ? 'Completar y validar' : 'Validar'}</button>
      {f.aplicado_en && <div style={{ fontSize: 11, color: '#b45309' }}>se aplicó con {num(f.aplicado_cantidad)}; cambió</div>}
    </>
  }

  const guardarMarca = async () => {
    setOcupado(true)
    const { error } = await rpc('invm_por_aclarar_marcar', { p_conteo: marcar.f.conteo_id, p_producto: marcar.f.producto_id, p_motivo: marcar.motivo, p_nota: marcar.nota || null })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success('Marcado por aclarar: ya no bloquea a su sucursal')
    setMarcar(null); aclarar.refrescar()
  }

  if (q.error) return <div className="card" style={{ color: 'var(--red)' }}>{msgError(q.error)}</div>
  return (
    <div className="pagina">
      <PageHeader titulo="Inventario inicial" subtitulo="Lo capturado por todas las sucursales, con piezas y monto en pesos. Clic en un producto para ver sus fotos, ajustar precio y datos y validarlo: al validarlo entra al inventario de su sucursal y ya se puede cobrar. «Aplicar» lo consolida en el catálogo y en el inventario de cada sucursal; ya aplicado, se puede cobrar."
        acciones={esAdmin ? <button className="btn" disabled={ocupado || !pendientes.length} onClick={() => aplicar(null)}>Aplicar todas las sucursales</button> : null} />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
        <KPICard title="Sucursales con captura" value={sedes.length} subtitle={`${pendientes.length} por aplicar`} />
        <KPICard title="Productos distintos" value={tot.productos} />
        <KPICard title="Piezas" value={tot.piezas.toLocaleString('es-MX')} />
        <KPICard title="Valor a precio de venta" value={moneda(tot.importe)} />
        <KPICard title="Valor a costo" value={moneda(tot.costo)} />
        <KPICard title="Por aclarar" value={nAclarar} subtitle={nAclarar ? 'contados pero fuera del inventario' : 'nada pendiente'} />
      </div>

      {nAclarar > 0 && (
        <div className="card" style={{ color: '#b45309', marginBottom: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
          <AlertTriangle size={16} /> {nAclarar} producto(s) marcados «por aclarar»: no bloquean su sucursal y no entran al inventario hasta resolverse. <Link to="/inventario/por-aclarar">Ver Por aclarar</Link>
        </div>
      )}
      {bloqueadas.length > 0 && (
        <div className="card" style={{ color: '#b45309', marginBottom: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
          <AlertTriangle size={16} /> {bloqueadas.map(s => `${s.nombre} (${s.provisionales})`).join(', ')}: tienen productos provisionales por completar y no se pueden aplicar todavía. Complétalos con «Completar y validar» en la lista de abajo, o en
          <Link to="/productos-provisionales">Productos provisionales</Link> · <Link to="/inventario/diferencias-precios">Diferencias de precios</Link>
        </div>
      )}
      {resultado && (
        <div className="card" style={{ marginBottom: 10 }}>
          <h3 style={{ marginTop: 0 }}>Resultado de aplicar</h3>
          <table className="tabla" style={{ width: '100%' }}>
            <thead><tr><th>Sucursal</th><th>Resultado</th><th style={{ textAlign: 'right' }}>Valor</th><th>Detalle</th></tr></thead>
            <tbody>{resultado.map(r => (
              <tr key={r.sede_id}><td>{r.sede}</td>
                <td>{r.estado === 'aplicada' ? <span style={{ color: '#15803d' }}><CheckCircle2 size={13} /> Aplicada</span> : r.estado === 'bloqueada' ? <span style={{ color: '#b45309' }}>Bloqueada</span> : <span style={{ color: '#b91c1c' }}>Error</span>}</td>
                <td style={{ textAlign: 'right' }}>{r.valor != null ? moneda(r.valor) : '—'}</td>
                <td style={{ fontSize: 12.5 }}>{r.estado === 'aplicada' ? `${r.movimientos} movimientos · ${r.puestos_en_cero} puestos en cero · precios aplicados ${r.precios_aplicados}${r.por_aclarar ? ` · ${r.por_aclarar} por aclarar (fuera del inventario)` : ''}${r.precios_pendientes ? ` (${r.precios_pendientes} pendientes: otra sucursal ya fijó ese precio hoy)` : ''}`
                  : r.estado === 'bloqueada' ? [r.provisionales > 0 && `${r.provisionales} producto(s) provisional(es) sin completar`, r.conflictos > 0 && `${r.conflictos} producto(s) con precios distintos entre sucursales (decídalos en Diferencias de precios)`].filter(Boolean).join(' · ') : r.mensaje}</td></tr>))}</tbody>
          </table>
        </div>
      )}

      <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
          <input aria-label="Buscar producto" placeholder="Buscar producto, SKU, código o línea…" value={texto} onChange={e => setTexto(e.target.value)} style={{ ...CTL, padding: '8px 10px 8px 32px', width: '100%' }} />
        </div>
        <select style={CTL} value={sede} onChange={e => { setSede(e.target.value); setCruce(null) }} aria-label="Sucursal"><option value="">Todas las sucursales</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
        <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={soloPendientes} onChange={e => setSoloPendientes(e.target.checked)} /> Solo por aplicar</label>
        <select style={CTL} value={vista} onChange={e => setVista(e.target.value)} aria-label="Vista"><option value="sucursal">Detalle por sucursal</option><option value="producto">Consolidado por producto</option></select>
      </div>

      {cruzado.sedes.length > 0 && (() => {
        const nom = id => sedes.find(x => x.id === id)?.nombre ?? 'Sucursal'
        const Btn = ({ sel, n, texto, sub, title }) => (
          <button type="button" className="btn o" title={title} onClick={() => elegir(sel)} aria-pressed={esSel(sel)}
            style={{ display: 'block', textAlign: 'left', fontWeight: 400, padding: '7px 12px', ...(esSel(sel) ? { background: 'var(--primary, #6d28d9)', color: '#fff', borderColor: 'var(--primary, #6d28d9)' } : {}) }}>
            <div style={{ fontSize: 12 }}>{texto}</div><div style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.2 }}>{n.toLocaleString('es-MX')}</div>
            {sub && <div style={{ fontSize: 11.5, opacity: 0.8 }}>{sub}</div>}
          </button>)
        return (
          <div className="card" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0 }}>Cruce entre sucursales</h3>
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>productos distintos (mismo ID del catálogo) · elige un botón para ver solo esos renglones abajo</span>
              {cruce && <button type="button" className="btn sm ghost" onClick={() => setCruce(null)}>Ver todo</button>}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {cruzado.sedes.map(x => <Btn key={`c-${x.sede_id}`} sel={{ tipo: 'capturo', a: x.sede_id }} n={x.capturo} texto={`${nom(x.sede_id)} capturó`} title="Productos distintos que capturó esta sucursal" />)}
              {cruzado.parejas.map(x => <Btn key={`p-${x.a}-${x.b}`} sel={{ tipo: 'coinciden', a: x.a, b: x.b }} n={x.productos} texto={`Coinciden ${nom(x.a)} y ${nom(x.b)}`} sub="están en las dos" title="Mismo producto capturado en las dos sucursales" />)}
              {cruzado.sedes.map(x => <Btn key={`s-${x.sede_id}`} sel={{ tipo: 'solo', a: x.sede_id }} n={x.solo} texto={`Solo ${nom(x.sede_id)}`} sub={`${x.soloNuevos} son productos nuevos que creó la captura`} title="Productos que solo capturó esta sucursal" />)}
            </div>
          </div>)
      })()}

      <div className="card" style={{ overflowX: 'auto', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><h3 style={{ margin: 0 }}>Por sucursal</h3><LimpiarTabla tabla={tSede.tabla} /></div>
        <table className="tabla" style={{ width: '100%', minWidth: 720 }}>
          <thead><tr>{COLS_SEDE.map(c => <ThCol key={c.key} t={tSede} k={c.key} />)}<th /></tr></thead>
          <tbody>
            {tSede.visibles.map(s => (
              <tr key={s.id} style={sede === s.id ? { background: 'var(--accent-light)' } : undefined}>
                <td><button type="button" className="btn o sm" onClick={() => setSede(sede === s.id ? '' : s.id)}>{s.nombre}</button></td>
                <td>{ESTADO[s.estado] ?? s.estado}</td>
                <td style={{ textAlign: 'right' }}>{s.productos}</td><td style={{ textAlign: 'right' }}>{s.piezas.toLocaleString('es-MX')}</td>
                <td style={{ textAlign: 'right' }}>{moneda(s.importe)}</td><td style={{ textAlign: 'right' }}>{moneda(s.costo)}</td>
                <td style={{ textAlign: 'right' }}>{s.provisionales || '—'}{s.aplicados > 0 && s.estado !== 'autorizado' ? <div style={{ fontSize: 11.5, color: '#15803d' }}>{s.aplicados} de {s.productos} ya aplicados</div> : null}</td>
                <td>{esAdmin && s.estado !== 'autorizado' && <button className="btn sm" disabled={ocupado || s.provisionales > 0} onClick={() => aplicar(s.id)}>Aplicar</button>}</td>
              </tr>))}
            {!sedes.length && <tr><td colSpan={8}>Aún no hay capturas del inventario inicial.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ overflowX: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, fontSize: 12.5, color: 'var(--muted)' }}>
          <span>{(vista === 'sucursal' ? visDet.length : visProd.length).toLocaleString('es-MX')} renglones · flechas para ordenar, embudo para filtrar (montos y piezas por rango)</span>
          <LimpiarTabla tabla={vista === 'sucursal' ? tDet.tabla : tProd.tabla} />
        </div>
        {q.cargando ? 'Cargando…' : vista === 'sucursal' ? (
          <table className="tabla" style={{ width: '100%', minWidth: 1100 }}>
            <thead><tr>{['sede', 'capturo', 'fecha', 'producto'].map(k => <ThCol key={k} t={tDet} k={k} />)}{['piezas', 'precio', 'importe', 'existencia', 'aplicado'].map(k => <ThCol key={k} t={tDet} k={k} />)}</tr></thead>
            <tbody>
              {visDet.slice(0, 500).map(f => (
                <tr key={`${f.conteo_id}-${f.producto_id}`} onClick={puedeValidar ? () => setValidar(f) : undefined} style={puedeValidar ? { cursor: 'pointer' } : undefined} title={puedeValidar ? 'Clic para ver fotos, datos y precio y validarlo' : undefined}>
                  <td>{f.sede_nombre}</td>
                  <td>{f.capturado_por ?? '—'}{num(f.capturas) > 1 ? <div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.capturas} capturas</div> : null}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fechaHora(f.capturado_en)}{f.ultima_captura && f.capturado_en && String(f.ultima_captura).slice(0, 16) !== String(f.capturado_en).slice(0, 16) ? <div style={{ fontSize: 11, color: 'var(--muted)' }}>modif. {fechaHora(f.ultima_captura)}</div> : null}</td>
                  <td><div style={{ fontWeight: 600 }}>{f.nombre}{f.producto_estado === 'provisional' ? ' · PROVISIONAL' : ''}</div><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{[f.sku, f.categoria].filter(Boolean).join(' · ')}</div></td>
                  <td style={{ textAlign: 'right' }}>{num(f.piezas)}</td>
                  <td style={{ textAlign: 'right' }}>{f.precio_aplicar != null ? moneda(f.precio_aplicar) : '—'}{f.precio_propuesto != null && num(f.precio_propuesto) !== num(f.precio_vigente) ? <div style={{ fontSize: 11, color: '#b45309' }}>propuesto{f.precio_vigente != null ? ` (hoy ${moneda(f.precio_vigente)})` : ''}</div> : null}</td>
                  <td style={{ textAlign: 'right' }}>{moneda(f.importe)}</td>
                  <td style={{ textAlign: 'right' }}>{num(f.existencia_sistema)}</td>
                  <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>{celdaAplicar(f)}</td>
                </tr>))}
              {!visDet.length && <tr><td colSpan={9}>Sin resultados.</td></tr>}
            </tbody>
          </table>
        ) : (
          <table className="tabla" style={{ width: '100%', minWidth: 820 }}>
            <thead><tr>{colsProducto.filter(c => c.key !== 'tipo').map(c => <ThCol key={c.key} t={tProd} k={c.key} />)}</tr></thead>
            <tbody>
              {visProd.slice(0, 500).map(p => (
                <tr key={p.id} onClick={esAdministrador ? () => setEditar(p.id) : undefined} style={esAdministrador ? { cursor: 'pointer' } : undefined} title={esAdministrador ? 'Clic para abrir el producto' : undefined}>
                  <td><div style={{ fontWeight: 600 }}>{p.nombre}{p.estado === 'provisional' ? ' · PROVISIONAL' : ''}</div><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{[p.sku, p.categoria].filter(Boolean).join(' · ')}</div></td>
                  {sedes.filter(s => !sede || s.id === sede).map(s => <td key={s.id} style={{ textAlign: 'right' }}>{p.porSede[s.id] ?? '—'}</td>)}
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{p.piezas}</td>
                  <td style={{ textAlign: 'right' }}>{p.precio != null ? moneda(p.precio) : '—'}</td>
                  <td style={{ textAlign: 'right' }}>{moneda(p.importe)}</td>
                </tr>))}
              {!visProd.length && <tr><td colSpan={5}>Sin resultados.</td></tr>}
            </tbody>
          </table>
        )}
        {(vista === 'sucursal' ? visDet.length : visProd.length) > 500 && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Se muestran las primeras 500 filas; usa el buscador o el filtro de sucursal para acotar. Los totales de arriba consideran todo.</div>}
      </div>
      {dialogo}
      <Modal open={!!marcar} onClose={() => setMarcar(null)} title="Marcar por aclarar" size="sm"
        footer={<><button className="btn o" onClick={() => setMarcar(null)}>Cancelar</button><button className="btn" disabled={ocupado} onClick={guardarMarca}>Marcar por aclarar</button></>}>
        {marcar && <div style={{ display: 'grid', gap: 10 }}>
          <div><b>{marcar.f.nombre}</b><div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{marcar.f.sede_nombre} · {num(marcar.f.piezas)} pieza(s)</div></div>
          <div style={{ fontSize: 13 }}>Su sucursal podrá aplicarse sin este producto. Lo contado queda guardado en <b>Por aclarar</b> y no entra al inventario hasta que se resuelva.</div>
          <label style={{ fontSize: 13 }}>Motivo<select style={{ ...CTL, width: '100%', marginTop: 4 }} value={marcar.motivo} onChange={e => setMarcar(m => ({ ...m, motivo: e.target.value }))}>
            {Object.entries(MOTIVOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label style={{ fontSize: 13 }}>Nota (opcional)<textarea style={{ ...CTL, width: '100%', marginTop: 4 }} rows={3} value={marcar.nota} onChange={e => setMarcar(m => ({ ...m, nota: e.target.value }))} placeholder="Qué falta aclarar" /></label>
        </div>}
      </Modal>
      {validar && <ValidarCaptura key={`${validar.conteo_id}-${validar.producto_id}`} fila={validar} esAdmin={esAdministrador} onClose={() => setValidar(null)}
        onValidado={() => { setValidar(null); q.refrescar() }} onCorregido={() => q.refrescar()} onMasDatos={esAdministrador ? () => { const id = validar.producto_id; setValidar(null); setEditar(id) } : undefined} />}
      {editar && <EditorProducto productoId={editar} onClose={() => { setEditar(null); q.refrescar() }} onListo={() => q.refrescar()} />}
    </div>
  )
}
