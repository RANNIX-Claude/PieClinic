// Miniatura de una foto de un bucket privado, para celdas de tabla. Se firma al entrar a la pantalla y en lote (una petición por tanda, no una por foto).
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'

const VIGENCIA = 1800
const cache = new Map()   // `${bucket}|${ruta}` → { url, hasta }
const cola = new Map()    // bucket → Map(ruta → [resolver])
let turno = null

async function despachar() {
  turno = null
  const lotes = [...cola]; cola.clear()
  await Promise.all(lotes.map(async ([bucket, rutas]) => {
    const r = await supabase.storage.from(bucket).createSignedUrls([...rutas.keys()], VIGENCIA).catch(() => ({ data: null }))
    const urls = Object.fromEntries((r.data ?? []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]))
    for (const [ruta, avisar] of rutas) {
      if (urls[ruta]) cache.set(`${bucket}|${ruta}`, { url: urls[ruta], hasta: Date.now() + (VIGENCIA - 120) * 1000 })
      avisar.forEach(f => f(urls[ruta] ?? null))
    }
  }))
}
function firmar(bucket, ruta) {
  const c = cache.get(`${bucket}|${ruta}`)
  if (c && c.hasta > Date.now()) return Promise.resolve(c.url)
  return new Promise(ok => {
    if (!cola.has(bucket)) cola.set(bucket, new Map())
    const m = cola.get(bucket)
    m.set(ruta, [...(m.get(ruta) ?? []), ok])
    turno ??= setTimeout(despachar, 40)
  })
}

export default function FotoMini({ buckets, ruta, alt, lado = 44, enlace = true, ajuste = 'cover' }) {
  const ref = useRef(null)
  const [url, setUrl] = useState(undefined)   // undefined = pendiente · null = no abrió
  const clave = buckets.join('|')
  useEffect(() => {
    setUrl(undefined)
    if (!ruta || !ref.current) return
    let vivo = true
    const obs = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      obs.disconnect()
      let u = null
      for (const b of clave.split('|')) if ((u = await firmar(b, ruta))) break
      if (vivo) setUrl(u)
    }, { rootMargin: '200px' })
    obs.observe(ref.current)
    return () => { vivo = false; obs.disconnect() }
  }, [clave, ruta])
  if (!ruta) return <span style={{ color: 'var(--muted)' }}>—</span>
  const caja = { width: lado, height: lado, borderRadius: 6, background: ajuste === 'contain' ? '#fff' : 'rgba(0,0,0,.05)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', verticalAlign: 'middle' }
  if (!url) return <span ref={ref} style={{ ...caja, fontSize: 9, color: 'var(--muted)', textAlign: 'center' }}>{url === null ? 'No abrió' : ''}</span>
  if (!enlace) return <span ref={ref} style={caja}><img src={url} alt={alt} loading="lazy" style={{ width: '100%', height: '100%', objectFit: ajuste }} /></span>   // dentro de un botón no puede ir una liga
  return <a ref={ref} href={url} target="_blank" rel="noopener noreferrer" title={`${alt} · abrir en grande`} onClick={e => e.stopPropagation()} style={caja}>
    <img src={url} alt={alt} loading="lazy" style={{ width: '100%', height: '100%', objectFit: ajuste }} /></a>
}
