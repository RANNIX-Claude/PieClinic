// Inventario › pestaña «Con foto» (pedido del dueño 2026-12-17): ya aplicado el inventario inicial, cada producto con la foto que se tomó al contar
// (si no hay, la del catálogo), el precio de lista contra el precio que se vio en la etiqueta (en rojo si no coinciden) y la existencia:
// la de la sucursal elegida arriba o, en «Todas», el total con el desglose por sucursal. Solo Administración o supervisión (inv_fotos_inventario, 474).
import { useEffect, useMemo, useRef, useState } from 'react'
import { ImageOff, AlertTriangle } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { filasConFoto, filtrarConFoto } from '../../../lib/plataforma/inventarioConFoto'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { msgError, qty } from './comun'

const POR_PAGINA = 48

/** Foto que se firma solo cuando la tarjeta entra a la pantalla: primero la del conteo, si no la del catálogo. */
function Foto({ fotoPath, imagenPath, alt }) {
  const ref = useRef(null)
  const [url, setUrl] = useState(null)
  const [estado, setEstado] = useState(fotoPath || imagenPath ? 'espera' : 'sin')
  useEffect(() => {
    setUrl(null); setEstado(fotoPath || imagenPath ? 'espera' : 'sin')
    if (!(fotoPath || imagenPath) || !ref.current) return
    let vivo = true
    const obs = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      obs.disconnect()
      const u = (fotoPath && await urlFirmada(BUCKETS.invMovil, fotoPath, 1800)) || (imagenPath && await urlFirmada(BUCKETS.catalogo, imagenPath, 1800)) || null
      if (vivo) { setUrl(u); setEstado(u ? 'ok' : 'error') }
    }, { rootMargin: '400px' })
    obs.observe(ref.current)
    return () => { vivo = false; obs.disconnect() }
  }, [fotoPath, imagenPath])
  return (
    <div ref={ref} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f3f4f6', borderRadius: 8, height: 180, overflow: 'hidden' }}>
      {estado === 'ok' ? <a href={url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', width: '100%', height: '100%' }}><img src={url} alt={alt} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /></a>
        : estado === 'sin' || estado === 'error' ? <span style={{ fontSize: 12, color: 'var(--muted)' }}><ImageOff size={16} style={{ verticalAlign: -3 }} /> {estado === 'sin' ? 'Sin foto' : 'No abrió la foto'}</span>
        : <span style={{ fontSize: 12, color: 'var(--muted)' }}>Cargando foto…</span>}
    </div>
  )
}

function Tarjeta({ f, varias, onAbrir }) {
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10 }}>
      <Foto fotoPath={f.foto_path} imagenPath={f.imagen_path} alt={f.nombre} />
      <button type="button" onClick={onAbrir} style={{ all: 'unset', cursor: 'pointer', fontWeight: 700, fontSize: 13, lineHeight: 1.25 }} title="Abrir el expediente del producto">{f.nombre}</button>
      <div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.sku || f.codigo || '—'}{f.categoria ? ` · ${f.categoria}` : ''}</div>
      <dl style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4, margin: 0, fontSize: 12 }}>
        <div><dt style={{ color: 'var(--muted)', fontSize: 10 }}>Precio de lista</dt><dd style={{ margin: 0, fontWeight: 700 }}>{f.precio_lista != null ? moneda(f.precio_lista) : '—'}</dd></div>
        <div><dt style={{ color: 'var(--muted)', fontSize: 10 }}>En la etiqueta</dt>
          <dd style={{ margin: 0, fontWeight: 700, color: f.difiere ? '#b91c1c' : undefined }} title={f.difiere ? 'No coincide con el precio de lista' : undefined}>
            {f.precio_foto != null ? moneda(f.precio_foto) : '—'}{f.difiere && <AlertTriangle size={12} style={{ verticalAlign: -1, marginLeft: 3 }} />}</dd></div>
        <div><dt style={{ color: 'var(--muted)', fontSize: 10 }}>{varias ? 'Existencia total' : 'Existencia'}</dt><dd style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>{qty(f.existencia)}</dd></div>
      </dl>
      {varias && f.porSede.length > 0 && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.porSede.map(s => `${s.sede} ${qty(s.existencia)}`).join(' · ')}</div>}
      {f.foto_sede && <div style={{ fontSize: 10, color: 'var(--muted)' }}>Foto: {f.foto_sede} · {f.foto_persona}</div>}
    </div>
  )
}

/** productos = prp_productos · inv = useLectura de prp_inventario · sedesVista = sucursal elegida o todas · nav para abrir el producto. */
export default function InventarioConFoto({ productos, inv, sedesVista, cargando, nav }) {
  const [fotos, setFotos] = useState(null)
  const [error, setError] = useState(null)
  const [q, setQ] = useState('')
  const [conExistencia, setConExistencia] = useState(true)
  const [soloDifiere, setSoloDifiere] = useState(false)
  const [pagina, setPagina] = useState(0)
  useEffect(() => {
    let vivo = true
    rpc('inv_fotos_inventario').then(({ data, error: e }) => { if (vivo) { setFotos(data ?? []); setError(e ? msgError(e) : null) } })
    return () => { vivo = false }
  }, [])
  const todas = useMemo(() => filasConFoto(productos, inv.filas, sedesVista, fotos ?? []), [productos, inv.filas, sedesVista, fotos])
  const filas = useMemo(() => filtrarConFoto(todas, { q, conExistencia, soloDifiere }), [todas, q, conExistencia, soloDifiere])
  useEffect(() => { setPagina(0) }, [q, conExistencia, soloDifiere, sedesVista])
  const varias = sedesVista.length > 1
  const piezas = filas.reduce((s, f) => s + f.existencia, 0)
  const distintos = todas.filter(f => f.difiere && (!conExistencia || f.existencia > 0)).length
  const paginas = Math.max(1, Math.ceil(filas.length / POR_PAGINA))
  const visibles = filas.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA)

  if (cargando || fotos === null) return <LoadingSpinner />
  return (<>
    <div className="card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
      <input aria-label="Buscar" placeholder="Buscar producto, SKU, código, línea o fabricante" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
      <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={conExistencia} onChange={e => setConExistencia(e.target.checked)} /> Solo con existencia</label>
      <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={soloDifiere} onChange={e => setSoloDifiere(e.target.checked)} /> Solo precio distinto a la etiqueta ({distintos})</label>
      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{filas.length} productos · {qty(piezas)} piezas · {varias ? 'todas las sucursales' : sedesVista[0]?.nombre}</span>
    </div>
    {error && <div className="card" style={{ color: 'var(--red)', marginBottom: 10 }}>{error}</div>}
    {!filas.length ? <div className="card"><EmptyState title="Sin productos" description={todas.length ? 'Ninguno cumple el filtro elegido.' : 'Aún no hay inventario en esta sucursal: entra al aplicar el inventario inicial.'} /></div> : (<>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
        {visibles.map(f => <Tarjeta key={f.id} f={f} varias={varias} onAbrir={() => nav(`/inventario/producto/${f.id}`)} />)}
      </div>
      {paginas > 1 && <div style={{ display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center', marginTop: 12 }}>
        <button className="btn ghost" disabled={pagina === 0} onClick={() => setPagina(p => p - 1)}>Anterior</button>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Página {pagina + 1} de {paginas}</span>
        <button className="btn ghost" disabled={pagina >= paginas - 1} onClick={() => setPagina(p => p + 1)}>Siguiente</button>
      </div>}
    </>)}
  </>)
}
