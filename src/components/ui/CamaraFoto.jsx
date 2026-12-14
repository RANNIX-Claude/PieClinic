// Cámara en vivo para tomar una foto dentro de la aplicación (celular, tableta o webcam de la computadora).
// Al abrir enciende la cámara (trasera por omisión), deja cambiar de cámara si hay varias, toma la foto, la muestra para
// «Usar foto» o «Repetir» y la entrega como Blob JPEG a onFoto. Si el navegador no da cámara (sin permiso, sin dispositivo o
// página sin https) ofrece elegir un archivo o abrir la cámara del sistema del celular.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, RefreshCw, Check, RotateCcw, ImagePlus, SwitchCamera } from 'lucide-react'
import Modal from './Modal'

const aBlob = c => new Promise(res => c.toBlob(res, 'image/jpeg', 0.92))

export default function CamaraFoto({ open, onClose, onFoto, titulo = 'Tomar foto' }) {
  const video = useRef(null), flujo = useRef(null), archivo = useRef(null)
  const [estado, setEstado] = useState('encendiendo')   // encendiendo | lista | sin | tomada
  const [motivo, setMotivo] = useState('')
  const [camaras, setCamaras] = useState([])
  const [camaraId, setCamaraId] = useState(null)
  const [toma, setToma] = useState(null)                 // { blob, url }
  const [guardando, setGuardando] = useState(false)

  const apagar = () => { flujo.current?.getTracks().forEach(t => t.stop()); flujo.current = null }

  const encender = useCallback(async id => {
    apagar(); setEstado('encendiendo')
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'SinSoporte' })
      const s = await navigator.mediaDevices.getUserMedia({
        video: id ? { deviceId: { exact: id }, width: { ideal: 1920 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
        audio: false,
      })
      flujo.current = s
      setEstado('lista')
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; video.current.play?.().catch?.(() => {}) } })
      const lista = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput')
      setCamaras(lista)
      setCamaraId(s.getVideoTracks()[0]?.getSettings?.().deviceId ?? id ?? null)
    } catch (e) {
      setMotivo(e.name === 'NotAllowedError' ? 'No se dio permiso para usar la cámara. Actívalo en el candado de la barra de direcciones y vuelve a intentar.'
        : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'No se encontró una cámara en este equipo.'
          : e.name === 'NotReadableError' ? 'La cámara está ocupada por otra aplicación (cierra videollamadas u otras pestañas que la usen).'
            : 'Este navegador no permite usar la cámara aquí.')
      setEstado('sin')
    }
  }, [])

  useEffect(() => {
    if (!open) return undefined
    setToma(null); setMotivo(''); encender(null)
    return () => apagar()
  }, [open, encender])
  useEffect(() => () => { if (toma?.url) URL.revokeObjectURL(toma.url) }, [toma])

  const tomar = async () => {
    const v = video.current
    if (!v?.videoWidth) return
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    const blob = await aBlob(c)
    setToma({ blob, url: URL.createObjectURL(blob) }); setEstado('tomada')
  }
  const repetir = () => {
    setToma(null)
    if (!flujo.current) { encender(camaraId); return }
    setEstado('lista')
    requestAnimationFrame(() => { if (video.current) { video.current.srcObject = flujo.current; video.current.play?.().catch?.(() => {}) } })
  }
  const usar = async blob => {
    setGuardando(true)
    try { await onFoto(blob); apagar(); onClose() } finally { setGuardando(false) }
  }
  const siguienteCamara = () => {
    if (camaras.length < 2) return
    const i = camaras.findIndex(c => c.deviceId === camaraId)
    encender(camaras[(i + 1) % camaras.length].deviceId)
  }
  const cerrar = () => { apagar(); onClose() }

  return (
    <Modal open={open} onClose={cerrar} title={titulo} size="lg" cerrarAlClicFuera={false}
      footer={estado === 'tomada' ? (
        <>
          <button type="button" className="btn o" disabled={guardando} onClick={repetir}><RotateCcw size={14} style={{ verticalAlign: -2 }} /> Repetir</button>
          <button type="button" className="btn" disabled={guardando} onClick={() => usar(toma.blob)}><Check size={14} style={{ verticalAlign: -2 }} /> {guardando ? 'Guardando…' : 'Usar foto'}</button>
        </>
      ) : (
        <>
          <button type="button" className="btn o" onClick={cerrar}>Cancelar</button>
          {estado === 'lista' && <button type="button" className="btn" onClick={tomar}><Camera size={14} style={{ verticalAlign: -2 }} /> Tomar foto</button>}
        </>
      )}>
      <div style={{ position: 'relative', background: '#111', borderRadius: 10, minHeight: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {estado === 'tomada' && toma && <img src={toma.url} alt="Foto tomada" style={{ maxWidth: '100%', maxHeight: '65vh', display: 'block' }} />}
        {(estado === 'lista' || estado === 'encendiendo') && (
          <video ref={video} playsInline muted autoPlay onClick={tomar}
            style={{ maxWidth: '100%', maxHeight: '65vh', display: estado === 'lista' ? 'block' : 'none', cursor: 'pointer' }} />
        )}
        {estado === 'encendiendo' && <div style={{ color: '#ddd', fontSize: 14 }}><RefreshCw size={16} style={{ verticalAlign: -3 }} /> Encendiendo la cámara…</div>}
        {estado === 'sin' && (
          <div style={{ color: '#eee', textAlign: 'center', padding: 24, maxWidth: 420 }}>
            <Camera size={36} style={{ opacity: 0.6 }} />
            <p style={{ fontSize: 14 }}>{motivo}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="btn" onClick={() => encender(null)}><RefreshCw size={14} style={{ verticalAlign: -2 }} /> Reintentar</button>
              <button type="button" className="btn o" style={{ background: '#fff' }} onClick={() => archivo.current?.click()}><ImagePlus size={14} style={{ verticalAlign: -2 }} /> Elegir archivo</button>
            </div>
          </div>
        )}
        {estado === 'lista' && camaras.length > 1 && (
          <button type="button" className="btn o sm" onClick={siguienteCamara} title="Cambiar de cámara"
            style={{ position: 'absolute', top: 10, right: 10, background: 'rgba(255,255,255,.9)' }}><SwitchCamera size={14} style={{ verticalAlign: -2 }} /> Cambiar cámara</button>
        )}
      </div>
      {estado === 'lista' && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>Encuadra el producto completo, con buena luz y fondo limpio. Toca la imagen o «Tomar foto».</div>}
      <input ref={archivo} type="file" accept="image/*" capture="environment" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) usar(f) }} />
    </Modal>
  )
}
