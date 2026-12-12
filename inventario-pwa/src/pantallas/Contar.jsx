// Contar: escanear (o teclear) el código → hoja con piezas contadas, precio visto en el anaquel (queda como PROPUESTA) y FOTO obligatoria → Guardar.
// Producto que no existe → «Producto nuevo» (provisional). Todo va por las funciones invm_* (sin costos, solo tu sucursal). A ciegas si Administración lo pidió.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { rpc } from '../../../src/lib/api.js'
import { urlFirmada, BUCKETS } from '../../../src/lib/urlFirmada.js'
import { subirFotoMovil } from '../../../src/lib/plataforma/fotoInventarioMovil.js'
import { limpiarCodigo, validarCaptura, precioDifiere } from '../../../src/lib/plataforma/inventarioMovil.js'
import { leerFotoProducto, combinarLecturas } from '../../../src/lib/ocrProducto.js'
import EscanerCamara from '../../../src/components/ui/EscanerCamara.jsx'
import { esErrorDeRed, recientesConPendientes } from '../../../src/lib/plataforma/catalogoLocal.js'
import { guardarKV, leerKV, descargarCatalogo, catalogoVencido, infoCatalogo, buscarLocal, encolar, listaCola, descartar, sincronizar, alCambiarCola } from '../sinConexion.js'
import BandaSinConexion from './BandaSinConexion.jsx'

const moneda = n => (n == null ? '—' : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }))

const transitorio = m => /HTTP 5\d\d|Failed to fetch|NetworkError|Load failed|network|timeout|tiempo/i.test(String(m || ''))
const fallaDeRed = e => esErrorDeRed(e?.message) || /Falló la conexión/i.test(String(e?.message ?? ''))
const mensajeAmable = m => (transitorio(m) ? 'Falló la conexión con el servidor. Revisa tu señal y vuelve a intentar; no se perdió lo capturado.' : m)
// Reintenta (hasta 3 veces) cuando el fallo es de red o del servidor; funciona con funciones que devuelven {error} o que lanzan.
async function conReintento(fn) {
  let ultimo
  for (let i = 0; i < 3; i++) {
    try { const r = await fn(); if (!(r && r.error && transitorio(r.error.message))) return r; ultimo = r } catch (e) { if (!transitorio(e.message)) throw e; ultimo = { error: { message: e.message } } }
    await new Promise(ok => setTimeout(ok, 1200 * (i + 1)))
  }
  if (ultimo?.error) return ultimo
  throw new Error('Falló la conexión')
}

export default function Contar() {
  const [ctx, setCtx] = useState(null)
  const [errCtx, setErrCtx] = useState(null)
  const [servidor, setServidor] = useState([])   // lo último que contaste, según el servidor
  const [cola, setCola] = useState([])           // capturas guardadas en el celular que aún no se envían
  const recientes = useMemo(() => recientesConPendientes(servidor, cola), [servidor, cola])
  const ctxRef = useRef(null)
  const [codigo, setCodigo] = useState('')
  const [camara, setCamara] = useState(false)
  const [hoja, setHoja] = useState(null)
  const [busqueda, setBusqueda] = useState(null)   // búsqueda por nombre para ligar el código escaneado a un producto existente
  const [pregunta, setPregunta] = useState(null)   // código que no existe: ¿se agrega como producto nuevo?
  const [aviso, setAviso] = useState(null)       // { tipo: 'ok'|'rojo', texto }
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(async () => {
    const sinSenal = async () => { const g = await leerKV('ctx'); if (g) { setCtx(g); ctxRef.current = g; setErrCtx(null); setServidor((await leerKV('recientes')) ?? []); return true } return false }
    if (navigator.onLine === false && await sinSenal()) return
    const c = await rpc('invm_contexto')
    if (c.error) { if (esErrorDeRed(c.error.message) && await sinSenal()) return; setErrCtx(c.error.message); return }
    setCtx(c.data); ctxRef.current = c.data; guardarKV('ctx', c.data); setErrCtx(null)
    const rc = (await rpc('invm_mis_capturas', { p_limite: 30 })).data ?? []
    setServidor(rc); guardarKV('recientes', rc)
    if (await catalogoVencido()) descargarCatalogo()   // el catálogo para trabajar sin señal se renueva solo
  }, [])
  useEffect(() => { cargar() }, [cargar])
  const refrescarCola = useCallback(async () => setCola(await listaCola()), [])
  const enviar = useCallback(async () => {
    if (navigator.onLine === false || !ctxRef.current) return null
    const r = await sincronizar(ctxRef.current)
    if (r.enviadas) { setAviso({ tipo: 'ok', texto: `Se enviaron ${r.enviadas} captura${r.enviadas === 1 ? '' : 's'} que estaban guardadas en el celular.` }); cargar() }
    return r
  }, [cargar])
  useEffect(() => {
    refrescarCola(); const off = alCambiarCola(refrescarCola)
    const alVolver = () => { enviar(); cargar() }
    window.addEventListener('online', alVolver)
    const t = setInterval(enviar, 30000); const primero = setTimeout(enviar, 2500)
    return () => { off(); window.removeEventListener('online', alVolver); clearInterval(t); clearTimeout(primero) }
  }, [refrescarCola, enviar, cargar])

  const abrir = async texto => {
    const c = limpiarCodigo(texto); if (!c || hoja) return
    setAviso(null)
    if (cola.some(q => q.tipo === 'nuevo' && q.params.p_codigo === c)) { setCamara(false); return setAviso({ tipo: 'info', texto: 'Ese producto ya lo capturaste como nuevo y está guardado en el celular: se enviará solo con la señal.' }) }
    let d = null, sinSenal = navigator.onLine === false
    if (!sinSenal) {
      const r = await rpc('invm_buscar', { p_codigo: c })
      if (r.error) { if (esErrorDeRed(r.error.message)) sinSenal = true; else return setAviso({ tipo: 'rojo', texto: r.error.message }) } else d = r.data
    }
    if (sinSenal) {   // sin señal: se reconoce con el catálogo guardado en el celular
      setCamara(false)
      if (!(await infoCatalogo())) return setAviso({ tipo: 'rojo', texto: 'Sin señal y este celular aún no tiene el catálogo. Conéctate una vez para bajarlo.' })
      const l = await buscarLocal(c)
      if (!l) return setPregunta({ codigo: c, sinSenal: true })
      const prev = cola.find(q => q.tipo === 'guardar' && q.producto === l.i)
      return setHoja({ nuevo: false, codigo: c, id: l.i, nombre: l.n, precioLista: l.p, existenciaSistema: null, ciego: true, sinSenal: true,
        cantidad: prev ? String(prev.cantidad) : '1', precio: prev?.precio != null ? String(prev.precio) : '', fotoPath: prev?.params?.p_foto_path ?? null, archivo: prev?.foto ?? null })
    }
    setCamara(false)
    if (!d) return setPregunta({ codigo: c })
    setHoja({ nuevo: false, codigo: c, id: d.id, nombre: d.nombre, precioLista: d.precio_lista, existenciaSistema: d.existencia_sistema, ciego: d.ciego,
      cantidad: d.ya_contado != null ? String(Number(d.ya_contado)) : '1', precio: d.precio_observado != null ? String(Number(d.precio_observado)) : '', fotoPath: d.foto_path ?? null, archivo: null })
  }
  const ligar = async p => {
    const codigo = busqueda.codigo
    const r = await conReintento(() => rpc('invm_ligar_codigo', { p_producto: p.id, p_codigo: codigo }))
    if (r.error) return setBusqueda(b => ({ ...b, error: mensajeAmable(r.error.message) }))
    setBusqueda(null); setPregunta(null); setAviso({ tipo: 'ok', texto: `Código ligado a «${p.nombre}».` })
    await abrir(codigo)
  }
  // Guarda la captura en el celular (sin señal o con la señal caída): se envía sola al volver la conexión.
  const aCola = async (h, precio) => {
    const cantidad = Number(h.cantidad)
    if (h.nuevo) await encolar({ tipo: 'nuevo', nombre: h.nombre.trim(), cantidad, precio, foto: h.archivo, fotoAtras: h.archivoAtras,
      params: { p_codigo: h.codigo, p_nombre: h.nombre.trim(), p_cantidad: cantidad, p_precio: precio, p_talla: h.talla?.trim() || null, p_color: h.color?.trim() || null, p_modelo: h.modelo?.trim() || null, p_descripcion: h.descripcion?.trim() || null, p_ancho: h.ancho ? Number(h.ancho) : null, p_alto: h.alto ? Number(h.alto) : null } })
    else {
      for (const q of cola) if (q.tipo === 'guardar' && q.producto === h.id && !q.error) await descartar(q.id)   // la última captura del producto reemplaza a la anterior
      await encolar({ tipo: 'guardar', producto: h.id, nombre: h.nombre, cantidad, precio, foto: h.archivo, params: { p_producto: h.id, p_cantidad: cantidad, p_precio: precio, p_foto_path: h.fotoPath ?? null } })
    }
    setAviso({ tipo: 'ok', texto: 'Guardado en tu celular. Se enviará solo cuando haya señal.' }); setHoja(null)
  }
  const guardar = async () => {
    const h = hoja
    const err = validarCaptura({ cantidad: h.cantidad, precio: h.precio, foto: h.archivo || h.fotoPath }) || (h.nuevo && !h.nombre.trim() ? 'Escribe el nombre del producto.' : null) || (h.nuevo && !(h.archivoAtras || h.fotoAtrasPath) ? 'Toma también la foto de atrás del producto (etiqueta con talla, color y precio).' : null)
    if (err) return setAviso({ tipo: 'rojo', texto: err })
    setGuardando(true); setAviso(null)
    const precio = h.precio === '' ? null : Number(h.precio)
    try {
      if (navigator.onLine === false) { await aCola(h, precio); setGuardando(false); return }
      let ruta = h.fotoPath ?? null
      if (h.archivo) { ruta = await conReintento(() => subirFotoMovil(h.archivo, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' })); if (ruta?.error) throw new Error(ruta.error.message) }
      let rutaAtras = h.fotoAtrasPath ?? null
      if (h.nuevo && h.archivoAtras) { rutaAtras = await conReintento(() => subirFotoMovil(h.archivoAtras, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' })); if (rutaAtras?.error) throw new Error(rutaAtras.error.message) }
      // Un error de red o del servidor (HTTP 5xx, p. ej. 520) puede llegar DESPUÉS de que se guardó: se reintenta solo, y si el reintento dice «ya existe» es que el primer intento sí entró.
      let reintentos = 0
      const r = h.nuevo
        ? await conReintento(() => { reintentos++; return rpc('invm_producto_nuevo', { p_codigo: h.codigo, p_nombre: h.nombre.trim(), p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta, p_talla: h.talla?.trim() || null, p_color: h.color?.trim() || null, p_foto_atras_path: rutaAtras, p_modelo: h.modelo?.trim() || null, p_descripcion: h.descripcion?.trim() || null, p_ancho: h.ancho ? Number(h.ancho) : null, p_alto: h.alto ? Number(h.alto) : null }) })
        : await conReintento(() => rpc('invm_guardar', { p_producto: h.id, p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta }))
      if (r.error && !(h.nuevo && reintentos > 1 && /ya existe/i.test(r.error.message || ''))) throw new Error(mensajeAmable(r.error.message))
      setAviso({ tipo: 'ok', texto: h.nuevo ? 'Producto nuevo guardado.' : r.data?.precio_en_revision ? 'Guardado. El precio quedó en revisión.' : 'Guardado.' })
      setHoja(null); await cargar()
    } catch (e) {
      if (fallaDeRed(e)) { try { await aCola(h, precio) } catch { setAviso({ tipo: 'rojo', texto: 'No se pudo guardar ni en el celular. Revisa el espacio del teléfono.' }) } }
      else setAviso({ tipo: 'rojo', texto: e.message || 'No se pudo guardar. Revisa tu conexión y vuelve a intentar.' })
    }
    setGuardando(false)
  }

  if (!ctx && !errCtx) return <p className="hint">Cargando…</p>
  if (errCtx) return <div className="card"><h3>Todavía no puedes contar</h3><p className="hint">{errCtx}</p><button className="btn o" onClick={cargar}>Reintentar</button></div>

  return (<>
    <h2>{ctx.sede_nombre}</h2>
    <p className="hint">{ctx.contados} productos contados · {ctx.con_foto} con foto{ctx.ciego ? ' · conteo a ciegas' : ''}</p>
    <BandaSinConexion cola={cola} onEnviar={async () => { const r = await enviar(); await refrescarCola(); return r }} onDescartar={async id => { await descartar(id) }} />
    {aviso && <div className={`aviso ${aviso.tipo}`} role="status">{aviso.texto}</div>}
    <button className={`btn bloque ${camara ? 'rojo' : ''}`} style={{ minHeight: 68, fontSize: 20 }} onClick={() => setCamara(v => !v)}>{camara ? 'Apagar cámara' : '📷 Escanear código'}</button>
    {camara && !hoja && !pregunta && <EscanerCamara onCodigo={abrir} onError={m => { setAviso({ tipo: 'rojo', texto: m }); setCamara(false) }} />}
    <form onSubmit={e => { e.preventDefault(); const c = codigo; setCodigo(''); abrir(c) }} style={{ display: 'flex', gap: 8, marginTop: 10 }}>
      <input value={codigo} onChange={e => setCodigo(e.target.value)} placeholder="Código, SKU o lector" aria-label="Código del producto" />
      <button className="btn" type="submit" style={{ width: 110 }}>Buscar</button>
    </form>
    <button className="btn o bloque" style={{ marginTop: 10 }} onClick={() => setHoja({ nuevo: true, codigo: `INT-${Date.now().toString(36).toUpperCase()}`, nombre: '', talla: '', color: '', cantidad: '1', precio: '', archivo: null })}>Producto sin código</button>

    <h3 style={{ marginTop: 18 }}>Lo último que contaste</h3>
    {!recientes.length ? <p className="hint">Aún no has contado nada. Escanea un producto para empezar.</p> : (
      <div className="lista-cap">{recientes.map(c => (
        <div key={c.id} className="card"><b>{c.producto}</b>{c.provisional && <span className="chip a" style={{ marginLeft: 6 }}>nuevo</span>}{c.pendiente && <span className="chip" style={{ marginLeft: 6 }}>por enviar</span>}
          <div className="sub">{Number(c.cantidad)} pzas{c.precio_observado != null ? ` · importe ${moneda(Number(c.cantidad) * Number(c.precio_observado))}` : ''}{c.hora ? ` · ${new Date(c.hora).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}{c.precio_observado != null ? ` · precio visto ${moneda(c.precio_observado)}` : ''}{c.foto_path ? ' · con foto' : ' · sin foto'}</div></div>))}</div>)}

    {pregunta && (
      <div className="hoja" role="dialog" aria-modal="true" aria-label="Producto no encontrado" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <h2>El producto no existe</h2>
          <p className="hint">El código <b>{pregunta.codigo}</b> no está en el catálogo.</p>
          <p style={{ fontSize: 18, fontWeight: 700 }}>¿Deseas agregarlo como producto nuevo?</p>
          <button className="btn bloque" onClick={() => { setHoja({ nuevo: true, codigo: pregunta.codigo, nombre: '', talla: '', color: '', cantidad: '1', precio: '', archivo: null }); setPregunta(null) }}>Sí, agregarlo</button>
          {pregunta.sinSenal ? <p className="hint">Sin señal no se puede buscar por nombre. Si es un producto de la tienda, intenta con otro código o espera la señal.</p> : <button className="btn o bloque" style={{ marginTop: 10 }} onClick={() => setBusqueda({ codigo: pregunta.codigo, texto: '', lista: null })}>🔎 Ya existe: buscarlo por nombre</button>}
          <button className="btn o bloque" style={{ marginTop: 10 }} onClick={() => setPregunta(null)}>No</button>
        </div>
      </div>)}
    {busqueda && (
      <div className="hoja" role="dialog" aria-modal="true" aria-label="Buscar producto por nombre">
        <div className="card">
          <h2>Buscar por nombre</h2>
          <p className="hint">Al elegirlo se le agrega el código <b>{busqueda.codigo}</b> y sigues con el conteo.</p>
          <form onSubmit={async e => { e.preventDefault(); const r = await rpc('invm_buscar_nombre', { p_texto: busqueda.texto, p_limite: 15 }); setBusqueda(b => ({ ...b, lista: r.error ? [] : r.data ?? [], error: r.error?.message })) }} style={{ display: 'flex', gap: 8 }}>
            <input autoFocus value={busqueda.texto} onChange={e => setBusqueda(b => ({ ...b, texto: e.target.value }))} placeholder="Nombre, marca o ID (3 letras o más)" aria-label="Nombre del producto" />
            <button className="btn" type="submit" style={{ width: 100 }} disabled={busqueda.texto.trim().length < 3}>Buscar</button>
          </form>
          {busqueda.error && <div className="aviso rojo" role="alert">{busqueda.error}</div>}
          {busqueda.lista && !busqueda.lista.length && <p className="hint">No hay coincidencias. Prueba otra palabra o agrégalo como producto nuevo.</p>}
          {(busqueda.lista ?? []).map(p => (
            <button key={p.id} type="button" className="btn o bloque" style={{ textAlign: 'left', marginTop: 8, height: 'auto', padding: '10px 12px' }} onClick={() => ligar(p)}>
              <b>{p.nombre}</b><div className="hint" style={{ margin: 0 }}>{[p.sku, p.marca, p.talla && `talla ${p.talla}`, p.color].filter(Boolean).join(' · ')}{p.tiene_codigo ? ' · ya tiene otro código' : ''}</div>
            </button>))}
          <button className="btn o bloque" style={{ marginTop: 12 }} onClick={() => setBusqueda(null)}>Cancelar</button>
        </div>
      </div>)}
    {hoja && <Hoja hoja={hoja} setHoja={setHoja} aviso={aviso} guardando={guardando} onGuardar={guardar} onCerrar={() => { setHoja(null); setAviso(null) }} />}
  </>)
}

function Hoja({ hoja, setHoja, aviso, guardando, onGuardar, onCerrar }) {
  const [vista, setVista] = useState(null)
  const [leyendo, setLeyendo] = useState(null)   // progreso de lectura de la foto (0-100) o null
  const [sug, setSug] = useState(null)
  useEffect(() => {
    let url = null
    if (hoja.archivo) { url = URL.createObjectURL(hoja.archivo); setVista(url) }
    else if (hoja.fotoPath) urlFirmada(BUCKETS.invMovil, hoja.fotoPath, 600).then(setVista)
    else setVista(null)
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [hoja.archivo, hoja.fotoPath])
  // Lo que se teclea a mano deja de ser «automático»: una lectura posterior de la foto ya no lo pisa (se perdía un precio de 300 que quedaba en 2).
  const AUTO = { precio: 'precioAuto', nombre: 'nombreAuto', talla: 'tallaAuto', color: 'colorAuto', modelo: 'modeloAuto', descripcion: 'descripcionAuto' }
  const cambio = k => e => { const v = e.target.value; setHoja(h => ({ ...h, [k]: v, ...(AUTO[k] ? { [AUTO[k]]: false } : {}) })) }
  const paso = d => setHoja({ ...hoja, cantidad: String(Math.max(0, (Number(hoja.cantidad) || 0) + d)) })
  // Fotos de un producto NUEVO (frente y atrás): se lee el texto en el teléfono (sin IA externa) y se PRECARGAN nombre, modelo, talla, color,
  // descripción y precio de venta; lo escrito a mano nunca se pisa.
  const lecturas = useRef({ frente: null, atras: null })
  const [vistaAtras, setVistaAtras] = useState(null)
  useEffect(() => {
    let url = null
    if (hoja.archivoAtras) { url = URL.createObjectURL(hoja.archivoAtras); setVistaAtras(url) }
    else if (hoja.fotoAtrasPath) urlFirmada(BUCKETS.invMovil, hoja.fotoAtrasPath, 600).then(setVistaAtras)
    else setVistaAtras(null)
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [hoja.archivoAtras, hoja.fotoAtrasPath])
  const aplicar = r => {
    setSug(r)
    setHoja(h => {
      const n = { ...h }
      const poner = (k, v, auto) => { if (v && (!String(h[k] ?? '').trim() || h[auto])) { n[k] = v; n[auto] = true } }
      poner('nombre', r.nombres?.[0], 'nombreAuto'); poner('talla', r.talla, 'tallaAuto'); poner('color', r.color, 'colorAuto')
      poner('modelo', r.modelo, 'modeloAuto'); poner('descripcion', r.descripcion, 'descripcionAuto')
      if (r.precios?.[0] && (h.precio === '' || h.precioAuto)) { n.precio = String(r.precios[0].monto); n.precioAuto = true }
      return n
    })
  }
  const deFoto = lado => async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setHoja(h => (lado === 'atras' ? { ...h, archivoAtras: f } : { ...h, archivo: f }))
    if (!hoja.nuevo) return
    try {
      setLeyendo(0)
      const bmp = await createImageBitmap(f)
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
      lecturas.current[lado] = await leerFotoProducto(c, { alAvanzar: setLeyendo })
      aplicar(combinarLecturas(lecturas.current.frente, lecturas.current.atras))
    } catch { setSug(s => s ?? { nombres: [], precios: [] }) }
    finally { setLeyendo(null) }
  }
  const importe = Number(hoja.cantidad) > 0 && Number(hoja.precio) > 0 ? Number(hoja.cantidad) * Number(hoja.precio) : null
  const dif = !hoja.nuevo && hoja.precio !== '' && precioDifiere(hoja.precio, hoja.precioLista)
  return (
    <div className="hoja" role="dialog" aria-modal="true" aria-label="Captura de producto">
      <div className="fila sp" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          {hoja.nuevo
            ? <><span className="chip a">PRODUCTO NUEVO · {hoja.codigo}</span><textarea value={hoja.nombre} onChange={e => setHoja({ ...hoja, nombre: e.target.value, nombreAuto: false })} rows={3} placeholder="Nombre completo del producto" aria-label="Nombre del producto" style={{ marginTop: 8, width: '100%', fontSize: 18, lineHeight: 1.3, resize: 'vertical' }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <div style={{ flex: 1 }}><label>Talla <span className="hint">(opcional)</span></label><input value={hoja.talla ?? ''} onChange={e => setHoja({ ...hoja, talla: e.target.value, tallaAuto: false })} placeholder="CH, M, G, 27…" aria-label="Talla" /></div>
                <div style={{ flex: 1 }}><label>Color <span className="hint">(opcional)</span></label><input value={hoja.color ?? ''} onChange={e => setHoja({ ...hoja, color: e.target.value, colorAuto: false })} placeholder="Negro…" aria-label="Color" /></div>
              </div>
              <div style={{ marginTop: 8 }}><label>Modelo <span className="hint">(opcional)</span></label><input value={hoja.modelo ?? ''} onChange={e => setHoja({ ...hoja, modelo: e.target.value, modeloAuto: false })} placeholder="RK-200…" aria-label="Modelo" /></div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <div style={{ flex: 1 }}><label>Medida · ancho (cm) <span className="hint">(opcional)</span></label><input type="number" inputMode="decimal" min="0" step="any" value={hoja.ancho ?? ''} onChange={e => setHoja({ ...hoja, ancho: e.target.value })} aria-label="Ancho" /></div>
                <div style={{ flex: 1 }}><label>Medida · alto (cm) <span className="hint">(opcional)</span></label><input type="number" inputMode="decimal" min="0" step="any" value={hoja.alto ?? ''} onChange={e => setHoja({ ...hoja, alto: e.target.value })} aria-label="Alto" /></div>
              </div>
              <div style={{ marginTop: 8 }}><label>Descripción completa <span className="hint">(se llena de las fotos; corrígela)</span></label><textarea value={hoja.descripcion ?? ''} onChange={e => setHoja({ ...hoja, descripcion: e.target.value, descripcionAuto: false })} rows={3} style={{ width: '100%' }} aria-label="Descripción" /></div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>{['CH', 'M', 'G', 'XG', 'Única'].map(t => <button key={t} type="button" className={`btn sm ${hoja.talla === t ? '' : 'o'}`} style={{ minHeight: 40 }} onClick={() => setHoja(h => ({ ...h, talla: h.talla === t ? '' : t, tallaAuto: false }))}>{t}</button>)}</div></>
            : <><h2>{hoja.nombre}</h2><div className="sub">{hoja.sinSenal ? 'Sin señal: se guarda en tu celular y se envía solo.' : hoja.ciego ? 'Cuenta a ciegas: no se muestra lo registrado.' : `En el sistema: ${Number(hoja.existenciaSistema ?? 0)} pzas`} · Precio actual: {hoja.precioLista != null ? moneda(hoja.precioLista) : 'sin precio'}</div></>}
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
      <label>{hoja.nuevo ? 'Precio de venta (el de la etiqueta)' : 'Precio que ves en el anaquel'} <span className="hint">(opcional)</span></label>
      <input value={hoja.precio} onChange={cambio('precio')} inputMode="decimal" placeholder="$" aria-label="Precio visto" />
      {dif && <div className="aviso" style={{ marginTop: 6 }}>Es distinto al precio actual: queda como propuesta y Administración lo aprueba.</div>}

      {importe != null && <div className="aviso ok" style={{ marginTop: 8 }}>Importe: <b>{moneda(importe)}</b> ({hoja.cantidad} × {moneda(hoja.precio)})</div>}

      <label>{hoja.nuevo ? 'Foto de FRENTE del producto' : 'Foto del producto'}{hoja.nuevo ? ' (de ahí se leen los datos)' : ''}</label>
      {vista && <img src={vista} alt="Foto de frente" style={{ width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 10, background: '#e5e5ea', marginBottom: 8 }} />}
      <label className="btn o bloque" style={{ cursor: 'pointer', margin: 0 }}>{vista ? 'Cambiar foto' : '📸 Tomar foto'}
        <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={deFoto('frente')} /></label>
      {hoja.nuevo && <>
        <label>Foto de ATRÁS (etiqueta: talla, color, modelo y precio)</label>
        {vistaAtras && <img src={vistaAtras} alt="Foto de atrás" style={{ width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 10, background: '#e5e5ea', marginBottom: 8 }} />}
        <label className="btn o bloque" style={{ cursor: 'pointer', margin: 0 }}>{vistaAtras ? 'Cambiar foto de atrás' : '📸 Tomar foto de atrás'}
          <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={deFoto('atras')} /></label>
      </>}
      {leyendo != null && <div className="aviso info" style={{ marginTop: 8 }}>Leyendo la foto… {leyendo}%</div>}
      {hoja.nuevo && sug && <div className="hint" style={{ marginTop: 8 }}>{sug.nombres?.length ? <>Sugerencias de nombre: {sug.nombres.map(n => <button key={n} type="button" className="btn sm o" style={{ minHeight: 36, margin: '2px 4px 2px 0' }} onClick={() => setHoja(h => ({ ...h, nombre: n, nombreAuto: false }))}>{n}</button>)}</> : 'No se pudo leer el nombre: escríbelo a mano.'}
        {sug.lineas?.length > 0 && <div style={{ marginTop: 8 }}>Toca las líneas que faltan para <b>agregarlas al nombre</b>: {sug.lineas.map(l => <button key={l} type="button" className="btn sm o" style={{ minHeight: 36, margin: '2px 4px 2px 0', textAlign: 'left' }} onClick={() => setHoja(h => ({ ...h, nombre: `${(h.nombre || '').trim()} ${l}`.trim(), nombreAuto: false }))}>+ {l}</button>)}</div>}</div>}
      <button className="btn bloque" disabled={guardando} onClick={onGuardar} style={{ marginTop: 20 }}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      <button className="btn bloque o" disabled={guardando} onClick={onCerrar} style={{ marginTop: 10 }}>Cancelar · salir sin guardar</button>
    </div>
  )
}
