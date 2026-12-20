// Mi jornada: el personal marca SU entrada, salida a comer, regreso y salida desde el celular (fase 2 · 496–497).
// Pide la ubicación al marcar; si no hay señal, la marca queda en cola en este equipo y se envía sola después (diferida).
// La hora, la secuencia y la geocerca las valida el servidor. Los dueños no marcan: consultan en /asistencia.
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { rpc, leer } from '../../../lib/api'
import { hora, fechaCorta } from '../../../lib/formato'
import { textoError } from './comun'
import {
  OPERACIONES, siguientesOperaciones, nuevaMarca, encolar, leerCola, guardarCola,
  parametrosRpc, tipoErrorEnvio,
} from '../../../lib/plataforma/checadaCelular'

const ETQ = { sin_entrada: 'Aún no registras tu entrada', en_turno: 'En turno', cerrada: 'Jornada cerrada' }
const ESTILO_BOTON = { width: '100%', padding: 16, fontSize: 16, marginBottom: 8 }

// Ubicación del teléfono (o null si el permiso se niega, no hay GPS o tarda demasiado).
function obtenerUbicacion(ms = 8000) {
  return new Promise(resolver => {
    if (!navigator.geolocation) return resolver(null)
    const t = setTimeout(() => resolver(null), ms)
    navigator.geolocation.getCurrentPosition(
      p => { clearTimeout(t); resolver({ latitud: p.coords.latitude, longitud: p.coords.longitude, precision_m: p.coords.accuracy }) },
      () => { clearTimeout(t); resolver(null) },
      { enableHighAccuracy: true, timeout: ms, maximumAge: 0 },
    )
  })
}

export default function MiJornada() {
  const qc = useQueryClient()
  const [ahora, setAhora] = useState(new Date())
  const [ocupado, setOcupado] = useState(false)
  const [cola, setCola] = useState(() => leerCola(window.localStorage))
  const enviando = useRef(false)
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 15000); return () => clearInterval(t) }, [])

  const q = useQuery({ queryKey: ['mi-jornada'], queryFn: async () => { const r = await rpc('mi_jornada'); if (r.error) throw r.error; return r.data } })
  const hist = useQuery({
    queryKey: ['mi-jornada-hist'], enabled: !!q.data?.empleado,
    queryFn: async () => { const r = await leer('prp_asistencia', { sedeCol: false, orden: [{ columna: 'fecha', asc: false }], limite: 14 }); if (r.error) throw r.error; return r.data },
  })

  const cambiarCola = nueva => { setCola(nueva); guardarCola(window.localStorage, nueva) }

  // Envía las marcas pendientes en orden. Sin señal: se detiene y queda en cola. Rechazo de la base: se descarta y se avisa.
  const enviarCola = async () => {
    if (enviando.current) return
    enviando.current = true
    try {
      let pendientes = leerCola(window.localStorage)
      while (pendientes.length) {
        const m = pendientes[0]
        const r = await rpc('checada_celular_registrar', parametrosRpc(m, { diferida: true }))
        const tipo = tipoErrorEnvio(r.error)
        if (tipo === 'sin_señal') break
        if (tipo === 'rechazada') toast.error(`No se aceptó «${OPERACIONES[m.operacion]}» de ${hora(m.capturada_en)}: ${textoError(r.error)}`)
        else { toast.success(`Enviada: ${OPERACIONES[m.operacion]} (de ${hora(m.capturada_en)})`); qc.setQueryData(['mi-jornada'], r.data) }
        pendientes = pendientes.slice(1)
        guardarCola(window.localStorage, pendientes)
        setCola(pendientes)
      }
      qc.invalidateQueries({ queryKey: ['mi-jornada-hist'] })
    } finally { enviando.current = false }
  }

  useEffect(() => {
    if (!q.data?.empleado) return
    enviarCola()
    const alVolverSenal = () => enviarCola()
    window.addEventListener('online', alVolverSenal)
    return () => window.removeEventListener('online', alVolverSenal)
  }, [q.data?.empleado]) // eslint-disable-line react-hooks/exhaustive-deps

  const marcar = async operacion => {
    setOcupado(true)
    const ub = await obtenerUbicacion()
    const marca = nuevaMarca({ operacion, latitud: ub?.latitud ?? null, longitud: ub?.longitud ?? null, precision_m: ub?.precision_m ?? null })
    if (!ub) toast('Sin ubicación: la marca se guarda sin ubicación.', { icon: '📍' })
    if (!navigator.onLine) {
      cambiarCola(encolar(cola, marca)); setOcupado(false)
      toast('Sin señal: la marca queda pendiente y se envía sola.')
      return
    }
    const r = await rpc('checada_celular_registrar', parametrosRpc(marca))
    setOcupado(false)
    const tipo = tipoErrorEnvio(r.error)
    if (tipo === 'sin_señal') { cambiarCola(encolar(cola, marca)); toast('Sin señal: la marca queda pendiente y se envía sola.'); return }
    if (tipo === 'rechazada') { toast.error(textoError(r.error)); return }
    toast.success(`${OPERACIONES[operacion]} registrada`)
    qc.setQueryData(['mi-jornada'], r.data); qc.invalidateQueries({ queryKey: ['mi-jornada-hist'] })
  }

  if (q.isLoading) return <LoadingSpinner />
  if (q.error) return <div className="pagina"><EmptyState title="No se pudo cargar" description={textoError(q.error)} /></div>
  if (!q.data?.empleado) return <div className="pagina"><PageHeader titulo="Mi jornada" /><EmptyState title="Tu usuario no está ligado a un empleado" description="Pide a Administración que ligue tu usuario a tu ficha en RH › Empleados para poder marcar tu jornada." /></div>

  const j = q.data
  // Lo ya marcado en el servidor más lo que sigue en cola (sin enviar), para no ofrecer dos veces el mismo paso.
  const marcadas = [...(j.marcajes ?? []).map(m => m.operacion), ...cola.map(m => m.operacion)]
  const proximas = siguientesOperaciones(marcadas)
  const pendientesDeEsteEmpleado = cola.length
  const tarde = j.estado === 'sin_entrada' && j.horario_entrada && ahora.toTimeString().slice(0, 5) > String(j.horario_entrada).slice(0, 5)

  return (
    <div className="pagina">
      <PageHeader titulo="Mi jornada" subtitulo={`${j.nombre}${j.sede ? ` · ${j.sede}` : ''} · ${fechaCorta(j.fecha)}`} />
      <div className="card" style={{ padding: 24, textAlign: 'center', maxWidth: 520, margin: '0 auto 16px' }}>
        <div style={{ fontSize: 40, fontWeight: 700 }}>{hora(ahora.toISOString())}</div>
        <div style={{ margin: '6px 0 16px' }}><span className={`bd ${j.estado === 'en_turno' ? 'v' : j.estado === 'cerrada' ? 'b' : tarde ? 'a' : 'n'}`}>{ETQ[j.estado]}</span></div>
        {j.horario_entrada && <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>Tu horario de entrada hoy: {String(j.horario_entrada).slice(0, 5)}</div>}
        {proximas.map(op => (
          <button key={op} className="btn" style={ESTILO_BOTON} disabled={ocupado}
            onClick={() => { if (op === 'salida' && !window.confirm('¿Registrar tu salida ahora?')) return; marcar(op) }}>
            {OPERACIONES[op]}
          </button>
        ))}
        {!proximas.length && j.estado === 'cerrada' && <div style={{ fontSize: 13 }}>Hoy terminaste tu jornada.</div>}
        {pendientesDeEsteEmpleado > 0 && (
          <div style={{ marginTop: 12, fontSize: 12 }}>
            <span className="bd a">{pendientesDeEsteEmpleado} marca(s) pendiente(s) de envío</span>
            <button className="btn o sm" style={{ marginLeft: 8 }} onClick={enviarCola}>Reintentar envío</button>
          </div>
        )}
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 12 }}>La hora la registra el servidor. Si te equivocas, avisa a Administración para que lo corrija.</div>
      </div>
      <div className="card" style={{ padding: 0, maxWidth: 720, margin: '0 auto 16px' }}>
        <div style={{ padding: '10px 14px', fontWeight: 600, fontSize: 13 }}>Marcajes de hoy</div>
        <div className="tabla-wrap"><table>
          <thead><tr><th>Hora</th><th>Marcaje</th><th>Origen</th></tr></thead>
          <tbody>
            {(j.marcajes ?? []).map((m, i) => <tr key={i}><td>{hora(m.fecha_hora)}</td><td>{OPERACIONES[m.operacion] ?? m.operacion}</td><td>{m.origen}</td></tr>)}
            {!(j.marcajes ?? []).length && <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--muted)' }}>Sin marcajes todavía</td></tr>}
          </tbody>
        </table></div>
      </div>
      <div className="card" style={{ padding: 0, maxWidth: 720, margin: '0 auto' }}>
        <div style={{ padding: '10px 14px', fontWeight: 600, fontSize: 13 }}>Mis últimos registros</div>
        <div className="tabla-wrap"><table>
          <thead><tr><th>Día</th><th>Entrada</th><th>Salida</th><th style={{ textAlign: 'right' }}>Horas</th><th>Estado</th></tr></thead>
          <tbody>
            {(hist.data ?? []).map(a => <tr key={a.id}><td>{fechaCorta(a.fecha)}</td><td>{a.hora_entrada ? hora(a.hora_entrada) : '—'}</td><td>{a.hora_salida ? hora(a.hora_salida) : '—'}</td><td style={{ textAlign: 'right' }}>{a.hora_salida ? a.horas : '—'}</td><td>{a.estado}{a.minutos_retardo ? ` · ${a.minutos_retardo} min tarde` : ''}</td></tr>)}
            {!(hist.data ?? []).length && <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--muted)' }}>Sin registros todavía</td></tr>}
          </tbody>
        </table></div>
      </div>
    </div>
  )
}

