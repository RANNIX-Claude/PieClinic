// Botones Grid / Mosaico / Analítica, iguales en Proveedores, Gastos y Recursos Humanos.
import { BarChart3, LayoutGrid, List } from 'lucide-react'

const VISTAS = { grid: ['Grid', List], mosaico: ['Mosaico', LayoutGrid], analitica: ['Analítica', BarChart3] }
export default function VistasConmutador({ vista, onVista, vistas = ['grid', 'mosaico', 'analitica'] }) {
  return (
    <div className="seg" style={{ display: 'inline-flex', gap: 2 }}>
      {vistas.map(v => { const [l, Icono] = VISTAS[v]; return <button key={v} type="button" className={`btn sm ${vista === v ? '' : 'o'}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }} onClick={() => onVista(v)} aria-pressed={vista === v}><Icono size={13} /> {l}</button> })}
    </div>)
}
