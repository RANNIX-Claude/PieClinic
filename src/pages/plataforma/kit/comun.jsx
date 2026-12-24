// KIT TRACE · piezas comunes de las pantallas: sucursal de trabajo, campo de escaneo (lector USB/teclado o cámara), etiqueta de estado,
// resultado del último escaneo y una carga de datos sencilla. Toda la operación se hace con RPC piefirme.kit_* (migraciones 600–604).
import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Camera, CameraOff, ScanLine, CheckCircle2, XCircle } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import EscanerCamara from '../../../components/ui/EscanerCamara'
import { leerCodigoKit, ESTADO_KIT, textoRechazo, rechazoGrave } from '../../../lib/plataforma/kitTrace'

export const msgError = e => (e?.message ?? String(e ?? 'Error desconocido')).replace(/^PF\d+:\s*/, '')

/** Sucursal en la que se trabaja: la activa del encabezado, o un selector si el usuario ve «todas». */
export function useSedeKit() {
  const { sedes, sedeActivaId } = useApp()
  const [elegida, setElegida] = useState('')
  const sedeId = sedeActivaId || elegida || (sedes.length === 1 ? sedes[0].id : '')
  const selector = !sedeActivaId && sedes.length > 1
    ? <label style={{ fontSize: 12 }}>Sucursal<br />
        <select value={sedeId} onChange={e => setElegida(e.target.value)} aria-label="Sucursal de trabajo">
          <option value="">— Elige la sucursal —</option>
          {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select></label>
    : null
  return { sedeId, sedes, selector, sede: sedes.find(s => s.id === sedeId) ?? null }
}

/** Carga datos con una función asíncrona { data, error } y deja recargar. */
export function useCargar(fn, deps = []) {
  const [estado, setEstado] = useState({ cargando: true, data: null, error: null })
  const fnRef = useRef(fn); fnRef.current = fn
  const recargar = useCallback(async () => {
    setEstado(e => ({ ...e, cargando: true }))
    try { const r = await fnRef.current(); setEstado({ cargando: false, data: r?.data ?? null, error: r?.error ?? null }) }
    catch (e) { setEstado({ cargando: false, data: null, error: e }) }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { recargar() }, deps)
  return { ...estado, recargar }
}

export function EstadoKit({ estado }) {
  const e = ESTADO_KIT[estado]
  return <span className="bd" style={{ background: `color-mix(in srgb, ${e?.color ?? '#64748b'} 14%, transparent)`, color: e?.color ?? '#64748b', fontWeight: 600 }} title={e?.ayuda}>{e?.label ?? estado ?? '—'}</span>
}

/**
 * Campo de escaneo. Un lector USB «teclea» el código y manda Enter; también se puede teclear el folio o abrir la cámara.
 * onCodigo(codigoNormalizado, { tipo }) se llama una vez por lectura; si el texto no parece de un kit avisa sin llamar a la base.
 */
export function CampoEscaneo({ onCodigo, ocupado = false, placeholder = 'Escanea el QR o escribe el folio y pulsa Enter', autoFoco = true }) {
  const [texto, setTexto] = useState('')
  const [camara, setCamara] = useState(false)
  const ref = useRef(null)
  useEffect(() => { if (autoFoco) ref.current?.focus() }, [autoFoco, ocupado])
  const enviar = useCallback(raw => {
    const c = leerCodigoKit(raw)
    if (!c) { toast.error(`Ese código no es de un kit${String(raw ?? '').trim() ? ` (se leyó «${String(raw).trim().slice(0, 50)}»)` : ''}: debe ser un QR KT-… de la etiqueta o un folio como EXT-27-L014-0037`); return }
    onCodigo(c.codigo, c)
  }, [onCodigo])
  return (
    <div style={{ marginBottom: 10 }}>
      <form onSubmit={e => { e.preventDefault(); if (texto.trim()) { enviar(texto); setTexto('') } }} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <ScanLine size={18} aria-hidden style={{ color: 'var(--muted)' }} />
        <input ref={ref} value={texto} onChange={e => setTexto(e.target.value)} placeholder={placeholder} aria-label="Código del kit" autoComplete="off" disabled={ocupado}
          style={{ flex: 1, minWidth: 240, fontFamily: 'monospace' }} data-testid="kit-escaneo" />
        <button type="submit" className="btn" disabled={ocupado || !texto.trim()}>Leer</button>
        <button type="button" className="btn o" onClick={() => setCamara(v => !v)} aria-pressed={camara}>
          {camara ? <CameraOff size={14} style={{ verticalAlign: -2 }} /> : <Camera size={14} style={{ verticalAlign: -2 }} />} {camara ? 'Cerrar cámara' : 'Usar cámara'}
        </button>
      </form>
      {camara && <EscanerCamara onCodigo={enviar} onError={m => { toast.error(m); setCamara(false) }} />}
    </div>
  )
}

/** Resultado del último escaneo (aceptado o rechazado, con el motivo del servidor). */
export function ResultadoEscaneo({ r }) {
  if (!r) return null
  const ok = r.ok !== false
  const grave = !ok && rechazoGrave(r)
  return (
    <div role="status" className={`bd ${ok ? 'g' : 'r'}`} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', marginBottom: 10, fontSize: 13, border: grave ? '2px solid var(--red)' : undefined }} data-testid="kit-resultado">
      {ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
      <span>
        {ok ? <><b>{r.folio}</b>{r.estado ? ` · ${ESTADO_KIT[r.estado]?.label ?? r.estado}` : ''}{r.idempotente ? ' (ya estaba registrado)' : ''}{r.resultado ? ` · ${r.resultado.replace(/_/g, ' ')}` : ''}</>
          : <>{r.folio ? <b>{r.folio} · </b> : null}{textoRechazo(r)}{grave ? ' Quedó registrado con tu usuario y la hora; el dueño recibe aviso.' : ' Quedó registrado.'}</>}
      </span>
    </div>
  )
}
