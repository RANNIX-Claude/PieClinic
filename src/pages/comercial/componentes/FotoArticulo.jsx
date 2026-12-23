// Foto opcional en «Agregar artículo» de Caja: tomarla con el celular o elegirla, verla antes de guardar y quitarla. Solo la elige; la sube quien guarda.
import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import toast from 'react-hot-toast'

export default function FotoArticulo({ archivo, onArchivo, disabled }) {
  const input = useRef(null)
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!archivo) { setUrl(null); return }
    const u = URL.createObjectURL(archivo); setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [archivo])
  const elegir = e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    if (!f.type.startsWith('image/')) return toast.error('Ese archivo no es una foto')
    onArchivo(f)
  }
  return (
    <div className="cj-alta-todo cj-alta-foto">
      <input ref={input} type="file" accept="image/*" onChange={elegir} hidden aria-label="Foto del producto" />
      {url && <img src={url} alt="Foto del producto que se va a guardar" />}
      <button type="button" className="btn o" disabled={disabled} onClick={() => input.current?.click()}><Camera size={16} style={{ verticalAlign: -3 }} /> {url ? 'Cambiar foto' : 'Agregar foto (opcional)'}</button>
      {url && <button type="button" className="btn o" disabled={disabled} onClick={() => onArchivo(null)}>Quitar</button>}
      {!url && <small>Tómala con el celular o elígela; se verá en Caja y en el catálogo.</small>}
    </div>
  )
}
