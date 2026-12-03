// Reporte de compras cargadas (compras_documentos + compras_renglones): por factura y con su detalle (producto, modelo, color, talla, cantidad, precio de compra).
// Filtros por fechas, sucursal y proveedor; exporta a Excel desde cada tabla. ?doc=<id> abre el detalle de una compra (lo usa Cargar compras al registrar).
// Solo administración (trae costos; el RLS de las tablas ya lo impone).
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Upload, FileText, Receipt, Boxes, Wallet } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { moneda, fecha } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Tabs from '../../../components/ui/Tabs'
import DataTable from '../../../components/ui/DataTable'
import { useLectura, useProductos, num, qty } from './comun'

const FUENTE = { xml: 'XML (SAT)', pdf: 'PDF', imagen: 'Foto (OCR/IA)', excel: 'Excel', manual: 'Sin factura' }
const primeroDelMes = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10) }

export default function ReporteCompras() {
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const { sedes } = useApp()
  const puede = usePermiso('inventario.ver_costos')
  const tab = sp.get('tab') || 'facturas'
  const docId = sp.get('doc')
  const [desde, setDesde] = useState(docId ? '' : primeroDelMes())
  const [hasta, setHasta] = useState('')
  const [sede, setSede] = useState('')
  const [prov, setProv] = useState('')

  const docs = useLectura('compras-docs', 'prp_compras_documentos', { sedeCol: false, orden: { columna: 'fecha', asc: false }, limite: 3000 }, puede)
  const reng = useLectura('compras-reng', 'compras_renglones', { sedeCol: false, orden: { columna: 'created_at', asc: false }, limite: 20000 }, puede)
  const { mapa } = useProductos()

  const docsFiltrados = useMemo(() => docs.filas.filter(d =>
    (!desde || d.fecha >= desde) && (!hasta || d.fecha <= hasta) && (!sede || d.sede_id === sede) && (!prov || d.proveedor_nombre === prov)), [docs.filas, desde, hasta, sede, prov])
  const idsDocs = useMemo(() => new Set(docsFiltrados.map(d => d.id)), [docsFiltrados])
  const mapaDocs = useMemo(() => Object.fromEntries(docs.filas.map(d => [d.id, d])), [docs.filas])
  const detalle = useMemo(() => reng.filas.filter(r => idsDocs.has(r.documento_id)).map(r => {
    const d = mapaDocs[r.documento_id] ?? {}, p = mapa[r.producto_id] ?? {}
    return { ...r, fecha: d.fecha, folio: d.folio ? `${d.serie ?? ''}${d.folio}` : '—', sede_nombre: d.sede_nombre, proveedor_nombre: d.proveedor_nombre,
             sku: p.sku, modelo: p.modelo, color: p.color, talla: p.talla, codigo_barras: p.codigo_barras, producto: p.nombre ?? r.descripcion, categoria: p.categoria }
  }), [reng.filas, idsDocs, mapaDocs, mapa])

  const k = useMemo(() => ({
    facturas: docsFiltrados.length,
    subtotal: docsFiltrados.reduce((a, d) => a + num(d.subtotal), 0),
    total: docsFiltrados.reduce((a, d) => a + num(d.total || d.subtotal), 0),
    piezas: docsFiltrados.reduce((a, d) => a + num(d.piezas), 0),
  }), [docsFiltrados])
  const proveedoresLista = useMemo(() => [...new Set(docs.filas.map(d => d.proveedor_nombre).filter(Boolean))].sort(), [docs.filas])

  const abrirArchivo = async p => { const u = await urlFirmada(BUCKETS.comprobantes, p, 300); if (u) window.open(u, '_blank', 'noopener'); else toast.error('No se pudo abrir el archivo') }

  if (!puede) return <div className="card">El reporte de compras trae costos: solo administración y supervisión.</div>

  const colsDocs = [
    { key: 'fecha', label: 'Fecha', render: d => fecha(d.fecha) },
    { key: 'folio', label: 'Factura', valor: d => d.folio ? `${d.serie ?? ''}${d.folio}` : '—' },
    { key: 'proveedor_nombre', label: 'Proveedor', filtro: true },
    { key: 'rfc_emisor', label: 'RFC' },
    { key: 'sede_nombre', label: 'Sucursal', filtro: true },
    { key: 'fuente', label: 'Origen', valor: d => FUENTE[d.fuente] ?? d.fuente, filtro: true },
    { key: 'renglones', label: 'Renglones', align: 'right' },
    { key: 'piezas', label: 'Piezas', align: 'right', render: d => qty(d.piezas) },
    { key: 'subtotal', label: 'Subtotal', align: 'right', render: d => moneda(d.subtotal), valor: d => num(d.subtotal) },
    { key: 'iva', label: 'IVA', align: 'right', render: d => moneda(d.iva), valor: d => num(d.iva) },
    { key: 'total', label: 'Total', align: 'right', render: d => moneda(d.total), valor: d => num(d.total) },
    { key: 'archivo', label: 'Archivo', exportar: false, render: d => d.archivo_path ? <button className="btn o sm" onClick={e => { e.stopPropagation(); abrirArchivo(d.archivo_path) }}><FileText size={12} /> Ver</button> : '—' },
  ]
  const colsDet = [
    { key: 'fecha', label: 'Fecha', render: r => fecha(r.fecha) },
    { key: 'folio', label: 'Factura' },
    { key: 'proveedor_nombre', label: 'Proveedor', filtro: true },
    { key: 'sede_nombre', label: 'Sucursal', filtro: true },
    { key: 'sku', label: 'SKU (ID)' },
    { key: 'codigo_barras', label: 'Código de barras' },
    { key: 'producto', label: 'Producto' },
    { key: 'modelo', label: 'Modelo', filtro: true },
    { key: 'color', label: 'Color', filtro: true },
    { key: 'talla', label: 'Talla', filtro: true },
    { key: 'categoria', label: 'Línea', filtro: true },
    { key: 'cantidad', label: 'Cantidad', align: 'right', render: r => qty(r.cantidad), valor: r => num(r.cantidad) },
    { key: 'costo_unitario', label: 'Precio de compra', align: 'right', render: r => moneda(r.costo_unitario), valor: r => num(r.costo_unitario) },
    { key: 'importe', label: 'Importe', align: 'right', render: r => moneda(r.importe), valor: r => num(r.importe) },
  ]
  const doc = docId ? mapaDocs[docId] : null
  const detDoc = doc ? reng.filas.filter(r => r.documento_id === doc.id).map(r => ({ ...r, ...(mapa[r.producto_id] ? { sku: mapa[r.producto_id].sku, modelo: mapa[r.producto_id].modelo, color: mapa[r.producto_id].color, talla: mapa[r.producto_id].talla, codigo_barras: mapa[r.producto_id].codigo_barras, producto: mapa[r.producto_id].nombre } : { producto: r.descripcion }) })).sort((a, b) => a.orden - b.orden) : []

  return (
    <div>
      <PageHeader titulo="Reporte de compras" subtitulo="Facturas de proveedor cargadas y su detalle. El precio de compra es el precio unitario de la factura, sin IVA."
        acciones={<button className="btn" onClick={() => nav('/compras/cargar')}><Upload size={14} /> Cargar compra</button>} />

      {doc && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>Compra {doc.folio ? `${doc.serie ?? ''}${doc.folio}` : ''} · {doc.proveedor_nombre ?? 'Sin proveedor'} · {doc.sede_nombre} · {fecha(doc.fecha)}</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              {doc.archivo_path && <button className="btn o sm" onClick={() => abrirArchivo(doc.archivo_path)}><FileText size={12} /> Ver archivo</button>}
              <button className="btn o sm" onClick={() => { sp.delete('doc'); setSp(sp) }}>Cerrar</button>
            </div>
          </div>
          <div style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 8px' }}>
            {FUENTE[doc.fuente]}{doc.uuid_fiscal ? ` · UUID ${doc.uuid_fiscal}` : ''} · {doc.renglones} renglones · {qty(doc.piezas)} piezas · subtotal {moneda(doc.subtotal)} · IVA {moneda(doc.iva)} · total {moneda(doc.total)}
            {doc.renglones_omitidos > 0 ? ` · ${doc.renglones_omitidos} renglón(es) de la factura no se cargaron` : ''}
          </div>
          <DataTable columnas={colsDet.filter(c => !['fecha', 'folio', 'proveedor_nombre', 'sede_nombre'].includes(c.key))} filas={detDoc} tamanoPagina={50} exportarNombre={`compra_${doc.folio ?? doc.id}`} buscador={false} />
        </div>
      )}

      <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
        <label>Desde<input type="date" value={desde} onChange={e => setDesde(e.target.value)} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></label>
        <label>Sucursal<select value={sede} onChange={e => setSede(e.target.value)}><option value="">Todas</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
        <label>Proveedor<select value={prov} onChange={e => setProv(e.target.value)}><option value="">Todos</option>{proveedoresLista.map(p => <option key={p}>{p}</option>)}</select></label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 12 }}>
        <KPICard title="Facturas" value={k.facturas} icon={Receipt} />
        <KPICard title="Piezas compradas" value={qty(k.piezas)} icon={Boxes} />
        <KPICard title="Subtotal (sin IVA)" value={moneda(k.subtotal)} icon={Wallet} />
        <KPICard title="Total con IVA" value={moneda(k.total)} icon={Wallet} />
      </div>

      <Tabs value={tab} onChange={t => { sp.set('tab', t); setSp(sp) }} items={[{ id: 'facturas', label: 'Por factura' }, { id: 'detalle', label: 'Detalle por producto' }]} />
      {tab === 'facturas' && <DataTable columnas={colsDocs} filas={docsFiltrados} cargando={docs.cargando} error={docs.error} exportarNombre="compras" vacio="No hay compras cargadas en el periodo."
        onFila={d => { sp.set('doc', d.id); setSp(sp); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />}
      {tab === 'detalle' && <DataTable columnas={colsDet} filas={detalle} cargando={reng.cargando} error={reng.error} exportarNombre="compras_detalle" tamanoPagina={50} vacio="No hay renglones en el periodo." />}
    </div>
  )
}
