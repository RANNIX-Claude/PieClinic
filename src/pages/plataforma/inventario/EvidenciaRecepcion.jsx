// Evidencia de la recepción firmada de un traspaso (migración 470): quién recibió y quién entregó, firmas, foto de la entrega,
// nota al firmar y cómo llegó cada partida con su foto. Las imágenes se abren con URL firmada (bucket de documentos).
import { useEffect, useState } from 'react'
import { useLectura } from './comun'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { fechaHora } from '../../../lib/formato'
import { CONDICIONES } from './RecepcionTraspaso'

function Imagen({ ruta, alt, alto = 90 }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let vivo = true; if (ruta) urlFirmada(BUCKETS.documentos, ruta, 600).then(u => { if (vivo) setUrl(u) }); return () => { vivo = false } }, [ruta])
  if (!ruta) return null
  if (!url) return <div style={{ height: alto, width: alto, background: 'var(--bg2, #f3f4f6)', borderRadius: 6 }} />
  return <a href={url} target="_blank" rel="noopener noreferrer" title="Abrir en grande"><img src={url} alt={alt} style={{ height: alto, maxWidth: '100%', borderRadius: 6, border: '1px solid var(--border)', background: '#fff' }} /></a>
}

export default function EvidenciaRecepcion({ t, lineas, mapa }) {
  // condicion y evidencia_path viven en la tabla base (la vista prp_traspaso_lineas no se movió)
  const l = useLectura('tr-ev-lineas', 'traspaso_lineas', { sedeCol: false, filtros: { traspaso_id: t.id }, columnas: 'id,producto_id,condicion,evidencia_path,cantidad_enviada,cantidad_recibida' })
  const conNovedad = l.filas.filter(x => x.condicion && x.condicion !== 'completo')
  return (
    <div className="card" style={{ marginTop: 10 }}>
      <h4 style={{ marginTop: 0 }}>Recepción firmada</h4>
      <div style={{ fontSize: 13, marginBottom: 8 }}>
        Recibió <b>{t.recibio_nombre}</b>{t.entrego_nombre ? <> · entregó <b>{t.entrego_nombre}</b></> : null}{t.recibido_en ? ` · ${fechaHora(t.recibido_en)}` : ''}
      </div>
      {t.recibio_nota && <div className="bd" style={{ display: 'block', marginBottom: 8 }}>Nota al firmar: {t.recibio_nota}</div>}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div><small>Foto de la entrega</small><div><Imagen ruta={t.recibio_foto_path} alt="Foto de la entrega" /></div></div>
        <div><small>Firma de quien recibe</small><div><Imagen ruta={t.recibio_firma_path} alt={`Firma de ${t.recibio_nombre}`} alto={70} /></div></div>
        {t.entrego_firma_path && <div><small>Firma de quien entrega</small><div><Imagen ruta={t.entrego_firma_path} alt={`Firma de ${t.entrego_nombre ?? 'quien entrega'}`} alto={70} /></div></div>}
      </div>
      {conNovedad.length > 0 && <div style={{ marginTop: 10 }}>
        <small>Partidas con novedad</small>
        {conNovedad.map(x => <div key={x.id} style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6, fontSize: 13 }}>
          <span className="bd r">{CONDICIONES[x.condicion]?.label ?? x.condicion}</span>
          <span>{mapa[x.producto_id]?.nombre ?? 'Producto'} · llegaron {Number(x.cantidad_recibida ?? 0)} de {Number(x.cantidad_enviada)}</span>
          <Imagen ruta={x.evidencia_path} alt="Evidencia de la partida" alto={48} />
        </div>)}
      </div>}
      {lineas.length > 0 && conNovedad.length === 0 && !l.cargando && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>Todas las partidas llegaron completas.</div>}
    </div>
  )
}
