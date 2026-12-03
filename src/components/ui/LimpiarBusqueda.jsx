// Tache (✕) dentro de una caja de búsqueda: borra lo escrito o leído con el escáner de un solo clic.
// Va dentro del contenedor con position: relative de la caja; el input debe dejar espacio a la derecha (paddingRight ≈ 32).
// Solo aparece cuando hay texto. Tecla Esc en la caja hace lo mismo (ver teclaLimpiar).
import { X } from 'lucide-react'

export default function LimpiarBusqueda({ valor, onLimpiar }) {
  if (!valor) return null
  return (
    <button type="button" aria-label="Limpiar búsqueda" title="Limpiar"
      onMouseDown={e => e.preventDefault()}
      onClick={e => { onLimpiar(); e.currentTarget.parentElement?.querySelector('input')?.focus() }}
      style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', width: 26, height: 26, borderRadius: 13, border: 0,
        background: 'rgba(0,0,0,.08)', color: 'var(--text, #333)', display: 'grid', placeItems: 'center', cursor: 'pointer', padding: 0 }}>
      <X size={15} />
    </button>
  )
}

/** onKeyDown para la caja: Esc borra. */
export const teclaLimpiar = onLimpiar => e => { if (e.key === 'Escape' && e.currentTarget.value) { e.preventDefault(); onLimpiar() } }
