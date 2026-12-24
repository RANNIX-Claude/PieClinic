// Logo del proveedor (bucket privado de logos, migración 570). Sin logo muestra sus iniciales. Va en catálogo, expediente y compras.
import FotoMini from './FotoMini'
import { BUCKETS } from '../../lib/urlFirmada'
import { iniciales } from '../../lib/formato'

export default function LogoProveedor({ nombre = '', ruta, lado = 40 }) {
  if (ruta) return <span style={{ flex: 'none', display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, background: '#fff', overflow: 'hidden' }}>
    <FotoMini buckets={[BUCKETS.logos]} ruta={ruta} alt={`Logo de ${nombre}`} lado={lado} enlace={false} ajuste="contain" /></span>
  const limpio = nombre.replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ')
  return <span aria-hidden style={{ width: lado, height: lado, borderRadius: 8, background: 'var(--accent-light)', color: 'var(--accent-dark)', display: 'inline-grid', placeItems: 'center', fontWeight: 800, fontSize: Math.max(11, Math.round(lado / 2.9)), flex: 'none' }}>{iniciales(limpio)}</span>
}
