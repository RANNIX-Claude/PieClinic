// Reporte de compras cargadas (compras_documentos + compras_renglones): por factura y con su detalle (producto, modelo, color, talla, cantidad, precio de compra).
// Filtros por fechas, sucursal, proveedor, línea y producto; vistas por factura, por producto (cuándo y a quién se ha comprado cada uno), por proveedor y detalle.
// Cada fila lleva a su expediente (producto o proveedor) o a la factura. Exporta a Excel desde cada tabla. ?doc=<id> abre el detalle de una compra (lo usa Cargar compras al registrar).
// Solo administración (trae costos; el RLS de las tablas ya lo impone).
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Upload, FileText, Receipt, Boxes, Wallet, CalendarClock } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { moneda, fecha } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Tabs from '../../../components/ui/Tabs'
import DataTable from '../../../components/ui/DataTable'
import LogoProveedor from '../../../components/ui/LogoProveedor'
import { CeldaLotes, ModalLotes } from './LotesCompra'
import { useLectura, useProductos, useProveedores, num, qty } from './comun'

// Estado de pago de la compra (migración 400: la factura abre su cuenta por pagar; se paga en Finanzas → Cuentas por pagar)
const PAGO = { sin_cuenta: ['Sin cuenta por pagar', 'var(--muted)'], programada: ['Por pagar', 'var(--gold)'], parcial: ['Pago parcial', 'var(--gold)'], vencida: ['Vencida', 'var(--red)'], pagada: ['Pagada', 'var(--green)'], cancelada: ['Cancelada', 'var(--muted)'] }
const FORMA = { transferencia: 'Transferencia', cheque: 'Cheque', tarjeta_clinica: 'Tarjeta de la clínica' }
const BadgePago = ({ e }) => <span style={{ color: (PAGO[e] ?? PAGO.sin_cuenta)[1], fontWeight: 600, whiteSpace: 'nowrap' }}>{(PAGO[e] ?? PAGO.sin_cuenta)[0]}</span>
const FUENTE = { xml: 'XML (SAT)', pdf: 'PDF', imagen: 'Foto (OCR/IA)', excel: 'Excel', manual: 'Sin factura' }

export default function ReporteCompras() {
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const { sedes } = useApp()
  const puede = usePermiso('inventario.ver_costos')
  const esAdmin = usePermiso('compras.editar')
  const tab = sp.get('tab') || 'facturas'
  const docId = sp.get('doc')
  const [desde, setDesde] = useState('')   // sin fecha por omisión: la carga inicial y las compras viejas deben verse
  const [hasta, setHasta] = useState('')
  const [sede, setSede] = useState('')
  const [prov, setProv] = useState(sp.get('proveedor') || '')
  const [linea, setLinea] = useState('')
  const [texto, setTexto] = useState('')

  const docs = useLectura('compras-docs', 'prp_compras_documentos', { sedeCol: false, orden: { columna: 'fecha', asc: false }, limite: 3000 }, puede)
  const reng = useLectura('compras-reng', 'compras_renglones', { sedeCol: false, orden: { columna: 'created_at', asc: false }, limite: 20000 }, puede)
  const { mapa } = useProductos()
  const lot = useLectura('compras-lotes', 'prp_compras_renglones', { sedeCol: false, columnas: 'id,lotes,lotes_texto,vence', orden: { columna: 'id' }, limite: 20000 }, puede)   // 610
  const lotesDe = useMemo(() => Object.fromEntries(lot.filas.filter(r => r.lotes).map(r => [r.id, r])), [lot.filas])
  const [lotear, setLotear] = useState(null)
  const { mapa: provs } = useProveedores()

  const docsFiltrados = useMemo(() => docs.filas.filter(d =>
    (!desde || d.fecha >= desde) && (!hasta || d.fecha <= hasta) && (!sede || d.sede_id === sede) && (!prov || d.proveedor_nombre === prov)), [docs.filas, desde, hasta, sede, prov])
  const idsDocs = useMemo(() => new Set(docsFiltrados.map(d => d.id)), [docsFiltrados])
  const mapaDocs = useMemo(() => Object.fromEntries(docs.filas.map(d => [d.id, d])), [docs.filas])
  const detalleTodo = useMemo(() => reng.filas.filter(r => idsDocs.has(r.documento_id)).map(r => {
    const d = mapaDocs[r.documento_id] ?? {}, p = mapa[r.producto_id] ?? {}
    return { ...r, fecha: d.fecha, folio: d.folio ? `${d.serie ?? ''}${d.folio}` : '—', sede_nombre: d.sede_nombre, proveedor_nombre: d.proveedor_nombre, proveedor_id: d.proveedor_id, archivo_path: d.archivo_path,
             sku: p.sku, modelo: p.modelo, color: p.color, talla: p.talla, codigo_barras: p.codigo_barras, producto: p.nombre ?? r.descripcion, categoria: p.categoria }
  }), [reng.filas, idsDocs, mapaDocs, mapa])
  const lineasLista = useMemo(() => [...new Set(detalleTodo.map(r => r.categoria).filter(Boolean))].sort(), [detalleTodo])
  // línea y producto filtran renglones; si hay alguno de los dos, las facturas y cifras se limitan a las que traen esos productos
  const t = texto.trim().toLowerCase()
  const detalle = useMemo(() => detalleTodo.filter(r => (!linea || r.categoria === linea) &&
    (!t || [r.producto, r.sku, r.codigo_barras, r.clave_proveedor, r.descripcion].some(v => String(v ?? '').toLowerCase().includes(t)))), [detalleTodo, linea, t])
  const docsVista = useMemo(() => { if (!linea && !t) return docsFiltrados; const ids = new Set(detalle.map(r => r.documento_id)); return docsFiltrados.filter(d => ids.has(d.id)) }, [docsFiltrados, detalle, linea, t])
  // Por producto: cuántas veces y cuándo se compró, a quién, piezas y último precio
  const porProducto = useMemo(() => {
    const m = {}
    for (const r of detalle) {
      const x = m[r.producto_id] ??= { producto_id: r.producto_id, producto: r.producto, sku: r.sku, categoria: r.categoria, compras: new Set(), piezas: 0, importe: 0, primera: r.fecha, ultima: r.fecha, ultimo_precio: r.costo_unitario, proveedores: new Set() }
      x.compras.add(r.documento_id); x.piezas += num(r.cantidad); x.importe += num(r.importe); if (r.proveedor_nombre) x.proveedores.add(r.proveedor_nombre)
      if ((r.fecha ?? '') < (x.primera ?? '')) x.primera = r.fecha
      if ((r.fecha ?? '') >= (x.ultima ?? '')) { x.ultima = r.fecha; x.ultimo_precio = r.costo_unitario }
    }
    return Object.values(m).map(x => ({ ...x, compras: x.compras.size, proveedores: [...x.proveedores].join(', ') || 'Proveedor no visible' })).sort((a, b) => String(b.ultima ?? '').localeCompare(String(a.ultima ?? '')))
  }, [detalle])
  // Por proveedor: facturas, piezas, importe, productos distintos y última compra
  const porProveedor = useMemo(() => {
    const m = {}
    for (const d of docsVista) {
      const key = d.proveedor_id ?? 'sin'
      const x = m[key] ??= { id: key, proveedor_id: d.proveedor_id, proveedor: d.proveedor_nombre ?? 'Proveedor no visible', facturas: 0, piezas: 0, subtotal: 0, total: 0, ultima: d.fecha, productos: new Set() }
      x.facturas++; x.piezas += num(d.piezas); x.subtotal += num(d.subtotal); x.total += num(d.total || d.subtotal); if ((d.fecha ?? '') > (x.ultima ?? '')) x.ultima = d.fecha
    }
    for (const r of detalle) m[r.proveedor_id ?? 'sin']?.productos.add(r.producto_id)
    return Object.values(m).map(x => ({ ...x, productos: x.productos.size })).sort((a, b) => b.piezas - a.piezas)
  }, [docsVista, detalle])

  const k = useMemo(() => ({
    facturas: docsVista.length,
    subtotal: docsVista.reduce((a, d) => a + num(d.subtotal), 0),
    total: docsVista.reduce((a, d) => a + num(d.total || d.subtotal), 0),
    piezas: linea || t ? detalle.reduce((a, r) => a + num(r.cantidad), 0) : docsVista.reduce((a, d) => a + num(d.piezas), 0),
    saldo: docsVista.reduce((a, d) => a + (['pagada', 'cancelada'].includes(d.estado_pago) ? 0 : num(d.cxp_saldo)), 0),
    vencidas: docsVista.filter(d => d.estado_pago === 'vencida').length,
    sinCuenta: docsVista.filter(d => d.estado_pago === 'sin_cuenta').length,
  }), [docsVista, detalle, linea, t])
  const proveedoresLista = useMemo(() => [...new Set(docs.filas.map(d => d.proveedor_nombre).filter(Boolean))].sort(), [docs.filas])

  // Abre la cuenta por pagar de una compra ya cargada (p. ej. la carga inicial); vence = fecha indicada o fecha + días de crédito
  const abrirCuenta = async d => {
    if (!d.proveedor_id) return toast.error('La compra no tiene proveedor registrado: no hay a quién deberle.')
    const v = window.prompt(`Cuenta por pagar de la compra ${d.folio ?? ''} (${d.proveedor_nombre}).\nFecha en que vence el pago (AAAA-MM-DD). Vacío = fecha de la factura + días de crédito del proveedor:`, '')
    if (v === null) return
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v.trim())) return toast.error('Escribe la fecha como AAAA-MM-DD')
    const { error } = await rpc('compra_abrir_cuenta_pagar', { p_doc: d.id, p_vence: v.trim() || null })
    if (error) return toast.error(error.message)
    toast.success('Cuenta por pagar abierta: se paga en Finanzas → Cuentas por pagar'); docs.refrescar()
  }
  const abrirArchivo = async p => { const u = await urlFirmada(BUCKETS.comprobantes, p, 300); if (u) window.open(u, '_blank', 'noopener'); else toast.error('No se pudo abrir el archivo') }

  if (!puede) return <div className="card">El reporte de compras trae costos: solo administración y supervisión.</div>

  const colsDocs = [
    { key: 'fecha', label: 'Fecha', render: d => fecha(d.fecha) },
    { key: 'folio', label: 'Factura', valor: d => d.folio ? `${d.serie ?? ''}${d.folio}` : '—' },
    { key: 'proveedor_nombre', label: 'Proveedor', filtro: true, render: d => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><LogoProveedor nombre={d.proveedor_nombre ?? '?'} ruta={provs[d.proveedor_id]?.logo_path} lado={30} />{d.proveedor_nombre ?? '—'}</span> },
    { key: 'rfc_emisor', label: 'RFC' },
    { key: 'sede_nombre', label: 'Sucursal', filtro: true },
    { key: 'fuente', label: 'Origen', valor: d => FUENTE[d.fuente] ?? d.fuente, filtro: true },
    { key: 'renglones', label: 'Renglones', align: 'right' },
    { key: 'piezas', label: 'Piezas', align: 'right', render: d => qty(d.piezas) },
    { key: 'subtotal', label: 'Subtotal', align: 'right', render: d => moneda(d.subtotal), valor: d => num(d.subtotal) },
    { key: 'iva', label: 'IVA', align: 'right', render: d => moneda(d.iva), valor: d => num(d.iva) },
    { key: 'total', label: 'Total', align: 'right', render: d => moneda(d.total), valor: d => num(d.total) },
    { key: 'estado_pago', label: 'Pago', filtro: true, valor: d => (PAGO[d.estado_pago] ?? PAGO.sin_cuenta)[0], render: d => <BadgePago e={d.estado_pago} /> },
    { key: 'cxp_saldo', label: 'Saldo', align: 'right', render: d => (d.cuenta_pagar_id ? moneda(d.cxp_saldo) : '—'), valor: d => num(d.cxp_saldo) },
    { key: 'cxp_vence', label: 'Vence', render: d => (d.cxp_vence ? fecha(d.cxp_vence) : '—') },
    { key: 'ultimo_pago_fecha', label: 'Último pago', valor: d => (d.ultimo_pago_fecha ? `${d.ultimo_pago_fecha} ${FORMA[d.ultimo_pago_forma] ?? d.ultimo_pago_forma ?? ''}` : ''), render: d => (d.ultimo_pago_fecha ? `${fecha(d.ultimo_pago_fecha)} · ${FORMA[d.ultimo_pago_forma] ?? d.ultimo_pago_forma}` : '—') },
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
    { key: 'lote', label: 'Lote', valor: r => lotesDe[r.id]?.lotes_texto ?? '', render: r => <CeldaLotes lotes={lotesDe[r.id]?.lotes} onEditar={esAdmin && !lot.error ? () => setLotear(r) : null} /> },
    { key: 'vence', label: 'Vence', valor: r => lotesDe[r.id]?.vence ?? '', render: r => (lotesDe[r.id]?.vence ? fecha(lotesDe[r.id].vence) : '—') },
    { key: 'costo_unitario', label: 'Precio de compra', align: 'right', render: r => moneda(r.costo_unitario), valor: r => num(r.costo_unitario) },
    { key: 'importe', label: 'Importe', align: 'right', render: r => moneda(r.importe), valor: r => num(r.importe) },
  ]
  const verFactura = { key: 'archivo', label: 'Factura', exportar: false, sortable: false, render: r => r.archivo_path ? <button className="btn o sm" onClick={e => { e.stopPropagation(); abrirArchivo(r.archivo_path) }}><FileText size={12} /> Ver</button> : '—' }
  const colsProd = [
    { key: 'producto', label: 'Producto', render: x => <b>{x.producto}</b> }, { key: 'sku', label: 'SKU (ID)' }, { key: 'categoria', label: 'Línea', filtro: true },
    { key: 'compras', label: 'Veces comprado', align: 'right' }, { key: 'primera', label: 'Primera compra', render: x => fecha(x.primera) }, { key: 'ultima', label: 'Última compra', render: x => fecha(x.ultima) },
    { key: 'proveedores', label: 'Proveedor(es)' },
    { key: 'piezas', label: 'Piezas', align: 'right', render: x => qty(x.piezas), valor: x => num(x.piezas) },
    { key: 'ultimo_precio', label: 'Último precio', align: 'right', render: x => moneda(x.ultimo_precio), valor: x => num(x.ultimo_precio) },
    { key: 'importe', label: 'Importe', align: 'right', render: x => moneda(x.importe), valor: x => num(x.importe) },
  ]
  const colsProv = [
    { key: 'proveedor', label: 'Proveedor', render: x => <b>{x.proveedor}</b> }, { key: 'facturas', label: 'Facturas', align: 'right' }, { key: 'productos', label: 'Productos distintos', align: 'right' },
    { key: 'piezas', label: 'Piezas', align: 'right', render: x => qty(x.piezas), valor: x => num(x.piezas) },
    { key: 'subtotal', label: 'Subtotal', align: 'right', render: x => moneda(x.subtotal), valor: x => num(x.subtotal) },
    { key: 'total', label: 'Total', align: 'right', render: x => moneda(x.total), valor: x => num(x.total) },
    { key: 'ultima', label: 'Última compra', render: x => fecha(x.ultima) },
  ]
  const doc = docId ? mapaDocs[docId] : null
  const detDoc = doc ? reng.filas.filter(r => r.documento_id === doc.id).map(r => ({ ...r, ...(mapa[r.producto_id] ? { sku: mapa[r.producto_id].sku, modelo: mapa[r.producto_id].modelo, color: mapa[r.producto_id].color, talla: mapa[r.producto_id].talla, codigo_barras: mapa[r.producto_id].codigo_barras, producto: mapa[r.producto_id].nombre } : { producto: r.descripcion }) })).sort((a, b) => a.orden - b.orden) : []

  return (
    <div>
      <PageHeader titulo="Reporte de compras" subtitulo="Facturas de proveedor cargadas y su detalle. El precio de compra es el precio unitario de la factura, sin IVA."
        acciones={<button className="btn" onClick={() => nav('/compras/cargar')}><Upload size={14} /> Cargar compra</button>} />

      {lotear && <ModalLotes renglon={lotear} producto={mapa[lotear.producto_id]} lotes={lotesDe[lotear.id]?.lotes} onClose={() => setLotear(null)} />}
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
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, marginBottom: 8 }}>
            <b>Pago:</b> <BadgePago e={doc.estado_pago} />
            {doc.cuenta_pagar_id && <span>importe {moneda(doc.cxp_importe)} · pagado {moneda(doc.cxp_pagado)} · saldo <b>{moneda(doc.cxp_saldo)}</b> · vence {fecha(doc.cxp_vence)}
              {doc.pagos > 0 ? ` · ${doc.pagos} pago(s), el último el ${fecha(doc.ultimo_pago_fecha)} por ${FORMA[doc.ultimo_pago_forma] ?? doc.ultimo_pago_forma}${doc.ultimo_pago_referencia ? ` (ref. ${doc.ultimo_pago_referencia})` : ''}` : ''}</span>}
            {doc.cuenta_pagar_id && <button className="btn o sm" onClick={() => nav('/cuentas')}><Wallet size={12} /> Ir a cuentas por pagar</button>}
            {doc.estado_pago === 'sin_cuenta' && (doc.proveedor_id
              ? <button className="btn sm" onClick={() => abrirCuenta(doc)}><CalendarClock size={12} /> Abrir cuenta por pagar</button>
              : <span style={{ color: 'var(--muted)' }}>Sin proveedor registrado: no se puede abrir cuenta por pagar.</span>)}
          </div>
          <DataTable columnas={colsDet.filter(c => !['fecha', 'folio', 'proveedor_nombre', 'sede_nombre'].includes(c.key))} filas={detDoc} tamanoPagina={50} exportarNombre={`compra_${doc.folio ?? doc.id}`} buscador={false} />
        </div>
      )}

      <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
        <label>Desde<input type="date" value={desde} onChange={e => setDesde(e.target.value)} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></label>
        <label>Sucursal<select value={sede} onChange={e => setSede(e.target.value)}><option value="">Todas</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
        <label>Proveedor<select value={prov} onChange={e => setProv(e.target.value)}><option value="">Todos</option>{proveedoresLista.map(p => <option key={p}>{p}</option>)}</select></label>
        <label>Línea de producto<select value={linea} onChange={e => setLinea(e.target.value)}><option value="">Todas</option>{lineasLista.map(l => <option key={l}>{l}</option>)}</select></label>
        <label>Producto<input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Nombre, SKU o código" /></label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 12 }}>
        <KPICard title="Facturas" value={k.facturas} icon={Receipt} />
        <KPICard title="Piezas compradas" value={qty(k.piezas)} icon={Boxes} />
        <KPICard title="Subtotal (sin IVA)" value={moneda(k.subtotal)} icon={Wallet} />
        <KPICard title="Total con IVA" value={moneda(k.total)} icon={Wallet} />
        <KPICard title="Saldo por pagar" value={moneda(k.saldo)} icon={CalendarClock} subtitle={`${k.vencidas} vencida(s) · ${k.sinCuenta} sin cuenta por pagar`} />
      </div>

      <Tabs value={tab} onChange={t => { sp.set('tab', t); setSp(sp) }} items={[{ id: 'facturas', label: 'Por factura' }, { id: 'productos', label: 'Por producto' }, { id: 'proveedores', label: 'Por proveedor' }, { id: 'detalle', label: 'Detalle' }]} />
      {tab === 'facturas' && <DataTable columnas={colsDocs} filas={docsVista} cargando={docs.cargando} error={docs.error} exportarNombre="compras" vacio="No hay compras cargadas en el periodo."
        onFila={d => { sp.set('doc', d.id); setSp(sp); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />}
      {tab === 'productos' && <DataTable columnas={colsProd} filas={porProducto} cargando={reng.cargando} error={reng.error} exportarNombre="compras_por_producto" tamanoPagina={50}
        onFila={x => nav(`/inventario/producto/${x.producto_id}?tab=compras`)} vacio="No hay productos comprados con esos filtros." />}
      {tab === 'proveedores' && <DataTable columnas={colsProv} filas={porProveedor} cargando={docs.cargando} error={docs.error} exportarNombre="compras_por_proveedor"
        onFila={x => (x.proveedor_id ? nav(`/proveedores/${x.proveedor_id}?tab=compras`) : setProv(''))} vacio="No hay compras con esos filtros." />}
      {tab === 'detalle' && <DataTable columnas={[...colsDet, verFactura]} filas={detalle} onFila={r => nav(`/inventario/producto/${r.producto_id}?tab=compras`)} cargando={reng.cargando} error={reng.error} exportarNombre="compras_detalle" tamanoPagina={50} vacio="No hay renglones en el periodo." />}
    </div>
  )
}
