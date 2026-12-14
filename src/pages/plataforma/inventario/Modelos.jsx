// Modelos (grandes productos) con variantes de color y talla: la lista con cuántas variantes tiene cada uno, su precio y su existencia total en la red.
// Alta y expediente: solo administración y supervisión. La consulta de existencias para todos está en «Consulta de producto».
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Layers, Package, Tags as Shapes } from 'lucide-react'
import { moneda } from '../../../lib/formato'
import { usePermiso } from '../../../lib/permisos'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import DataTable from '../../../components/ui/DataTable'
import StatusBadge from '../../../components/ui/StatusBadge'
import { useLectura, msgError, num, qty } from './comun'

export default function Modelos() {
  const nav = useNavigate()
  const puede = usePermiso('modelos.editar')
  const modelos = useLectura('modelos', 'producto_modelos', { sedeCol: false, sedeId: null, orden: { columna: 'codigo' }, limite: 20000 })
  const ex = useLectura('modelos-ex', 'prp_modelo_existencias', { sedeCol: false, sedeId: null, limite: 60000, columnas: 'modelo_id,producto_id,sede_id,existencia,precio_lista,producto_estado' })

  const filas = useMemo(() => {
    const por = new Map()
    ex.filas.forEach(r => {
      if (!por.has(r.modelo_id)) por.set(r.modelo_id, { vars: new Map(), total: 0 })
      const g = por.get(r.modelo_id)
      if (r.producto_estado !== 'pausado' && !g.vars.has(r.producto_id)) g.vars.set(r.producto_id, num(r.precio_lista))
      g.total += num(r.existencia)
    })
    return modelos.filas.map(m => {
      const g = por.get(m.id) ?? { vars: new Map(), total: 0 }
      const precios = [...g.vars.values()].filter(p => p > 0)
      return { ...m, variantes: g.vars.size, existencia: g.total, pmin: precios.length ? Math.min(...precios) : null, pmax: precios.length ? Math.max(...precios) : null }
    })
  }, [modelos.filas, ex.filas])

  const cols = [
    { key: 'codigo', label: 'ID del modelo', render: f => <b>{f.codigo}</b> },
    { key: 'nombre', label: 'Nombre' },
    { key: 'marca', label: 'Marca', filtro: true, render: f => f.marca ?? '—' },
    { key: 'categoria', label: 'Línea', filtro: true },
    { key: 'ejes', label: 'Varía por', valor: f => [f.eje_color && 'Color', f.eje_talla && 'Talla'].filter(Boolean).join(' y ') },
    { key: 'variantes', label: 'Variantes', align: 'right', valor: f => f.variantes },
    { key: 'precio', label: 'Precio de lista', align: 'right', valor: f => f.pmin ?? 0, render: f => (f.pmin == null ? <span style={{ color: 'var(--muted)' }}>sin precio</span> : f.pmin === f.pmax ? moneda(f.pmin) : `${moneda(f.pmin)} – ${moneda(f.pmax)}`) },
    { key: 'existencia', label: 'Existencia en la red', align: 'right', valor: f => f.existencia, render: f => <b>{qty(f.existencia)}</b> },
    { key: 'estado', label: 'Estado', filtro: true, render: f => <>{f.datos_prueba && <span className="bd a" style={{ marginRight: 4 }} title="Modelo de ejemplo sembrado solo en QA">Prueba</span>}<StatusBadge estado={f.estado} variante={f.estado === 'activo' ? 'v' : 'n'} /></> },
  ]

  return (
    <div className="pagina">
      <PageHeader titulo="Modelos y variantes" subtitulo="Grandes productos con variantes de color y talla: cada combinación tiene su SKU, su código de barras y su existencia por sucursal"
        acciones={puede && <button className="btn" onClick={() => nav('/inventario/modelos/nuevo')} data-testid="nuevo-modelo"><Plus size={14} /> Nuevo gran producto</button>} />
      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Modelos" value={modelos.filas.length} icon={Shapes} loading={modelos.cargando} />
        <KPICard title="Variantes activas" value={filas.reduce((a, f) => a + f.variantes, 0)} icon={Layers} color="var(--green)" loading={ex.cargando} />
        <KPICard title="Piezas en la red" value={qty(filas.reduce((a, f) => a + f.existencia, 0))} icon={Package} color="var(--gold)" loading={ex.cargando} />
      </div>
      <DataTable columnas={cols} filas={filas} cargando={modelos.cargando || ex.cargando} error={msgError(modelos.error || ex.error)} exportarNombre="modelos_variantes" tamanoPagina={30}
        placeholderBusqueda="Buscar ID, nombre, marca o línea…" onFila={f => nav(`/inventario/modelos/${f.id}`)}
        vacio={{ title: 'Aún no hay modelos', description: 'Da de alta un gran producto con «Nuevo gran producto» y genera sus variantes de color y talla.' }} />
    </div>
  )
}
