// Apartado «Inventario» del administrador en el celular (pestaña de la barra inferior): lo que se hace desde el teléfono, a un toque.
// Cada opción aparece solo si está en el menú de la persona.
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { resolverIcono } from '../../../lib/iconos'
import { useMenu } from '../../../components/layout/Sidebar'
import PageHeader from '../../../components/ui/PageHeader'

const PRINCIPAL = { path: '/inventario-movil/complemento', titulo: 'Agregar producto', detalle: 'Complemento de inventario: escanea, toma la foto y pon las piezas. Se aplica al instante.' }
const OPCIONES = [
  { path: '/inventario/consulta', detalle: 'Qué hay y a qué precio, por sucursal' },
  { path: '/inventario-movil/inicial', detalle: 'Avance por persona y autorización' },
  { path: '/traspasos', detalle: 'Mover piezas entre sucursales' },
  { path: '/inventario/validacion', detalle: 'Hoja para revisar en el piso' },
  { path: '/inventario/movimientos', detalle: 'Entradas, salidas y ajustes' },
]

export default function InventarioApartadoMovil() {
  const items = useMenu().flatMap(g => g.items)
  const opciones = [PRINCIPAL, ...OPCIONES].map(o => ({ ...items.find(i => i.path === o.path), ...o })).filter(o => o.label)
  return (
    <div className="pagina">
      <PageHeader titulo="Inventario" />
      <div style={{ display: 'grid', gap: 10 }}>
        {opciones.map(o => {
          const Icono = resolverIcono(o.icon), fuerte = o === opciones[0] && o.path === PRINCIPAL.path
          return (
            <Link key={o.path} to={o.path} className="card" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 64, margin: 0, textDecoration: 'none', color: fuerte ? '#fff' : 'inherit', ...(fuerte ? { background: 'var(--accent)' } : null) }}>
              <Icono size={26} style={{ flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: fuerte ? 18 : 15 }}>{o.titulo ?? o.label}</b><span style={{ display: 'block', fontSize: 13, opacity: .85 }}>{o.detalle}</span></span>
              <ChevronRight size={20} style={{ flexShrink: 0 }} />
            </Link>
          )
        })}
      </div>
    </div>
  )
}
