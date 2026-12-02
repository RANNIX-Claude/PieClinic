// Líneas de producto = las categorías que traen los productos en los distintos catálogos (Codo, Rodilla, Tobillo-Pie, Línea ortopedia…).
// Se arma con el catálogo único; no hay tabla aparte. Cuántos productos tiene cada línea, de qué marcas, cuántos con precio y foto, y su existencia en total y por sucursal.
// Un clic abre el catálogo filtrado por la línea.
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { colCosto, columnasVisibles } from '../../../lib/plataforma/visibilidadCostos'
import { moneda } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import DataTable from '../../../components/ui/DataTable'
import { useLectura, useProductos, msgError, num, qty } from './comun'

export default function LineasProducto() {
  const nav = useNavigate()
  const { sedes } = useApp()
  const verCostos = usePermiso('inventario.ver_costos')
  const { productos, cargando, error } = useProductos()
  const inv = useLectura('lin-inv', 'prp_inventario', { sedeId: null, limite: 20000 })

  const filas = useMemo(() => {
    const porProd = new Map()
    inv.filas.forEach(i => { if (!porProd.has(i.producto_id)) porProd.set(i.producto_id, []); porProd.get(i.producto_id).push(i) })
    const g = new Map()
    productos.filter(p => p.estado !== 'pausado').forEach(p => {
      const nombre = (p.categoria ?? '').trim() || 'Sin categoría'
      const k = nombre.toLowerCase()
      if (!g.has(k)) g.set(k, { linea: nombre, productos: 0, conPrecio: 0, conFoto: 0, marcas: new Set(), total: 0, porSede: Object.fromEntries(sedes.map(s => [s.id, 0])), valor: 0 })
      const x = g.get(k)
      x.productos++; if (num(p.precio_lista) > 0) x.conPrecio++; if (p.imagen_path) x.conFoto++; x.marcas.add((p.marca ?? '').trim() || 'Sin marca')
      ;(porProd.get(p.id) ?? []).forEach(i => { x.total += num(i.existencia); if (x.porSede[i.sede_id] != null) x.porSede[i.sede_id] += num(i.existencia); x.valor += num(i.valor) })
    })
    return [...g.values()].map(x => ({ ...x, marcasTxt: [...x.marcas].sort().join(', ') })).sort((a, b) => b.productos - a.productos)
  }, [productos, inv.filas, sedes])

  const cols = columnasVisibles([
    { key: 'linea', label: 'Línea', render: f => <b>{f.linea}</b> },
    { key: 'productos', label: 'Productos', align: 'right', valor: f => f.productos },
    { key: 'marcasTxt', label: 'Marcas', filtro: true },
    { key: 'conPrecio', label: 'Con precio', align: 'right', render: f => `${f.conPrecio} de ${f.productos}`, valor: f => f.conPrecio },
    { key: 'conFoto', label: 'Con foto', align: 'right', render: f => `${f.conFoto} de ${f.productos}`, valor: f => f.conFoto },
    ...sedes.map(s => ({ key: `s_${s.id}`, label: s.nombre, align: 'right', render: f => qty(f.porSede[s.id]), valor: f => f.porSede[s.id] })),
    { key: 'total', label: 'Existencia total', align: 'right', render: f => <b>{qty(f.total)}</b>, valor: f => f.total },
    colCosto({ key: 'valor', label: 'Valor al costo', align: 'right', render: f => moneda(f.valor), valor: f => f.valor }),
  ], verCostos)

  return (
    <div className="pagina">
      <PageHeader titulo="Líneas de producto" subtitulo="Productos agrupados por la categoría de sus catálogos · un clic abre el catálogo de esa línea" />
      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Líneas" value={filas.length} loading={cargando} />
        <KPICard title="Productos activos" value={filas.reduce((a, f) => a + f.productos, 0)} color="var(--green)" loading={cargando} />
        <KPICard title="Piezas en existencia" value={qty(filas.reduce((a, f) => a + f.total, 0))} color="var(--gold)" loading={cargando || inv.cargando} />
      </div>
      <DataTable columnas={cols} filas={filas} cargando={cargando || inv.cargando} error={msgError(error || inv.error)} exportarNombre="lineas_producto" tamanoPagina={30}
        onFila={f => nav(`/productos/catalogo?categoria=${encodeURIComponent(f.linea)}`)}
        vacio={{ title: 'Sin productos', description: 'No hay productos activos en el catálogo.' }} />
    </div>
  )
}
