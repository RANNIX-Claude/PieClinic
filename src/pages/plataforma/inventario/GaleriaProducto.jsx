// Galería de imágenes del producto, como en una tienda en línea: imagen PRINCIPAL grande + ADICIONALES en miniatura.
// Todos la ven; administración (catalogo.editar) agrega imágenes (varias a la vez, desde archivo o cámara del celular), elige la principal,
// cambia el orden, escribe el texto alternativo y borra. Las imágenes se reducen en el navegador a 1600 px (JPEG) antes de subir.
// Datos: tabla producto_imagenes (migración 340); productos.imagen_path siempre apunta a la principal (lo mantiene la base).
import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { ImagePlus, Star, ChevronLeft, ChevronRight, Trash2, Package, Camera } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { supabase } from '../../../lib/supabase'
import { leer, insertar, actualizar, borrar, rpc } from '../../../lib/api'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import CamaraFoto from '../../../components/ui/CamaraFoto'
import { ordenarGaleria, moverImagen, siguienteOrden, rutaImagenProducto, validarArchivos, LADO_LARGO, MAX_IMAGENES } from '../../../lib/plataforma/galeria'

async function reducir(archivo) {
  const url = URL.createObjectURL(archivo)
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('No se pudo leer la imagen (formato no soportado por el navegador; usa JPG, PNG o WebP).')); i.src = url })
    const k = Math.min(1, LADO_LARGO / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.86))
  } finally { URL.revokeObjectURL(url) }
}

function useUrls(imgs) {
  const [urls, setUrls] = useState({})
  useEffect(() => {
    let vivo = true
    const faltan = imgs.filter(x => !urls[x.path])
    if (!faltan.length) return
    Promise.all(faltan.map(async x => [x.path, (await urlFirmada(BUCKETS.catalogo, x.path, 1800)) ?? (await urlFirmada(BUCKETS.documentos, x.path, 1800))]))
      .then(pares => { if (vivo) setUrls(u => ({ ...u, ...Object.fromEntries(pares) })) })
    return () => { vivo = false }
  }, [imgs.map(x => x.path).join('|')])  // eslint-disable-line react-hooks/exhaustive-deps
  return urls
}

export default function GaleriaProducto({ producto, editable = false, onCambio, alto = 260 }) {
  const { organizacion } = useApp()
  const [filas, setFilas] = useState(null)
  const [sel, setSel] = useState(null)
  const [subiendo, setSubiendo] = useState(0)
  const [camara, setCamara] = useState(false)   // cámara en vivo (CamaraFoto)
  const [alt, setAlt] = useState('')
  const archivoRef = useRef(null)

  const cargar = async () => {
    const r = await leer('producto_imagenes', { sedeCol: false, filtros: { producto_id: producto.id }, limite: 50 })
    let data = r.data ?? []
    // Sin galería aún (o tabla no disponible): se muestra la foto de productos.imagen_path
    if (!data.length && producto.imagen_path) data = [{ id: '_legacy', path: producto.imagen_path, principal: true, orden: 0, _solo: true }]
    setFilas(ordenarGaleria(data))
  }
  useEffect(() => { if (producto?.id) cargar() }, [producto?.id])  // eslint-disable-line react-hooks/exhaustive-deps
  const imgs = filas ?? []
  const urls = useUrls(imgs)
  const actual = imgs.find(x => x.id === sel) ?? imgs[0]
  useEffect(() => { setAlt(actual?.texto_alt ?? '') }, [actual?.id])  // eslint-disable-line react-hooks/exhaustive-deps
  const reales = useMemo(() => imgs.filter(x => !x._solo), [imgs])
  const cambio = async () => { await cargar(); onCambio?.() }

  const subir = async lista => {
    const { aceptados, rechazos } = validarArchivos(lista, reales.length)
    rechazos.forEach(m => toast.error(m))
    if (!aceptados.length) return
    setSubiendo(aceptados.length)
    let orden = siguienteOrden(reales), hayPrincipal = reales.some(x => x.principal), ok = 0
    for (const [n, f] of aceptados.entries()) {
      try {
        const blob = await reducir(f)
        const path = rutaImagenProducto(organizacion?.id, producto.id, n)
        const up = await supabase.storage.from(BUCKETS.catalogo).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
        if (up.error) throw up.error
        const r = await insertar('producto_imagenes', { producto_id: producto.id, path, orden: hayPrincipal ? orden++ : 0, principal: !hayPrincipal })
        if (r.error) { await supabase.storage.from(BUCKETS.catalogo).remove([path]); throw r.error }
        hayPrincipal = true; ok++
      } catch (e) { toast.error(`${f.name}: ${e.message ?? e}`) }
      setSubiendo(s => s - 1)
    }
    setSubiendo(0)
    if (ok) toast.success(ok === 1 ? 'Imagen agregada' : `${ok} imágenes agregadas`)
    await cambio()
  }

  const hacerPrincipal = async x => {
    const r = await rpc('producto_imagen_principal', { p_imagen: x.id })
    if (r.error) return toast.error(r.error.message)
    toast.success('Imagen principal cambiada'); setSel(x.id); await cambio()
  }
  const mover = async (x, dir) => {
    for (const c of moverImagen(reales, x.id, dir)) { const r = await actualizar('producto_imagenes', c.id, { orden: c.orden }); if (r.error) return toast.error(r.error.message) }
    await cargar()
  }
  const eliminar = async x => {
    if (!window.confirm(x.principal && reales.length > 1 ? '¿Borrar la imagen PRINCIPAL? La siguiente imagen pasará a ser la principal.' : '¿Borrar esta imagen?')) return
    const r = await borrar('producto_imagenes', x.id)
    if (r.error) return toast.error(r.error.message)
    if (x.path?.startsWith(`${organizacion?.id}/`)) await supabase.storage.from(BUCKETS.catalogo).remove([x.path])
    if (x.principal) { const sig = reales.find(y => y.id !== x.id); if (sig) await rpc('producto_imagen_principal', { p_imagen: sig.id }) }
    setSel(null); toast.success('Imagen borrada'); await cambio()
  }
  const guardarAlt = async () => {
    if (!actual || actual._solo || (actual.texto_alt ?? '') === alt) return
    const r = await actualizar('producto_imagenes', actual.id, { texto_alt: alt.trim() || null })
    if (r.error) toast.error(r.error.message); else { toast.success('Texto guardado'); await cargar() }
  }

  if (!producto?.id) return null
  const caja = { width: '100%', height: alto, borderRadius: 10, background: '#fff', border: '1px solid var(--border)', display: 'grid', placeItems: 'center', overflow: 'hidden' }
  return (
    <div>
      <div style={caja}>
        {filas === null ? <span style={{ color: 'var(--muted)', fontSize: 13 }}>Cargando…</span>
          : actual && urls[actual.path] ? <img src={urls[actual.path]} alt={actual.texto_alt || producto.nombre} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            : <div style={{ textAlign: 'center', color: 'var(--muted)' }}><Package size={44} /><div style={{ fontSize: 12.5 }}>{actual ? 'Cargando imagen…' : 'Sin imágenes'}</div></div>}
      </div>
      {actual?.principal && imgs.length > 0 && <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}><Star size={11} style={{ verticalAlign: -1 }} /> Imagen principal (la que se ve en el catálogo, Caja y la tienda)</div>}

      {imgs.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {imgs.map(x => (
            <div key={x.id} style={{ width: 72 }}>
              <button type="button" onClick={() => setSel(x.id)} title={x.principal ? 'Principal' : 'Adicional'}
                style={{ width: 72, height: 72, padding: 0, borderRadius: 8, overflow: 'hidden', background: '#fff', cursor: 'pointer', position: 'relative',
                  border: `2px solid ${x.id === actual?.id ? 'var(--primary, #6d4bb3)' : 'var(--border)'}` }}>
                {urls[x.path] ? <img src={urls[x.path]} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <Package size={20} color="var(--muted)" />}
                {x.principal && <Star size={14} fill="#f5b301" color="#f5b301" style={{ position: 'absolute', top: 3, left: 3 }} />}
              </button>
              {editable && !x._solo && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                  {!x.principal ? <button type="button" className="btn o sm" title="Hacer principal" aria-label="Hacer principal" style={{ padding: '1px 3px' }} onClick={() => hacerPrincipal(x)}><Star size={12} /></button> : <span />}
                  {!x.principal && <button type="button" className="btn o sm" title="Mover a la izquierda" aria-label="Mover a la izquierda" style={{ padding: '1px 3px' }} onClick={() => mover(x, -1)}><ChevronLeft size={12} /></button>}
                  {!x.principal && <button type="button" className="btn o sm" title="Mover a la derecha" aria-label="Mover a la derecha" style={{ padding: '1px 3px' }} onClick={() => mover(x, 1)}><ChevronRight size={12} /></button>}
                  <button type="button" className="btn o sm" title="Borrar" aria-label="Borrar imagen" style={{ padding: '1px 3px', color: 'var(--danger, #b91c1c)' }} onClick={() => eliminar(x)}><Trash2 size={12} /></button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {editable && (
        <div style={{ marginTop: 10 }}>
          <input ref={archivoRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={e => { subir(e.target.files); e.target.value = '' }} />
          <CamaraFoto open={camara} onClose={() => setCamara(false)} titulo={`Foto de ${producto.nombre}`}
            onFoto={blob => subir([new File([blob], `camara-${Date.now()}.jpg`, { type: 'image/jpeg' })])} />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn o" disabled={!!subiendo || reales.length >= MAX_IMAGENES} onClick={() => archivoRef.current?.click()}><ImagePlus size={14} style={{ verticalAlign: -3 }} /> {subiendo ? `Subiendo ${subiendo}…` : reales.length ? 'Agregar imágenes' : 'Agregar imagen principal'}</button>
            <button type="button" className="btn o" disabled={!!subiendo || reales.length >= MAX_IMAGENES} onClick={() => setCamara(true)}><Camera size={14} style={{ verticalAlign: -3 }} /> Tomar foto</button>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>JPG, PNG o WebP, hasta {MAX_IMAGENES} por producto. La primera que subas es la principal; con ★ eliges otra y con las flechas ordenas las adicionales.</div>
          {actual && !actual._solo && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8, alignItems: 'center' }}>
              <input value={alt} onChange={e => setAlt(e.target.value)} onBlur={guardarAlt} onKeyDown={e => e.key === 'Enter' && guardarAlt()} placeholder="Texto alternativo de la imagen seleccionada (ej. «vista lateral»)" style={{ flex: 1 }} aria-label="Texto alternativo" />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
