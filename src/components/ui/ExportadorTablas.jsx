import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import MenuExportar from './MenuExportar'
import { leerTablaDom } from '../../lib/exportarTabla'
import { puedeExportar } from '../../lib/exportarPermiso'
import { useApp } from '../../context/AppContext'

// Exportador para las tablas PROPIAS de cada pantalla (las que no usan DataTable, que ya trae su menú):
// al pasar el cursor (o tocar) una tabla aparece «Exportar» en su esquina superior derecha, con Excel, CSV y PDF de las
// filas que la tabla muestra en ese momento (con los filtros de la pantalla ya aplicados).
// Se excluyen: tablas de DataTable ([data-exportable]), hojas de impresión, tablas con [data-sin-exportar] y tablas de menos de 1 fila.
const esExportable = t => !t.closest('[data-exportable], [data-sin-exportar], .hoja-print, [role="dialog"] [data-sin-exportar]') && (t.tBodies[0]?.rows.length ?? t.rows.length - 1) >= 1

export default function ExportadorTablas() {
  const { rol } = useApp()
  const permitido = puedeExportar(rol)
  const tabla = useRef(null)
  const [rect, setRect] = useState(null)
  const ocultar = useRef(null)
  useEffect(() => {
    if (!permitido) return
    const sobre = e => {
      if (e.target.closest?.('[data-exportador-flotante]')) { clearTimeout(ocultar.current); return }
      const t = e.target.closest?.('table')
      if (t && esExportable(t)) { clearTimeout(ocultar.current); tabla.current = t; setRect(t.getBoundingClientRect()); return }
      clearTimeout(ocultar.current)
      ocultar.current = setTimeout(() => { tabla.current = null; setRect(null) }, 700)
    }
    const mover = () => { const t = tabla.current; if (t) setRect(t.isConnected ? t.getBoundingClientRect() : null) }
    document.addEventListener('mouseover', sobre)
    window.addEventListener('scroll', mover, true); window.addEventListener('resize', mover)
    return () => { document.removeEventListener('mouseover', sobre); window.removeEventListener('scroll', mover, true); window.removeEventListener('resize', mover); clearTimeout(ocultar.current) }
  }, [permitido])
  if (!permitido || !rect || !tabla.current || rect.bottom < 0 || rect.top > innerHeight) return null
  const minTop = (document.querySelector('header')?.getBoundingClientRect().bottom ?? 0) + 6 // nunca encima del cintillo
  const top = rect.top - 34 >= minTop ? rect.top - 34 : Math.max(minTop, rect.top + 4)
  const right = Math.max(8, innerWidth - Math.min(rect.right, innerWidth - 8))
  const t = tabla.current
  return createPortal(
    <div data-exportador-flotante style={{ position: 'fixed', top, right, zIndex: 70, background: 'var(--white, #fff)', borderRadius: 8, boxShadow: '0 2px 8px rgba(0,0,0,.15)' }}>
      <MenuExportar obtener={() => leerTablaDom(t)} titulo={() => t.caption?.innerText?.trim() || undefined} />
    </div>, document.body)
}
