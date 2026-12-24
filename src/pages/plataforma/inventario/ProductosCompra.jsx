// COMPRAS › Productos que compramos y PROVEEDORES › Productos por proveedor (612, pedido del dueño): del catálogo de cada proveedor, qué compramos de verdad,
// a qué precio de compra (referencia) y a cuántos productos les falta. El precio sale solo de la compra más reciente; aquí no se captura nada.
// Solo administrador y supervisor (trae costos).
import { useMemo } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ShoppingCart, BadgeDollarSign, AlertCircle, Boxes, X } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { moneda, fecha } from '../../../lib/formato'
import { BUCKETS } from '../../../lib/urlFirmada'
import { cobertura, conFactura, filtrarProductos, origenTexto, porProveedor, unicos, ORIGEN_PRECIO, SIN_PRECIO } from '../../../lib/plataforma/productosCompra'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import DataTable from '../../../components/ui/DataTable'
import Tabs from '../../../components/ui/Tabs'
import EmptyState from '../../../components/ui/EmptyState'
import FotoMini from '../../../components/ui/FotoMini'
import Analitica from '../../../components/ui/Analitica'
import VistasConmutador from '../../../components/ui/VistasConmutador'
import { useLectura, msgError, num, qty, CATEGORIAS_PROVEEDOR } from './comun'

const VER = [['comprados', 'Los que compramos'], ['comprados_sin', 'Los que compramos, sin precio de factura'], ['existencia', 'Con existencia'], ['existencia_sin', 'Con existencia, sin precio de compra'], ['todos', 'Todo el catálogo']]
const TOPE = 120
const pct = v => (v == null ? '—' : `${v.toLocaleString('es-MX', { maximumFractionDigits: 1 })} %`)
const B_FOTO = [BUCKETS.catalogo]

function Precio({ p }) {
  if (!p.precio_origen) return <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--red)' }}>{SIN_PRECIO}</span>
  return <div title={ORIGEN_PRECIO[p.precio_origen]?.[1]}><b>{moneda(p.precio_compra)}</b><div style={{ fontSize: 11, color: conFactura(p) ? 'var(--muted)' : '#b45309' }}>{origenTexto(p.precio_origen)}{p.precio_fecha ? ` · ${fecha(p.precio_fecha)}` : ''}</div></div>
}

export default function ProductosCompra() {
  const nav = useNavigate()
  const { pathname } = useLocation()
  const [sp, setSp] = useSearchParams()
  const puede = usePermiso('inventario.ver_costos')
  const inicial = pathname.startsWith('/proveedores') ? 'proveedores' : 'productos'
  const tab = sp.get('tab') ?? inicial, vista = sp.get('vista') ?? 'grid', ver = sp.get('ver') ?? 'comprados', proveedor = sp.get('proveedor') ?? ''
  const poner = o => setSp(x => { const y = new URLSearchParams(x); for (const [k, v] of Object.entries(o)) { if (v) y.set(k, v); else y.delete(k) } return y }, { replace: true })

  const prods = useLectura('productos-compra', 'prp_productos_compra', { sedeCol: false, orden: { columna: 'id' }, limite: 20000 }, puede)
  const pares = useLectura('proveedor-productos-compra', 'prp_proveedor_productos_compra', { sedeCol: false, orden: { columna: 'id' }, limite: 30000 }, puede)
  const cargando = prods.cargando || pares.cargando, error = prods.error || pares.error

  const cob = useMemo(() => cobertura(prods.filas), [prods.filas])
  const provs = useMemo(() => porProveedor(pares.filas), [pares.filas])
  const lista = useMemo(() => filtrarProductos(prods.filas, pares.filas, { ver, proveedor }), [prods.filas, pares.filas, ver, proveedor])
  const temas = useTemas(prods, pares, nav)
  if (!puede) return <div className="card">Esta pantalla trae costos: solo administración y supervisión.</div>

  const [comp, exist] = cob
  const nomProv = provs.find(p => p.id === proveedor)?.nombre
  const abrir = p => nav(`/inventario/producto/${p.id}`)
  const cols = [
    { key: 'imagen_path', label: 'Foto', sortable: false, exportar: false, render: p => <FotoMini buckets={B_FOTO} ruta={p.imagen_path} alt={p.nombre} /> },
    { key: 'sku', label: 'ID (SKU)', render: p => <code>{p.sku}</code> },
    { key: 'nombre', label: 'Producto', render: p => <span style={{ display: 'inline-block', minWidth: 200 }}>{p.nombre}{p.altas > 1 && <div style={{ fontSize: 11, color: '#b45309' }}>Dado de alta {p.altas} veces</div>}</span> },
    { key: 'proveedor_nombre', label: 'Último proveedor', filtro: true, valor: p => p.proveedor_nombre ?? 'Sin proveedor' },
    { key: 'linea', label: 'Línea', filtro: true }, { key: 'marca', label: 'Fabricante' }, { key: 'modelo', label: 'Modelo' }, { key: 'talla', label: 'Talla' }, { key: 'color', label: 'Color' },
    { key: 'precio_compra', label: 'Precio de compra (sin IVA)', align: 'right', valor: p => (p.precio_compra == null ? null : num(p.precio_compra)), render: p => <Precio p={p} /> },
    { key: 'precio_origen', label: 'De dónde sale', filtro: true, valor: p => origenTexto(p.precio_origen) },
    { key: 'precio_venta', label: 'Precio de venta', align: 'right', valor: p => num(p.precio_venta), render: p => (num(p.precio_venta) > 0 ? moneda(p.precio_venta) : '—') },
    { key: 'compras', label: 'Compras', align: 'right' }, { key: 'piezas_compradas', label: 'Piezas compradas', align: 'right', valor: p => num(p.piezas_compradas), render: p => qty(p.piezas_compradas) },
    { key: 'ultima_compra', label: 'Última compra', render: p => (p.ultima_compra ? fecha(p.ultima_compra) : '—') },
    { key: 'existencia', label: 'Existencia', align: 'right', valor: p => num(p.existencia), render: p => <b>{qty(p.existencia)}</b> },
  ]
  const colsProv = [
    { key: 'nombre', label: 'Proveedor', render: p => <b>{p.nombre}</b> },
    { key: 'catalogo', label: 'En su catálogo', align: 'right' }, { key: 'comprados', label: 'Le compramos', align: 'right', render: p => <b>{p.comprados}</b> },
    { key: 'pct', label: '% que compramos', align: 'right', valor: p => p.pct, render: p => pct(p.pct) },
    { key: 'conPrecio', label: 'Con precio de factura', align: 'right' }, { key: 'sinPrecio', label: 'Sin precio', align: 'right', render: p => <span style={{ color: p.sinPrecio ? 'var(--red)' : undefined }}>{p.sinPrecio}</span> },
    { key: 'piezas', label: 'Piezas compradas', align: 'right', render: p => qty(p.piezas) }, { key: 'importe', label: 'Importe sin IVA', align: 'right', render: p => moneda(p.importe) },
    { key: 'ultima', label: 'Última compra', render: p => (p.ultima ? fecha(p.ultima) : '—') },
  ]
  return (
    <div className="pagina">
      <PageHeader titulo={inicial === 'proveedores' ? 'Productos por proveedor' : 'Productos que compramos'}
        subtitulo="Del catálogo de cada proveedor, lo que compramos de verdad y a qué precio. El precio de compra se toma solo de la factura más reciente." />
      {error && <div className="card" style={{ color: 'var(--red)', marginBottom: 10 }}>{msgError(error)}</div>}
      <div className="grid-kpis" style={{ marginBottom: 12 }}>
        <KPICard title="Productos distintos que compramos" value={comp.total} icon={ShoppingCart} subtitle={`de ${cob[2].total.toLocaleString('es-MX')} en el catálogo`} loading={cargando} />
        <KPICard title="De ellos, con precio de factura" value={comp.factura} icon={BadgeDollarSign} color="var(--green)" subtitle={comp.total ? pct((comp.factura / comp.total) * 100) : undefined} loading={cargando} />
        <KPICard title="Comprados sin precio de factura" value={comp.total - comp.factura} icon={AlertCircle} color={comp.total - comp.factura ? 'var(--red)' : 'var(--green)'} loading={cargando} />
        <KPICard title="Con existencia y sin precio de compra" value={exist.sin} icon={Boxes} color={exist.sin ? 'var(--gold)' : 'var(--green)'} subtitle={`de ${exist.total.toLocaleString('es-MX')} con existencia`} loading={cargando} />
      </div>
      <Tabs value={tab} onChange={t => poner({ tab: t === inicial ? '' : t })} items={[{ id: 'productos', label: 'Productos' }, { id: 'proveedores', label: 'Por proveedor' }, { id: 'resumen', label: 'Cuántos tienen precio' }]} />
      {tab === 'resumen' && <DataTable buscador={false} cargando={cargando} filas={cob} exportarNombre="cobertura_precio_compra"
        onFila={f => poner({ tab: inicial === 'productos' ? '' : 'productos', ver: { comprados: 'comprados_sin', existencia: 'existencia_sin', catalogo: 'todos' }[f.id], proveedor: '', vista: '' })}
        columnas={[{ key: 'label', label: 'Universo', render: f => <b>{f.label}</b> }, { key: 'total', label: 'Productos', align: 'right' }, { key: 'factura', label: 'Precio de factura', align: 'right' },
          { key: 'lista', label: 'Solo costo cargado', align: 'right' }, { key: 'sin', label: 'Les falta precio', align: 'right', render: f => <b style={{ color: f.sin ? 'var(--red)' : undefined }}>{f.sin}</b> }, { key: 'pct', label: '% con precio', align: 'right', render: f => pct(f.pct) }]} />}
      {tab === 'proveedores' && <DataTable cargando={cargando} filas={provs} exportarNombre="productos_por_proveedor" columnas={colsProv}
        onFila={p => poner({ tab: inicial === 'productos' ? '' : 'productos', proveedor: p.id, ver: '', vista: '' })} vacio={{ title: 'Sin productos ligados a proveedores' }} />}
      {tab === 'productos' && <>
        <div className="toolbar" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '10px 0' }}>
          {vista !== 'analitica' && <>
            <select aria-label="Qué productos ver" value={ver} onChange={e => poner({ ver: e.target.value === 'comprados' ? '' : e.target.value })}>{VER.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <select aria-label="Proveedor" value={proveedor} onChange={e => poner({ proveedor: e.target.value })}><option value="">Proveedor: todos</option>{provs.map(p => <option key={p.id} value={p.id}>{p.nombre} ({p.comprados})</option>)}</select>
            {proveedor && <button type="button" className="btn o sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={() => poner({ proveedor: '' })}><X size={12} /> {nomProv}</button>}
            {!cargando && <span style={{ fontSize: 13, color: 'var(--muted)' }}><b>{lista.length.toLocaleString('es-MX')}</b> producto{lista.length === 1 ? '' : 's'}</span>}
          </>}
          <span style={{ marginLeft: 'auto' }}><VistasConmutador vista={vista} onVista={v => poner({ vista: v === 'grid' ? '' : v })} /></span>
        </div>
        {vista === 'analitica' ? <Analitica temas={temas} nombre="productos_compra" />
          : vista === 'grid' ? <DataTable cargando={cargando} filas={lista} columnas={cols} onFila={abrir} exportarNombre="productos_que_compramos" vacio={{ title: 'Ningún producto cumple lo elegido' }} />
            : !cargando && !lista.length ? <EmptyState title="Ningún producto cumple lo elegido" /> : <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
                {lista.slice(0, TOPE).map(p => (
                  <div key={p.id} className="card" style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 6 }} onClick={() => abrir(p)}>
                    <div style={{ display: 'flex', gap: 10 }}>{p.imagen_path && <FotoMini buckets={B_FOTO} ruta={p.imagen_path} alt={p.nombre} lado={64} />}
                      <div style={{ minWidth: 0 }}><b style={{ fontSize: 13 }}>{p.nombre}</b><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{[p.sku, p.talla, p.color].filter(Boolean).join(' · ')}</div></div></div>
                    <div style={{ fontSize: 12 }}>{p.proveedor_nombre ?? 'Sin proveedor'}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'auto', gap: 8 }}><Precio p={p} /><div style={{ textAlign: 'right', fontSize: 12 }}><b>{qty(p.existencia)}</b> en existencia<br />{p.compras} compra{p.compras === 1 ? '' : 's'}</div></div>
                  </div>))}
              </div>
              {lista.length > TOPE && <p style={{ fontSize: 13, color: 'var(--muted)', textAlign: 'center' }}>Se muestran {TOPE} de {lista.length.toLocaleString('es-MX')}. Elige un proveedor o usa el Grid para verlos todos.</p>}
            </>}
      </>}
    </div>)
}

/** Analítica: el proveedor como dimensión del producto (qué ofrece y qué se le compra) y el catálogo con su precio de compra. */
function useTemas(prods, pares, nav) {
  return useMemo(() => {
    const de = Object.fromEntries(prods.filas.map(p => [p.id, p]))
    const cruce = pares.filas.map(x => ({ ...x, p: de[x.producto_id] ?? {} }))
    const dims = (p) => [{ k: 'linea', label: 'Línea', v: r => p(r).linea }, { k: 'marca', label: 'Fabricante (marca)', v: r => p(r).marca }, { k: 'producto', label: 'Producto', v: r => p(r).nombre }, { k: 'modelo', label: 'Modelo', v: r => p(r).modelo },
      { k: 'talla', label: 'Talla', v: r => p(r).talla }, { k: 'color', label: 'Color', v: r => p(r).color }, { k: 'exist', label: '¿Con existencia?', v: r => num(p(r).existencia) > 0 }]
    const cu = (k, label, v) => ({ k, label, tipo: 'num', agg: 'distintos', v }), su = (k, label, v, tipo = 'moneda') => ({ k, label, tipo, agg: 'suma', v })
    const detProd = p => [{ key: 'sku', label: 'SKU', valor: r => p(r).sku }, { key: 'nombre', label: 'Producto', valor: r => p(r).nombre }]
    const precioCol = (v) => ({ key: 'precio', label: 'Precio de compra', align: 'right', valor: r => (v(r) == null ? null : num(v(r))), render: r => (v(r) == null ? '—' : moneda(v(r))) })
    const uno = r => r, prod = r => r.p
    const unCat = unicos(prods.filas)
    return [
      { id: 'proveedor', label: 'Productos por proveedor', datos: cruce, cargando: prods.cargando || pares.cargando, error: prods.error || pares.error, fecha: r => r.ultima_compra, inicio: { fila1: 'proveedor', medida: 'comprados' },
        ayuda: 'Cada producto que ofrece un proveedor o que se le ha comprado. El periodo filtra por la última compra.',
        dimensiones: [{ k: 'proveedor', label: 'Proveedor', v: r => r.proveedor_nombre }, { k: 'giro', label: 'Categoría del proveedor', v: r => (r.proveedor_categoria ? CATEGORIAS_PROVEEDOR[r.proveedor_categoria] ?? r.proveedor_categoria : null) },
          { k: 'comprado', label: '¿Se lo compramos?', v: r => !!r.comprado }, ...dims(prod)],
        medidas: [cu('comprados', 'Productos que compramos', r => (r.comprado ? r.articulo : null)), cu('cat', 'Productos en su catálogo', r => r.articulo), { k: 'pct', label: '% que compramos', tipo: 'pct', agg: 'calc', calc: o => (o.cat ? (o.comprados / o.cat) * 100 : null) },
          cu('precio', 'Con precio de factura', r => (r.comprado && r.precio_de_compra ? r.articulo : null)), { k: 'sin', label: 'Comprados sin precio', tipo: 'num', agg: 'calc', calc: o => o.comprados - o.precio },
          su('piezas', 'Piezas compradas', r => r.piezas, 'num'), su('importe', 'Importe sin IVA', r => r.importe), { k: 'max', label: 'Precio más alto', tipo: 'moneda', agg: 'max', v: r => r.precio }],
        detalle: [{ key: 'proveedor_nombre', label: 'Proveedor' }, ...detProd(prod), { key: 'comprado', label: '¿Comprado?', valor: r => (r.comprado ? 'Sí' : 'No') }, precioCol(r => r.precio), { key: 'piezas', label: 'Piezas', align: 'right', valor: r => num(r.piezas), render: r => qty(r.piezas) }, { key: 'ultima_compra', label: 'Última compra', render: r => (r.ultima_compra ? fecha(r.ultima_compra) : '—') }],
        abrir: r => nav(`/inventario/producto/${r.producto_id}`) },
      { id: 'precio', label: 'Precio de compra del catálogo', datos: unCat, cargando: prods.cargando, error: prods.error, inicio: { fila1: 'origen', medida: 'n' }, ayuda: 'Todo el catálogo, un renglón por artículo, con su proveedor y su precio de compra de referencia.',
        dimensiones: [{ k: 'origen', label: 'De dónde sale el precio', v: r => origenTexto(r.precio_origen) }, { k: 'proveedor', label: 'Proveedor', v: r => r.proveedor_nombre }, { k: 'comprado', label: '¿Lo compramos?', v: r => !!r.comprado }, { k: 'estado', label: 'Estatus', v: r => r.estado }, ...dims(uno)],
        medidas: [{ k: 'n', label: 'Productos', tipo: 'num', agg: 'contar' }, { k: 'con', label: 'Con precio de compra', tipo: 'num', agg: 'contar', v: r => !!r.precio_origen }, { k: 'sin', label: 'Les falta precio', tipo: 'num', agg: 'calc', calc: o => o.n - o.con },
          { k: 'pct', label: '% con precio', tipo: 'pct', agg: 'calc', calc: o => (o.n ? (o.con / o.n) * 100 : null) }, su('exist', 'Existencia', r => r.existencia, 'num'), su('valor', 'Existencia a precio de compra', r => Math.max(0, num(r.existencia)) * num(r.precio_compra))],
        detalle: [...detProd(uno), { key: 'proveedor_nombre', label: 'Proveedor' }, precioCol(r => r.precio_compra), { key: 'origen', label: 'De dónde sale', valor: r => origenTexto(r.precio_origen) }, { key: 'existencia', label: 'Existencia', align: 'right', valor: r => num(r.existencia), render: r => qty(r.existencia) }],
        abrir: r => nav(`/inventario/producto/${r.id}`) },
    ]
  }, [prods.filas, pares.filas, prods.cargando, pares.cargando]) // eslint-disable-line react-hooks/exhaustive-deps
}
