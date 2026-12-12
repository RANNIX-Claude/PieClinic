// Fotografías de productos (migración 374): mosaico para enriquecer el catálogo con imágenes.
// Lo usan Administración y las personas con la función «fotos_catalogo» (se marca en Usuarios y roles).
// Tres formas de cargar la foto de un producto:
//   1. PEGAR: copiar la imagen en el navegador (clic derecho › Copiar imagen, p. ej. en Mercado Libre), elegir la tarjeta y Ctrl+V.
//   2. ARCHIVO: elegir o arrastrar un archivo a la tarjeta.
//   3. URL: pegar la liga de la imagen o de la página del producto; queda en la cola (producto_foto_urls) y «Procesar URLs pendientes»
//      las descarga con la función de servidor imagen-desde-url, las reduce y las agrega a la galería. Cada liga guarda su estado.
// Un clic en la foto o el nombre abre el detalle del producto (galería completa, existencia por sucursal, expediente).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Camera, ImagePlus, Link2, Package, Search, RefreshCw, ClipboardPaste, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { supabase } from '../../../lib/supabase'
import { insertar, leer, actualizar, llamarFuncion } from '../../../lib/api'
import { BUCKETS } from '../../../lib/urlFirmada'
import { siguienteOrden, rutaImagenProducto, LADO_LARGO } from '../../../lib/plataforma/galeria'
import { plano } from '../../../lib/comercial/criteriosProductos'
import { usePuedeFotos, limpiarUrl } from '../../../lib/plataforma/fotosCatalogo'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import FichaProducto from './FichaProducto'
import CamaraFoto from '../../../components/ui/CamaraFoto'
import { useLectura, useProductos, CLAVE } from './comun'

const POR_PAGINA = 24
const pct = (n, d) => (d ? `${Math.round((n / d) * 1000) / 10} %` : '—')

/** Reduce a LADO_LARGO px y convierte a JPEG (igual que la galería). Acepta File o Blob. */
async function reducir(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('El navegador no pudo leer esa imagen (usa JPG, PNG o WebP).')); i.src = url })
    const k = Math.min(1, LADO_LARGO / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.86))
  } finally { URL.revokeObjectURL(url) }
}

/** Sube una imagen a la galería del producto; si no tenía foto, queda como principal. Devuelve el registro de producto_imagenes. */
async function subirFoto(organizacionId, producto, blob) {
  const jpg = await reducir(blob)
  const prev = (await leer('producto_imagenes', { sedeCol: false, filtros: { producto_id: producto.id }, columnas: 'id,orden,principal', limite: 100 })).data ?? []
  const principal = !prev.some(x => x.principal)
  const path = rutaImagenProducto(organizacionId, producto.id, 0)
  const up = await supabase.storage.from(BUCKETS.catalogo).upload(path, jpg, { contentType: 'image/jpeg', upsert: false })
  if (up.error) throw up.error
  const r = await insertar('producto_imagenes', { producto_id: producto.id, path, orden: principal ? 0 : siguienteOrden(prev), principal })
  if (r.error) { await supabase.storage.from(BUCKETS.catalogo).remove([path]); throw r.error }
  return r.data?.[0]
}

/** Trae la imagen de una URL por la función de servidor y la devuelve como Blob. */
async function traerUrl(url) {
  const res = await llamarFuncion('imagen-desde-url', { url })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || `Error ${res.status}`)
  const bin = Uint8Array.from(atob(j.base64), c => c.charCodeAt(0))
  return new Blob([bin], { type: j.contentType })
}

export default function FotosProductos() {
  const qc = useQueryClient()
  const { organizacion } = useApp()
  const puede = usePuedeFotos()
  const { productos, cargando } = useProductos()
  const urls = useLectura('fotos-urls', 'producto_foto_urls', { sedeId: null, sedeCol: false, orden: { columna: 'created_at', asc: false }, limite: 5000 }, puede)
  const [texto, setTexto] = useState('')
  const [mostrar, setMostrar] = useState('sin')       // sin | con | todos | pendientes | error
  const [linea, setLinea] = useState('')
  const [pagina, setPagina] = useState(0)
  const [activo, setActivo] = useState(null)          // producto de la tarjeta elegida (destino de Ctrl+V)
  const [ocupado, setOcupado] = useState({})          // producto_id → texto de lo que está haciendo
  const [ficha, setFicha] = useState(null)
  const [proceso, setProceso] = useState(null)        // { hechas, total } al procesar la cola
  const [fotosLocales, setFotosLocales] = useState({}) // producto_id → objectURL de lo recién subido (vista inmediata)
  const [camara, setCamara] = useState(null)          // producto al que se le toma foto con la cámara en vivo

  const refrescar = useCallback(() => { qc.invalidateQueries({ queryKey: [CLAVE] }); qc.invalidateQueries({ queryKey: ['comercial'] }) }, [qc])
  const activos = useMemo(() => productos.filter(p => p.estado !== 'pausado'), [productos])
  const conFoto = p => !!p.imagen_path || !!fotosLocales[p.id]
  const urlsPor = useMemo(() => { const m = {}; for (const u of urls.filas) (m[u.producto_id] ??= []).push(u); return m }, [urls.filas])
  const pendientes = urls.filas.filter(u => u.estado === 'pendiente')
  const errores = urls.filas.filter(u => u.estado === 'error')
  const lineas = useMemo(() => [...new Set(activos.map(p => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [activos])

  const lista = useMemo(() => {
    const palabras = plano(texto).split(/\s+/).filter(Boolean)
    return activos.filter(p => {
      if (linea && p.categoria !== linea) return false
      if (mostrar === 'sin' && p.imagen_path && !fotosLocales[p.id]) return false   // lo recién cargado se queda a la vista
      if (mostrar === 'con' && !conFoto(p)) return false
      if (mostrar === 'pendientes' && !(urlsPor[p.id] ?? []).some(u => u.estado === 'pendiente')) return false
      if (mostrar === 'error' && !(urlsPor[p.id] ?? []).some(u => u.estado === 'error')) return false
      if (palabras.length) { const h = plano([p.nombre, p.sku, p.codigo_barras, p.modelo, p.marca, p.categoria].join(' ')); if (!palabras.every(w => h.includes(w))) return false }
      return true
    })
  }, [activos, texto, linea, mostrar, urlsPor, fotosLocales]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPagina(0) }, [texto, linea, mostrar])
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA))
  const visibles = lista.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA)

  // Fotos firmadas de la página visible
  const [firmadas, setFirmadas] = useState({})
  useEffect(() => {
    const paths = [...new Set(visibles.map(p => p.imagen_path).filter(Boolean))].filter(x => !(x in firmadas))
    if (!paths.length) return
    let vivo = true
    supabase.storage.from(BUCKETS.catalogo).createSignedUrls(paths, 1800).then(r => {
      const m = {}; for (const x of r.data ?? []) m[x.path] = x.signedUrl ?? null
      for (const x of paths) m[x] ??= null
      if (vivo) setFirmadas(f => ({ ...f, ...m }))
    })
    return () => { vivo = false }
  }, [visibles]) // eslint-disable-line react-hooks/exhaustive-deps

  const cargarBlob = useCallback(async (p, blob, etiqueta) => {
    setOcupado(o => ({ ...o, [p.id]: etiqueta }))
    try {
      await subirFoto(organizacion?.id, p, blob)
      setFotosLocales(f => ({ ...f, [p.id]: URL.createObjectURL(blob) }))
      toast.success(`Foto agregada a ${p.nombre}`)
      refrescar()
      return true
    } catch (e) { toast.error(`${p.nombre}: ${e.message ?? e}`); return false }
    finally { setOcupado(o => { const x = { ...o }; delete x[p.id]; return x }) }
  }, [organizacion?.id, refrescar])

  // Agrega la URL a la cola del producto; con «ahora» la procesa en el momento.
  const agregarUrl = useCallback(async (p, texto0, ahora) => {
    const url = limpiarUrl(texto0)
    if (!url) { toast.error('Eso no parece una liga (debe empezar con http:// o https://).'); return false }
    const r = await insertar('producto_foto_urls', { producto_id: p.id, url })
    if (r.error && !/duplicate|unique/i.test(r.error.message)) { toast.error(r.error.message); return false }
    const fila = r.data?.[0] ?? urls.filas.find(u => u.producto_id === p.id && u.url === url)
    if (!ahora) { toast.success('Liga guardada en la cola'); urls.refrescar?.(); refrescar(); return true }
    await procesarUna(p, fila ?? { producto_id: p.id, url })
    return true
  }, [urls, refrescar]) // eslint-disable-line react-hooks/exhaustive-deps

  const procesarUna = async (p, fila) => {
    setOcupado(o => ({ ...o, [p.id]: 'Trayendo la imagen…' }))
    try {
      const blob = await traerUrl(fila.url)
      const img = await subirFoto(organizacion?.id, p, blob)
      setFotosLocales(f => ({ ...f, [p.id]: URL.createObjectURL(blob) }))
      if (fila.id) await actualizar('producto_foto_urls', fila.id, { estado: 'cargada', error: null, imagen_id: img?.id ?? null, procesado_en: new Date().toISOString() })
      return true
    } catch (e) {
      if (fila.id) await actualizar('producto_foto_urls', fila.id, { estado: 'error', error: String(e.message ?? e).slice(0, 500), procesado_en: new Date().toISOString() })
      else toast.error(`${p.nombre}: ${e.message ?? e}`)
      return false
    } finally {
      setOcupado(o => { const x = { ...o }; delete x[p.id]; return x })
    }
  }

  const procesarCola = async (soloErrores = false) => {
    const cola = (soloErrores ? errores : pendientes).slice().reverse()
    if (!cola.length) return
    const porId = Object.fromEntries(productos.map(p => [p.id, p]))
    setProceso({ hechas: 0, total: cola.length, ok: 0 })
    let ok = 0
    for (const [i, u] of cola.entries()) {
      const p = porId[u.producto_id]
      if (p && await procesarUna(p, u)) ok++
      setProceso({ hechas: i + 1, total: cola.length, ok })
    }
    setProceso(null)
    toast[ok === cola.length ? 'success' : 'error'](`${ok} de ${cola.length} ligas cargadas${ok < cola.length ? '; revisa las marcadas con error' : ''}`)
    urls.refrescar?.(); refrescar()
  }

  // Ctrl+V en cualquier parte de la pantalla: pega la imagen (o la liga) en la tarjeta elegida
  useEffect(() => {
    if (!puede) return
    const pegar = e => {
      if (!activo) return
      const destino = e.target
      if (destino?.closest?.('input, textarea') && !destino.closest('[data-pegar]')) return
      const items = [...(e.clipboardData?.items ?? [])]
      const img = items.find(it => it.type.startsWith('image/'))
      if (img) { e.preventDefault(); cargarBlob(activo, img.getAsFile(), 'Subiendo la imagen pegada…'); return }
      const txt = e.clipboardData?.getData('text') ?? ''
      if (limpiarUrl(txt) && !destino?.closest?.('input, textarea')) { e.preventDefault(); agregarUrl(activo, txt, true) }
    }
    window.addEventListener('paste', pegar)
    return () => window.removeEventListener('paste', pegar)
  }, [puede, activo, cargarBlob, agregarUrl])

  if (!puede) return (
    <div className="pagina">
      <PageHeader titulo="Fotografías de productos" />
      <EmptyState title="Sin permiso de fotografías" description="Pide a Administración que te asigne la función «Fotografías del catálogo» en Usuarios y roles." />
    </div>
  )

  const nCon = activos.filter(conFoto).length
  return (
    <div className="pagina">
      <PageHeader titulo="Fotografías de productos" subtitulo="Enriquece el catálogo: pega la imagen (Ctrl+V), arrastra un archivo o guarda la liga de la foto o de la página del producto · un clic en la foto abre el detalle" />

      <div className="card" style={{ padding: 12, marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 260px' }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
            <input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar por nombre, SKU, código, marca…" aria-label="Buscar productos" style={{ width: '100%', paddingLeft: 32 }} />
          </div>
          <select value={mostrar} onChange={e => setMostrar(e.target.value)} aria-label="Qué productos mostrar">
            <option value="sin">Sin foto</option><option value="con">Con foto</option><option value="todos">Todos</option>
            <option value="pendientes">Con liga pendiente</option><option value="error">Con liga con error</option>
          </select>
          <select value={linea} onChange={e => setLinea(e.target.value)} aria-label="Línea" style={{ maxWidth: 240 }}>
            <option value="">Línea: todas</option>{lineas.map(l => <option key={l}>{l}</option>)}
          </select>
          <button className="btn" disabled={!!proceso || !pendientes.length} onClick={() => procesarCola(false)}>
            <RefreshCw size={14} /> {proceso ? `Procesando ${proceso.hechas} de ${proceso.total}…` : `Procesar URLs pendientes (${pendientes.length})`}
          </button>
          {errores.length > 0 && !proceso && <button className="btn o" onClick={() => procesarCola(true)}>Reintentar con error ({errores.length})</button>}
        </div>
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 13, marginTop: 10 }}>
          <span>Con foto: <b>{nCon.toLocaleString('es-MX')} de {activos.length.toLocaleString('es-MX')}</b> ({pct(nCon, activos.length)})</span>
          <span style={{ color: 'var(--red)' }}>Sin foto: <b>{(activos.length - nCon).toLocaleString('es-MX')}</b></span>
          <span>Ligas pendientes: <b>{pendientes.length}</b></span>
          {errores.length > 0 && <span style={{ color: 'var(--red)' }}>Ligas con error: <b>{errores.length}</b></span>}
          <span style={{ color: 'var(--muted)' }}>Mostrando {lista.length.toLocaleString('es-MX')}</span>
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
          <ClipboardPaste size={12} style={{ verticalAlign: -2 }} /> Para pegar: en la página del producto, clic derecho sobre la foto › <b>Copiar imagen</b>; aquí, haz clic en la tarjeta y presiona <b>Ctrl+V</b>.
          Usa fotos del fabricante o de la página del producto, de buena calidad y con fondo limpio.
        </div>
      </div>

      {cargando ? <div style={{ padding: 24, color: 'var(--muted)' }}>Cargando productos…</div>
        : !lista.length ? <EmptyState title={mostrar === 'sin' ? '¡Todos los productos de este filtro ya tienen foto!' : 'Ningún producto con estos criterios'} />
          : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
              {visibles.map(p => (
                <Tarjeta key={p.id} p={p} activa={activo?.id === p.id} onActivar={() => setActivo(p)} ocupado={ocupado[p.id]}
                  foto={fotosLocales[p.id] ?? (p.imagen_path ? firmadas[p.imagen_path] : null)} ligas={urlsPor[p.id] ?? []}
                  onAbrir={() => setFicha(p)} onArchivo={f => cargarBlob(p, f, 'Subiendo el archivo…')} onCamara={() => setCamara(p)}
                  onUrl={(u, ahora) => agregarUrl(p, u, ahora)} onReintentar={u => procesarUna(p, u).then(() => { urls.refrescar?.(); refrescar() })} />
              ))}
            </div>
          )}
      {paginas > 1 && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center', marginTop: 12, fontSize: 13 }}>
          <button className="btn o sm" disabled={pagina === 0} onClick={() => setPagina(x => x - 1)}>Anterior</button>
          <span>Página {pagina + 1} de {paginas}</span>
          <button className="btn o sm" disabled={pagina >= paginas - 1} onClick={() => setPagina(x => x + 1)}>Siguiente</button>
        </div>
      )}
      <CamaraFoto open={!!camara} onClose={() => setCamara(null)} titulo={camara ? `Foto de ${camara.nombre}` : 'Tomar foto'}
        onFoto={async blob => { if (camara) await cargarBlob(camara, blob, 'Subiendo la foto…') }} />
      {ficha && <FichaProducto producto={ficha} onClose={() => { setFicha(null); refrescar() }} onCambio={refrescar} />}
    </div>
  )
}

function Tarjeta({ p, activa, onActivar, ocupado, foto, ligas, onAbrir, onArchivo, onCamara, onUrl, onReintentar }) {
  const [url, setUrl] = useState('')
  const [arrastre, setArrastre] = useState(false)
  const archivo = useRef(null)
  const ultima = ligas[0]
  const enviar = async ahora => { if (await onUrl(url, ahora)) setUrl('') }
  return (
    <div className="card" onClick={onActivar} data-pegar
      onDragOver={e => { e.preventDefault(); setArrastre(true) }} onDragLeave={() => setArrastre(false)}
      onDrop={e => { e.preventDefault(); setArrastre(false); const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/')); if (f) onArchivo(f); else { const t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text'); if (t) onUrl(t, true) } }}
      style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6, outline: activa ? '2px solid var(--primary, #6d4bb3)' : arrastre ? '2px dashed var(--primary, #6d4bb3)' : 'none', position: 'relative' }}>
      <button type="button" onClick={e => { e.stopPropagation(); onActivar(); onAbrir() }} title="Ver el detalle del producto"
        style={{ height: 160, borderRadius: 8, background: 'rgba(0,0,0,.04)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', border: 0, cursor: 'pointer', padding: 0 }}>
        {foto ? <img src={foto} alt={p.nombre} loading="lazy" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          : <div style={{ color: 'var(--muted)', textAlign: 'center', fontSize: 12 }}><Package size={34} style={{ opacity: 0.5 }} /><div>{activa ? 'Ctrl+V para pegar la imagen' : 'Sin foto'}</div></div>}
      </button>
      <button type="button" onClick={e => { e.stopPropagation(); onAbrir() }} style={{ border: 0, background: 'none', padding: 0, textAlign: 'left', fontWeight: 600, fontSize: 13, lineHeight: 1.25, cursor: 'pointer', color: 'inherit', minHeight: 32 }}>{p.nombre}</button>
      <div style={{ fontSize: 11, color: 'var(--muted)' }}>{[p.sku, p.categoria, p.marca].filter(Boolean).join(' · ')}</div>
      {ocupado ? <div style={{ fontSize: 12, color: 'var(--primary, #6d4bb3)' }}>{ocupado}</div> : (
        <>
          <div style={{ display: 'flex', gap: 4 }} onClick={e => e.stopPropagation()}>
            <input data-pegar value={url} onChange={e => setUrl(e.target.value)} onFocus={onActivar} onKeyDown={e => { if (e.key === 'Enter') enviar(true) }}
              placeholder="Pega la liga de la foto o página" aria-label={`Liga de foto para ${p.nombre}`} style={{ flex: 1, minWidth: 0, fontSize: 12 }} />
            <button type="button" className="btn sm" disabled={!url.trim()} title="Traer y cargar ahora" onClick={() => enviar(true)}><Link2 size={13} /></button>
          </div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }} onClick={e => e.stopPropagation()}>
            <button type="button" className="btn o sm" disabled={!url.trim()} title="Guardar la liga para procesarla después" onClick={() => enviar(false)}>Guardar liga</button>
            <button type="button" className="btn o sm" onClick={onCamara}><Camera size={13} style={{ verticalAlign: -2 }} /> Cámara</button>
            <button type="button" className="btn o sm" onClick={() => archivo.current?.click()}><ImagePlus size={13} style={{ verticalAlign: -2 }} /> Archivo</button>
            <input ref={archivo} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onArchivo(f) }} />
          </div>
        </>
      )}
      {ultima && (
        <div style={{ fontSize: 11, display: 'flex', gap: 4, alignItems: 'flex-start', color: ultima.estado === 'error' ? 'var(--red)' : 'var(--muted)' }} onClick={e => e.stopPropagation()}>
          {ultima.estado === 'error' ? <AlertTriangle size={12} /> : ultima.estado === 'cargada' ? <CheckCircle2 size={12} /> : <Link2 size={12} />}
          <span style={{ flex: 1, wordBreak: 'break-all' }} title={ultima.url}>
            {ultima.estado === 'pendiente' ? 'Liga pendiente' : ultima.estado === 'cargada' ? 'Liga cargada' : `Error: ${ultima.error}`}
            {ligas.length > 1 && ` (+${ligas.length - 1})`}
          </span>
          {ultima.estado === 'error' && <button type="button" className="btn o sm" style={{ padding: '0 6px' }} onClick={() => onReintentar(ultima)}>Reintentar</button>}
        </div>
      )}
    </div>
  )
}
