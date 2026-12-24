// COMPRAS › Compras realizadas: todas las compras hechas, con el logo del proveedor, la fecha, el documento (foto o archivo de la factura)
// y el detalle de productos cuando existe. Se agrupan por mes o por proveedor. Junta las facturas cargadas y las órdenes ya recibidas.
// Solo administración (trae costos; el RLS de compras_documentos y compras_renglones lo impone).
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Upload, FileText, Receipt, Boxes, Wallet, ChevronDown, ChevronRight, Truck, FileX } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { moneda, fecha, hoyISO } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { unirCompras, filtrarCompras, agruparCompras, tipoDocumento } from '../../../lib/plataforma/comprasRealizadas'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Modal from '../../../components/ui/Modal'
import FotoMini from '../../../components/ui/FotoMini'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import LogoProveedor from '../../../components/ui/LogoProveedor'
import OrdenDetalle from './OrdenDetalle'
import { CeldaLotes, ModalLotes } from './LotesCompra'
import { useLectura, useProductos, useProveedores, msgError, num, qty } from './comun'

const TANDA = 60
const FILTROS0 = { texto: '', desde: '', hasta: '', sede: '', proveedor: '', documento: '' }

export default function ComprasRealizadas() {
  const nav = useNavigate()
  const { sedes } = useApp()
  const [sp, setSp] = useSearchParams()
  const puede = usePermiso('inventario.ver_costos')
  const puedeEditar = usePermiso('compras.editar')
  const por = sp.get('por') === 'proveedor' ? 'proveedor' : 'mes'
  const [f, setF] = useState({ ...FILTROS0, proveedor: sp.get('proveedor') ?? '' })
  const [abiertas, setAbiertas] = useState(() => new Set())
  const [visor, setVisor] = useState(null)   // { compra, url }
  const [orden, setOrden] = useState(null)
  const [tope, setTope] = useState(TANDA)
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); setTope(TANDA) }

  const docs = useLectura('compras-docs', 'prp_compras_documentos', { sedeCol: false, orden: { columna: 'fecha', asc: false }, limite: 3000 }, puede)
  const reng = useLectura('compras-reng', 'compras_renglones', { sedeCol: false, orden: { columna: 'created_at', asc: false }, limite: 20000 }, puede)
  const ocs = useLectura('compras-hechas-oc', 'prp_ordenes_compra', { sedeCol: false, orden: { columna: 'fecha', asc: false }, limite: 3000 }, puede)
  const recs = useLectura('compras-hechas-rec', 'prp_recepciones', { sedeCol: false, limite: 3000 }, puede)
  const lot = useLectura('compras-lotes', 'prp_compras_renglones', { sedeCol: false, columnas: 'id,lotes,lotes_texto,vence', orden: { columna: 'id' }, limite: 20000 }, puede)   // 610
  const lotesDe = useMemo(() => Object.fromEntries(lot.filas.filter(r => r.lotes).map(r => [r.id, r])), [lot.filas])
  const [lotear, setLotear] = useState(null)
  const { mapa: productos } = useProductos()
  const { mapa: provs } = useProveedores()

  const compras = useMemo(() => unirCompras({ documentos: docs.filas, ordenes: ocs.filas, recepciones: recs.filas, hoy: hoyISO() }), [docs.filas, ocs.filas, recs.filas])
  const { detalle, textos } = useMemo(() => {
    const detalle = {}, textos = {}
    for (const r of reng.filas) {
      const id = `d:${r.documento_id}`, p = productos[r.producto_id];
      (detalle[id] ??= []).push(r)
      textos[id] = `${textos[id] ?? ''} ${p?.nombre ?? ''} ${p?.sku ?? ''} ${r.descripcion ?? ''} ${r.clave_proveedor ?? ''}`
    }
    for (const l of Object.values(detalle)) l.sort((a, b) => num(a.orden) - num(b.orden))
    return { detalle, textos }
  }, [reng.filas, productos])
  const lista = useMemo(() => filtrarCompras(compras, f, textos), [compras, f, textos])
  // Los totales de cada grupo son de TODO el grupo; en pantalla se dibujan por tandas
  const grupos = useMemo(() => {
    let quedan = tope
    return agruparCompras(lista, por).map(g => { const ver = g.compras.slice(0, Math.max(0, quedan)); quedan -= ver.length; return { ...g, ver } }).filter(g => g.ver.length)
  }, [lista, por, tope])
  const opcionesProv = useMemo(() => [...new Map(compras.map(c => [c.proveedor_id ?? c.proveedor, c.proveedor])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')), [compras])
  const k = useMemo(() => ({
    n: lista.length, total: lista.reduce((s, c) => s + c.total, 0), piezas: lista.reduce((s, c) => s + num(c.piezas), 0),
    provs: new Set(lista.map(c => c.proveedor_id).filter(Boolean)).size, sinDoc: lista.filter(c => !c.archivo).length,
  }), [lista])

  if (!puede) return <div className="card">Las compras realizadas traen costos: solo administración.</div>

  const alternar = id => setAbiertas(s => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x })
  const verDocumento = async c => {
    const url = await urlFirmada(BUCKETS.comprobantes, c.archivo, 600)
    if (!url) return toast.error('No se pudo abrir el documento')
    if (tipoDocumento(c.archivo) === 'imagen') setVisor({ compra: c, url }); else window.open(url, '_blank', 'noopener')
  }
  const cargando = docs.cargando || ocs.cargando
  const error = docs.error || ocs.error || reng.error || recs.error
  const hayFiltro = Object.values(f).some(Boolean)

  return (
    <div className="pagina">
      <PageHeader titulo="Compras realizadas" subtitulo="Todas las compras hechas: proveedor, fecha, documento y detalle de lo que se compró."
        acciones={<button className="btn" onClick={() => nav('/compras/cargar')}><Upload size={14} /> Cargar compra</button>} />
      <div className="grid-kpis" style={{ marginBottom: 14 }}>
        <KPICard title="Compras" value={k.n} icon={Receipt} loading={cargando} />
        <KPICard title="Total comprado" value={moneda(k.total)} icon={Wallet} color="var(--green)" loading={cargando} />
        <KPICard title="Piezas" value={qty(k.piezas)} icon={Boxes} loading={cargando} />
        <KPICard title="Proveedores" value={k.provs} icon={Truck} color="var(--accent)" loading={cargando} />
        <KPICard title="Sin documento" value={k.sinDoc} icon={FileX} color={k.sinDoc ? 'var(--gold)' : undefined} loading={cargando} />
      </div>
      <div className="toolbar">
        <input placeholder="Buscar proveedor, folio o producto…" value={f.texto} onChange={e => set('texto', e.target.value)} style={{ minWidth: 220 }} />
        <select aria-label="Proveedor" value={f.proveedor} onChange={e => set('proveedor', e.target.value)}><option value="">Proveedor: todos</option>{opcionesProv.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select aria-label="Sucursal" value={f.sede} onChange={e => set('sede', e.target.value)}><option value="">Sucursal: todas</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
        <select aria-label="Documento" value={f.documento} onChange={e => set('documento', e.target.value)}><option value="">Documento: todos</option><option value="con">Con documento</option><option value="sin">Sin documento</option></select>
        <label style={{ fontSize: 12 }}>Desde <input type="date" value={f.desde} onChange={e => set('desde', e.target.value)} /></label>
        <label style={{ fontSize: 12 }}>Hasta <input type="date" value={f.hasta} onChange={e => set('hasta', e.target.value)} /></label>
        <select aria-label="Agrupar" value={por} onChange={e => setSp(x => { const y = new URLSearchParams(x); if (e.target.value === 'mes') y.delete('por'); else y.set('por', e.target.value); return y }, { replace: true })}><option value="mes">Agrupar por mes</option><option value="proveedor">Agrupar por proveedor</option></select>
        {hayFiltro && <button className="btn o sm" onClick={() => { setF(FILTROS0); setTope(TANDA) }}>Limpiar filtros</button>}
      </div>

      {error && <div className="card" style={{ color: 'var(--red)', marginBottom: 10 }}>{msgError(error)}</div>}
      {cargando ? <LoadingSpinner /> : !lista.length ? <EmptyState title="Sin compras" description={hayFiltro ? 'Ninguna compra coincide con los filtros.' : 'Carga la factura o nota de una compra para verla aquí.'} />
        : grupos.map(g => (
          <section key={g.clave} style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 8px', flexWrap: 'wrap' }}>
              {por === 'proveedor' && <LogoProveedor nombre={g.titulo} ruta={provs[g.proveedor_id]?.logo_path} lado={34} />}
              <h3 style={{ margin: 0, fontSize: 15 }}>{g.titulo}</h3>
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{g.compras.length} compra{g.compras.length === 1 ? '' : 's'} · {moneda(g.total)}</span>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {g.ver.map(c => <TarjetaCompra key={c.id} c={c} logo={provs[c.proveedor_id]?.logo_path} abierta={abiertas.has(c.id)} detalle={detalle[c.id] ?? []} cargandoDetalle={reng.cargando} productos={productos} lotesDe={lotesDe} onLotear={puedeEditar && !lot.error ? setLotear : null}
                onAlternar={() => (c.tipo === 'orden' ? setOrden(c.ref) : alternar(c.id))} onDocumento={() => verDocumento(c)} onProveedor={() => nav(`/proveedores/${c.proveedor_id}?tab=compras`)} onReporte={() => nav(`/compras/reporte?doc=${c.ref}`)} />)}
            </div>
          </section>))}
      {!cargando && lista.length > tope && <div style={{ textAlign: 'center' }}><button className="btn o" onClick={() => setTope(t => t + TANDA)}>Ver más compras ({lista.length - tope} restantes)</button></div>}

      {visor && <Modal open onClose={() => setVisor(null)} size="wide" title={`${visor.compra.proveedor} · ${visor.compra.folio ?? 'sin folio'} · ${visor.compra.fechaDudosa ? 'fecha por revisar' : fecha(visor.compra.fecha)}`}
        footer={<><button className="btn o" onClick={() => window.open(visor.url, '_blank', 'noopener')}>Abrir en otra pestaña</button><button className="btn" onClick={() => setVisor(null)}>Cerrar</button></>}>
        <img src={visor.url} alt={`Documento de la compra a ${visor.compra.proveedor}`} style={{ display: 'block', maxWidth: '100%', margin: '0 auto' }} />
      </Modal>}
      {lotear && <ModalLotes renglon={lotear} producto={productos[lotear.producto_id]} lotes={lotesDe[lotear.id]?.lotes} onClose={() => setLotear(null)} />}
      {orden && <OrdenDetalle id={orden} onClose={() => setOrden(null)} onEditar={() => nav(`/compras?oc=${orden}`)} />}
    </div>
  )
}

const Dato = ({ k, ancho, children }) => <div style={{ width: ancho }}><div style={{ fontSize: 10.5, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.03em' }}>{k}</div><div style={{ fontSize: 13.5 }}>{children}</div></div>

function TarjetaCompra({ c, logo, abierta, detalle, cargandoDetalle, productos, lotesDe, onLotear, onAlternar, onDocumento, onProveedor, onReporte }) {
  const hayDetalle = c.tipo === 'orden' || c.renglones > 0
  return (
    <article className="card" style={{ padding: 12 }}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flex: '1 1 230px', minWidth: 0 }}>
          <LogoProveedor nombre={c.proveedor} ruta={logo} lado={56} />
          <div style={{ minWidth: 0 }}>
            {c.proveedor_id ? <button type="button" onClick={onProveedor} title="Ver expediente del proveedor" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, color: 'inherit', cursor: 'pointer', textAlign: 'left' }}>{c.proveedor}</button> : <b>{c.proveedor}</b>}
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{c.tipo === 'orden' ? 'Orden recibida ' : 'Folio '}{c.folio ?? 'sin número'} · {c.sede ?? '—'}</div>
          </div>
        </div>
        <Dato k="Fecha de compra" ancho={112}>{c.fechaDudosa ? <span style={{ color: 'var(--red)' }} title="La fecha capturada no es válida">Revisar: {c.fecha ?? 'sin fecha'}</span> : fecha(c.fecha)}</Dato>
        <Dato k="Productos" ancho={92}>{c.renglones ? <>{c.renglones}{c.piezas != null && ` · ${qty(c.piezas)} pza.`}</> : '—'}</Dato>
        <Dato k="Total" ancho={96}><b>{moneda(c.total)}</b></Dato>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 'auto', justifyContent: 'flex-end', minWidth: 240 }}>
          {c.archivo ? <button className="btn o sm" onClick={onDocumento}><FileText size={13} /> Ver documento</button> : <span style={{ fontSize: 12, color: 'var(--muted)', alignSelf: 'center' }}>Sin documento</span>}
          {hayDetalle ? <button className="btn sm" onClick={onAlternar} aria-expanded={c.tipo === 'orden' ? undefined : abierta}>{abierta ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {abierta ? 'Ocultar detalle' : 'Ver detalle'}</button>
            : <span style={{ fontSize: 12, color: 'var(--muted)', alignSelf: 'center' }}>Sin detalle capturado</span>}
        </div>
      </div>
      {abierta && <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
        {cargandoDetalle ? <LoadingSpinner /> : <div style={{ overflowX: 'auto' }}>
          <table className="tabla" style={{ width: '100%', fontSize: 13 }}>
            <thead><tr><th style={{ textAlign: 'left' }}>Foto</th><th style={{ textAlign: 'left' }}>Producto</th><th style={{ textAlign: 'left' }}>Clave</th><th style={{ textAlign: 'left' }}>Lote y vencimiento</th><th style={{ textAlign: 'right' }}>Cantidad</th><th style={{ textAlign: 'right' }}>Precio de compra</th><th style={{ textAlign: 'right' }}>Importe</th></tr></thead>
            <tbody>{detalle.map(r => { const p = productos[r.producto_id]; return (
              <tr key={r.id}>
                <td><FotoMini buckets={[BUCKETS.catalogo]} ruta={p?.imagen_path} alt={p?.nombre ?? 'Producto'} lado={38} /></td>
                <td><b>{p?.nombre ?? r.descripcion}</b>{p && r.descripcion && r.descripcion !== p.nombre && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.descripcion}</div>}</td>
                <td>{r.clave_proveedor ?? p?.sku ?? '—'}</td>
                <td><CeldaLotes lotes={lotesDe[r.id]?.lotes} onEditar={onLotear ? () => onLotear(r) : null} /></td>
                <td style={{ textAlign: 'right' }}>{qty(r.cantidad)}</td><td style={{ textAlign: 'right' }}>{moneda(r.costo_unitario)}</td><td style={{ textAlign: 'right' }}><b>{moneda(r.importe)}</b></td>
              </tr>) })}</tbody>
          </table></div>}
        <div style={{ textAlign: 'right', marginTop: 6 }}><button className="btn o sm" onClick={onReporte}>Pago y más datos de la compra</button></div>
      </div>}
    </article>)
}
