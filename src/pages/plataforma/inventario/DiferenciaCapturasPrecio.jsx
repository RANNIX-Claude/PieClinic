// Inventario móvil · REVISIÓN › «Diferencia de capturas» (pedido del dueño 2026-12-17): una hoja, renglón por captura que no cuadra con su foto.
//   Columna 1: la FOTO (imagen 1; clic = ficha con las dos fotos).
//   Columna 2: los DATOS DE HOY: precio (contra lo que leyó la etiqueta o el sistema), talla, color, medida, modelo, fabricante, proveedor, línea y tipo;
//              en rojo lo que no cuadró.
//   Columna 3: los DATOS CORREGIDOS (cuadros y listas) y Guardar → invm_captura_revisar (migración 473): el producto queda corregido, el precio va
//              al catálogo y a la hoja de todas las sucursales, y la captura queda palomeada (sin diferencias).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Save, ImageOff, CheckCircle2, AlertTriangle } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { diferenciasDeCaptura, filtrarDiferencias, precioValido, medidaTexto, QUE_REVISAR, opcionesFrecuentes, limpiarCodigo } from '../../../lib/plataforma/diferenciaCapturas'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { msgError, useLectura, useProveedores } from './comun'

const horaCorta = v => (v ? new Date(v).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
const txt = v => (v == null || v === '' ? '' : String(v))

/** Miniatura que firma la URL solo cuando el renglón entra a la pantalla (son cientos). */
/** Lee el código de barras o QR de una foto del bucket del inventario móvil (en el navegador, sin IA). null si no lo encuentra. */
export async function leerCodigoDeFoto(path) {
  const url = await urlFirmada(BUCKETS.invMovil, path, 300)
  if (!url) throw new Error('No se pudo abrir la foto 2')
  const blob = await (await fetch(url)).blob()
  const archivo = new File([blob], 'foto2.jpg', { type: blob.type || 'image/jpeg' })
  const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import('html5-qrcode')
  let div = document.getElementById('dc-lector-codigo')
  if (!div) { div = document.createElement('div'); div.id = 'dc-lector-codigo'; div.style.display = 'none'; document.body.appendChild(div) }
  const lector = new Html5Qrcode('dc-lector-codigo', { formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.CODE_93, F.ITF, F.QR_CODE], verbose: false })
  try { return limpiarCodigo(await lector.scanFile(archivo, false)) || null } catch { return null } finally { try { lector.clear() } catch { /* nada */ } }
}

export function Miniatura({ path, alt, onClick, alto = 240, rotulo }) {
  const ref = useRef(null)
  const [url, setUrl] = useState(null)
  const [estado, setEstado] = useState(path ? 'espera' : 'sin')
  useEffect(() => {
    if (!path || !ref.current) return
    let vivo = true
    const obs = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      obs.disconnect(); setEstado('cargando')
      urlFirmada(BUCKETS.invMovil, path, 1800).then(u => { if (vivo) { setUrl(u); setEstado(u ? 'ok' : 'error') } })
    }, { rootMargin: '400px' })
    obs.observe(ref.current)
    return () => { vivo = false; obs.disconnect() }
  }, [path])
  return (
    <button ref={ref} type="button" onClick={onClick} title="Ver la captura con sus dos fotos"
      style={{ all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f3f4f6', borderRadius: 8, height: alto, width: '100%', overflow: 'hidden', position: 'relative' }}>
      {rotulo && <span style={{ position: 'absolute', top: 4, left: 4, background: 'rgba(17,24,39,.75)', color: '#fff', fontSize: 10, padding: '1px 6px', borderRadius: 4 }}>{rotulo}</span>}
      {estado === 'ok' ? <img src={url} alt={alt} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        : estado === 'sin' || estado === 'error' ? <span style={{ fontSize: 12, color: 'var(--muted)' }}><ImageOff size={16} style={{ verticalAlign: -3 }} /> {estado === 'sin' ? 'Sin foto' : 'No abrió la foto'}</span>
        : <span style={{ fontSize: 12, color: 'var(--muted)' }}>Cargando foto…</span>}
    </button>
  )
}

/** Un dato de la columna «hoy», con lo que no cuadró debajo en rojo. */
export function Dato({ etiqueta, valor, difs }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: 6, padding: '3px 0', borderBottom: '1px dashed var(--border, #e5e7eb)' }}>
      <span style={{ fontSize: 11, color: 'var(--muted)' }}>{etiqueta}</span>
      <span style={{ fontSize: 13 }}>
        <b>{valor || '—'}</b>
        {(difs ?? []).map((d, i) => <div key={i} style={{ fontSize: 11, color: '#b91c1c' }}><AlertTriangle size={11} style={{ verticalAlign: -1 }} /> {d}</div>)}
      </span>
    </div>
  )
}

export function Campo({ etiqueta, children }) {
  return <label className="dc-campo" style={{ display: 'grid', gridTemplateColumns: '84px minmax(0, 1fr)', gap: 6, alignItems: 'center', fontSize: 11, color: 'var(--muted)' }}>{etiqueta}{children}</label>
}
export const CSS = `.dc-campo input, .dc-campo select { width: 100%; min-width: 0; box-sizing: border-box; border: 1px solid var(--border, #d1d5db); border-radius: 6px; padding: 5px 7px; font-size: 13px; color: var(--text, #111827); background: #fff }
.dc-campo input:disabled, .dc-campo select:disabled { background: #f9fafb }
.dc-renglon { display: grid; grid-template-columns: minmax(160px, 220px) minmax(0, 1fr) minmax(0, 1fr); gap: 14px; align-items: start }
@media (max-width: 900px) { .dc-renglon { grid-template-columns: 1fr } }`

const inicial = x => ({
  precio: txt(x.capturado ?? x.precio_observado), talla: txt(x.talla), color: txt(x.color), ancho: txt(x.medida_ancho), alto: txt(x.medida_alto),
  codigo: txt(x.codigo), modelo: txt(x.modelo), marca: txt(x.marca), proveedor_id: txt(x.proveedor_id), categoria: txt(x.categoria), tipo_producto_id: txt(x.tipo_producto_id),
})

/** Solo las claves que cambiaron (el precio va si cambió o si el precio era lo que no cuadraba). */
export function cambiosDe(x, f) {
  const ini = inicial(x), c = {}
  for (const k of ['codigo', 'talla', 'color', 'ancho', 'alto', 'modelo', 'marca', 'categoria', 'tipo_producto_id']) if (f[k].trim() !== ini[k].trim()) c[k] = f[k].trim()
  if (f.proveedor_id && f.proveedor_id !== ini.proveedor_id) c.proveedor_id = f.proveedor_id
  const p = precioValido(f.precio)
  if (p && (x.dif?.precio || p !== Number(x.precio_observado))) c.precio = String(p)
  return c
}

function Renglon({ x, esAdmin, catalogos, onVer, onGuardado }) {
  const [f, setF] = useState(() => inicial(x))
  const [ocupado, setOcupado] = useState(false)
  const [leyendo, setLeyendo] = useState(false)
  const leer = async () => {
    setLeyendo(true)
    try {
      const c = await leerCodigoDeFoto(x.foto_atras_path)
      if (c) { setF(v => ({ ...v, codigo: c })); toast.success(`Código leído: ${c}`) } else toast.error('No se encontró un código legible en la foto 2: escríbelo a mano')
    } catch (e) { toast.error(e.message) } finally { setLeyendo(false) }
  }
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }))
  const dif = x.palomeada ? {} : (x.dif ?? {})
  const msj = campo => (dif[campo] ?? []).map(i => i.mensaje || `${i.etiqueta}: capturó ${i.capturado ?? '—'}, la foto dice ${i.esperado ?? '—'}`)
  const precioDif = (dif.precio ?? []).map(i => x.tipoPrecio === 'sistema'
    ? `Sistema: ${x.esperado != null ? moneda(x.esperado) : '—'}`
    : `La etiqueta leyó ${x.esperado != null ? moneda(x.esperado) : '—'}${x.leidos?.length > 1 ? ` (también ${x.leidos.slice(1, 5).map(n => moneda(n)).join(', ')}…)` : ''}`)
  const precioOk = !f.precio || precioValido(f.precio)
  const guardar = async () => {
    if (!precioOk) { toast.error('El precio debe ser mayor que cero'); return }
    setOcupado(true)
    try {
      const cambios = cambiosDe(x, f)
      const { error } = await rpc('invm_captura_revisar', { p_captura: x.id, p_cambios: cambios })
      if (error) throw new Error(msgError(error))
      toast.success(`${x.producto}: ${Object.keys(cambios).length ? 'corregido' : 'revisado sin cambios'} ✓`)
      onGuardado(x, cambios)
    } catch (e) { toast.error(e.message) } finally { setOcupado(false) }
  }
  const tipoNombre = catalogos.tipos.find(t => t.id === x.tipo_producto_id)?.nombre ?? x.tipo
  return (
    <div className="card dc-renglon" style={{ padding: 12, overflow: 'hidden',
      background: x.palomeada ? '#f0fdf4' : undefined, borderColor: x.palomeada ? '#86efac' : undefined }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        <Miniatura path={x.foto_path} alt={x.producto} onClick={() => onVer(x)} rotulo="1 · nombre, precio, modelo, talla, color" />
        {x.foto_atras_path && <Miniatura path={x.foto_atras_path} alt={`${x.producto} (atrás)`} onClick={() => onVer(x)} alto={170} rotulo="2 · código de barras" />}
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{x.sede} · {x.persona} · {horaCorta(x.hora)}</div>
      </div>

      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'inline-block', background: 'var(--primary, #1B3F7A)', color: '#fff', borderRadius: 999, padding: '2px 10px', fontSize: 11, fontWeight: 700, marginBottom: 4 }} title="Sucursal donde se capturó">{x.sede ?? 'Sin sucursal'}</div>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 2 }}>{x.producto}{x.nuevo && <b style={{ color: 'var(--bd-a-fg)', marginLeft: 6, fontSize: 10 }}>NUEVO</b>}</div>
        <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>{x.sku || x.codigo || '—'} · {x.cantidad} pieza(s)</div>
        <Dato etiqueta="Precio" valor={x.precio_observado != null ? moneda(x.precio_observado) : ''} difs={precioDif} />
        <Dato etiqueta="Talla" valor={x.talla} difs={msj('talla')} />
        <Dato etiqueta="Color" valor={x.color} difs={msj('color')} />
        <Dato etiqueta="Medida" valor={medidaTexto(x)} difs={msj('medida')} />
        <Dato etiqueta="Código" valor={x.codigo} difs={msj('codigo')} />
        <Dato etiqueta="Modelo" valor={x.modelo} />
        <Dato etiqueta="Fabricante" valor={x.marca} />
        <Dato etiqueta="Proveedor" valor={x.proveedor} />
        <Dato etiqueta="Línea" valor={x.categoria} />
        <Dato etiqueta="Tipo" valor={tipoNombre} />
        {msj('otro').length > 0 && <Dato etiqueta="Otro" valor="" difs={msj('otro')} />}
      </div>

      <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Corregido</div>
        <Campo etiqueta="Precio"><input inputMode="decimal" value={f.precio} onChange={set('precio')} disabled={!esAdmin} style={{ fontWeight: 700, borderColor: precioOk ? undefined : 'var(--red)' }} /></Campo>
        <Campo etiqueta="Talla"><input list="dc-tallas" value={f.talla} onChange={set('talla')} disabled={!esAdmin} /></Campo>
        <Campo etiqueta="Color"><input list="dc-colores" value={f.color} onChange={set('color')} disabled={!esAdmin} /></Campo>
        <Campo etiqueta="Medida (cm)">
          <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input aria-label="Ancho" inputMode="decimal" placeholder="ancho" value={f.ancho} onChange={set('ancho')} disabled={!esAdmin} /> ×
            <input aria-label="Alto" inputMode="decimal" placeholder="alto" value={f.alto} onChange={set('alto')} disabled={!esAdmin} />
          </span>
        </Campo>
        <Campo etiqueta="Código"><div style={{ display: 'flex', gap: 4 }}>
          <input value={f.codigo} onChange={set('codigo')} disabled={!esAdmin} placeholder="de la foto 2" style={{ flex: 1 }} />
          {esAdmin && x.foto_atras_path && <button type="button" className="btn ghost sm" disabled={leyendo} onClick={leer} title="Leer el código de barras o QR de la foto 2">{leyendo ? 'Leyendo…' : 'Leer foto 2'}</button>}
        </div></Campo>
        <Campo etiqueta="Modelo"><input value={f.modelo} onChange={set('modelo')} disabled={!esAdmin} /></Campo>
        <Campo etiqueta="Fabricante"><input list="dc-marcas" value={f.marca} onChange={set('marca')} disabled={!esAdmin} /></Campo>
        <Campo etiqueta="Proveedor">
          <select value={f.proveedor_id} onChange={set('proveedor_id')} disabled={!esAdmin}>
            <option value="">{x.proveedor ? '(sin cambio)' : 'Elige proveedor…'}</option>
            {catalogos.proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Línea"><select value={f.categoria ?? ''} onChange={set('categoria')} disabled={!esAdmin}>
          <option value="">— sin línea —</option>
          {[...new Set([...(f.categoria ? [f.categoria] : []), ...catalogos.lineas])].map(v => <option key={v} value={v}>{v}</option>)}
        </select></Campo>
        <Campo etiqueta="Tipo">
          <select value={f.tipo_producto_id} onChange={set('tipo_producto_id')} disabled={!esAdmin}>
            <option value="">Sin tipo</option>
            {catalogos.tipos.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </Campo>
        {x.palomeada
          ? <div style={{ color: 'var(--green)', fontWeight: 700, fontSize: 13 }}><CheckCircle2 size={16} style={{ verticalAlign: -3 }} /> Guardado: registro corregido</div>
          : esAdmin
            ? <button className="btn" disabled={ocupado || !precioOk} onClick={guardar}><Save size={14} style={{ verticalAlign: -2 }} /> {ocupado ? 'Guardando…' : 'Guardar'}</button>
            : <div style={{ fontSize: 11, color: 'var(--muted)' }}>Solo Administración corrige.</div>}
      </div>
    </div>
  )
}

/** sedes = [{ sede_id, sede }] · onVer(captura) abre la ficha · onCambio() avisa al padre para refrescar su lista. */
export default function DiferenciaCapturasPrecio({ sedes = [], esAdmin, onVer, onCambio, onFilas }) {
  const [crudas, setCrudas] = useState(null)
  const [error, setError] = useState(null)
  const [palomeadas, setPalomeadas] = useState({})
  const [sede, setSede] = useState('')
  const [tipo, setTipo] = useState('')
  const [q, setQ] = useState('')
  const [ocultar, setOcultar] = useState(false)
  const { proveedores } = useProveedores()
  const tipos = useLectura('dc-tipos', 'prp_tipos_producto', { sedeCol: false, orden: [{ columna: 'orden' }, { columna: 'nombre' }], limite: 1000 }).filas
  const prods = useLectura('dc-prods', 'prp_productos', { sedeCol: false, columnas: 'marca,categoria,talla,color', limite: 5000 }).filas

  const cargar = useCallback(async () => {
    const { data, error: e } = await rpc('invm_diferencias_captura')
    if (e) { setError(msgError(e)); setCrudas([]) } else { setError(null); setCrudas(data ?? []) }
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const todas = useMemo(() => diferenciasDeCaptura(crudas ?? []).map(x => (palomeadas[x.id] ? { ...x, ...palomeadas[x.id], palomeada: true } : x)), [crudas, palomeadas])
  const filas = useMemo(() => filtrarDiferencias(todas, { sede, tipo, q }).filter(x => !ocultar || !x.palomeada), [todas, sede, tipo, q, ocultar])
  useEffect(() => { onFilas?.(filas) }, [filas, onFilas])
  const distintos = campo => [...new Set(prods.map(p => p[campo]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'es'))
  const lineas = useMemo(() => [...new Set(prods.map(p => p.categoria).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'es')), [prods])
  const catalogos = useMemo(() => ({ proveedores, tipos, lineas }), [proveedores, tipos, lineas])
  const cuenta = t => todas.filter(x => !x.palomeada && (!sede || x.sede_id === sede) && x.tipos.has(t)).length
  const pendientes = todas.filter(x => !x.palomeada && (!sede || x.sede_id === sede)).length
  const nombreProveedor = id => proveedores.find(p => p.id === id)?.nombre

  const guardado = (x, c) => {
    const cambio = {}
    if (c.precio) cambio.precio_observado = Number(c.precio)
    for (const [k, col] of [['talla', 'talla'], ['color', 'color'], ['modelo', 'modelo'], ['marca', 'marca'], ['categoria', 'categoria'], ['tipo_producto_id', 'tipo_producto_id'], ['ancho', 'medida_ancho'], ['alto', 'medida_alto']]) if (k in c) cambio[col] = c[k] || null
    if (c.proveedor_id) cambio.proveedor = [x.proveedor, nombreProveedor(c.proveedor_id)].filter(Boolean).join(', ')
    setPalomeadas(p => ({ ...p, [x.id]: cambio }))
    onCambio?.()
  }

  if (crudas === null) return <LoadingSpinner />
  return (<>
    <style>{CSS}</style>
    <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
      <select aria-label="Sucursal" value={sede} onChange={e => setSede(e.target.value)}><option value="">Todas las sucursales</option>{sedes.map(f => <option key={f.sede_id} value={f.sede_id}>{f.sede}</option>)}</select>
      <select aria-label="Qué revisar" value={tipo} onChange={e => setTipo(e.target.value)}>
        <option value="">Todo lo que no cuadra ({pendientes})</option>
        {Object.entries(QUE_REVISAR).map(([k, t]) => <option key={k} value={k}>{t} ({cuenta(k)})</option>)}
      </select>
      <input aria-label="Buscar" placeholder="Buscar producto, código o persona" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
      <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={ocultar} onChange={e => setOcultar(e.target.checked)} /> Ocultar los ya guardados</label>
      <button className="btn ghost" onClick={() => { setPalomeadas({}); cargar() }}>Actualizar</button>
    </div>
    <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 10px' }}>
      Foto · datos de hoy · datos corregidos. «La etiqueta leyó» es lo que el sistema creyó ver en la foto: a veces toma un código o una talla como precio.
      Revisa la foto, corrige lo que haga falta y Guardar: el producto queda corregido, el precio pasa al catálogo y a todas las sucursales, y el registro queda palomeado.
    </p>
    {error && <div className="card" style={{ color: 'var(--red)', marginBottom: 10 }}>{error}</div>}
    {!filas.length ? <div className="card"><EmptyState title="Nada por revisar" description={todas.length ? 'Ninguna captura cumple el filtro elegido.' : 'Todas las capturas cuadran con su foto.'} /></div> : (
      <div style={{ display: 'grid', gap: 10 }}>
        {filas.map(x => <Renglon key={x.id} x={x} esAdmin={esAdmin} catalogos={catalogos} onVer={onVer} onGuardado={guardado} />)}
      </div>)}
    <datalist id="dc-marcas">{distintos('marca').map(v => <option key={v} value={v} />)}</datalist>
    <datalist id="dc-tallas">{opcionesFrecuentes(prods.map(p => p.talla)).map(v => <option key={v} value={v} />)}</datalist>
    <datalist id="dc-colores">{opcionesFrecuentes(prods.map(p => p.color)).map(v => <option key={v} value={v} />)}</datalist>
  </>)
}
