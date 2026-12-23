// Fotos que las sucursales tomaron al contar el inventario inicial. Van aparte de la foto del proveedor, que es la oficial (catálogo y tienda).
import { useEffect, useState } from 'react'
import { leer } from '../../../lib/api'
import { BUCKETS } from '../../../lib/urlFirmada'
import { fotosInventarioFicha } from '../../../lib/plataforma/fotosFicha'
import FotoMini from '../../../components/ui/FotoMini'

export default function FotosInventarioInicial({ producto, nombreSede = {} }) {
  const [r, setR] = useState(null)   // null = consultando
  useEffect(() => {
    let vivo = true
    setR(null)
    Promise.all([
      leer('productos', { sedeCol: false, columnas: 'foto_inventario_path,foto_inventario_atras_path,foto_inventario_sede_id', filtros: { id: producto.id }, limite: 1 }),
      leer('conteo_capturas', { sedeCol: false, columnas: 'foto_path,foto_atras_path,sede_id,actualizado_en', filtros: { producto_id: producto.id, foto_path: { neq: '' } }, limite: 50 }),
    ]).then(([p, c]) => { if (vivo) setR({ fotos: fotosInventarioFicha(p.data[0], c.data), error: !!p.error && !!c.error }) })
    return () => { vivo = false }
  }, [producto.id])
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Fotos del inventario inicial</div>
      {!r ? <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Consultando…</span>
        : r.error ? <span style={{ fontSize: 12.5, color: 'var(--danger, #b91c1c)' }}>No se pudieron cargar.</span>
          : !r.fotos.length ? <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>No se tomó foto al contarlo.</span>
            : <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {r.fotos.map(f => <div key={f.path} style={{ width: 112 }}>
                <FotoMini buckets={[BUCKETS.invMovil]} ruta={f.path} alt={`${f.lado}: ${producto.nombre}`} lado={112} />
                <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.25, marginTop: 2 }}>{f.lado}{nombreSede[f.sede_id] ? ` · ${nombreSede[f.sede_id]}` : ''}</div>
              </div>)}
            </div>}
    </div>
  )
}
