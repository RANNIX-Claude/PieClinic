// Vistas del Catálogo de productos además de la tabla: MOSAICO (fotografía, nombre, precio y existencia total) y QR
// (tarjeta con el QR del código de barras o SKU). Paginadas de 48 en 48: solo se firman las fotos de la página visible.
import { useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { Package } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { BUCKETS } from '../../../lib/urlFirmada'
import { moneda } from '../../../lib/formato'
import StatusBadge from '../../../components/ui/StatusBadge'
import EmptyState from '../../../components/ui/EmptyState'

const POR_PAGINA = 48

/** URLs firmadas de las fotos de una página, en lote (bucket del catálogo y, si no está ahí, el de documentos). */
function useFotos(productos) {
  const [urls, setUrls] = useState({})
  useEffect(() => {
    const paths = [...new Set(productos.map(p => p.imagen_path).filter(Boolean))].filter(x => !(x in urls))
    if (!paths.length) return
    let vivo = true
    ;(async () => {
      const m = {}
      const a = await supabase.storage.from(BUCKETS.catalogo).createSignedUrls(paths, 1800)
      for (const x of a.data ?? []) if (x.signedUrl) m[x.path] = x.signedUrl
      const faltan = paths.filter(x => !m[x])
      if (faltan.length) {
        const b = await supabase.storage.from(BUCKETS.documentos).createSignedUrls(faltan, 1800)
        for (const x of b.data ?? []) if (x.signedUrl) m[x.path] = x.signedUrl
      }
      for (const x of paths) m[x] ??= null
      if (vivo) setUrls(u => ({ ...u, ...m }))
    })()
    return () => { vivo = false }
  }, [productos]) // eslint-disable-line react-hooks/exhaustive-deps
  return urls
}

function Qr({ valor, tam = 132 }) {
  const [src, setSrc] = useState('')
  useEffect(() => { let vivo = true; QRCode.toDataURL(valor, { margin: 1, width: tam * 2, errorCorrectionLevel: 'M' }).then(u => vivo && setSrc(u)).catch(() => {}); return () => { vivo = false } }, [valor, tam])
  return src ? <img src={src} width={tam} height={tam} alt={`QR ${valor}`} style={{ background: '#fff' }} /> : <div style={{ width: tam, height: tam }} />
}

export default function VistasProductos({ vista, productos, precio, existencia, onAbrir, cargando }) {
  const [pagina, setPagina] = useState(0)
  useEffect(() => { setPagina(0) }, [productos])
  const paginas = Math.max(1, Math.ceil(productos.length / POR_PAGINA))
  const visibles = useMemo(() => productos.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA), [productos, pagina])
  const fotos = useFotos(vista === 'mosaico' ? visibles : [])

  if (cargando) return <div style={{ padding: 24, color: 'var(--muted)' }}>Cargando productos…</div>
  if (!productos.length) return <EmptyState title="Ningún producto cumple los criterios" description="Quita o cambia algún criterio de arriba." />

  return (
    <div style={{ padding: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${vista === 'qr' ? 200 : 190}px, 1fr))`, gap: 12 }}>
        {visibles.map(p => {
          const ex = existencia(p)
          const pr = Number(precio(p) ?? 0)
          const codigo = p.codigo_barras || p.sku
          return (
            <button type="button" key={p.id} onClick={() => onAbrir(p)} className="card" title="Ver ficha del producto"
              style={{ textAlign: 'left', padding: 10, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 6, border: '1px solid var(--border, #e5e5e5)', background: 'var(--card, #fff)', font: 'inherit', color: 'inherit' }}>
              {vista === 'mosaico' ? (
                <div style={{ height: 150, borderRadius: 8, background: 'rgba(0,0,0,.04)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                  {p.imagen_path && fotos[p.imagen_path]
                    ? <img src={fotos[p.imagen_path]} alt={p.nombre} loading="lazy" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                    : <Package size={40} style={{ color: 'var(--muted)', opacity: 0.5 }} aria-label="Sin fotografía" />}
                </div>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'center' }}>{codigo ? <Qr valor={codigo} /> : <span style={{ color: 'var(--muted)', fontSize: 12, padding: 40 }}>Sin código</span>}</div>
              )}
              <div style={{ fontWeight: 600, fontSize: 13, lineHeight: 1.25, minHeight: 32 }}>{p.nombre}</div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>{[p.sku, p.tipo_producto, p.categoria, p.marca, p.color, p.talla].filter(Boolean).join(' · ')}</div>
              {vista === 'qr' && codigo && <div style={{ fontSize: 11, fontFamily: 'monospace' }}>{codigo}</div>}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', fontSize: 13 }}>
                <b>{pr > 0 ? moneda(pr) : <span style={{ color: 'var(--red)', fontWeight: 400 }}>Sin precio</span>}</b>
                <span title="Existencia total en todas las sucursales" style={{ color: ex > 0 ? 'inherit' : 'var(--muted)' }}>{ex} pza{ex === 1 ? '' : 's'}</span>
              </div>
              {p.estado !== 'activo' && <div><StatusBadge estado={p.estado} /></div>}
            </button>
          )
        })}
      </div>
      {paginas > 1 && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center', marginTop: 12, fontSize: 13 }}>
          <button className="btn o sm" disabled={pagina === 0} onClick={() => setPagina(x => x - 1)}>Anterior</button>
          <span>Página {pagina + 1} de {paginas} · {productos.length.toLocaleString('es-MX')} productos</span>
          <button className="btn o sm" disabled={pagina >= paginas - 1} onClick={() => setPagina(x => x + 1)}>Siguiente</button>
        </div>
      )}
    </div>
  )
}
