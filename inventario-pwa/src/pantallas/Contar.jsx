// Contar: escanear (o teclear) el código → hoja con piezas contadas, precio visto en el anaquel (queda como PROPUESTA) y FOTO obligatoria → Guardar.
// Código que no está → primero se busca por nombre (BuscarPorNombre); si no aparece, «Producto nuevo» (provisional). Todo va por las funciones invm_* (sin costos, solo tu sucursal). A ciegas si Administración lo pidió.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { rpc } from '../../../src/lib/api.js'
import { subirFotoMovil } from '../../../src/lib/plataforma/fotoInventarioMovil.js'
import { limpiarCodigo, hojaExistente } from '../../../src/lib/plataforma/inventarioMovil.js'
import { faltantes, errorFormato } from '../../../src/lib/plataforma/capturaMovil.js'
import HojaCaptura from '../../../src/components/inventarioMovil/HojaCaptura.jsx'
import ResumenCaptura from '../../../src/components/inventarioMovil/ResumenCaptura.jsx'
import MisProductos from '../../../src/components/inventarioMovil/MisProductos.jsx'
import SedeDeTrabajo from '../../../src/components/inventarioMovil/SedeDeTrabajo.jsx'
import CedulaCaptura from '../../../src/components/inventarioMovil/CedulaCaptura.jsx'
import ParecidosAlta from '../../../src/components/inventarioMovil/ParecidosAlta.jsx'
import BuscarPorNombre from '../../../src/components/inventarioMovil/BuscarPorNombre.jsx'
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
  const [cedula, setCedula] = useState(null)
  const [verResumen, setVerResumen] = useState(false)
  const [verProductos, setVerProductos] = useState(false)
  const [resumen, setResumen] = useState(null)
  const abrirResumen = async () => { const abrir = !verResumen; setVerResumen(abrir); if (abrir) { setResumen(null); const x = await rpc('invm_resumen'); setResumen(x.error ? { error: 'Sin señal: el resumen se ve cuando haya conexión.' } : x.data) } }
  const [busqueda, setBusqueda] = useState(null)   // código que no está (o producto sin código): PRIMERO se busca por nombre (456) { codigo, ocupado, error }
  const [pregunta, setPregunta] = useState(null)   // sin señal, código que no está en el catálogo del celular: ¿se agrega como producto nuevo?
  const [parecidos, setParecidos] = useState(null) // antes de dar de alta: productos del catálogo que se parecen (455) { lista, inc, ocupado, error }
  const [aviso, setAviso] = useState(null)       // { tipo: 'ok'|'rojo', texto }
  const [guardando, setGuardando] = useState(false)
  const [proveedores, setProveedores] = useState([])   // nombres para sugerir al dar de alta un producto nuevo
  const [listas, setListas] = useState(null)

  const cargar = useCallback(async () => {
    const sinSenal = async () => { const g = await leerKV('ctx'); if (g) { setCtx(g); ctxRef.current = g; setErrCtx(null); setServidor((await leerKV('recientes')) ?? []); setProveedores((await leerKV('proveedores')) ?? []); setListas((await leerKV('listas')) ?? null); return true } return false }
    if (navigator.onLine === false && await sinSenal()) return
    const c = await rpc('invm_contexto')
    if (c.error) { if (esErrorDeRed(c.error.message) && await sinSenal()) return; setErrCtx(c.error.message); return }
    setCtx(c.data); ctxRef.current = c.data; guardarKV('ctx', c.data); setErrCtx(null)
    const rc = (await rpc('invm_mis_capturas', { p_limite: 30 })).data ?? []
    setServidor(rc); guardarKV('recientes', rc)
    rpc('invm_proveedores').then(r => { if (!r.error) { setProveedores(r.data ?? []); guardarKV('proveedores', r.data ?? []) } })
    rpc('invm_listas').then(async r => { if (!r.error) { const k = await rpc('invm_categorias'); const l = { ...r.data, categorias: k.error ? [] : (k.data ?? []) }; setListas(l); guardarKV('listas', l) } })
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
        cantidad: prev ? String(prev.cantidad) : '1', precio: prev?.precio != null ? String(prev.precio) : l.p != null ? String(Number(l.p)) : '', fotoPath: prev?.params?.p_foto_path ?? null, archivo: prev?.foto ?? null, fotoAtrasPath: prev?.params?.p_foto_atras_path ?? null, archivoAtras: prev?.fotoAtras ?? null })
    }
    setCamara(false)
    if (!d) return setBusqueda({ codigo: c })   // no está: primero se busca por nombre; el alta como nuevo es la última opción
    setHoja(hojaExistente(d, c))
  }
  // Producto nuevo: antes de darlo de alta se buscan los parecidos del catálogo del grupo. Devuelve true si se mostró la lista.
  const revisarParecidos = async (h, inc) => {
    const r = await rpc('invm_parecidos', { p_codigo: h.codigo, p_nombre: h.nombre?.trim() || null, p_talla: h.talla?.trim() || null, p_marca: h.fabricante?.trim() || null, p_precio: h.precio === '' || h.precio == null ? null : Number(h.precio) })
    if (r.error || !(r.data ?? []).length) return false
    setParecidos({ lista: r.data, inc }); return true
  }
  // «Sí, es este»: se liga el código leído (si es real) y se abre la hoja de ESE producto con lo que ya se había capturado.
  const elegirParecido = async p => {
    const h = hoja; setParecidos(x => ({ ...x, ocupado: true, error: null }))
    let nota = ''
    if (!/^INT-/i.test(h.codigo) && h.codigo !== p.codigo && h.codigo !== p.sku) {
      const l = await conReintento(() => rpc('invm_ligar_codigo', { p_producto: p.id, p_codigo: h.codigo }))
      nota = l.error ? ' (el código leído no se le agregó: ' + mensajeAmable(l.error.message) + ')' : ` y se le agregó el código ${h.codigo}`
    }
    const r = await conReintento(() => rpc('invm_buscar', { p_codigo: p.sku }))
    if (r.error || !r.data) return setParecidos(x => ({ ...x, ocupado: false, error: mensajeAmable(r.error?.message) || 'No se pudo abrir ese producto.' }))
    if (h.colaId) await descartar(h.colaId)   // la captura sin señal que el servidor detuvo se sustituye por la de este producto
    setParecidos(null); setHoja(hojaExistente(r.data, p.codigo || p.sku, h))
    setAviso({ tipo: 'info', texto: `Se usa «${p.nombre}» del catálogo${nota}. Revisa las piezas y el precio, y guarda.` })
  }
  // «Sí, es este» en la búsqueda por nombre: se le liga el código escaneado (si es real) y se abre su hoja.
  const ligar = async p => {
    const codigo = busqueda.codigo, interno = /^INT-/i.test(codigo)
    setBusqueda(b => ({ ...b, ocupado: true, error: null }))
    if (!interno && codigo !== p.codigo && codigo !== p.sku) {
      const r = await conReintento(() => rpc('invm_ligar_codigo', { p_producto: p.id, p_codigo: codigo }))
      if (r.error) return setBusqueda(b => ({ ...b, ocupado: false, error: mensajeAmable(r.error.message) }))
    }
    setBusqueda(null); setPregunta(null)
    await abrir(interno ? p.sku : codigo)
    setAviso({ tipo: 'ok', texto: interno ? `Se usa «${p.nombre}» del catálogo.` : `Código ligado a «${p.nombre}».` })
  }
  const hojaNueva = (codigo, nombre = '') => ({ nuevo: true, codigo, nombre, talla: '', color: '', proveedor: '', fabricante: '', categoria: '', cantidad: '1', precio: '', archivo: null })
  // Una captura NUEVA hecha sin señal que el servidor detuvo porque se parece a otra del catálogo: se reabre para elegir o confirmar.
  const revisarDeCola = q => {
    const x = q.params ?? {}
    setAviso(null)
    setHoja({ nuevo: true, colaId: q.id, codigo: x.p_codigo, nombre: x.p_nombre ?? q.nombre ?? '', talla: x.p_talla ?? '', color: x.p_color ?? '', modelo: x.p_modelo ?? '', descripcion: x.p_descripcion ?? '',
      ancho: x.p_ancho ?? '', alto: x.p_alto ?? '', proveedor: x.p_proveedor ?? '', fabricante: x.p_fabricante ?? '', categoria: x.p_categoria ?? '', cantidad: String(q.cantidad ?? x.p_cantidad ?? 1), precio: q.precio != null ? String(q.precio) : '',
      fotoPath: q.fotoPath ?? null, archivo: q.fotoPath ? null : q.foto ?? null, fotoAtrasPath: q.fotoAtrasPath ?? null, archivoAtras: q.fotoAtrasPath ? null : q.fotoAtras ?? null })
  }
  // Guarda la captura en el celular (sin señal o con la señal caída): se envía sola al volver la conexión.
  const aCola = async (h, precio, inc) => {
    const cantidad = Number(h.cantidad)
    if (h.nuevo) await encolar({ tipo: 'nuevo', nombre: h.nombre.trim(), cantidad, precio, foto: h.archivo, fotoAtras: h.archivoAtras,
      params: { p_codigo: h.codigo, p_nombre: h.nombre.trim(), p_cantidad: cantidad, p_precio: precio, p_talla: h.talla?.trim() || null, p_color: h.color?.trim() || null, p_modelo: h.modelo?.trim() || null, p_descripcion: h.descripcion?.trim() || null, p_ancho: h.ancho ? Number(h.ancho) : null, p_alto: h.alto ? Number(h.alto) : null, p_proveedor: h.proveedor?.trim() || null, p_fabricante: h.fabricante?.trim() || null, p_categoria: h.categoria?.trim() || null, p_inconsistencias: inc } })
    else {
      for (const q of cola) if (q.tipo === 'guardar' && q.producto === h.id && !q.error) await descartar(q.id)   // la última captura del producto reemplaza a la anterior
      await encolar({ tipo: 'guardar', producto: h.id, nombre: h.nombre, cantidad, precio, foto: h.archivo, fotoAtras: h.archivoAtras, params: { p_producto: h.id, p_cantidad: cantidad, p_precio: precio, p_foto_path: h.fotoPath ?? null, p_foto_atras_path: h.fotoAtrasPath ?? null, p_inconsistencias: inc } })
    }
    setAviso({ tipo: 'ok', texto: `Guardado en tu celular${inc.length ? ' (marcado con inconsistencia)' : ''}. Se enviará solo cuando haya señal.` }); setHoja(null)
  }
  // La hoja ya validó lo obligatorio y confirmó las inconsistencias; aquí se revisa de nuevo por si acaso.
  const guardar = async (inc = [], confirmado = false) => {
    const h = hoja
    const falta = faltantes(h), err = falta.length ? `Falta: ${falta.join(', ')}.` : errorFormato(h)
    if (err) return setAviso({ tipo: 'rojo', texto: err })
    setGuardando(true); setAviso(null)
    if (h.nuevo && !confirmado && navigator.onLine !== false && await revisarParecidos(h, inc)) { setGuardando(false); return }
    const precio = h.precio === '' ? null : Number(h.precio)
    try {
      if (navigator.onLine === false) { await aCola(h, precio, inc); setGuardando(false); return }
      let ruta = h.fotoPath ?? null
      if (h.archivo) { ruta = await conReintento(() => subirFotoMovil(h.archivo, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' })); if (ruta?.error) throw new Error(ruta.error.message) }
      let rutaAtras = h.fotoAtrasPath ?? null
      if (h.archivoAtras) { rutaAtras = await conReintento(() => subirFotoMovil(h.archivoAtras, { org: ctx.org, sede: ctx.sede, carpeta: 'productos' })); if (rutaAtras?.error) throw new Error(rutaAtras.error.message) }
      // Un error de red o del servidor (HTTP 5xx, p. ej. 520) puede llegar DESPUÉS de que se guardó: se reintenta solo, y si el reintento dice «ya existe» es que el primer intento sí entró.
      let reintentos = 0
      const r = h.nuevo
        ? await conReintento(() => { reintentos++; return rpc('invm_producto_nuevo', { p_codigo: h.codigo, p_nombre: h.nombre.trim(), p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta, p_talla: h.talla?.trim() || null, p_color: h.color?.trim() || null, p_foto_atras_path: rutaAtras, p_modelo: h.modelo?.trim() || null, p_descripcion: h.descripcion?.trim() || null, p_ancho: h.ancho ? Number(h.ancho) : null, p_alto: h.alto ? Number(h.alto) : null, p_proveedor: h.proveedor?.trim() || null, p_fabricante: h.fabricante?.trim() || null, p_categoria: h.categoria?.trim() || null, p_inconsistencias: inc, p_confirmo_nuevo: confirmado }) })
        : await conReintento(() => rpc('invm_guardar', { p_producto: h.id, p_cantidad: Number(h.cantidad), p_precio: precio, p_foto_path: ruta, p_foto_atras_path: rutaAtras, p_inconsistencias: inc }))
      if (r.error && !(h.nuevo && reintentos > 1 && /ya existe/i.test(r.error.message || ''))) throw new Error(mensajeAmable(r.error.message))
      const marca = inc.length ? ' Quedó marcado con inconsistencia para revisión.' : ''
      setAviso({ tipo: inc.length ? 'info' : 'ok', texto: (h.nuevo ? 'Producto nuevo guardado.' : r.data?.precio_en_revision ? 'Guardado. El precio quedó en revisión.' : 'Guardado.') + marca })
      if (h.colaId) await descartar(h.colaId)
      setHoja(null); await cargar()
    } catch (e) {
      if (fallaDeRed(e)) { try { await aCola(h, precio, inc) } catch { setAviso({ tipo: 'rojo', texto: 'No se pudo guardar ni en el celular. Revisa el espacio del teléfono.' }) } }
      else if (h.nuevo && /se parece al de/i.test(e.message || '') && await revisarParecidos(h, inc)) setAviso(null)
      else setAviso({ tipo: 'rojo', texto: e.message || 'No se pudo guardar. Revisa tu conexión y vuelve a intentar.' })
    }
    setGuardando(false)
  }

  if (!ctx && !errCtx) return <p className="hint">Cargando…</p>
  if (errCtx) return <><SedeDeTrabajo onCambio={cargar} bloqueado={cola.length ? 'Primero envía lo que guardaste en el celular y luego cambia de sucursal.' : null} /><div className="card"><h3>Todavía no puedes contar</h3><p className="hint">{errCtx}</p><button className="btn o" onClick={cargar}>Reintentar</button></div></>

  return (<>
    <SedeDeTrabajo onCambio={cargar} bloqueado={cola.length ? 'Tienes capturas guardadas en el celular sin enviar: envíalas antes de cambiar de sucursal.' : null} />
    {ctx.complemento && <div role="note" style={{ background: '#fef3c7', color: '#78350f', border: '1px solid #f59e0b', borderRadius: 10, padding: '10px 12px', margin: '0 0 12px', fontSize: 13.5 }}><b>Captura complementaria.</b> El inventario de esta sucursal ya se autorizó: cuenta <b>solo lo que faltó</b>. Lo que captures se suma a lo que ya está cargado.</div>}
    <h2>{ctx.sede_nombre}</h2>
    <p className="hint">{ctx.contados} productos contados · {ctx.con_foto} con foto{ctx.ciego ? ' · conteo a ciegas' : ''}</p>
    <BandaSinConexion cola={cola} onEnviar={async () => { const r = await enviar(); await refrescarCola(); return r }} onDescartar={async id => { await descartar(id) }} onRevisar={revisarDeCola} />
    {aviso && <div className={`aviso ${aviso.tipo}`} role="status">{aviso.texto}</div>}
    <button className={`btn bloque ${camara ? 'rojo' : ''}`} style={{ minHeight: 68, fontSize: 20 }} onClick={() => setCamara(v => !v)}>{camara ? 'Apagar cámara' : '📷 Escanear código'}</button>
    {camara && !hoja && !pregunta && <EscanerCamara onCodigo={abrir} onError={m => { setAviso({ tipo: 'rojo', texto: m }); setCamara(false) }} />}
    <form onSubmit={e => { e.preventDefault(); const c = codigo; setCodigo(''); abrir(c) }} style={{ display: 'flex', gap: 8, marginTop: 10 }}>
      <input value={codigo} onChange={e => setCodigo(e.target.value)} placeholder="Código, SKU o lector" aria-label="Código del producto" />
      <button className="btn" type="submit" style={{ width: 110 }}>Buscar</button>
    </form>
    <button className="btn o bloque" style={{ marginTop: 10 }} onClick={() => { const c = `INT-${Date.now().toString(36).toUpperCase()}`; if (navigator.onLine === false) setHoja(hojaNueva(c)); else setBusqueda({ codigo: c }) }}>Producto sin código</button>

    <button className="btn o bloque" style={{ marginTop: 10 }} onClick={abrirResumen}>📊 Mi resumen · {verResumen ? 'ocultar' : 'productos, marcas y líneas'}</button>
    {verResumen && <div className="card" style={{ marginTop: 10 }}><ResumenCaptura datos={resumen?.error ? null : resumen} cargando={!resumen} error={resumen?.error} /></div>}
    <button className="btn o bloque" style={{ marginTop: 10 }} onClick={() => setVerProductos(v => !v)}>🧾 Lo que llevo · {verProductos ? 'ocultar' : 'producto por producto'}</button>
    {verProductos && <div className="card" style={{ marginTop: 10 }}><MisProductos /></div>}

    <h3 style={{ marginTop: 18 }}>Lo último que contaste</h3>
    {!recientes.length ? <p className="hint">Aún no has contado nada. Escanea un producto para empezar.</p> : (
      <div className="lista-cap">{recientes.map(c => (
        <div key={c.id} className="card" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => setCedula(c)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCedula(c) } }}><b>{c.producto}</b>{c.provisional && <span className="chip a" style={{ marginLeft: 6 }}>nuevo</span>}{c.pendiente && <span className="chip" style={{ marginLeft: 6 }}>por enviar</span>}{c.con_inconsistencia && <span className="chip r" style={{ marginLeft: 6 }} title={(c.inconsistencias ?? []).map(i => i.mensaje).join('\n')}>⚠ inconsistencia</span>}
          <div className="sub">{Number(c.cantidad)} pzas{c.precio_observado != null ? ` · importe ${moneda(Number(c.cantidad) * Number(c.precio_observado))}` : ''}{c.hora ? ` · ${new Date(c.hora).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}{c.precio_observado != null ? ` · precio visto ${moneda(c.precio_observado)}` : ''}{c.foto_path ? ' · con foto' : ' · sin foto'}</div></div>))}</div>)}

    {pregunta && (
      <div className="hoja" role="dialog" aria-modal="true" aria-label="Producto no encontrado" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <h2>El producto no existe</h2>
          <p className="hint">El código <b>{pregunta.codigo}</b> no está en el catálogo.</p>
          <p style={{ fontSize: 18, fontWeight: 700 }}>¿Deseas agregarlo como producto nuevo?</p>
          <button className="btn bloque" onClick={() => { setHoja(hojaNueva(pregunta.codigo)); setPregunta(null) }}>Sí, agregarlo</button>
          {pregunta.sinSenal ? <p className="hint">Sin señal no se puede buscar por nombre. Si es un producto de la tienda, intenta con otro código o espera la señal; al enviarse, el servidor revisa que no esté repetido.</p> : <button className="btn o bloque" style={{ marginTop: 10 }} onClick={() => { setBusqueda({ codigo: pregunta.codigo }); setPregunta(null) }}>🔎 Ya existe: buscarlo por nombre</button>}
          <button className="btn o bloque" style={{ marginTop: 10 }} onClick={() => setPregunta(null)}>No</button>
        </div>
      </div>)}
    {busqueda && !hoja && <BuscarPorNombre codigo={busqueda.codigo} rpc={rpc} ocupado={busqueda.ocupado} error={busqueda.error} onElegir={ligar}
      onNuevo={nombre => { setHoja(hojaNueva(busqueda.codigo, nombre)); setBusqueda(null) }} onCancelar={() => setBusqueda(null)} />}
    {cedula && <CedulaCaptura c={cedula} onCerrar={() => setCedula(null)} onCorregir={x => { setCedula(null); abrir(x.codigo || x.sku) }} />}
    {hoja && <HojaCaptura hoja={hoja} setHoja={setHoja} aviso={aviso} guardando={guardando} onGuardar={guardar} onCerrar={() => { setHoja(null); setAviso(null) }} proveedores={proveedores} listas={listas} />}
    {hoja && parecidos && <ParecidosAlta codigo={hoja.codigo} nombre={hoja.nombre} lista={parecidos.lista} ocupado={parecidos.ocupado || guardando} error={parecidos.error}
      onElegir={elegirParecido} onEsNuevo={() => { const inc = parecidos.inc; setParecidos(null); guardar(inc, true) }} onCancelar={() => setParecidos(null)} />}
  </>)
}

