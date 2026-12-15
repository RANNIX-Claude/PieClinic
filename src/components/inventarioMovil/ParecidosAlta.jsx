// «¿Es alguno de estos?» — antes de dar de alta un producto NUEVO en el inventario móvil (migración 455, invm_parecidos).
// Muestra los productos del catálogo del GRUPO que se parecen (código casi igual o nombre parecido), con talla, marca, precio de catálogo
// y en qué sucursal ya se capturó (456: también el precio propuesto de un alta reciente y «Mismo precio» si coincide con el capturado). «Sí, es este» lleva a la hoja de ese producto con lo que ya se había capturado (piezas, precio y fotos);
// «No, es otro producto» da de alta el nuevo. Estilos de HojaCaptura (prefijo hcm-) para verse igual en las dos apps.
import { CSS_HCM } from './HojaCaptura.jsx'

const moneda = n => (n == null ? null : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }))

export default function ParecidosAlta({ codigo, nombre, lista, ocupado, error, onElegir, onEsNuevo, onCancelar }) {
  const interno = /^INT-/i.test(String(codigo ?? ''))
  return (
    <div className="hcm" style={{ zIndex: 70 }} role="dialog" aria-modal="true" aria-label="Productos parecidos del catálogo">
      <style>{CSS_HCM}</style>
      <div className="hcm-in">
        <div className="hcm-top"><h2>¿Es alguno de estos?</h2><button type="button" className="hcm-x" aria-label="Volver a la captura" onClick={onCancelar} disabled={ocupado}>✕</button></div>
        <div className="hcm-av am">
          Antes de dar de alta <b>{nombre?.trim() || 'el producto'}</b>{interno ? '' : <> con el código <b>{codigo}</b></>}, revisa: en el catálogo ya hay
          {lista.length === 1 ? ' un producto parecido' : ` ${lista.length} productos parecidos`}. Si es el mismo, elígelo: así no queda repetido y se cuenta en tu sucursal.
        </div>
        {error && <div className="hcm-av rojo" role="alert">{error}</div>}
        {lista.map(p => (
          <div key={p.id} className="hcm-paso" style={{ marginTop: 10 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <b style={{ fontSize: 16, flex: 1 }}>{p.nombre}</b>
              <span className="hcm-chip" style={p.motivo === 'Código casi igual' ? { background: '#fee2e2', color: '#991b1b' } : undefined}>{p.motivo}</span>
              {p.mismo_precio && <span className="hcm-chip" style={{ background: '#fee2e2', color: '#991b1b' }}>Mismo precio</span>}
            </div>
            <div className="hcm-sub">
              {[p.codigo || p.sku, p.marca, p.talla && `talla ${p.talla}${p.misma_talla ? ' (la misma)' : ''}`, p.color, p.modelo && `modelo ${p.modelo}`, moneda(p.precio_lista) && `precio ${moneda(p.precio_lista)}`, !p.precio_lista && moneda(p.precio_propuesto) && `precio propuesto ${moneda(p.precio_propuesto)}`, p.estado === 'provisional' && 'alta reciente']
                .filter(Boolean).join(' · ')}
            </div>
            {p.capturado_en && <div className="hcm-sub">Ya se capturó en: <b>{p.capturado_en}</b></div>}
            <button type="button" className="hcm-b bloque" style={{ marginTop: 8 }} disabled={ocupado} onClick={() => onElegir(p)}>Sí, es este</button>
          </div>
        ))}
        <button type="button" className="hcm-b o bloque" style={{ marginTop: 14 }} disabled={ocupado} onClick={onEsNuevo}>No, es otro producto: darlo de alta</button>
        <button type="button" className="hcm-b o bloque sm" style={{ marginTop: 8 }} disabled={ocupado} onClick={onCancelar}>Volver a la captura</button>
      </div>
    </div>
  )
}
