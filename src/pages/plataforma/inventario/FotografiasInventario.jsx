// Vista de fotografías de lo capturado (Inventario inicial) · migración 370.
// Tres vistas del mismo levantamiento: Mosaico (tarjetas con las dos fotos), Grid (tabla con las dos fotos como columnas) y Por código (un registro a la vez).
// Al hacer clic en un registro se abre el formulario de consulta (talla y color con combo del catálogo, migración 422;
// Administración puede «Eliminar producto», migración 421, con aviso si tiene inventario); ahí se corrige:
//   · antes de autorizar el conteo, quien capturó (en el celular) o Administración / supervisión;
//   · ya autorizado, solo Administración o supervisión, y solo datos descriptivos (la cantidad y el precio se ajustan con el flujo de ajustes).
import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Image as ImagenIcono, LayoutGrid, Table2, ScanBarcode, Lock, Trash2, AlertTriangle } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { CAT_TALLA, CAT_COLOR } from '../../../lib/catalogosClinica'
import ComboCatalogo from '../../../components/ui/ComboCatalogo'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import PageHeader from '../../../components/ui/PageHeader'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import { msgError } from './comun'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const num = v => Number(v ?? 0)
const medida = r => (r.medida_ancho || r.medida_alto) ? `${r.medida_ancho ?? '?'} × ${r.medida_alto ?? '?'}` : '—'
const COLS_GRID = [
  columna('talla', 'Talla', r => r.talla), columna('color', 'Color', r => r.color), columna('modelo', 'Modelo', r => r.modelo),
  columna('codigo', 'ID / código de barras', r => r.codigo || r.sku), columna('producto', 'Nombre', r => r.producto),
  columna('proveedor', 'Proveedor', r => r.proveedor), columna('cantidad', 'Cantidad', r => num(r.cantidad), { align: 'right' }),
  columna('precio', 'Precio', r => (r.precio_observado != null ? num(r.precio_observado) : null), { align: 'right', texto: v => moneda(v) }),
  columna('medida', 'Medida (ancho × alto)', r => (medida(r) === '—' ? null : medida(r))), columna('sede', 'Sucursal', r => r.sede),
]

function Foto({ path, size = 72, grande = false }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let vivo = true; setUrl(null); if (path) urlFirmada(BUCKETS.invMovil, path, 600).then(u => vivo && setUrl(u)); return () => { vivo = false } }, [path])
  const caja = { width: size, height: size, borderRadius: 8, background: 'var(--bg-soft, #f3f4f6)', display: 'grid', placeItems: 'center', color: 'var(--muted)', objectFit: grande ? 'contain' : 'cover' }
  if (!path) return <div style={caja}><ImagenIcono size={20} /></div>
  return url ? <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="Fotografía capturada" style={caja} /></a> : <div style={caja} />
}

/** Eliminar el producto (solo Administración): primero se revisa qué tiene asociado y se avisa; luego se confirma con motivo. */
function Eliminar({ r, onClose, onEliminado }) {
  const [rev, setRev] = useState(null)
  const [error, setError] = useState(null)
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => { rpc('producto_eliminar_revisar', { p_producto: r.producto_id }).then(x => x.error ? setError(msgError(x.error)) : setRev(x.data)) }, [r.producto_id])
  const conInventario = rev && (Number(rev.piezas) !== 0 || rev.existencias?.length > 0)
  const conHistoria = rev && (Number(rev.ventas) > 0 || Number(rev.movimientos) > 0)
  const eliminar = async () => {
    setOcupado(true)
    const { data, error: e } = await rpc('producto_eliminar', { p_producto: r.producto_id, p_motivo: motivo.trim() || null })
    setOcupado(false)
    if (e) return toast.error(msgError(e))
    toast.success(data?.resultado === 'eliminado' ? 'Producto eliminado con sus capturas y comentarios' : 'El producto tiene historia (ventas o movimientos): se dio de baja (pausado) y se quitaron sus capturas')
    onEliminado()
  }
  return (
    <Modal open onClose={onClose} title={`Eliminar producto · ${r.producto}`} size="sm" cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn red" disabled={!rev || ocupado} onClick={eliminar}><Trash2 size={14} style={{ verticalAlign: -2 }} /> {ocupado ? 'Eliminando…' : 'Sí, eliminar'}</button></>}>
      {error ? <div className="hint">{error}</div> : !rev ? <div className="hint">Revisando qué tiene asociado…</div> : (
        <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>
          <div style={{ marginBottom: 8 }}><b>{rev.nombre}</b>{rev.sku ? ` · ${rev.sku}` : ''}{rev.codigo ? ` · código ${rev.codigo}` : ''}</div>
          {conInventario && (
            <div style={{ display: 'flex', gap: 8, padding: 8, borderRadius: 8, background: '#fee2e2', color: '#991b1b', marginBottom: 8 }}>
              <AlertTriangle size={18} style={{ flex: 'none' }} />
              <div><b>Tiene inventario asociado: {Number(rev.piezas)} piezas.</b>
                {rev.existencias.map(x => <div key={x.sede}>{x.sede}: {Number(x.existencia)} pzas</div>)}</div>
            </div>)}
          {rev.capturas?.length > 0 && <div style={{ marginBottom: 6 }}>Capturas del conteo que se borrarán: {rev.capturas.map(x => `${x.sede} (${x.capturas} · ${Number(x.piezas)} pzas)`).join(', ')}</div>}
          {Number(rev.precios_propuestos) > 0 && <div style={{ marginBottom: 6 }}>Precios propuestos (comentarios del levantamiento) que se borrarán: {rev.precios_propuestos}</div>}
          {conHistoria
            ? <div style={{ padding: 8, borderRadius: 8, background: 'var(--bd-a-bg, #fef3c7)', marginBottom: 6 }}>Tiene {rev.ventas} venta(s) y {rev.movimientos} movimiento(s) de inventario: esa historia no se borra, así que el producto se <b>dará de baja (pausado)</b> y saldrá del catálogo y de la captura.</div>
            : <div style={{ marginBottom: 6 }}>Se borrará el producto con todo lo asociado: capturas, fotos, precios, existencias y comentarios. <b>No se puede deshacer.</b></div>}
          <FormField label="Motivo (opcional, queda en la bitácora)" value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej. duplicado, se capturó por error" />
        </div>)}
    </Modal>
  )
}

function Corregir({ r, onClose, onGuardado, puedeEliminar }) {
  const [borrar, setBorrar] = useState(false)
  const bloqueadoValores = r.autorizado
  const [f, setF] = useState({ nombre: r.producto ?? '', modelo: r.modelo ?? '', talla: r.talla ?? '', color: r.color ?? '', ancho: r.medida_ancho ?? '', alto: r.medida_alto ?? '', cantidad: String(r.cantidad ?? ''), precio: r.precio_observado ?? '' })
  const [ocupado, setOcupado] = useState(false)
  const cam = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const guardar = async () => {
    const cambios = { nombre: f.nombre, modelo: f.modelo, talla: f.talla, color: f.color, ancho: f.ancho === '' ? null : Number(f.ancho), alto: f.alto === '' ? null : Number(f.alto) }
    if (!bloqueadoValores) { cambios.cantidad = Number(f.cantidad); cambios.precio = f.precio === '' ? null : Number(f.precio) }
    setOcupado(true)
    const { error } = await rpc('invm_captura_corregir', { p_captura: r.id, p_cambios: cambios })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(r.autorizado ? 'Corregido (caso excepcional, queda en bitácora)' : 'Corregido')
    onGuardado()
  }
  return (
    <Modal open onClose={onClose} title={`Captura · ${r.sku || r.codigo || ''}`} cerrarAlClicFuera={false}
      footer={<>{puedeEliminar && <button className="btn red o" style={{ marginRight: 'auto' }} onClick={() => setBorrar(true)}><Trash2 size={14} style={{ verticalAlign: -2 }} /> Eliminar producto</button>}<button className="btn o" onClick={onClose}>Cerrar</button><button className="btn" disabled={ocupado || !f.nombre.trim()} onClick={guardar}>Guardar corrección</button></>}>
      {borrar && <Eliminar r={r} onClose={() => setBorrar(false)} onEliminado={() => { setBorrar(false); onGuardado() }} />}
      <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
        <div><div className="hint">Frente</div><Foto path={r.foto_path} size={150} grande /></div>
        <div><div className="hint">Atrás</div><Foto path={r.foto_atras_path} size={150} grande /></div>
      </div>
      <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 8 }}>
        {r.sede} · capturó {r.persona} · {new Date(r.hora).toLocaleString('es-MX')} · código {r.codigo || '—'} · proveedor {r.proveedor || '—'}
        {r.nuevo && <b style={{ color: 'var(--bd-a-fg, #b45309)', marginLeft: 6 }}>PRODUCTO NUEVO</b>}
      </div>
      {r.autorizado && <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, padding: 8, borderRadius: 8, background: 'var(--bd-a-bg, #fef3c7)', marginBottom: 8 }}>
        <Lock size={14} />Ya autorizada: forma parte del inventario. Solo se pueden corregir los datos del producto, como caso excepcional.
      </div>}
      <FormField label="Nombre" required value={f.nombre} onChange={cam('nombre')} />
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1 }}><FormField label="Modelo" value={f.modelo} onChange={cam('modelo')} /></div>
        <div style={{ flex: 1 }}><ComboCatalogo catalogo={CAT_TALLA} label="Talla" value={f.talla} onChange={cam('talla')} /></div>
        <div style={{ flex: 1 }}><ComboCatalogo catalogo={CAT_COLOR} label="Color" value={f.color} onChange={cam('color')} /></div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1 }}><FormField label="Medida · ancho (cm)" type="number" min="0" step="any" value={f.ancho} onChange={cam('ancho')} /></div>
        <div style={{ flex: 1 }}><FormField label="Medida · alto (cm)" type="number" min="0" step="any" value={f.alto} onChange={cam('alto')} /></div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1 }}><FormField label="Cantidad" type="number" min="0" step="any" value={f.cantidad} onChange={cam('cantidad')} disabled={bloqueadoValores} /></div>
        <div style={{ flex: 1 }}><FormField label="Precio visto" type="number" min="0" step="any" value={f.precio} onChange={cam('precio')} disabled={bloqueadoValores} /></div>
      </div>
    </Modal>
  )
}

function Mosaico({ filas, abrir }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
    {filas.map(r => (
      <button key={r.id} onClick={() => abrir(r)} style={{ textAlign: 'left', border: '1px solid var(--border, #e5e7eb)', borderRadius: 12, padding: 10, background: 'var(--bg, #fff)', cursor: 'pointer' }}>
        <div style={{ display: 'flex', gap: 6 }}><Foto path={r.foto_path} size={110} /><Foto path={r.foto_atras_path} size={110} /></div>
        <div style={{ marginTop: 8, fontWeight: 600, fontSize: 14 }}>{r.producto}</div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{[r.modelo, r.talla && `talla ${r.talla}`, r.color, medida(r) !== '—' && medida(r)].filter(Boolean).join(' · ') || 'sin datos de etiqueta'}</div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{r.sede} · {num(r.cantidad)} pzas · {r.precio_observado != null ? moneda(r.precio_observado) : 'sin precio'}</div>
      </button>))}
  </div>
}

function Grid({ filas, abrir }) {
  const t = useTablaOrdenable(filas, COLS_GRID)
  const th = { padding: '6px 8px', whiteSpace: 'nowrap' }
  return <div style={{ overflowX: 'auto' }}>
    {t.tabla.hayCambios && <div style={{ marginBottom: 8 }}><LimpiarTabla tabla={t.tabla} /></div>}
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
    <thead><tr style={{ textAlign: 'left', color: 'var(--muted)' }}>
      <th style={th}>Frente</th><th style={th}>Atrás</th>
      {COLS_GRID.map(c => <ThCol key={c.key} t={t} k={c.key} style={th} />)}
      <th style={th} />
    </tr></thead>
    <tbody>{t.visibles.map(r => (
      <tr key={r.id} onClick={() => abrir(r)} style={{ borderTop: '1px solid var(--border, #e5e7eb)', cursor: 'pointer', verticalAlign: 'middle' }}>
        <td style={{ padding: 6 }}><Foto path={r.foto_path} size={56} /></td>
        <td style={{ padding: 6 }}><Foto path={r.foto_atras_path} size={56} /></td>
        <td>{r.talla || '—'}</td><td>{r.color || '—'}</td><td>{r.modelo || '—'}</td>
        <td style={{ whiteSpace: 'nowrap' }}>{r.codigo || r.sku || '—'}</td>
        <td style={{ minWidth: 200 }}>{r.producto}{r.nuevo && <b style={{ color: 'var(--bd-a-fg, #b45309)', marginLeft: 6, fontSize: 11 }}>NUEVO</b>}</td>
        <td>{r.proveedor || '—'}</td>
        <td style={{ textAlign: 'right' }}>{num(r.cantidad)}</td>
        <td style={{ textAlign: 'right' }}>{r.precio_observado != null ? moneda(r.precio_observado) : '—'}</td>
        <td style={{ whiteSpace: 'nowrap' }}>{medida(r)}</td>
        <td>{r.sede}</td>
        <td>{r.autorizado && <Lock size={13} aria-label="Autorizada" />}</td>
      </tr>))}
      {!t.visibles.length && <tr><td colSpan={13} className="hint" style={{ padding: 8 }}>{filas.length ? 'Ningún registro con esos filtros de columna.' : 'Sin registros.'}</td></tr>}</tbody>
  </table></div>
}

function PorCodigo({ filas, abrir }) {
  const [q, setQ] = useState('')
  const v = q.trim().replace(/^0+/, '')
  const hallados = useMemo(() => v.length < 3 ? [] : filas.filter(r => [r.codigo, r.sku].some(c => c && String(c).replace(/^0+/, '').includes(v))), [filas, v])
  return <div>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
      <ScanBarcode size={20} />
      <input autoFocus aria-label="Código de barras" inputMode="numeric" placeholder="Escribe o escanea el código de barras (mínimo 3 dígitos)…" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, maxWidth: 420 }} />
    </div>
    {v.length >= 3 && hallados.length === 0 && <div className="hint">Ninguna captura coincide con ese código.</div>}
    <Mosaico filas={hallados} abrir={abrir} />
  </div>
}

export default function FotografiasInventario() {
  const [filas, setFilas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [vista, setVista] = useState('mosaico')
  const [sede, setSede] = useState('')
  const [texto, setTexto] = useState('')
  const [sel, setSel] = useState(null)
  const { rol } = useApp()
  const cargar = async () => {
    const { data, error } = await rpc('invm_levantamiento', { p_sede: null, p_limite: 2000 })
    if (error) toast.error(msgError(error)); else setFilas(data ?? [])
    setCargando(false)
  }
  useEffect(() => { cargar() }, [])
  const sedes = useMemo(() => [...new Map(filas.map(r => [r.sede_id, r.sede])).entries()], [filas])
  const visibles = useMemo(() => {
    const t = texto.trim().toLowerCase()
    return filas.filter(r => (!sede || r.sede_id === sede) && (!t || [r.producto, r.codigo, r.sku, r.modelo, r.talla, r.color, r.proveedor, r.persona].some(c => c && String(c).toLowerCase().includes(t))))
  }, [filas, sede, texto])
  const Boton = ({ id, Icono, children }) => <button className={`btn sm ${vista === id ? '' : 'o'}`} onClick={() => setVista(id)}><Icono size={14} /> {children}</button>
  return (
    <div>
      <PageHeader title="Vista de fotografías" subtitle="Lo capturado en las sucursales con sus dos fotografías y los datos de la etiqueta. Clic en un registro para consultarlo o corregirlo." />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <Boton id="mosaico" Icono={LayoutGrid}>Mosaico</Boton>
        <Boton id="grid" Icono={Table2}>Grid</Boton>
        <Boton id="codigo" Icono={ScanBarcode}>Por código de barras</Boton>
        <select aria-label="Sucursal" value={sede} onChange={e => setSede(e.target.value)}><option value="">Todas las sucursales</option>{sedes.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
        {vista !== 'codigo' && <input aria-label="Buscar" placeholder="Buscar producto, código, talla, color…" value={texto} onChange={e => setTexto(e.target.value)} style={{ minWidth: 240 }} />}
        <span className="hint">{visibles.length} registros</span>
      </div>
      {cargando ? <div className="hint">Cargando…</div> : vista === 'mosaico' ? <Mosaico filas={visibles} abrir={setSel} /> : vista === 'grid' ? <Grid filas={visibles} abrir={setSel} /> : <PorCodigo filas={visibles} abrir={setSel} />}
      {sel && <Corregir key={sel.id} r={sel} puedeEliminar={rol === 'administrador'} onClose={() => setSel(null)} onGuardado={() => { setSel(null); cargar() }} />}
    </div>
  )
}
