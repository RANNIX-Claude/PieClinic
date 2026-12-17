// Respaldo del vale firmado: foto o PDF del vale con la firma de quien entrega y de quien recibe, ligado al traspaso (tabla traspaso_respaldos).
// El encargado que entrega guarda el suyo al enviar; el que recibe, el suyo al recibir. Solo se agrega: no se edita ni se borra.
import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Paperclip } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { supabase } from '../../../lib/supabase'
import { insertar } from '../../../lib/api'
import { fechaHora } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { useLectura, useAccion } from './comun'

const MOMENTO = { envio: 'Al entregar', recepcion: 'Al recibir' }

export default function RespaldosTraspaso({ tr, puedeSubir, firmadoDigital = false }) {
  const { organizacion } = useApp()
  const { correr } = useAccion()
  const r = useLectura('tr-resp', 'traspaso_respaldos', { sedeCol: false, filtros: { traspaso_id: tr.id }, orden: { columna: 'created_at', asc: false } })
  const [momento, setMomento] = useState(tr.estado === 'enviado' ? 'envio' : 'recepcion')
  const [subiendo, setSubiendo] = useState(false)
  const input = useRef(null)

  const subir = async e => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    if (!/^image\//.test(f.type) && f.type !== 'application/pdf') return toast.error('Sube una foto o un PDF del vale firmado')
    if (f.size > 15 * 1024 * 1024) return toast.error('El archivo pesa más de 15 MB')
    setSubiendo(true)
    const ext = f.type === 'application/pdf' ? 'pdf' : (f.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')
    const ruta = `${organizacion.id}/traspasos/${tr.id}/${Date.now()}.${ext}`
    const up = await supabase.storage.from(BUCKETS.documentos).upload(ruta, f, { contentType: f.type, upsert: false })
    if (up.error) { setSubiendo(false); return toast.error(`No se pudo subir: ${up.error.message}`) }
    await correr(() => insertar('traspaso_respaldos', { traspaso_id: tr.id, momento, archivo_path: ruta }), 'Respaldo guardado')
    setSubiendo(false); r.refrescar()
  }
  const abrir = async p => { const u = await urlFirmada(BUCKETS.documentos, p, 300); if (u) window.open(u, '_blank', 'noopener'); else toast.error('No se pudo abrir el archivo') }

  return (
    <div className="card" style={{ marginTop: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <h4>Vale firmado (respaldo)</h4>
        {puedeSubir && <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <select value={momento} onChange={e => setMomento(e.target.value)} aria-label="Momento del respaldo">{Object.entries(MOMENTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input ref={input} type="file" accept="image/*,application/pdf" capture="environment" hidden onChange={subir} />
          <button className="btn o sm" disabled={subiendo} onClick={() => input.current?.click()}><Paperclip size={13} /> {subiendo ? 'Subiendo…' : 'Subir foto o PDF'}</button>
        </div>}
      </div>
      {r.filas.length === 0 && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 6 }}>{firmadoDigital ? 'La recepción ya quedó firmada en el sistema (arriba). Subir el vale en papel es opcional.' : 'Aún no hay vale firmado. Imprime el vale, fírmalo con quien recibe y sube la foto aquí.'}</div>}
      {r.filas.map(x => <div key={x.id} style={{ fontSize: 13, marginTop: 6 }}><b>{MOMENTO[x.momento]}</b> · {fechaHora(x.created_at)} · <button type="button" className="btn o sm" onClick={() => abrir(x.archivo_path)}>Ver archivo</button></div>)}
    </div>
  )
}
