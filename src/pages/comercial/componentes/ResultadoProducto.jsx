// Renglón de producto en el buscador de Caja: foto, nombre con marca/talla/color, precio de la sucursal y piezas que hay.
import { Package } from 'lucide-react'
import FotoMini from '../../../components/ui/FotoMini'
import { moneda } from '../../../lib/formato'
import { BUCKETS } from '../../../lib/urlFirmada'
import { textoExistencia } from '../../../lib/comercial/buscadorCaja'

const LADO = 52
const OFICIAL = [BUCKETS.catalogo, BUCKETS.documentos], INVENTARIO = [BUCKETS.invMovil]

export default function ResultadoProducto({ producto: p, precio, existencia, fotoInventario }) {
  const ex = textoExistencia(existencia)
  const ruta = p.imagen_path || fotoInventario   // la oficial; si no hay, la que se tomó al contar
  return (
    <span className="cj-prod">
      {ruta ? <FotoMini buckets={p.imagen_path ? OFICIAL : INVENTARIO} ruta={ruta} alt="" lado={LADO} enlace={false} />
        : <span aria-hidden style={{ width: LADO, height: LADO, borderRadius: 6, background: 'rgba(0,0,0,.05)', color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Package size={22} /></span>}
      <span className="cj-prod-txt"><b>{p.nombre}</b><small>{[p.sku, p.marca, p.talla && `Talla ${p.talla}`, p.color].filter(Boolean).join(' · ')}</small></span>
      <span className="cj-prod-num"><b>{moneda(precio)}</b><small className={ex.tono}>{ex.texto}</small></span>
    </span>
  )
}
