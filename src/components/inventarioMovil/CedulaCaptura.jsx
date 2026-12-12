// Cédula de una captura del inventario móvil (solo consulta): al dar clic en «Lo último que contaste» se ve TODO el detalle del producto
// y de lo que se capturó (fotos de frente y atrás, SKU, código, línea, fabricante, proveedor, modelo, talla, color, medida, descripción,
// piezas, precio visto y precio actual). «Corregir» reabre la hoja de captura mientras el conteo siga abierto. Sin costos.
// La usan la app instalable (/inv/) y /app/inventario-movil; estilos del prefijo hcm- (los de HojaCaptura).
import { useEffect, useState } from 'react'
import { urlFirmada, BUCKETS } from '../../lib/urlFirmada.js'
import { CSS_HCM } from './HojaCaptura.jsx'

const moneda = n => (n == null ? '—' : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }))

function Foto({ path, titulo }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let vivo = true; setUrl(null); if (path) urlFirmada(BUCKETS.invMovil, path, 600).then(u => { if (vivo) setUrl(u) }); return () => { vivo = false } }, [path])
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div className="hcm-sub" style={{ marginTop: 0, marginBottom: 4 }}>{titulo}</div>
      {path ? (url ? <img className="hcm-foto" src={url} alt={titulo} style={{ maxHeight: 200 }} /> : <div className="hcm-foto" style={{ height: 120 }} />)
            : <div className="hcm-foto" style={{ height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6b7280', fontSize: 13 }}>Sin foto</div>}
    </div>
  )
}

export default function CedulaCaptura({ c, onCerrar, onCorregir }) {
  const medida = c.medida_ancho != null || c.medida_alto != null ? `${[c.medida_ancho, c.medida_alto].filter(v => v != null).map(Number).join(' × ')} cm` : null
  const datos = [
    ['SKU', c.sku], ['Código de barras', c.codigo], ['Línea', c.linea && c.linea !== 'Por clasificar' ? c.linea : null],
    ['Fabricante (marca)', c.fabricante], ['Proveedor (a quién se le compra)', c.proveedor],
    ['Modelo', c.modelo], ['Talla', c.talla], ['Color', c.color], ['Medida', medida],
  ]
  const fecha = c.hora ? new Date(c.hora).toLocaleString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null
  const importe = c.precio_observado != null ? Number(c.cantidad) * Number(c.precio_observado) : null
  const inc = c.inconsistencias ?? []
  return (
    <div className="hcm" role="dialog" aria-modal="true" aria-label="Cédula del producto contado">
      <style>{CSS_HCM}</style>
      <div className="hcm-in">
        <div className="hcm-top">
          <div style={{ flex: 1 }}>
            <span className="hcm-chip">{c.provisional ? 'PRODUCTO NUEVO · pendiente de alta' : 'CÉDULA DEL PRODUCTO'}</span>
            <h2 style={{ marginTop: 6 }}>{c.producto}</h2>
            {fecha && <div className="hcm-sub">Contado {fecha}{c.pendiente ? ' · por enviar (sin señal)' : ''}</div>}
          </div>
          <button type="button" className="hcm-x" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>

        <div className="hcm-paso">
          <div className="hcm-pt">Lo que contaste</div>
          <div className="hcm-at">
            <div><span>Piezas</span><b style={{ fontSize: 20 }}>{Number(c.cantidad)}</b></div>
            <div><span>Precio visto en el anaquel</span><b style={{ fontSize: 20 }}>{moneda(c.precio_observado)}</b></div>
            <div><span>Importe</span><b>{moneda(importe)}</b></div>
            <div><span>Precio actual en el sistema</span><b>{c.precio_lista != null ? moneda(c.precio_lista) : 'sin precio'}</b></div>
          </div>
        </div>

        <div className="hcm-paso">
          <div className="hcm-pt">Fotografías</div>
          <div className="hcm-fila"><Foto path={c.foto_path} titulo="Frente" /><Foto path={c.foto_atras_path} titulo="Atrás (etiqueta)" /></div>
        </div>

        <div className="hcm-paso">
          <div className="hcm-pt">Datos del producto</div>
          <div className="hcm-at">{datos.filter(([, v]) => v).map(([t, v]) => <div key={t}><span>{t}</span><b>{v}</b></div>)}</div>
          {!datos.some(([, v]) => v) && <div className="hcm-sub">El producto aún no tiene más datos capturados.</div>}
          {c.descripcion && <div style={{ marginTop: 10, fontSize: 14 }}><span className="hcm-sub" style={{ display: 'block', marginTop: 0 }}>Descripción</span>{c.descripcion}</div>}
        </div>

        {inc.length > 0 && <div className="hcm-av am"><b>⚠ Marcado con inconsistencia</b><ul>{inc.map((i, n) => <li key={n}>{i.mensaje ?? i.campo}</li>)}</ul></div>}

        {onCorregir && c.abierta !== false && !c.pendiente
          ? <button type="button" className="hcm-b bloque" style={{ marginTop: 16 }} onClick={() => onCorregir(c)}>✏️ Corregir esta captura</button>
          : onCorregir ? <div className="hcm-av info">{c.pendiente ? 'Todavía no se envía: se corrige cuando llegue al servidor.' : 'Este conteo ya se cerró: solo Administración puede corregirlo.'}</div> : null}
        <button type="button" className="hcm-b o bloque" style={{ marginTop: 10 }} onClick={onCerrar}>Cerrar</button>
      </div>
    </div>
  )
}
