// Matriz de productos por sucursal (migración 430, RPC inv_matriz_productos / inv_precio_unico / producto_fusionar).
// Un renglón por producto del catálogo central; columnas fijas (ID, código, marca y modelo, nombre, quién y cuándo, sucursal de origen)
// y una columna por sucursal con el precio que capturó, la existencia y quién lo capturó (al pasar el cursor o tocar).
// Regla del dueño: el precio es del PRODUCTO, no de la sucursal → dos precios distintos son SIEMPRE un error (renglón rojo).
// Pestañas: Matriz · Pendientes de precio (resolver en lote) · Posibles duplicados (fusionar con confirmación)
// · Equivalencias entre sucursales (mismo artículo con ID distinto) · Códigos internos (imprimir etiquetas para no duplicar).
import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, Camera, GitMerge, RefreshCw } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda, fechaHora } from '../../../lib/formato'
import {
  discrepancia, pendientePrecio, tieneFoto, grupoPrecio, estadisticasPrecio, precioSospechoso,
  preciosSucursal, filtrarMatriz, posiblesDuplicados, sugerirConservar, ordenarMatriz, filtrarColumnas, distribucion, nSucursales,
} from '../../../lib/plataforma/saneamiento'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Modal from '../../../components/ui/Modal'
import MenuExportar from '../../../components/ui/MenuExportar'
import { msgError } from './comun'
import DetalleDiferencia from './DetalleDiferencia'
import { Equivalencias, CodigosInternos } from './EquivalenciasSucursales'

const num = v => Number(v ?? 0)
const ROJO = 'var(--red, #b91c1c)', AMARILLO = '#b45309'
const fijo = (left, ancho) => ({ position: 'sticky', left, minWidth: ancho, maxWidth: ancho, background: 'var(--card, #fff)', zIndex: 1 })
const ESTADO_CODIGO = { valido: null, interno: 'interno', sku: 'SKU', por_confirmar: 'por confirmar', sin_codigo: 'sin código' }
const corto = n => String(n ?? '').replace(/^Pie Clinic\s*/i, '')

/** Modal de precio único: vista previa de cuántos registros cambian y aplicar a todas las sucursales. */
function PrecioUnico({ f, sedesNombre, onCerrar, onHecho }) {
  const precios = preciosSucursal(f)
  const [precio, setPrecio] = useState(String(num(f.precio_catalogo) > 0 ? f.precio_catalogo : precios[0] ?? ''))
  const [vista, setVista] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const p = num(precio)
  useEffect(() => {
    setVista(null)
    if (!(p > 0)) return
    const t = setTimeout(async () => {
      const { data, error } = await rpc('inv_precio_unico', { p_producto: f.id, p_precio: p, p_aplicar: false })
      if (error) toast.error(msgError(error)); else setVista(data)
    }, 300)
    return () => clearTimeout(t)
  }, [p, f.id])
  const aplicar = async () => {
    setOcupado(true)
    const { error } = await rpc('inv_precio_unico', { p_producto: f.id, p_precio: p, p_aplicar: true })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(`«${f.nombre}»: ${moneda(p)} en todas las sucursales`)
    onHecho()
  }
  return (
    <Modal open onClose={onCerrar} title="Precio único del producto" size="sm" footer={<>
      <button className="btn o" onClick={onCerrar}>Cancelar</button>
      <button className="btn" disabled={ocupado || !(p > 0) || !vista} onClick={aplicar}>Aplicar a todas las sucursales</button>
    </>}>
      <p style={{ marginTop: 0 }}><b>{f.nombre}</b><br /><span style={{ fontSize: 12, color: 'var(--muted)' }}>{f.codigo || f.sku || f.folio}</span></p>
      {precios.length > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        {precios.map(x => <label key={x} style={{ display: 'flex', gap: 4, alignItems: 'center' }}><input type="radio" checked={p === x} onChange={() => setPrecio(String(x))} />{moneda(x)}</label>)}
      </div>}
      <label style={{ fontSize: 13 }}>Precio correcto<input inputMode="decimal" value={precio} onChange={e => setPrecio(e.target.value)} style={{ display: 'block', width: 140 }} /></label>
      {vista && <div className="card" style={{ marginTop: 10, fontSize: 13 }}>
        Se cambiarán <b>{vista.total}</b> registro(s): {vista.hojas} captura(s) de sucursal{vista.precios_sucursal ? `, ${vista.precios_sucursal} precio(s) por sucursal que se cierran` : ''}{vista.catalogo ? ' y el precio del catálogo' : ''}.
        {vista.antes && <div style={{ color: 'var(--muted)', marginTop: 4 }}>Antes: catálogo {vista.antes.catalogo != null ? moneda(vista.antes.catalogo) : 'sin precio'}{(vista.antes.sedes ?? []).map(a => ` · ${corto(sedesNombre?.[a.sede_id] ?? 'sucursal')} ${a.precio != null ? moneda(a.precio) : 'sin precio'}`).join('')}</div>}
        <div style={{ color: 'var(--muted)', marginTop: 4 }}>Queda en la bitácora con su usuario y la fecha.</div>
      </div>}
    </Modal>
  )
}

/** Confirmación de fusión de dos productos. */
function Fusionar({ par, sedesNombre, onCerrar, onHecho }) {
  const [conservar, setConservar] = useState(sugerirConservar(par.a, par.b).id)
  const [ocupado, setOcupado] = useState(false)
  const queda = conservar === par.a.id ? par.a : par.b, sale = conservar === par.a.id ? par.b : par.a
  const fusionar = async () => {
    setOcupado(true)
    const { error } = await rpc('producto_fusionar', { p_conservar: queda.id, p_absorber: sale.id })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(`Fusionados: queda «${queda.nombre}»`)
    onHecho()
  }
  const ficha = f => (
    <label key={f.id} className="card" style={{ flex: 1, minWidth: 220, cursor: 'pointer', outline: conservar === f.id ? '2px solid var(--primary, #2563eb)' : undefined }}>
      <input type="radio" checked={conservar === f.id} onChange={() => setConservar(f.id)} /> <b>Conservar este</b>
      <div style={{ marginTop: 6 }}><b>{f.nombre}</b></div>
      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{f.codigo || 'sin código'} · {f.marca || 'sin marca'} {f.modelo || ''} {f.talla ? `· ${f.talla}` : ''}</div>
      <div style={{ fontSize: 12 }}>Catálogo: {num(f.precio_catalogo) > 0 ? moneda(f.precio_catalogo) : 'sin precio'} · estado {f.estado}</div>
      <div style={{ fontSize: 12 }}>{(f.sedes ?? []).map(s => `${corto(sedesNombre[s.sede_id])}: ${num(s.piezas)} pzas`).join(' · ') || 'sin capturas'}</div>
    </label>)
  return (
    <Modal open onClose={onCerrar} title="Fusionar posibles duplicados" footer={<>
      <button className="btn o" onClick={onCerrar}>No son el mismo</button>
      <button className="btn" disabled={ocupado} onClick={fusionar}><GitMerge size={14} /> Sí, es el mismo: fusionar</button>
    </>}>
      <p style={{ marginTop: 0, fontSize: 13 }}>{par.motivos.join(' · ')} ({par.puntos} %). Confirme que son el mismo producto.</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{ficha(par.a)}{ficha(par.b)}</div>
      <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>
        Se conservan las existencias de cada sucursal (se suman), las fotos de ambos y su historia; «{sale.nombre}» queda en pausa como «Fusionado en …».
        Si «{queda.nombre}» no tiene código, toma el del otro. Queda en la bitácora con su usuario y la fecha.
      </p>
    </Modal>
  )
}

/** Celda de una sucursal: precio grande, existencia chica, quién capturó en el título (cursor) y al tocar. */
function Celda({ s, rojo }) {
  if (!s) return <td style={{ borderLeft: '1px solid var(--border, #e5e7eb)' }} />
  const quien = `${s.capturo ?? '—'} · ${fechaHora(s.fecha)}`
  return (
    <td title={`Capturó: ${quien}`} style={{ textAlign: 'right', whiteSpace: 'nowrap', borderLeft: '1px solid var(--border, #e5e7eb)', color: rojo ? ROJO : undefined }}>
      <b>{num(s.precio) > 0 ? moneda(s.precio) : <span style={{ color: ROJO }}>sin precio</span>}</b>
      <div style={{ fontSize: 11, color: 'var(--muted)' }}>{num(s.piezas)} pzas{s.existencia != null ? ` · exist. ${num(s.existencia)}` : ''}</div>
      <div style={{ fontSize: 10.5, color: 'var(--muted)', whiteSpace: 'normal' }}>{s.capturo ?? ''}</div>
    </td>)
}

// Encabezado que ordena (clic: ▲ ascendente, ▼ descendente, tercer clic quita el orden) y combo de filtro de su columna.
// Van fuera del componente para que no se vuelvan a montar en cada render.
function Th({ c, col, st, children }) {
  const activo = c.orden.col === col
  return (
    <th style={{ ...st, cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }} onClick={() => c.ordenarPor(col)} title="Ordenar por esta columna" aria-sort={activo ? (c.orden.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      {children} <span style={{ color: activo ? 'var(--primary, #6d28d9)' : 'var(--muted)', fontSize: 10 }}>{activo ? (c.orden.dir === 'asc' ? '▲' : '▼') : '⇅'}</span>
    </th>)
}
function Combo({ c, k, opciones }) {
  return (
    <select aria-label={`Filtro ${k}`} value={c.fc[k] ?? ''} onChange={e => c.setFc(o => ({ ...o, [k]: e.target.value }))}
      style={{ width: '100%', minWidth: 0, fontSize: 11.5, padding: '2px 4px', fontWeight: 400, background: c.fc[k] ? 'rgba(109,40,217,.08)' : undefined }}>
      <option value="">Todos</option>{opciones.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>)
}

export default function MatrizProductos() {
  const { sedes: sedesApp } = useApp()
  const esAdmin = usePermiso('inventario.autorizar')
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState(null)
  const [todo, setTodo] = useState(false)
  const [pestana, setPestana] = useState('matriz')
  const [q, setQ] = useState({ texto: '', discrepancia: false, pendiente: false, sinFoto: false, categoria: '', sede: '', capturo: '' })
  const [precioDe, setPrecioDe] = useState(null)
  const [fusion, setFusion] = useState(null)
  const [detalle, setDetalle] = useState(null)   // renglón cuyo detalle de registros involucrados está abierto
  const [lote, setLote] = useState({})          // id → precio escrito en «Pendientes de precio»
  const [ocupado, setOcupado] = useState(false)
  const [limite, setLimite] = useState(300)

  const cargar = async () => {
    setFilas(null)
    const { data, error: e } = await rpc('inv_matriz_productos', { p_todo: todo })
    if (e) setError(msgError(e)); else { setError(null); setFilas(data ?? []) }
  }
  useEffect(() => { cargar() }, [todo])   // eslint-disable-line react-hooks/exhaustive-deps

  const sedesNombre = useMemo(() => Object.fromEntries((sedesApp ?? []).map(s => [s.id, s.nombre])), [sedesApp])
  const sedes = useMemo(() => {
    const ids = new Set(); for (const f of filas ?? []) for (const s of f.sedes ?? []) ids.add(s.sede_id)
    return [...ids].map(id => ({ id, nombre: sedesNombre[id] ?? (filas.flatMap(f => f.sedes).find(s => s.sede_id === id)?.sede) ?? 'Sucursal' }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [filas, sedesNombre])
  const stats = useMemo(() => estadisticasPrecio(filas ?? []), [filas])
  const categorias = useMemo(() => [...new Set((filas ?? []).map(f => grupoPrecio(f) ?? 'Sin clasificar'))].sort((a, b) => a.localeCompare(b, 'es')), [filas])
  const personas = useMemo(() => [...new Set((filas ?? []).flatMap(f => [f.creado_por, ...(f.sedes ?? []).map(s => s.capturo)]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [filas])
  const [orden, setOrden] = useState({ col: '', dir: 'asc' })   // clic en el encabezado: ascendente → descendente → sin orden
  const [fc, setFc] = useState({})                               // combos de filtro bajo los encabezados
  const visibles = useMemo(() => ordenarMatriz(filtrarColumnas(filtrarMatriz(filas, q), fc), orden), [filas, q, fc, orden])
  const distrib = useMemo(() => distribucion(filtrarMatriz(filas, q)), [filas, q])
  const marcas = useMemo(() => [...new Set((filas ?? []).map(f => f.marca || 'Sin marca'))].sort((a, b) => a.localeCompare(b, 'es')), [filas])
  const quienes = useMemo(() => [...new Set((filas ?? []).map(f => f.creado_por ?? '—'))].sort((a, b) => a.localeCompare(b, 'es')), [filas])
  const maxN = useMemo(() => Math.max(1, ...(filas ?? []).map(nSucursales)), [filas])
  const ordenarPor = col => setOrden(o => o.col !== col ? { col, dir: 'asc' } : o.dir === 'asc' ? { col, dir: 'desc' } : { col: '', dir: 'asc' })
  const filtrosActivos = Object.values(fc).filter(Boolean).length
  const pendientes = useMemo(() => (filas ?? []).filter(f => f.estado !== 'pausado' && pendientePrecio(f)), [filas])
  const duplicados = useMemo(() => (pestana === 'duplicados' ? posiblesDuplicados(filas) : []), [filas, pestana])
  const cifras = useMemo(() => {
    const fl = filas ?? []
    return { total: fl.length, disc: fl.filter(f => discrepancia(f)).length, pend: pendientes.length, sinFoto: fl.filter(f => !tieneFoto(f)).length, sosp: fl.filter(f => precioSospechoso(f, stats)).length }
  }, [filas, pendientes, stats])

  const exportar = () => {
    const columnas = ['ID interno', 'Código', 'Estado del código', 'Marca', 'Modelo', 'Nombre', 'Nombre original', 'Línea / tipo', 'Capturado por', 'Fecha de captura', 'Sucursal de origen', 'Precio de catálogo', 'Estado del precio',
      ...sedes.flatMap(s => [`${corto(s.nombre)} precio`, `${corto(s.nombre)} piezas`, `${corto(s.nombre)} capturó`]), 'Diferencia $', 'Diferencia %', 'Con foto', 'Sucursales donde está']
    const filasX = visibles.map(f => {
      const d = discrepancia(f), por = Object.fromEntries((f.sedes ?? []).map(s => [s.sede_id, s]))
      return [f.folio ?? f.id, f.codigo || f.sku || '', ESTADO_CODIGO[f.codigo_estado] ?? 'válido', f.marca ?? '', f.modelo ?? '', f.nombre, f.nombre_original ?? '', grupoPrecio(f) ?? '', f.creado_por ?? '', fechaHora(f.creado_en), corto(f.sede_origen ?? ''),
        num(f.precio_catalogo) > 0 ? num(f.precio_catalogo) : '', pendientePrecio(f) ? 'Pendiente de precio' : d ? 'Precios distintos' : 'OK',
        ...sedes.flatMap(s => { const x = por[s.id]; return x ? [num(x.precio) > 0 ? num(x.precio) : '', num(x.piezas), x.capturo ?? ''] : ['', '', ''] }),
        d ? d.dif : '', d ? d.pct : '', tieneFoto(f) ? 'Sí' : 'No', nSucursales(f)]
    })
    return { columnas, filas: filasX }
  }

  const guardarLote = async () => {
    const ids = Object.entries(lote).filter(([, v]) => num(v) > 0)
    if (!ids.length) return
    setOcupado(true)
    let ok = 0
    for (const [id, v] of ids) {
      const { error: e } = await rpc('inv_precio_unico', { p_producto: id, p_precio: num(v), p_aplicar: true })
      if (e) { toast.error(`${(filas.find(f => f.id === id))?.nombre}: ${msgError(e)}`); continue }
      ok++
    }
    setOcupado(false)
    if (ok) toast.success(`${ok} producto(s) con precio: ya se pueden vender`)
    setLote({}); cargar()
  }

  if (error) return <div className="card" style={{ color: 'var(--red)' }}>{error}</div>
  const fil = (k, v) => setQ(o => ({ ...o, [k]: v }))
  const ctx = { orden, ordenarPor, fc, setFc }
  return (
    <div className="pagina">
      <PageHeader titulo="Matriz de productos por sucursal" subtitulo="Un renglón por producto del catálogo central y una columna por sucursal. El precio es del producto: si dos sucursales capturaron precios distintos el renglón sale en rojo y se resuelve eligiendo el precio correcto para todas." />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 12 }}>
        <KPICard title="Productos" value={cifras.total} subtitle={todo ? 'todo el catálogo' : 'capturados en sucursal'} />
        <KPICard title="Precios distintos" value={cifras.disc} subtitle="error: un producto, un precio" />
        <KPICard title="Pendientes de precio" value={cifras.pend} subtitle="no se venden en Caja" />
        <KPICard title="Precio sospechoso" value={cifras.sosp} subtitle="fuera del rango de su línea" />
        <KPICard title="Sin fotografía" value={cifras.sinFoto} subtitle="no se puede verificar" />
      </div>
      <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {[['matriz', 'Matriz'], ['pendientes', `Pendientes de precio (${cifras.pend})`], ['duplicados', 'Posibles duplicados'], ['equivalencias', 'Equivalencias entre sucursales'], ['internos', 'Códigos internos (imprimir)']].map(([k, t]) =>
          <button key={k} className={`btn sm${pestana === k ? '' : ' o'}`} onClick={() => setPestana(k)}>{t}</button>)}
        <span style={{ flex: 1 }} />
        <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={todo} onChange={e => setTodo(e.target.checked)} /> Todo el catálogo (también lo no capturado)</label>
        <button className="btn sm o" onClick={cargar} title="Volver a leer"><RefreshCw size={14} /></button>
      </div>

      {!filas ? <div className="card">Cargando…</div> : pestana === 'matriz' ? <>
        <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input placeholder="Buscar nombre, código, marca, modelo…" value={q.texto} onChange={e => fil('texto', e.target.value)} style={{ minWidth: 240 }} />
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={q.discrepancia} onChange={e => fil('discrepancia', e.target.checked)} /> Solo precios distintos</label>
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={q.pendiente} onChange={e => fil('pendiente', e.target.checked)} /> Precio pendiente</label>
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={q.sinFoto} onChange={e => fil('sinFoto', e.target.checked)} /> Sin foto</label>
          <select aria-label="Línea" value={q.categoria} onChange={e => fil('categoria', e.target.value)}><option value="">Toda línea</option>{categorias.map(c => <option key={c}>{c}</option>)}</select>
          <select aria-label="Sucursal" value={q.sede} onChange={e => fil('sede', e.target.value)}><option value="">Toda sucursal</option>{sedes.map(s => <option key={s.id} value={s.id}>{corto(s.nombre)}</option>)}</select>
          <select aria-label="Capturado por" value={q.capturo} onChange={e => fil('capturo', e.target.value)}><option value="">Capturado por: todos</option>{personas.map(p => <option key={p}>{p}</option>)}</select>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>{visibles.length} de {filas.length}</span>
          <MenuExportar obtener={exportar} nombre="matriz_productos_sucursal" entidad="productos" titulo="Matriz de productos por sucursal" deshabilitado={!visibles.length} />
        </div>
        <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'stretch', fontSize: 12.5 }}>
          <div style={{ fontWeight: 700, alignSelf: 'center' }}>Distribución<div style={{ fontWeight: 400, fontSize: 11, color: 'var(--muted)' }}>de los inventarios capturados</div></div>
          {distrib.sedes.map(x => (
            <button key={x.sede_id} className="btn o" style={{ textAlign: 'left', fontWeight: 400, display: 'block', padding: '6px 10px', outline: fc[`sede:${x.sede_id}`] === 'capturado' ? '2px solid var(--primary, #6d28d9)' : undefined }}
              title="Ver solo lo capturado en esta sucursal" onClick={() => setFc(o => ({ ...o, [`sede:${x.sede_id}`]: o[`sede:${x.sede_id}`] === 'capturado' ? '' : 'capturado' }))}>
              <b>{corto(sedesNombre[x.sede_id] ?? 'Sucursal')}</b><div>{x.productos} productos · {x.piezas.toLocaleString('es-MX')} pzas</div><div style={{ color: 'var(--muted)' }}>{x.soloAqui} solo aquí</div>
            </button>))}
          <span style={{ borderLeft: '1px solid var(--border, #e5e7eb)' }} />
          {distrib.porN.map(x => (
            <button key={x.n} className="btn o" style={{ fontWeight: 400, padding: '6px 10px', outline: fc.nsuc === String(x.n) ? '2px solid var(--primary, #6d28d9)' : undefined }}
              onClick={() => setFc(o => ({ ...o, nsuc: o.nsuc === String(x.n) ? '' : String(x.n) }))}>
              <b>{x.productos}</b> en {x.n === 1 ? '1 sola sucursal' : `${x.n} sucursales`}
            </button>))}
          {distrib.parejas.length > 0 && <span style={{ borderLeft: '1px solid var(--border, #e5e7eb)' }} />}
          {distrib.parejas.length > 0 && (
            <div style={{ alignSelf: 'center' }}>
              <div style={{ fontWeight: 700 }}>Coincidencias<div style={{ fontWeight: 400, fontSize: 11, color: 'var(--muted)' }}>mismo producto (ID) en ambas</div></div>
            </div>)}
          {distrib.parejas.map(x => {
            const ka = `sede:${x.a}`, kb = `sede:${x.b}`, activa = fc[ka] === 'capturado' && fc[kb] === 'capturado'
            return (
              <button key={`${x.a}|${x.b}`} className="btn o" style={{ textAlign: 'left', fontWeight: 400, display: 'block', padding: '6px 10px', outline: activa ? '2px solid var(--primary, #6d28d9)' : undefined }}
                title="Ver solo los productos que capturaron las dos sucursales"
                onClick={() => setFc(o => activa ? { ...o, [ka]: '', [kb]: '' } : { ...o, [ka]: 'capturado', [kb]: 'capturado', nsuc: '' })}>
                <b>{x.productos}</b> en {corto(sedesNombre[x.a] ?? 'Sucursal')} <b>y</b> {corto(sedesNombre[x.b] ?? 'Sucursal')}
              </button>)
          })}
        </div>
        <div className="card" style={{ overflow: 'auto', maxHeight: '70vh', padding: 0 }}>
          <table style={{ fontSize: 12.5, borderCollapse: 'separate', borderSpacing: 0, minWidth: 900 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--card, #fff)' }}><tr style={{ textAlign: 'left' }}>
              <Th c={ctx} col="id" st={{ ...fijo(0, 80), zIndex: 3 }}>ID</Th><Th c={ctx} col="codigo" st={{ ...fijo(80, 130), zIndex: 3 }}>Código / SKU</Th><Th c={ctx} col="marca" st={{ ...fijo(210, 120), zIndex: 3 }}>Marca / modelo</Th>
              <Th c={ctx} col="nombre" st={{ ...fijo(330, 220), zIndex: 3 }}>Nombre</Th><Th c={ctx} col="capturo" st={{ ...fijo(550, 130), zIndex: 3 }}>Capturó</Th><Th c={ctx} col="origen" st={{ ...fijo(680, 100), zIndex: 3, borderRight: '2px solid var(--border, #e5e7eb)' }}>Origen</Th>
              <Th c={ctx} col="catalogo" st={{ textAlign: 'right' }}>Catálogo</Th>
              {sedes.map(s => <Th c={ctx} key={s.id} col={`sede:${s.id}`} st={{ textAlign: 'right', borderLeft: '1px solid var(--border, #e5e7eb)' }}>{corto(s.nombre)}</Th>)}
              <Th c={ctx} col="dif">Diferencia</Th><Th c={ctx} col="nsuc" st={{ textAlign: 'center' }}>Sucursales</Th>{esAdmin && <th />}
            </tr>
            <tr className="matriz-filtros">
              <th style={{ ...fijo(0, 80), zIndex: 3 }} />
              <th style={{ ...fijo(80, 130), zIndex: 3 }}><Combo c={ctx} k="codigo" opciones={[['valido', 'EAN válido'], ['interno', 'Interno'], ['sku', 'SKU proveedor'], ['por_confirmar', 'Por confirmar'], ['sin_codigo', 'Sin código']]} /></th>
              <th style={{ ...fijo(210, 120), zIndex: 3 }}><Combo c={ctx} k="marca" opciones={marcas.map(m => [m, m])} /></th>
              <th style={{ ...fijo(330, 220), zIndex: 3 }}>{filtrosActivos > 0 && <button className="btn sm o" onClick={() => setFc({})}>Quitar filtros ({filtrosActivos})</button>}</th>
              <th style={{ ...fijo(550, 130), zIndex: 3 }}><Combo c={ctx} k="capturo" opciones={quienes.map(m => [m, m])} /></th>
              <th style={{ ...fijo(680, 100), zIndex: 3, borderRight: '2px solid var(--border, #e5e7eb)' }}><Combo c={ctx} k="origen" opciones={sedes.map(x => [x.id, corto(x.nombre)])} /></th>
              <th><Combo c={ctx} k="catalogo" opciones={[['con', 'Con precio'], ['sin', 'Sin precio']]} /></th>
              {sedes.map(x => <th key={x.id} style={{ borderLeft: '1px solid var(--border, #e5e7eb)' }}><Combo c={ctx} k={`sede:${x.id}`} opciones={[['capturado', 'Capturado'], ['no', 'No capturado'], ['con_precio', 'Con precio'], ['sin_precio', 'Sin precio']]} /></th>)}
              <th><Combo c={ctx} k="dif" opciones={[['con', 'Con diferencia'], ['sin', 'Sin diferencia']]} /></th>
              <th><Combo c={ctx} k="nsuc" opciones={[['1', 'Solo en 1 (únicos)'], ['2+', 'En 2 o más'], ...Array.from({ length: Math.max(0, maxN - 1) }, (_, i) => [String(i + 2), `En ${i + 2}`])]} /></th>
              {esAdmin && <th />}
            </tr></thead>
            <tbody>{visibles.slice(0, limite).map(f => {
              const d = discrepancia(f), pend = pendientePrecio(f), sos = !pend && precioSospechoso(f, stats), sinFoto = !tieneFoto(f)
              const fondo = d ? 'rgba(220,38,38,.07)' : sos ? 'rgba(234,179,8,.10)' : undefined
              const por = Object.fromEntries((f.sedes ?? []).map(s => [s.sede_id, s]))
              const bg = { background: fondo ? `linear-gradient(${fondo}, ${fondo}), var(--card, #fff)` : 'var(--card, #fff)' }
              return (
                <tr key={f.id} onClick={() => setDetalle(f)} title="Abrir la cédula con fotos para validar y corregir" style={{ cursor: 'pointer', background: fondo, borderTop: '1px solid var(--border, #e5e7eb)', verticalAlign: 'top' }}>
                  <td style={{ ...fijo(0, 80), ...bg }}>{f.folio ?? String(f.id).slice(0, 8)}</td>
                  <td style={{ ...fijo(80, 130), ...bg, wordBreak: 'break-all' }}>{f.codigo || f.sku || '—'}
                    {f.codigo && f.sku && f.sku !== f.codigo && <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>SKU {f.sku}</div>}
                    {ESTADO_CODIGO[f.codigo_estado] && <div style={{ fontSize: 10.5, color: f.codigo_estado === 'por_confirmar' ? ROJO : 'var(--muted)', fontWeight: 600 }}>{ESTADO_CODIGO[f.codigo_estado]}</div>}</td>
                  <td style={{ ...fijo(210, 120), ...bg }}>{f.marca || '—'}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.modelo}</div></td>
                  <td style={{ ...fijo(330, 220), ...bg }}><b style={{ textDecoration: d ? 'underline' : undefined }}>{f.nombre}</b>
                    {f.nombre_original && <div style={{ fontSize: 11, color: 'var(--muted)' }}>orig.: {f.nombre_original}</div>}
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', fontSize: 10.5, fontWeight: 700 }}>
                      {pend && <span style={{ color: ROJO }}>PENDIENTE DE PRECIO</span>}
                      {sos && <span style={{ color: AMARILLO }} title={sos.motivo}>PRECIO SOSPECHOSO</span>}
                      {sinFoto && <span style={{ color: AMARILLO }}><Camera size={10} /> SIN FOTOGRAFÍA</span>}
                      {f.estado === 'provisional' && <span style={{ color: 'var(--muted)' }}>NUEVO</span>}
                    </div></td>
                  <td style={{ ...fijo(550, 130), ...bg }}>{f.creado_por ?? '—'}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{fechaHora(f.creado_en)}</div></td>
                  <td style={{ ...fijo(680, 100), ...bg, borderRight: '2px solid var(--border, #e5e7eb)' }}>{corto(sedesNombre[f.sede_origen_id] ?? f.sede_origen) || '—'}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{num(f.precio_catalogo) > 0 ? moneda(f.precio_catalogo) : <span style={{ color: ROJO }}>—</span>}</td>
                  {sedes.map(s => <Celda key={s.id} s={por[s.id]} rojo={!!d} />)}
                  <td style={{ whiteSpace: 'nowrap', color: d ? ROJO : undefined, fontWeight: d ? 700 : 400 }}>{d ? <>{moneda(d.dif)}<div style={{ fontSize: 11 }}>{d.pct} %</div>
                    <button className="btn sm o" style={{ marginTop: 4 }} onClick={e => { e.stopPropagation(); setDetalle(f) }}>Ver detalle</button></> : ''}</td>
                  <td style={{ textAlign: 'center', fontWeight: 700 }} title={(f.sedes ?? []).map(x => corto(sedesNombre[x.sede_id])).join(', ')}>{nSucursales(f)}</td>
                  {esAdmin && <td>{(d || pend || sos) && <button className="btn sm o" onClick={e => { e.stopPropagation(); setPrecioDe(f) }}>Fijar precio</button>}</td>}
                </tr>)
            })}</tbody>
          </table>
          {visibles.length > limite && <div style={{ padding: 10, textAlign: 'center' }}><button className="btn sm o" onClick={() => setLimite(l => l + 300)}>Mostrar más ({visibles.length - limite} restantes)</button></div>}
        </div>
      </> : pestana === 'equivalencias' ? (
        <Equivalencias filas={filas} sedes={sedes} esAdmin={esAdmin} onRevisar={setFusion} />
      ) : pestana === 'internos' ? (
        <CodigosInternos filas={filas} sedesNombre={sedesNombre} />
      ) : pestana === 'pendientes' ? (
        <div className="card">
          <p style={{ marginTop: 0, fontSize: 13 }}><AlertTriangle size={14} style={{ color: ROJO }} /> Estos productos <b>no aparecen en Caja</b> hasta tener precio. Escriba el precio de cada uno (o tome el que capturó la sucursal) y guarde todos juntos: se aplica a todas las sucursales y queda en la bitácora.</p>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <button className="btn" disabled={!esAdmin || ocupado || !Object.values(lote).some(v => num(v) > 0)} onClick={guardarLote}>Guardar precios ({Object.values(lote).filter(v => num(v) > 0).length})</button>
            <MenuExportar obtener={() => ({ columnas: ['ID', 'Código', 'Nombre', 'Marca', 'Línea', 'Sucursales'], filas: pendientes.map(f => [f.folio ?? f.id, f.codigo || f.sku || '', f.nombre, f.marca ?? '', grupoPrecio(f) ?? '', (f.sedes ?? []).map(s => corto(sedesNombre[s.sede_id])).join(', ')]) })} nombre="pendientes_de_precio" entidad="productos" titulo="Productos pendientes de precio" deshabilitado={!pendientes.length} />
          </div>
          <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
            <thead><tr style={{ textAlign: 'left' }}><th>Producto</th><th>Código</th><th>Línea</th><th>Sucursales</th><th>Precio</th></tr></thead>
            <tbody>{pendientes.slice(0, limite).map(f => (
              <tr key={f.id} style={{ borderTop: '1px solid var(--border, #e5e7eb)' }}>
                <td onClick={() => setDetalle(f)} style={{ cursor: 'pointer' }} title="Abrir la cédula con fotos"><b style={{ textDecoration: 'underline dotted' }}>{f.nombre}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.folio} · {f.marca} {f.modelo}</div></td>
                <td>{f.codigo || f.sku || '—'}</td><td>{grupoPrecio(f) ?? '—'}</td>
                <td>{(f.sedes ?? []).map(s => `${corto(sedesNombre[s.sede_id])} (${num(s.piezas)})`).join(', ') || '—'}</td>
                <td><input aria-label={`Precio de ${f.nombre}`} inputMode="decimal" placeholder="$" disabled={!esAdmin} value={lote[f.id] ?? ''} onChange={e => setLote(o => ({ ...o, [f.id]: e.target.value }))} style={{ width: 100 }} /></td>
              </tr>))}</tbody>
          </table></div>
          {pendientes.length > limite && <div style={{ padding: 10, textAlign: 'center' }}><button className="btn sm o" onClick={() => setLimite(l => l + 300)}>Mostrar más</button></div>}
          {!pendientes.length && <div style={{ textAlign: 'center', color: 'var(--muted)' }}>No hay productos pendientes de precio.</div>}
        </div>
      ) : (
        <div className="card">
          <p style={{ marginTop: 0, fontSize: 13 }}>Productos <b>sin código confiable</b> (o con un código que es el del otro sin un dígito) cuyo nombre normalizado, marca y modelo se parecen. El sistema solo los sugiere: una persona confirma si son el mismo antes de fusionar.</p>
          {!duplicados.length ? <div style={{ textAlign: 'center', color: 'var(--muted)' }}>No se encontraron posibles duplicados.</div> : (
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
              <thead><tr style={{ textAlign: 'left' }}><th>Producto A</th><th>Producto B</th><th>Por qué</th><th /></tr></thead>
              <tbody>{duplicados.slice(0, 200).map((d, i) => (
                <tr key={i} style={{ borderTop: '1px solid var(--border, #e5e7eb)', verticalAlign: 'top' }}>
                  {[d.a, d.b].map(f => <td key={f.id}><b>{f.nombre}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.codigo || f.sku || 'sin código'} · {f.marca || ''} {f.modelo || ''} · {(f.sedes ?? []).map(s => corto(sedesNombre[s.sede_id])).join(', ')}</div></td>)}
                  <td style={{ fontSize: 12 }}>{d.puntos} % · {d.motivos.join(' · ')}</td>
                  <td>{esAdmin && <button className="btn sm o" onClick={() => setFusion(d)}><GitMerge size={13} /> Revisar</button>}</td>
                </tr>))}</tbody>
            </table>)}
        </div>
      )}
      {precioDe && <PrecioUnico f={precioDe} sedesNombre={sedesNombre} onCerrar={() => setPrecioDe(null)} onHecho={() => { setPrecioDe(null); cargar() }} />}
      {detalle && <DetalleDiferencia f={detalle} sedesNombre={sedesNombre} puedeFijar={esAdmin} onFijarPrecio={x => { setDetalle(null); setPrecioDe(x) }} onCerrar={() => setDetalle(null)} onCorregido={() => { setDetalle(null); cargar() }} />}
      {fusion && <Fusionar par={fusion} sedesNombre={sedesNombre} onCerrar={() => setFusion(null)} onHecho={() => { setFusion(null); cargar() }} />}
    </div>
  )
}

