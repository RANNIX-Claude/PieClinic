import { useEffect, useRef, useState } from 'react'
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react'
import toast from 'react-hot-toast'
import { useApp } from '../../context/AppContext'
import { exportarTabla, FORMATOS, nombreArchivo } from '../../lib/exportarTabla'
import { bitacoraExportar } from '../../lib/bitacora'
import { puedeExportar } from '../../lib/exportarPermiso'

const ICONOS = { xlsx: FileSpreadsheet, csv: FileText, pdf: Printer }

/** Título de la pantalla actual (encabezado h1 o el título de la pestaña). */
export const tituloPantalla = () => document.querySelector('main h1, h1')?.innerText?.trim() || document.title.split('·')[0].trim() || 'Datos'

/**
 * Botón «Exportar» con Excel, CSV y PDF. Siempre exporta el UNIVERSO FILTRADO que entrega `obtener()`:
 *   obtener: () => ({ columnas: [etiquetas], filas: [[valores]] })   (se llama al momento de exportar)
 *   titulo, nombre (archivo), criterios (texto), entidad (bitácora), onExcel (sustituye el Excel, p. ej. exportación del servidor)
 */
export default function MenuExportar({ obtener, titulo, nombre, criterios, entidad, onExcel, deshabilitado, compacto, etiqueta = 'Exportar' }) {
  const { organizacion, sedeActiva, perfil, user, rol } = useApp()
  const [abierto, setAbierto] = useState(null) // posición fija del menú (escapa de tarjetas con overflow oculto)
  const [ocupado, setOcupado] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!abierto) return
    const f = e => { if (ref.current && !ref.current.contains(e.target)) setAbierto(null) }
    const k = e => { if (e.key === 'Escape') setAbierto(null) }
    const cerrar = () => setAbierto(null)
    window.addEventListener('scroll', cerrar, true)
    document.addEventListener('mousedown', f); document.addEventListener('keydown', k)
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k); window.removeEventListener('scroll', cerrar, true) }
  }, [abierto])

  if (!puedeExportar(rol)) return null   // Operario y Podólogo no exportan (lib/exportarPermiso.js)

  async function ir(formato) {
    setAbierto(null); setOcupado(true)
    try {
      if (formato === 'xlsx' && onExcel) { await onExcel(); return }
      const { columnas, filas, moneda, totales } = obtener()
      if (!filas.length) { toast('No hay registros que exportar con estos criterios'); return }
      const t = (typeof titulo === 'function' ? titulo() : titulo) || tituloPantalla()
      const crit = typeof criterios === 'function' ? criterios() : criterios
      await exportarTabla(formato, {
        titulo: t, nombre, columnas, filas, moneda, totales, criterios: crit,
        organizacion: organizacion?.nombre, sede: sedeActiva?.nombre ?? 'Todas las sedes',
        usuario: perfil ? [perfil.nombre, perfil.apellidos].filter(Boolean).join(' ') : user?.email,
        logo: `${location.origin}${import.meta.env.BASE_URL}logo.png`,
      })
      bitacoraExportar(entidad || nombreArchivo(nombre || t), { formato, filas: filas.length, criterios: crit || null }, sedeActiva?.id ?? null)
    } catch (e) { toast.error(`No se pudo exportar: ${e.message ?? e}`) } finally { setOcupado(false) }
  }

  return (
    <div ref={ref} style={{ position: 'relative' }} data-exportador>
      <button type="button" className="btn o sm" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setAbierto(a => (a ? null : { top: r.bottom + 4, right: Math.max(8, innerWidth - r.right) })) }} disabled={deshabilitado || ocupado} aria-haspopup="menu" aria-expanded={!!abierto}
        title="Exportar lo que está filtrado (todas las páginas) a Excel, CSV o PDF">
        <Download size={12} style={{ verticalAlign: -2 }} />{compacto ? '' : ` ${ocupado ? 'Exportando…' : etiqueta}`}
      </button>
      {abierto && (
        <div role="menu" style={{ position: 'fixed', right: abierto.right, top: abierto.top, zIndex: 90, background: 'var(--white, #fff)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,.18)', minWidth: 170, overflow: 'hidden' }}>
          {FORMATOS.map(f => { const Ic = ICONOS[f.id]; return (
            <button key={f.id} type="button" role="menuitem" onClick={() => ir(f.id)}
              style={{ width: '100%', padding: '9px 12px', background: 'none', border: 0, cursor: 'pointer', display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--text)', textAlign: 'left' }}>
              <Ic size={14} /> {f.etiqueta}
            </button>) })}
        </div>
      )}
    </div>
  )
}
