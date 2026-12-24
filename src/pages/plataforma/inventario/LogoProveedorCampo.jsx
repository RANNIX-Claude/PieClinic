// Campo de imagen del logo del proveedor: elegir archivo, arrastrar o pegar (Ctrl+V). La imagen se reduce a PNG (conserva transparencia)
// y se sube al Guardar, no antes, para no dejar archivos sueltos si se cancela.
import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../../lib/supabase'
import { rutaStorage, BUCKETS } from '../../../lib/urlFirmada'
import LogoProveedor from '../../../components/ui/LogoProveedor'

async function aPng(file, maxPx = 512) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w = img.naturalWidth || maxPx, h = img.naturalHeight || maxPx   // un SVG puede no traer medidas
    const k = Math.min(1, maxPx / Math.max(w, h))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return await new Promise(ok => c.toBlob(ok, 'image/png'))
  } finally { URL.revokeObjectURL(url) }
}

/** Sube el logo y devuelve su ruta (lanza error si no se pudo). */
export async function subirLogo(organizacionId, blob) {
  const ruta = rutaStorage(organizacionId, 'proveedores', `${crypto.randomUUID()}.png`)
  const { error } = await supabase.storage.from(BUCKETS.logos).upload(ruta, blob, { contentType: 'image/png', upsert: false })
  if (error) throw new Error(`No se pudo subir el logo: ${error.message}`)
  return ruta
}
export const quitarArchivoLogo = ruta => (ruta ? supabase.storage.from(BUCKETS.logos).remove([ruta]).catch(() => {}) : null)

/** valor: undefined = sin cambio · null = quitar · Blob = logo nuevo */
export default function LogoProveedorCampo({ nombre, rutaActual, valor, onCambio }) {
  const input = useRef(null)
  const [previa, setPrevia] = useState(null)
  useEffect(() => {
    if (!valor) { setPrevia(null); return }
    const u = URL.createObjectURL(valor)
    setPrevia(u)
    return () => URL.revokeObjectURL(u)
  }, [valor])
  const usar = async f => {
    if (!f) return
    if (!f.type.startsWith('image/')) return toast.error('El logo debe ser una imagen (PNG, JPG, WebP o SVG)')
    const blob = await aPng(f).catch(() => null)
    if (blob) onCambio(blob); else toast.error('No se pudo leer la imagen')
  }
  const usarRef = useRef(usar); usarRef.current = usar
  useEffect(() => {
    const pegar = e => { const f = [...(e.clipboardData?.files ?? [])].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); usarRef.current(f) } }
    document.addEventListener('paste', pegar)
    return () => document.removeEventListener('paste', pegar)
  }, [])
  const ruta = valor === undefined ? rutaActual : null
  const hay = !!(previa || ruta)
  return (
    <div className="field" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); usar(e.dataTransfer.files?.[0]) }}>
      <label>Logo del proveedor</label>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        {previa ? <img src={previa} alt="Logo nuevo" style={{ width: 84, height: 84, objectFit: 'contain', background: '#fff', border: '1px solid var(--border)', borderRadius: 8 }} />
          : <LogoProveedor nombre={nombre} ruta={ruta} lado={84} />}
        <div>
          <input ref={input} type="file" accept="image/*" aria-label="Archivo del logo" style={{ display: 'none' }} onChange={e => { usar(e.target.files?.[0]); e.target.value = '' }} />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn o sm" onClick={() => input.current?.click()}><ImagePlus size={13} /> {hay ? 'Cambiar logo' : 'Subir logo'}</button>
            {hay && <button type="button" className="btn o sm" onClick={() => onCambio(rutaActual ? null : undefined)}><Trash2 size={13} /> Quitar</button>}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>También puedes arrastrar la imagen aquí o pegarla con Ctrl+V. Se guarda al pulsar Guardar.</div>
        </div>
      </div>
    </div>
  )
}
