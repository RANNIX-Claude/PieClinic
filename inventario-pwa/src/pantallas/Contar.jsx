// Contar: escanear (o teclear) el código → hoja con piezas contadas, precio visto en el anaquel (queda como PROPUESTA) y FOTO obligatoria → Guardar.
// Producto que no existe → «Producto nuevo» (provisional). Todo va por las funciones invm_* (sin costos, solo tu sucursal). A ciegas si Administración lo pidió.
import { useCallback, useEffect, useState } from 'react'
import { rpc } from '../../../src/lib/api.js'
import { urlFirmada, BUCKETS } from '../../../src/lib/urlFirmada.js'
import { subirFotoMovil } from '../../../src/lib/plataforma/fotoInventarioMovil.js'
import { limpiarCodigo, validarCaptura, precioDifiere } from '../../../src/lib/plataforma/inventarioMovil.js'
import EscanerCamara from '../../../src/components/ui/EscanerCamara.jsx'

const moneda = n => (n == null ? '—' : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }))

export default function Contar() {
  const [ctx, setCtx] = useState(null)
  const [errCtx, setErrCtx] = useState(null)
  const [recientes, setRecientes] = useState([])
  const [codigo, setCodigo] = useState('')
  const [camara, setCamara] = useState(false)
  const [hoja, setHoja] = useState(null)
  const [aviso, setAviso] = useState(null)       // { tipo: 'ok'|'rojo', texto }
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(async () => {
    const c = await rpc('invm_contexto')
    if (c.error) { setErrCtx(c.error.message); return }
    setCtx(c.data); setErrCtx(null)
    setRecientes((await rpc('invm_mis_capturas', { p_limite: 30 })).data ?? [])
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const abrir = async texto => {
    const c = limpiarCodigo(texto); if (!c || hoja) return
    setAviso(null)
    const r = await rpc('invm_buscar', { p_codigo: c })
    if (r.error) return setAviso({ tipo: 'rojo', texto: r.error.message })
    setCamara(false)
    if (!r.data) return setHoja({ nuevo: true, codigo: c, nombre: '', cantidad: '1', precio: '', archivo: null })
    const d = r.data
    setHoja({ nuevo: false, codigo: c, id: d.id, nombre: d.nombre, precioLista: d.precio_lista, existenciaSistema: d.existencia_sistema, ciego: d.ciego,
      cantidad: d.ya_contado != null ? String(Number(d.ya_contado)) : '1', precio: d.precio_observado != null ? String(Number(d.precio_observado)) : '', fotoPath: d.foto_path ?? null, archivo: null })
  }
  const guardar = async () => {
    const h = hoja
    const err = validarCaptura({ cantidad: h.cantidad, precio: h.precio, foto: h.archivo || h.fotoPath }) || (h.nuevo && !h.nombre.trim() ? 'Escribe el nombre del producto.' : null)
    if (err) return setAviso({ tipo: 'rojo', texto: err })
    setGuardando(true); setAviso(null)
    try {
      let ruta = h.fotoPath ?? null
      if (h.archivo) ruta = await subirFotoMovil(h.archivo, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' })
      const precio = h.precio === '' ? null : Number(h.precio)
      const r = h.nuevo
        ? await rpc('invm_producto_nuevo', { p_codigo: h.codigo, p_nombre: h.nombre.trim(), p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta })
        : await rpc('invm_guardar', { p_producto: h.id, p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta })
      if (r.error) throw new Error(r.error.message)
      setAviso({ tipo: 'ok', texto: h.nuevo ? 'Producto nuevo guardado.' : r.data?.precio_en_revision ? 'Guardado. El precio quedó en revisión.' : 'Guardado.' })
      setHoja(null); await cargar()
    } catch (e) { setAviso({ tipo: 'rojo', texto: e.message || 'No se pudo guardar. Revisa tu conexión y vuelve a intentar.' }) }
    setGuardando(false)
  }

  if (!ctx && !errCtx) return <p className="hint">Cargando…</p>
  if (errCtx) return <div className="card"><h3>Todavía no puedes contar</h3><p className="hint">{errCtx}</p><button className="btn o" onClick={cargar}>Reintentar</button></div>

  return (<>
    <h2>{ctx.sede_nombre}</h2>
    <p className="hint">{ctx.contados} productos contados · {ctx.con_foto} con foto{ctx.ciego ? ' · conteo a ciegas' : ''}</p>
    {aviso && <div className={`aviso ${aviso.tipo}`} role="status">{aviso.texto}</div>}
    <button className={`btn bloque ${camara ? 'rojo' : ''}`} style={{ minHeight: 68, fontSize: 20 }} onClick={() => setCamara(v => !v)}>{camara ? 'Apagar cámara' : '📷 Escanear código'}</button>
    {camara && !hoja && <EscanerCamara onCodigo={abrir} onError={m => { setAviso({ tipo: 'rojo', texto: m }); setCamara(false) }} />}
    <form onSubmit={e => { e.preventDefault(); const c = codigo; setCodigo(''); abrir(c) }} style={{ display: 'flex', gap: 8, marginTop: 10 }}>
      <input value={codigo} onChange={e => setCodigo(e.target.value)} placeholder="Código, SKU o lector" aria-label="Código del producto" />
      <button className="btn" type="submit" style={{ width: 110 }}>Buscar</button>
    </form>
    <button className="btn o bloque" style={{ marginTop: 10 }} onClick={() => setHoja({ nuevo: true, codigo: `INT-${Date.now().toString(36).toUpperCase()}`, nombre: '', cantidad: '1', precio: '', archivo: null })}>Producto sin código</button>

    <h3 style={{ marginTop: 18 }}>Lo último que contaste</h3>
    {!recientes.length ? <p className="hint">Aún no has contado nada. Escanea un producto para empezar.</p> : (
      <div className="lista-cap">{recientes.map(c => (
        <div key={c.id} className="card"><b>{c.producto}</b>{c.provisional && <span className="chip a" style={{ marginLeft: 6 }}>nuevo</span>}
          <div className="sub">{Number(c.cantidad)} pzas{c.precio_observado != null ? ` · precio visto ${moneda(c.precio_observado)}` : ''}{c.foto_path ? ' · con foto' : ' · sin foto'}</div></div>))}</div>)}

    {hoja && <Hoja hoja={hoja} setHoja={setHoja} aviso={aviso} guardando={guardando} onGuardar={guardar} onCerrar={() => { setHoja(null); setAviso(null) }} />}
  </>)
}

function Hoja({ hoja, setHoja, aviso, guardando, onGuardar, onCerrar }) {
  const [vista, setVista] = useState(null)
  useEffect(() => {
    let url = null
    if (hoja.archivo) { url = URL.createObjectURL(hoja.archivo); setVista(url) }
    else if (hoja.fotoPath) urlFirmada(BUCKETS.invMovil, hoja.fotoPath, 600).then(setVista)
    else setVista(null)
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [hoja.archivo, hoja.fotoPath])
  const cambio = k => e => setHoja({ ...hoja, [k]: e.target.value })
  const paso = d => setHoja({ ...hoja, cantidad: String(Math.max(0, (Number(hoja.cantidad) || 0) + d)) })
  const dif = !hoja.nuevo && hoja.precio !== '' && precioDifiere(hoja.precio, hoja.precioLista)
  return (
    <div className="hoja" role="dialog" aria-modal="true" aria-label="Captura de producto">
      <div className="fila sp" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          {hoja.nuevo
            ? <><span className="chip a">PRODUCTO NUEVO · {hoja.codigo}</span><input value={hoja.nombre} onChange={cambio('nombre')} placeholder="Nombre del producto" aria-label="Nombre del producto" style={{ marginTop: 8 }} /></>
            : <><h2>{hoja.nombre}</h2><div className="sub">{hoja.ciego ? 'Cuenta a ciegas: no se muestra lo registrado.' : `En el sistema: ${Number(hoja.existenciaSistema ?? 0)} pzas`} · Precio actual: {hoja.precioLista != null ? moneda(hoja.precioLista) : 'sin precio'}</div></>}
        </div>
        <button className="btn sm o" onClick={onCerrar} aria-label="Cerrar" style={{ marginLeft: 8 }}>✕</button>
      </div>
      {aviso && <div className={`aviso ${aviso.tipo}`} style={{ marginTop: 10 }} role="alert">{aviso.texto}</div>}

      <label>Piezas que hay</label>
      <div className="fila">
        <button className="btn o" style={{ width: 64 }} onClick={() => paso(-1)} aria-label="Menos">−</button>
        <input className="num-giga" value={hoja.cantidad} onChange={cambio('cantidad')} inputMode="decimal" aria-label="Piezas" />
        <button className="btn" style={{ width: 64 }} onClick={() => paso(1)} aria-label="Más">+</button>
      </div>
      <label>Precio que ves en el anaquel <span className="hint">(opcional)</span></label>
      <input value={hoja.precio} onChange={cambio('precio')} inputMode="decimal" placeholder="$" aria-label="Precio visto" />
      {dif && <div className="aviso" style={{ marginTop: 6 }}>Es distinto al precio actual: queda como propuesta y Administración lo aprueba.</div>}

      <label>Foto del producto</label>
      {vista && <img src={vista} alt="Foto del producto" style={{ width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 10, background: '#e5e5ea', marginBottom: 8 }} />}
      <label className="btn o bloque" style={{ cursor: 'pointer', margin: 0 }}>{vista ? 'Cambiar foto' : '📸 Tomar foto'}
        <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) setHoja({ ...hoja, archivo: f }) }} /></label>
      <button className="btn bloque" disabled={guardando} onClick={onGuardar} style={{ marginTop: 20 }}>{guardando ? 'Guardando…' : 'Guardar'}</button>
    </div>
  )
}
