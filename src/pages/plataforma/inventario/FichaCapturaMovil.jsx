// Ficha de UNA captura del inventario móvil (pestaña Levantamiento de la revisión): datos del registro, qué no cuadró
// con la etiqueta (capturado contra etiqueta) y las dos fotos —imagen 1 (frente/etiqueta) e imagen 2 (atrás)— en grande.
import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, AlertTriangle } from 'lucide-react'
import Modal from '../../../components/ui/Modal'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { inconsistenciasDe } from '../../../lib/plataforma/inventarioMovil'

const fechaLarga = v => (v ? new Date(v).toLocaleString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const valorCampo = (campo, v) => (v == null || v === '' ? '—' : campo === 'precio' && !Number.isNaN(Number(v)) ? moneda(Number(v)) : String(v))

function Foto({ titulo, path }) {
  const [url, setUrl] = useState(null)
  const [estado, setEstado] = useState(path ? 'cargando' : 'sin')
  useEffect(() => {
    let vivo = true
    setUrl(null); setEstado(path ? 'cargando' : 'sin')
    if (path) urlFirmada(BUCKETS.invMovil, path, 600).then(u => { if (vivo) { setUrl(u); setEstado(u ? 'ok' : 'error') } })
    return () => { vivo = false }
  }, [path])
  return (
    <figure style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <figcaption style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13, fontWeight: 700 }}>
        {titulo}
        {url && <a href={url} target="_blank" rel="noopener noreferrer" className="btn ghost" style={{ fontSize: 12 }}><ExternalLink size={14} style={{ verticalAlign: -2 }} /> Abrir</a>}
      </figcaption>
      <div style={{ background: '#f3f4f6', border: '1px solid var(--border, #e5e7eb)', borderRadius: 8, minHeight: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {estado === 'ok' && <a href={url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', width: '100%' }}><img src={url} alt={titulo} style={{ display: 'block', width: '100%', maxHeight: 420, objectFit: 'contain' }} /></a>}
        {estado === 'cargando' && <span style={{ fontSize: 12, color: 'var(--muted)' }}>Cargando foto…</span>}
        {estado === 'sin' && <span style={{ fontSize: 12, color: 'var(--muted)' }}>No se tomó esta foto</span>}
        {estado === 'error' && <span style={{ fontSize: 12, color: 'var(--red)' }}>No se pudo abrir la foto</span>}
      </div>
    </figure>
  )
}

/** captura = fila de invm_levantamiento; lista = las filas visibles, para pasar a la anterior / siguiente sin cerrar. */
export default function FichaCapturaMovil({ captura, lista = [], onCambiar, onClose }) {
  if (!captura) return null
  const incs = inconsistenciasDe(captura.inconsistencias)
  const i = lista.findIndex(x => x.id === captura.id)
  const ir = d => { const sig = lista[i + d]; if (sig) onCambiar?.(sig) }
  const datos = [
    ['Sucursal', captura.sede], ['Capturó', captura.persona], ['Hora', fechaLarga(captura.hora)],
    ['SKU', captura.sku || '—'], ['Código de barras', captura.codigo || '—'], ['Piezas contadas', captura.cantidad],
    ['Precio visto', captura.precio_observado != null ? moneda(captura.precio_observado) : '—'], ['Importe', captura.importe != null ? moneda(captura.importe) : '—'],
    ['Existencia en sistema', captura.existencia_sistema ?? '—'],
    ...(captura.modelo ? [['Modelo', captura.modelo]] : []), ...(captura.talla ? [['Talla', captura.talla]] : []), ...(captura.color ? [['Color', captura.color]] : []),
    ...(captura.proveedor ? [['Proveedor', captura.proveedor]] : []),
  ]
  return (
    <Modal open onClose={onClose} size="wide" title={captura.producto || 'Captura'}
      footer={lista.length > 1 && <div style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', justifyContent: 'space-between' }}>
        <button className="btn ghost" disabled={i <= 0} onClick={() => ir(-1)}><ChevronLeft size={16} style={{ verticalAlign: -3 }} /> Anterior</button>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>{i + 1} de {lista.length}</span>
        <button className="btn ghost" disabled={i < 0 || i >= lista.length - 1} onClick={() => ir(1)}>Siguiente <ChevronRight size={16} style={{ verticalAlign: -3 }} /></button>
      </div>}>
      {captura.nuevo && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--bd-a-fg)', marginBottom: 8 }}>PRODUCTO NUEVO (provisional)</div>}

      {incs.length > 0 ? (
        <div role="alert" style={{ border: '1px solid #fca5a5', background: '#fef2f2', borderRadius: 8, padding: 12, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, color: '#b91c1c', marginBottom: 6 }}><AlertTriangle size={16} style={{ verticalAlign: -3 }} /> No cuadra con la etiqueta</div>
          <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
            <thead><tr style={{ textAlign: 'left', color: 'var(--muted)' }}><th>Dato</th><th>Capturó</th><th>Etiqueta / sistema</th><th>Detalle</th></tr></thead>
            <tbody>{incs.map((x, k) => (
              <tr key={k} style={{ borderTop: '1px solid #fecaca' }}>
                <td><b>{x.etiqueta}</b></td><td style={{ fontWeight: 700 }}>{valorCampo(x.campo, x.capturado)}</td><td>{valorCampo(x.campo, x.esperado)}</td><td style={{ fontSize: 12 }}>{x.mensaje}</td>
              </tr>))}</tbody>
          </table>
        </div>
      ) : <div style={{ fontSize: 12, color: 'var(--green)', marginBottom: 10 }}>Sin diferencias con la etiqueta.</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginBottom: 14 }}>
        <Foto titulo="Imagen 1 · frente / etiqueta" path={captura.foto_path} />
        <Foto titulo="Imagen 2 · atrás" path={captura.foto_atras_path} />
      </div>

      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px 16px', margin: 0, fontSize: 13 }}>
        {datos.map(([k, v]) => <div key={k}><dt style={{ fontSize: 11, color: 'var(--muted)' }}>{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>)}
      </dl>
      {captura.descripcion && <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>{captura.descripcion}</p>}
    </Modal>
  )
}
