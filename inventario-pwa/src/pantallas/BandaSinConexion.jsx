// Banda de estado: sin señal / capturas guardadas en el celular por enviar / catálogo local. Las capturas que el servidor rechaza quedan visibles con su motivo.
import { useEffect, useState } from 'react'
import { infoCatalogo, descargarCatalogo } from '../sinConexion.js'

export default function BandaSinConexion({ cola, onEnviar, onDescartar, onRevisar }) {
  const [enLinea, setEnLinea] = useState(navigator.onLine !== false)
  const [cat, setCat] = useState(null)
  const [trabajando, setTrabajando] = useState(false)
  const [msg, setMsg] = useState(null)
  useEffect(() => { const a = () => setEnLinea(true), b = () => setEnLinea(false); window.addEventListener('online', a); window.addEventListener('offline', b); return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b) } }, [])
  useEffect(() => { infoCatalogo().then(setCat) }, [enLinea, trabajando])
  const porEnviar = cola.filter(q => !q.error), rechazadas = cola.filter(q => q.error)
  const enviar = async () => { setTrabajando(true); setMsg(null); const r = await onEnviar(); setTrabajando(false); if (r && !r.enviadas && r.quedan) setMsg('Todavía no se pudo enviar: se intentará de nuevo solo.') }
  const bajar = async () => { setTrabajando(true); setMsg(null); const r = await descargarCatalogo(); setTrabajando(false); setMsg(r.error ? `No se pudo bajar el catálogo: ${r.error}` : `Catálogo actualizado: ${r.total} productos.`) }
  if (enLinea && !cola.length && cat) return <p className="hint" style={{ margin: '4px 0' }}>Catálogo en el celular: {cat.total} productos · {new Date(cat.generado).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} <button type="button" className="btn sm o" style={{ minHeight: 32, marginLeft: 6 }} disabled={trabajando} onClick={bajar}>Actualizar</button></p>
  return (
    <div style={{ margin: '8px 0' }}>
      {!enLinea && <div className="aviso" role="status"><b>Sin señal.</b> Puedes seguir capturando: se guarda en tu celular y se envía solo al volver la conexión.{!cat && ' Este celular todavía no tiene el catálogo: conéctate una vez para bajarlo.'}</div>}
      {porEnviar.length > 0 && <div className="aviso info" role="status"><b>{porEnviar.length} captura{porEnviar.length === 1 ? '' : 's'} por enviar</b> (guardada{porEnviar.length === 1 ? '' : 's'} en este celular).
        {enLinea && <button type="button" className="btn sm" style={{ minHeight: 36, marginLeft: 8 }} disabled={trabajando} onClick={enviar}>{trabajando ? 'Enviando…' : 'Enviar ahora'}</button>}</div>}
      {rechazadas.map(q => <div key={q.id} className="aviso rojo" role="alert"><b>{q.nombre}</b> ({q.cantidad} pzas): {q.error} {onRevisar && enLinea && q.tipo === 'nuevo' && /se parece|categor/i.test(q.error) && <button type="button" className="btn sm" style={{ minHeight: 34, marginLeft: 6 }} onClick={() => onRevisar(q)}>Revisar</button>}<button type="button" className="btn sm o" style={{ minHeight: 34, marginLeft: 6 }} onClick={() => onDescartar(q.id)}>Quitar</button></div>)}
      {enLinea && cat && <p className="hint" style={{ margin: '4px 0' }}>Catálogo en el celular: {cat.total} productos <button type="button" className="btn sm o" style={{ minHeight: 32, marginLeft: 6 }} disabled={trabajando} onClick={bajar}>Actualizar</button></p>}
      {msg && <p className="hint">{msg}</p>}
    </div>
  )
}
