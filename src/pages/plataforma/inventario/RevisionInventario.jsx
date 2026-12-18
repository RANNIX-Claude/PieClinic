// Inventario › REVISIÓN POR SUCURSAL (pedido del dueño 2026-12-17): la hoja de «Diferencia de capturas» (foto · datos de hoy · datos corregidos) pero sobre el
// INVENTARIO VIVO. El conteo inicial ya se aprobó: su foto y lo que se capturó van solo de REFERENCIA. El administrador entra a una sucursal, ve los productos
// con conflicto (precio, existencia negativa, código, talla/color raros, sin proveedor/tipo/fabricante) y corrige directo → invm_inventario_revisar (migración 495).
// La existencia no se cambia aquí: se ajusta con Conteo / merma (ajustes autorizados).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Save, CheckCircle2, ClipboardCheck } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { precioValido, medidaTexto, opcionesFrecuentes } from '../../../lib/plataforma/diferenciaCapturas'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { msgError, useLectura, useProveedores } from './comun'
import { Miniatura, Dato, Campo, CSS, leerCodigoDeFoto } from './DiferenciaCapturasPrecio'

const horaCorta = v => (v ? new Date(v).toLocaleString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
const txt = v => (v == null || v === '' ? '' : String(v))
const POR_PAGINA = 20

export const QUE_REVISAR_INV = {
  precio: 'Precio', existencia: 'Existencia negativa', codigo: 'Código de barras', talla: 'Talla o color raros',
  faltante: 'Sin proveedor, tipo o fabricante', captura: 'Diferencias del conteo inicial',
}
const GRUPO = { precio: 'precio', existencia: 'existencia', codigo: 'codigo', talla: 'talla', color: 'talla', proveedor: 'faltante', tipo: 'faltante', marca: 'faltante', captura: 'captura' }

/** Conflictos vigentes de un renglón: si ya se revisó, solo quedan los fijos (precio y existencia negativa, que se recalculan). */
export const conflictosVigentes = x => (x.conflictos ?? []).filter(c => !x.revisado || c.fijo)

/** Solo lo que cambió respecto del producto tal como está hoy. */
export function cambiosInventario(x, f) {
  const ini = { nombre: txt(x.producto), codigo: txt(x.codigo), talla: txt(x.talla), color: txt(x.color), ancho: txt(x.medida_ancho), alto: txt(x.medida_alto),
    modelo: txt(x.modelo), marca: txt(x.marca), categoria: txt(x.categoria), tipo_producto_id: txt(x.tipo_producto_id), proveedor_id: txt(x.proveedor_id) }
  const c = {}
  for (const k of Object.keys(ini)) if (k !== 'proveedor_id' && txt(f[k]).trim() !== ini[k].trim()) c[k] = txt(f[k]).trim()
  if (f.proveedor_id && f.proveedor_id !== ini.proveedor_id) c.proveedor_id = f.proveedor_id
  const p = precioValido(f.precio)
  if (p && p !== Number(x.precio_catalogo)) c.precio = String(p)
  return c
}

export function filtrarConflictos(filas, { tipo = '', q = '', conExistencia = false } = {}) {
  const t = String(q ?? '').trim().toLowerCase()
  return (filas ?? []).filter(x => (!tipo || conflictosVigentes(x).some(c => GRUPO[c.campo] === tipo))
    && (!conExistencia || Number(x.existencia) !== 0)
    && (!t || [x.producto, x.sku, x.codigo, x.modelo, x.marca].some(v => String(v ?? '').toLowerCase().includes(t))))
}

function Renglon({ x, esAdmin, catalogos, onGuardado, hecho }) {
  const [f, setF] = useState(() => ({ nombre: txt(x.producto), precio: txt(x.precio_catalogo), talla: txt(x.talla), color: txt(x.color), ancho: txt(x.medida_ancho), alto: txt(x.medida_alto),
    codigo: txt(x.codigo), modelo: txt(x.modelo), marca: txt(x.marca), proveedor_id: txt(x.proveedor_id), categoria: txt(x.categoria), tipo_producto_id: txt(x.tipo_producto_id) }))
  const [ocupado, setOcupado] = useState(false)
  const [leyendo, setLeyendo] = useState(false)
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }))
  const confl = hecho ? [] : conflictosVigentes(x)
  const msj = (...campos) => confl.filter(c => campos.includes(c.campo)).map(c => c.mensaje)
  const precioOk = !f.precio || precioValido(f.precio)
  const leer = async () => {
    setLeyendo(true)
    try {
      const c = await leerCodigoDeFoto(x.foto_atras_path)
      if (c) { setF(v => ({ ...v, codigo: c })); toast.success(`Código leído: ${c}`) } else toast.error('No se encontró un código legible en la foto 2: escríbelo a mano')
    } catch (e) { toast.error(e.message) } finally { setLeyendo(false) }
  }
  const verFoto = async path => { const u = await urlFirmada(BUCKETS.invMovil, path, 300); if (u) window.open(u, '_blank', 'noopener'); else toast.error('No se pudo abrir la foto') }
  const guardar = async () => {
    if (!precioOk) { toast.error('El precio debe ser mayor que cero'); return }
    setOcupado(true)
    try {
      const cambios = cambiosInventario(x, f)
      const { error } = await rpc('invm_inventario_revisar', { p_producto: x.producto_id, p_cambios: cambios, p_sede: x.sede_id })
      if (error) throw new Error(msgError(error))
      toast.success(`${f.nombre || x.producto}: ${Object.keys(cambios).length ? 'corregido' : 'revisado sin cambios'} ✓`)
      onGuardado(x, cambios)
    } catch (e) { toast.error(e.message) } finally { setOcupado(false) }
  }
  const tipoNombre = catalogos.tipos.find(t => t.id === x.tipo_producto_id)?.nombre ?? x.tipo
  const neg = Number(x.existencia) < 0
  return (
    <div className="card dc-renglon" style={{ padding: 12, overflow: 'hidden', background: hecho ? '#f0fdf4' : undefined, borderColor: hecho ? '#86efac' : undefined }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        {x.foto_path || x.foto_atras_path ? <>
          <Miniatura path={x.foto_path} alt={x.producto} onClick={() => x.foto_path && verFoto(x.foto_path)} rotulo="Referencia · conteo inicial" />
          {x.foto_atras_path && <Miniatura path={x.foto_atras_path} alt={`${x.producto} (atrás)`} onClick={() => verFoto(x.foto_atras_path)} alto={170} rotulo="2 · código de barras" />}
          <div style={{ fontSize: 11, color: 'var(--muted)' }}>{x.ref_persona ? `${x.ref_persona} · ` : ''}{horaCorta(x.ref_hora)}{x.ref_cantidad != null ? ` · contó ${x.ref_cantidad}` : ''}{x.ref_precio != null ? ` · vio ${moneda(x.ref_precio)}` : ''}</div>
        </> : <div style={{ background: '#f3f4f6', borderRadius: 8, padding: 14, fontSize: 12, color: 'var(--muted)', textAlign: 'center' }}>Sin foto de referencia: este producto no se capturó en el conteo móvil de esta sucursal.</div>}
      </div>

      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'inline-block', background: 'var(--primary, #1B3F7A)', color: '#fff', borderRadius: 999, padding: '2px 10px', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>{x.sede}</div>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 2 }}>{x.producto}</div>
        <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>{x.sku || '—'} · <Link to={`/inventario/producto/${x.producto_id}`}>expediente</Link></div>
        <Dato etiqueta="Existencia" valor={`${x.existencia} pieza(s)`} difs={neg ? msj('existencia') : []} />
        <Dato etiqueta="Precio" valor={x.precio_catalogo != null ? moneda(x.precio_catalogo) : ''} difs={msj('precio')} />
        <Dato etiqueta="Talla" valor={x.talla} difs={msj('talla')} />
        <Dato etiqueta="Color" valor={x.color} difs={msj('color')} />
        <Dato etiqueta="Medida" valor={medidaTexto(x)} />
        <Dato etiqueta="Código" valor={x.codigo} difs={msj('codigo')} />
        <Dato etiqueta="Modelo" valor={x.modelo} />
        <Dato etiqueta="Fabricante" valor={x.marca} difs={msj('marca')} />
        <Dato etiqueta="Proveedor" valor={x.proveedor} difs={msj('proveedor')} />
        <Dato etiqueta="Línea" valor={x.categoria} />
        <Dato etiqueta="Tipo" valor={tipoNombre} difs={msj('tipo')} />
        {msj('captura').length > 0 && <Dato etiqueta="Conteo inicial" valor="" difs={msj('captura')} />}
      </div>

      <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>Corregido</div>
        <Campo etiqueta="Nombre"><input value={f.nombre} onChange={set('nombre')} disabled={!esAdmin} /></Campo>
        <Campo etiqueta="Precio"><input inputMode="decimal" value={f.precio} onChange={set('precio')} disabled={!esAdmin} style={{ fontWeight: 700, borderColor: precioOk ? undefined : 'var(--red)' }} /></Campo>
        <Campo etiqueta="Talla"><input list="ri-tallas" value={f.talla} onChange={set('talla')} disabled={!esAdmin} /></Campo>
        <Campo etiqueta="Color"><input list="ri-colores" value={f.color} onChange={set('color')} disabled={!esAdmin} /></Campo>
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
        <Campo etiqueta="Fabricante"><input list="ri-marcas" value={f.marca} onChange={set('marca')} disabled={!esAdmin} /></Campo>
        <Campo etiqueta="Proveedor">
          <select value={f.proveedor_id} onChange={set('proveedor_id')} disabled={!esAdmin}>
            <option value="">{x.proveedor ? '(sin cambio)' : 'Elige proveedor…'}</option>
            {catalogos.proveedores.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </Campo>
        <Campo etiqueta="Línea"><select value={f.categoria} onChange={set('categoria')} disabled={!esAdmin}>
          {[...new Set([...(f.categoria ? [f.categoria] : []), ...catalogos.lineas])].map(v => <option key={v} value={v}>{v}</option>)}
        </select></Campo>
        <Campo etiqueta="Tipo">
          <select value={f.tipo_producto_id} onChange={set('tipo_producto_id')} disabled={!esAdmin}>
            <option value="">Sin tipo</option>
            {catalogos.tipos.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </Campo>
        {neg && esAdmin && <Link className="btn ghost sm" to={`/mermas-conteos?nueva=1&producto=${x.producto_id}&sede=${x.sede_id}`}><ClipboardCheck size={13} style={{ verticalAlign: -2 }} /> Ajustar existencia (conteo / merma)</Link>}
        {hecho
          ? <div style={{ color: 'var(--green)', fontWeight: 700, fontSize: 13 }}><CheckCircle2 size={16} style={{ verticalAlign: -3 }} /> Guardado: producto corregido</div>
          : esAdmin
            ? <button className="btn" disabled={ocupado || !precioOk} onClick={guardar}><Save size={14} style={{ verticalAlign: -2 }} /> {ocupado ? 'Guardando…' : 'Guardar'}</button>
            : <div style={{ fontSize: 11, color: 'var(--muted)' }}>Solo Administración corrige.</div>}
      </div>
    </div>
  )
}

export default function RevisionInventario() {
  const { sedes, sedeActivaId } = useApp()
  const esAdmin = usePermiso('inventario.autorizar')
  const [sede, setSede] = useState(sedeActivaId ?? '')
  const [tipo, setTipo] = useState('')
  const [q, setQ] = useState('')
  const [conExistencia, setConExistencia] = useState(false)
  const [ocultar, setOcultar] = useState(false)
  const [crudas, setCrudas] = useState(null)
  const [error, setError] = useState(null)
  const [hechos, setHechos] = useState({})
  const [pagina, setPagina] = useState(1)
  const { proveedores } = useProveedores()
  const tipos = useLectura('ri-tipos', 'prp_tipos_producto', { sedeCol: false, orden: [{ columna: 'orden' }, { columna: 'nombre' }], limite: 1000 }).filas
  const prods = useLectura('ri-prods', 'prp_productos', { sedeCol: false, columnas: 'marca,categoria,talla,color', limite: 5000 }).filas

  const cargar = useCallback(async () => {
    setCrudas(null)
    const { data, error: e } = await rpc('invm_inventario_conflictos', { p_sede: sede || null })
    if (e) { setError(msgError(e)); setCrudas([]) } else { setError(null); setCrudas(data ?? []) }
  }, [sede])
  useEffect(() => { cargar() }, [cargar])
  useEffect(() => { setPagina(1) }, [sede, tipo, q, conExistencia, ocultar])

  const todas = useMemo(() => (crudas ?? []).filter(x => conflictosVigentes(x).length || hechos[x.id]), [crudas, hechos])
  const filas = useMemo(() => filtrarConflictos(todas, { tipo, q, conExistencia }).filter(x => !ocultar || !hechos[x.id]), [todas, tipo, q, conExistencia, ocultar, hechos])
  const cuenta = t => todas.filter(x => !hechos[x.id] && conflictosVigentes(x).some(c => GRUPO[c.campo] === t)).length
  const pendientes = todas.filter(x => !hechos[x.id]).length
  const lineas = useMemo(() => [...new Set(prods.map(p => p.categoria).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'es')), [prods])
  const catalogos = useMemo(() => ({ proveedores, tipos, lineas }), [proveedores, tipos, lineas])
  const distintos = campo => [...new Set(prods.map(p => p[campo]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'es'))
  const guardado = x => setHechos(h => ({ ...h, [x.id]: true }))

  return (
    <div className="pagina">
      <style>{CSS}</style>
      <PageHeader titulo="Revisión de inventario" subtitulo="Entra a una sucursal, revisa los productos con conflicto y corrígelos aquí mismo. La foto del conteo inicial es solo de referencia." />
      <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <select aria-label="Sucursal" value={sede} onChange={e => setSede(e.target.value)}><option value="">Todas las sucursales</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
        <select aria-label="Qué revisar" value={tipo} onChange={e => setTipo(e.target.value)}>
          <option value="">Todo lo que no cuadra ({pendientes})</option>
          {Object.entries(QUE_REVISAR_INV).map(([k, t]) => <option key={k} value={k}>{t} ({cuenta(k)})</option>)}
        </select>
        <input aria-label="Buscar" placeholder="Buscar producto, SKU, código o fabricante" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
        <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={conExistencia} onChange={e => setConExistencia(e.target.checked)} /> Solo con existencia</label>
        <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={ocultar} onChange={e => setOcultar(e.target.checked)} /> Ocultar los ya guardados</label>
        <button className="btn ghost" onClick={() => { setHechos({}); cargar() }}>Actualizar</button>
      </div>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 10px' }}>
        Foto de referencia · datos de hoy · datos corregidos. En rojo lo que no cuadra. Corrige y Guardar: el producto queda corregido en todas las sucursales (el precio entra al catálogo con histórico)
        y el renglón queda revisado. La existencia no se cambia aquí: se ajusta con Conteo / merma.
      </p>
      {error && <div className="card" style={{ color: 'var(--red)', marginBottom: 10 }}>{error}</div>}
      {crudas === null ? <LoadingSpinner /> : !filas.length
        ? <div className="card"><EmptyState title="Nada por revisar" description={todas.length ? 'Ningún producto cumple el filtro elegido.' : 'El inventario de esta selección no tiene conflictos.'} /></div>
        : <div style={{ display: 'grid', gap: 10 }}>
          {filas.slice(0, pagina * POR_PAGINA).map(x => <Renglon key={x.id} x={x} esAdmin={esAdmin} catalogos={catalogos} onGuardado={guardado} hecho={!!hechos[x.id]} />)}
          {filas.length > pagina * POR_PAGINA && <button className="btn o" onClick={() => setPagina(p => p + 1)}>Ver {Math.min(POR_PAGINA, filas.length - pagina * POR_PAGINA)} más (faltan {filas.length - pagina * POR_PAGINA})</button>}
        </div>}
      <datalist id="ri-marcas">{distintos('marca').map(v => <option key={v} value={v} />)}</datalist>
      <datalist id="ri-tallas">{opcionesFrecuentes(prods.map(p => p.talla)).map(v => <option key={v} value={v} />)}</datalist>
      <datalist id="ri-colores">{opcionesFrecuentes(prods.map(p => p.color)).map(v => <option key={v} value={v} />)}</datalist>
    </div>
  )
}
