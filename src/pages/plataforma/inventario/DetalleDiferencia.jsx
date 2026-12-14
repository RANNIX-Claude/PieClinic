// Detalle de un renglón de la Matriz de productos por sucursal (pedido del dueño, 2026-12-14).
// 1) DetalleDiferencia: al dar clic en un producto se ven los REGISTROS INVOLUCRADOS (una captura por sucursal): quién capturó,
//    cuándo, el precio que capturó, piezas y existencia, y en qué difiere contra los demás.
// 2) FichaRegistro: al dar clic en un registro se abre en formato de captura con las DOS fotografías (frente y atrás) en grande,
//    junto al código de barras y al precio, para validar a ojo el código y el precio contra la etiqueta. Anterior / siguiente sin cerrar.
// 3) Corregir ahí mismo (migraciones 431–432): «Editar registro» cambia precio y piezas de ESA captura (invm_captura_corregir, mientras el
//    inventario de la sucursal no se haya aplicado); «Editar producto» abre el editor del catálogo (código de barras, SKU, nombre, marca…);
//    «Eliminar registro» (solo administrador, con motivo) borra la captura con inv_captura_eliminar y deja copia en la bitácora.
// Los datos salen de inv_matriz_productos o invm_precios_diferencias (sedes[]: precio, piezas, capturo, fecha, foto, foto_atras, captura_id).
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, Camera, ChevronLeft, ChevronRight, ExternalLink, Pencil, Trash2 } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { usePermiso } from '../../../lib/permisos'
import { EditorProducto } from '../../comercial/Catalogo'
import { msgError } from './comun'
import Modal from '../../../components/ui/Modal'
import { moneda, fechaHora } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { discrepancia, precioReferencia } from '../../../lib/plataforma/saneamiento'

const num = v => (v == null || v === '' ? null : Number(v))
const ROJO = 'var(--red, #b91c1c)'
const corto = n => String(n ?? '').replace(/^Pie Clinic\s*/i, '')
const valor = v => (v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))

/** Registros involucrados de un renglón: una entrada por captura, con el nombre de la sucursal y si su precio difiere. */
export function registrosDe(f, sedesNombre) {
  const ref = precioReferencia(f)
  const d = discrepancia(f)
  return (f.sedes ?? []).map((s, i) => {
    const p = num(s.precio)
    return {
      ...s, clave: `${s.sede_id}-${i}`, sucursal: corto(sedesNombre?.[s.sede_id] ?? s.sede ?? 'Sucursal'),
      difiere: !!d && p > 0 && p !== ref, sinPrecio: !(p > 0), vsRef: p > 0 && ref > 0 ? Math.round((p - ref) * 100) / 100 : null,
    }
  }).sort((a, b) => String(a.fecha ?? '').localeCompare(String(b.fecha ?? '')))
}

function Foto({ titulo, path }) {
  const [url, setUrl] = useState(null)
  const [estado, setEstado] = useState(path ? 'cargando' : 'sin')
  useEffect(() => {
    let vivo = true
    setUrl(null); setEstado(path ? 'cargando' : 'sin')
    if (path) urlFirmada(BUCKETS.invMovil, path, 600).then(u => { if (vivo) { setUrl(u); setEstado(u ? 'ok' : 'error') } })
    return () => { vivo = false }
  }, [path])
  return (
    <figure style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <figcaption style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, fontWeight: 700 }}>
        {titulo}
        {url && <a href={url} target="_blank" rel="noopener noreferrer" className="btn sm o"><ExternalLink size={13} style={{ verticalAlign: -2 }} /> Abrir</a>}
      </figcaption>
      <div style={{ background: '#f3f4f6', border: '1px solid var(--border, #e5e7eb)', borderRadius: 8, minHeight: 260, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {estado === 'ok' && <a href={url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', width: '100%' }}><img src={url} alt={titulo} style={{ display: 'block', width: '100%', maxHeight: 460, objectFit: 'contain' }} /></a>}
        {estado === 'cargando' && <span style={{ fontSize: 12, color: 'var(--muted)' }}>Cargando foto…</span>}
        {estado === 'sin' && <span style={{ fontSize: 12, color: 'var(--muted)' }}><Camera size={14} style={{ verticalAlign: -2 }} /> No se tomó esta foto</span>}
        {estado === 'error' && <span style={{ fontSize: 12, color: ROJO }}>No se pudo abrir la foto</span>}
      </div>
    </figure>
  )
}

/** Ficha de UN registro (captura de una sucursal) en formato de captura, con las dos fotos para validar código y precio. */
export function FichaRegistro({ f, r, lista, onCambiar, onCerrar, onCorregido }) {
  const esAdmin = usePermiso('inventario.autorizar')
  const [modo, setModo] = useState(null)        // null | 'editar' | 'eliminar' | 'producto'
  const [precio, setPrecio] = useState('')
  const [piezas, setPiezas] = useState('')
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => { setModo(null); setPrecio(num(r.precio) > 0 ? String(num(r.precio)) : ''); setPiezas(r.piezas != null ? String(num(r.piezas)) : ''); setMotivo('') }, [r.clave])   // eslint-disable-line react-hooks/exhaustive-deps
  const abierto = !r.conteo_estado || ['borrador', 'capturado'].includes(r.conteo_estado)
  const puedeCorregir = esAdmin && !!r.captura_id && abierto
  const guardar = async () => {
    const cambios = {}
    if (precio !== (num(r.precio) > 0 ? String(num(r.precio)) : '')) cambios.precio = precio === '' ? null : Number(precio)
    if (piezas !== (r.piezas != null ? String(num(r.piezas)) : '')) cambios.cantidad = Number(piezas)
    if (!Object.keys(cambios).length) return setModo(null)
    if (cambios.precio != null && !(cambios.precio > 0)) return toast.error('El precio debe ser mayor que cero')
    if (cambios.cantidad != null && !(cambios.cantidad >= 0)) return toast.error('Las piezas deben ser cero o más')
    setOcupado(true)
    const { error } = await rpc('invm_captura_corregir', { p_captura: r.captura_id, p_cambios: cambios })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(`Registro de ${r.sucursal} corregido (queda en la bitácora)`)
    onCorregido?.()
  }
  const eliminar = async () => {
    setOcupado(true)
    const { error } = await rpc('inv_captura_eliminar', { p_captura: r.captura_id, p_motivo: motivo })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(`Registro de ${r.sucursal} eliminado (copia en la bitácora)`)
    onCorregido?.()
  }
  const i = lista.findIndex(x => x.clave === r.clave)
  const ir = d => { const sig = lista[i + d]; if (sig) onCambiar(sig) }
  const otros = lista.filter(x => x.clave !== r.clave)
  const incs = Array.isArray(r.inconsistencias) ? r.inconsistencias : []
  const dato = (t, v, estilo) => <div><dt style={{ fontSize: 11, color: 'var(--muted)' }}>{t}</dt><dd style={{ margin: 0, ...estilo }}>{v}</dd></div>
  return (
    <Modal open onClose={onCerrar} size="wide" title={`${f.nombre} · ${r.sucursal}`}
      footer={<div style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', justifyContent: 'space-between' }}>
        <button className="btn o" disabled={i <= 0} onClick={() => ir(-1)}><ChevronLeft size={16} style={{ verticalAlign: -3 }} /> Anterior</button>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Registro {i + 1} de {lista.length}</span>
        <button className="btn o" disabled={i < 0 || i >= lista.length - 1} onClick={() => ir(1)}>Siguiente <ChevronRight size={16} style={{ verticalAlign: -3 }} /></button>
      </div>}>
      {esAdmin && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <button className="btn sm" disabled={!puedeCorregir} onClick={() => setModo(m => m === 'editar' ? null : 'editar')}><Pencil size={13} /> Editar registro</button>
        <button className="btn sm o" onClick={() => setModo('producto')}><Pencil size={13} /> Editar producto (código, SKU, nombre…)</button>
        <button className="btn sm o" style={{ color: ROJO }} disabled={!puedeCorregir} onClick={() => setModo(m => m === 'eliminar' ? null : 'eliminar')}><Trash2 size={13} /> Eliminar registro</button>
        {!r.captura_id ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>Actualice la base (migración 431) para corregir desde aquí.</span>
          : !abierto ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>El inventario de esta sucursal ya se aplicó: se corrige con un ajuste de inventario.</span> : null}
      </div>}
      {modo === 'editar' && <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ fontSize: 13 }}>Precio correcto<input inputMode="decimal" value={precio} onChange={e => setPrecio(e.target.value)} style={{ display: 'block', width: 130 }} /></label>
        <label style={{ fontSize: 13 }}>Piezas<input inputMode="numeric" value={piezas} onChange={e => setPiezas(e.target.value)} style={{ display: 'block', width: 90 }} /></label>
        <button className="btn" disabled={ocupado} onClick={guardar}>Guardar corrección</button>
        <button className="btn o" onClick={() => setModo(null)}>Cancelar</button>
        <span style={{ fontSize: 12, color: 'var(--muted)', flexBasis: '100%' }}>Cambia solo lo que capturó {r.sucursal}. Para dejar un precio único en todas las sucursales use «Fijar precio correcto».</span>
      </div>}
      {modo === 'eliminar' && <div role="alert" className="card" style={{ marginBottom: 12, border: '1px solid #fca5a5', background: '#fef2f2' }}>
        <b style={{ color: ROJO }}>¿Eliminar el registro de {r.sucursal}?</b>
        <div style={{ fontSize: 13, margin: '4px 0 8px' }}>Se borra lo que capturó {r.capturo ?? 'la sucursal'} ({num(r.piezas)} pzas a {r.sinPrecio ? 'sin precio' : moneda(r.precio)}) y su precio propuesto. El producto sigue en el catálogo. Queda copia completa en la bitácora.</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input aria-label="Motivo" placeholder="Motivo (obligatorio): duplicado, producto equivocado…" value={motivo} onChange={e => setMotivo(e.target.value)} style={{ flex: 1, minWidth: 240 }} />
          <button className="btn" style={{ background: ROJO, borderColor: ROJO }} disabled={ocupado || motivo.trim().length < 3} onClick={eliminar}>Sí, eliminar</button>
          <button className="btn o" onClick={() => setModo(null)}>Cancelar</button>
        </div>
      </div>}
      {modo === 'producto' && <EditorProducto productoId={f.id} onClose={() => setModo(null)} onListo={() => { setModo(null); onCorregido?.() }} />}

      <div className="card" style={{ marginBottom: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, alignItems: 'end' }}>
        <div><div style={{ fontSize: 11, color: 'var(--muted)' }}>Código de barras (catálogo)</div>
          <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 1, fontFamily: 'ui-monospace, monospace', wordBreak: 'break-all' }}>{f.codigo || f.sku || '—'}</div>
          <div style={{ fontSize: 11, color: 'var(--muted)' }}>compárelo con el de la foto de atrás</div></div>
        <div><div style={{ fontSize: 11, color: 'var(--muted)' }}>Precio que capturó {r.sucursal}</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: r.difiere || r.sinPrecio ? ROJO : undefined }}>{r.sinPrecio ? 'sin precio' : moneda(r.precio)}</div>
          {r.vsRef ? <div style={{ fontSize: 11, color: ROJO }}>{r.vsRef > 0 ? '+' : ''}{moneda(r.vsRef)} contra la referencia</div> : null}</div>
        <div><div style={{ fontSize: 11, color: 'var(--muted)' }}>Precio de catálogo</div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{num(f.precio_catalogo) > 0 ? moneda(f.precio_catalogo) : <span style={{ color: ROJO }}>sin precio</span>}</div></div>
        <div><div style={{ fontSize: 11, color: 'var(--muted)' }}>Lo que capturaron las otras sucursales</div>
          {otros.length ? otros.map(o => <div key={o.clave} style={{ fontSize: 13 }}>{o.sucursal}: <b style={{ color: o.difiere ? ROJO : undefined }}>{o.sinPrecio ? 'sin precio' : moneda(o.precio)}</b> <span style={{ color: 'var(--muted)', fontSize: 11 }}>({o.capturo ?? '—'})</span></div>)
            : <div style={{ fontSize: 13, color: 'var(--muted)' }}>Ninguna otra</div>}</div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginBottom: 14 }}>
        <Foto titulo="Foto de frente" path={r.foto} />
        <Foto titulo="Foto de atrás (etiqueta y código)" path={r.foto_atras} />
      </div>

      {incs.length > 0 && <div role="alert" style={{ border: '1px solid #fca5a5', background: '#fef2f2', borderRadius: 8, padding: 12, marginBottom: 14 }}>
        <div style={{ fontWeight: 700, color: ROJO, marginBottom: 6 }}><AlertTriangle size={15} style={{ verticalAlign: -3 }} /> Marcado al capturar: no cuadra con la etiqueta</div>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{incs.map((x, k) => <li key={k}>
          <b>{x.etiqueta ?? x.campo ?? 'Dato'}</b>{x.capturado !== undefined || x.esperado !== undefined ? <>: capturó {valor(x.capturado)} · etiqueta/sistema {valor(x.esperado)}</> : null}{x.mensaje ? ` — ${x.mensaje}` : ''}</li>)}</ul>
      </div>}

      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px 16px', margin: 0, fontSize: 13 }}>
        {dato('ID', f.folio ?? f.id)}
        {dato('Producto', f.nombre)}
        {f.nombre_original ? dato('Nombre original', f.nombre_original) : null}
        {dato('Marca / modelo', [f.marca, f.modelo].filter(Boolean).join(' · ') || '—')}
        {dato('Sucursal', r.sucursal)}
        {dato('Capturó', r.capturo ?? '—', { fontWeight: 700 })}
        {dato('Fecha y hora de captura', fechaHora(r.fecha))}
        {dato('Piezas contadas', num(r.piezas) ?? '—')}
        {dato('Existencia en sistema', r.existencia ?? '—')}
      </dl>
    </Modal>
  )
}

/** Detalle de un renglón: los registros involucrados y la diferencia. Clic en un registro → su ficha con fotos. */
export default function DetalleDiferencia({ f, sedesNombre, puedeFijar, onFijarPrecio, onCerrar, onCorregido }) {
  const lista = registrosDe(f, sedesNombre)
  const d = discrepancia(f)
  const directo = lista.length === 1   // un solo registro: el clic abre directo su cédula
  const [ficha, setFicha] = useState(directo ? lista[0] : null)
  const [editarProd, setEditarProd] = useState(false)
  const esAdmin = usePermiso('inventario.autorizar')
  if (ficha) return <FichaRegistro f={f} r={ficha} lista={lista} onCambiar={setFicha} onCerrar={() => (directo ? onCerrar() : setFicha(null))} onCorregido={() => { setFicha(null); onCorregido?.() }} />
  if (editarProd) return <EditorProducto productoId={f.id} onClose={() => setEditarProd(false)} onListo={() => { setEditarProd(false); onCorregido?.() }} />
  return (
    <Modal open onClose={onCerrar} size="wide" title="Registros involucrados" footer={<>
      <button className="btn o" onClick={onCerrar}>Cerrar</button>
      {esAdmin && <button className="btn o" onClick={() => setEditarProd(true)}>Editar producto</button>}
      {puedeFijar && onFijarPrecio && <button className="btn" onClick={() => onFijarPrecio(f)}>Fijar precio correcto</button>}
    </>}>
      <p style={{ marginTop: 0 }}><b>{f.nombre}</b><br />
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>{f.folio ?? f.id} · código {f.codigo || f.sku || 'sin código'} · {[f.marca, f.modelo].filter(Boolean).join(' ') || 'sin marca'} · catálogo {num(f.precio_catalogo) > 0 ? moneda(f.precio_catalogo) : 'sin precio'}</span></p>
      {d ? <div role="alert" style={{ border: '1px solid #fca5a5', background: '#fef2f2', borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 }}>
        <AlertTriangle size={14} style={{ verticalAlign: -2, color: ROJO }} /> <b style={{ color: ROJO }}>Precios distintos:</b> {d.precios.map(p => moneda(p)).join(' · ')} — diferencia <b>{moneda(d.dif)}</b> ({d.pct} %). El precio es del producto: uno de estos registros está mal.
      </div> : <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>Sin diferencia de precio entre sucursales.</div>}
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
        <thead><tr style={{ textAlign: 'left', color: 'var(--muted)' }}><th>Sucursal</th><th>Capturó</th><th>Fecha y hora</th><th style={{ textAlign: 'right' }}>Precio capturado</th><th style={{ textAlign: 'right' }}>Diferencia</th><th style={{ textAlign: 'right' }}>Piezas</th><th style={{ textAlign: 'right' }}>Existencia</th><th>Fotos</th><th /></tr></thead>
        <tbody>{lista.map(r => (
          <tr key={r.clave} onClick={() => setFicha(r)} style={{ borderTop: '1px solid var(--border, #e5e7eb)', cursor: 'pointer', background: r.difiere ? 'rgba(220,38,38,.06)' : undefined }}>
            <td><b>{r.sucursal}</b></td>
            <td>{r.capturo ?? '—'}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{fechaHora(r.fecha)}</td>
            <td style={{ textAlign: 'right', fontWeight: 700, color: r.difiere || r.sinPrecio ? ROJO : undefined }}>{r.sinPrecio ? 'sin precio' : moneda(r.precio)}</td>
            <td style={{ textAlign: 'right', color: r.vsRef ? ROJO : 'var(--muted)' }}>{r.vsRef ? `${r.vsRef > 0 ? '+' : ''}${moneda(r.vsRef)}` : '—'}</td>
            <td style={{ textAlign: 'right' }}>{num(r.piezas) ?? '—'}</td>
            <td style={{ textAlign: 'right' }}>{r.existencia ?? '—'}</td>
            <td>{[r.foto && 'frente', r.foto_atras && 'atrás'].filter(Boolean).join(' · ') || <span style={{ color: ROJO }}>sin foto</span>}</td>
            <td><button className="btn sm o" onClick={e => { e.stopPropagation(); setFicha(r) }}>Ver registro</button></td>
          </tr>))}</tbody>
      </table></div>
      {!lista.length && <div style={{ textAlign: 'center', color: 'var(--muted)' }}>Este producto no tiene capturas en sucursal.</div>}
      <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 0 }}>La diferencia es contra el precio de referencia ({precioReferencia(f) ? moneda(precioReferencia(f)) : 'sin referencia'}: el de catálogo o, si no hay, el que más se repite). Dé clic en un registro para ver sus dos fotografías y validar código y precio.</p>
    </Modal>
  )
}
