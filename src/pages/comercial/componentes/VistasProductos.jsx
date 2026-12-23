// Vistas del Catálogo de productos además de la tabla: MOSAICO (fotografía del catálogo, nombre, precio y existencia), INVENTARIO (lo mismo con la
// foto que se tomó al contar el inventario inicial; primero los productos que la tienen) y CÓDIGOS
// (tarjeta con el código de barras: el de fábrica, o el SKU si no tiene; vista interna 'qr' por compatibilidad con lo guardado en el equipo).
// Paginadas de 48 en 48: solo se firman las fotos de la página visible.
import { useEffect, useMemo, useRef, useState } from 'react'
import JsBarcode from 'jsbarcode'
import { codigoEtiqueta } from '../../../lib/plataforma/etiquetas'
import { Package } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { BUCKETS } from '../../../lib/urlFirmada'
import { moneda } from '../../../lib/formato'
import StatusBadge from '../../../components/ui/StatusBadge'
import EmptyState from '../../../components/ui/EmptyState'

const POR_PAGINA = 48
const SIN_FOTOS = Object.freeze({})

const DE_CATALOGO = [BUCKETS.catalogo, BUCKETS.documentos], DE_INVENTARIO = [BUCKETS.invMovil]

/** URLs firmadas de las fotos de una página, en lote: se buscan en el primer bucket y las que falten en el siguiente. */
function useFotos(rutas, buckets) {
  const [urls, setUrls] = useState({})
  useEffect(() => {
    const paths = [...new Set(rutas.filter(Boolean))].filter(x => !(x in urls))
    if (!paths.length) return
    let vivo = true
    ;(async () => {
      const m = {}
      for (const b of buckets) {
        const faltan = paths.filter(x => !m[x])
        if (!faltan.length) break
        const r = await supabase.storage.from(b).createSignedUrls(faltan, 1800)
        for (const x of r.data ?? []) if (x.signedUrl) m[x.path] = x.signedUrl
      }
      for (const x of paths) m[x] ??= null
      if (vivo) setUrls(u => ({ ...u, ...m }))
    })()
    return () => { vivo = false }
  }, [rutas]) // eslint-disable-line react-hooks/exhaustive-deps
  return urls
}

// Código de barras del producto (EAN-13/EAN-8 si es válido, si no CODE128), igual que en la ficha y las etiquetas.
function Barras({ p }) {
  const ref = useRef(null)
  const c = codigoEtiqueta(p)
  const [mal, setMal] = useState(false)
  useEffect(() => {
    if (!ref.current || !c.valor) return
    try { JsBarcode(ref.current, c.valor, { format: c.formato, height: 60, width: 1.8, fontSize: 13, margin: 6, background: '#ffffff' }); setMal(false) } catch { setMal(true) }
  }, [c.valor, c.formato])
  if (!c.valor || mal) return <span style={{ color: 'var(--muted)', fontSize: 12, padding: 40 }}>Sin código</span>
  return (
    <div style={{ textAlign: 'center', width: '100%' }}>
      <svg ref={ref} role="img" aria-label={`Código de barras ${c.valor}`} style={{ maxWidth: '100%', height: 96, background: '#fff', borderRadius: 6 }} />
      {c.origen === 'sku' && <div style={{ fontSize: 10.5, color: '#b45309' }}>Sin código de fábrica: es su SKU</div>}
    </div>
  )
}

/** `fotosInventario` = { producto_id: { path, sede } } para la vista 'inventario'. */
export default function VistasProductos({ vista, productos: recibidos, fotosInventario = SIN_FOTOS, precio, existencia, alcance = 'en las sucursales que puedes ver', onAbrir, cargando }) {
  const deInventario = vista === 'inventario'
  const productos = useMemo(() => (deInventario ? [...recibidos.filter(p => fotosInventario[p.id]), ...recibidos.filter(p => !fotosInventario[p.id])] : recibidos), [recibidos, deInventario, fotosInventario])
  const [pagina, setPagina] = useState(0)
  useEffect(() => { setPagina(0) }, [productos])
  const paginas = Math.max(1, Math.ceil(productos.length / POR_PAGINA))
  const visibles = useMemo(() => productos.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA), [productos, pagina])
  const rutaDe = p => (deInventario ? fotosInventario[p.id]?.path : p.imagen_path)
  const rutas = useMemo(() => (vista === 'qr' ? [] : visibles.map(rutaDe)), [visibles, vista]) // eslint-disable-line react-hooks/exhaustive-deps
  const fotos = useFotos(rutas, deInventario ? DE_INVENTARIO : DE_CATALOGO)

  if (cargando) return <div style={{ padding: 24, color: 'var(--muted)' }}>Cargando productos…</div>
  if (!productos.length) return <EmptyState title="Ningún producto cumple los criterios" description="Quita o cambia algún criterio de arriba." />

  return (
    <div style={{ padding: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${vista === 'qr' ? 200 : 190}px, 1fr))`, gap: 12 }}>
        {visibles.map(p => {
          const ex = existencia(p)
          const pr = Number(precio(p) ?? 0)
          const ruta = rutaDe(p)
          return (
            <button type="button" key={p.id} onClick={() => onAbrir(p)} className="card" title="Ver ficha del producto"
              style={{ textAlign: 'left', padding: 10, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 6, border: '1px solid var(--border, #e5e5e5)', background: 'var(--card, #fff)', font: 'inherit', color: 'inherit' }}>
              {vista !== 'qr' ? (
                <div style={{ height: deInventario ? 210 : 150, borderRadius: 8, background: 'rgba(0,0,0,.04)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                  {ruta && fotos[ruta]
                    ? <img src={fotos[ruta]} alt={deInventario ? `Foto del inventario inicial: ${p.nombre}` : p.nombre} loading="lazy" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                    : deInventario ? <span style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'center', padding: 8 }}>{!ruta ? 'Sin foto del inventario' : ruta in fotos ? 'No abrió la foto' : 'Cargando foto…'}</span>
                    : <Package size={40} style={{ color: 'var(--muted)', opacity: 0.5 }} aria-label="Sin fotografía" />}
                </div>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'center', minHeight: 110, alignItems: 'center' }}><Barras p={p} /></div>
              )}
              <div style={{ fontWeight: 600, fontSize: 13, lineHeight: 1.25, minHeight: 32 }}>{p.nombre}</div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>{[p.sku, p.tipo_producto, p.categoria, p.marca, p.color, p.talla].filter(Boolean).join(' · ')}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', fontSize: 13 }}>
                <b>{pr > 0 ? moneda(pr) : <span style={{ color: 'var(--red)', fontWeight: 400 }}>Sin precio</span>}</b>
                <span title={`Existencia ${alcance}`} style={{ color: ex > 0 ? 'inherit' : 'var(--muted)' }}>{ex} pza{ex === 1 ? '' : 's'}</span>
              </div>
              {deInventario && fotosInventario[p.id]?.sede && <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>Foto tomada en {fotosInventario[p.id].sede}</div>}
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
