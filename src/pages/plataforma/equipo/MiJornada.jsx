// Mi jornada: el personal registra SU entrada y SU salida (podólogo, recepción, encargado, supervisor, inventarista).
// La hora la pone el servidor. Los dueños no registran: consultan en /asistencia.
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { LogIn, LogOut } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { rpc, leer } from '../../../lib/api'
import { hora, fechaCorta } from '../../../lib/formato'
import { textoError } from './comun'

const ETQ = { sin_entrada: 'Aún no registras tu entrada', en_turno: 'En turno', cerrada: 'Jornada cerrada' }

export default function MiJornada() {
  const qc = useQueryClient()
  const [ahora, setAhora] = useState(new Date())
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 15000); return () => clearInterval(t) }, [])
  const q = useQuery({ queryKey: ['mi-jornada'], queryFn: async () => { const r = await rpc('mi_jornada'); if (r.error) throw r.error; return r.data } })
  const hist = useQuery({
    queryKey: ['mi-jornada-hist'], enabled: !!q.data?.empleado,
    queryFn: async () => { const r = await leer('prp_asistencia', { sedeCol: false, orden: [{ columna: 'fecha', asc: false }], limite: 14 }); if (r.error) throw r.error; return r.data },
  })
  const j = q.data
  const registrar = async operacion => {
    setOcupado(true)
    const r = await rpc('mi_jornada_registrar', { p_operacion: operacion })
    setOcupado(false)
    if (r.error) { toast.error(textoError(r.error)); return }
    toast.success(operacion === 'entrada' ? 'Entrada registrada' : 'Salida registrada')
    qc.setQueryData(['mi-jornada'], r.data); qc.invalidateQueries({ queryKey: ['mi-jornada-hist'] })
  }
  if (q.isLoading) return <LoadingSpinner />
  if (q.error) return <div className="pagina"><EmptyState title="No se pudo cargar" description={textoError(q.error)} /></div>
  if (!j?.empleado) return <div className="pagina"><PageHeader titulo="Mi jornada" /><EmptyState title="Tu usuario no está ligado a un empleado" description="Pide a Administración que ligue tu usuario a tu ficha en RH › Empleados para poder registrar tu entrada y salida." /></div>
  const tarde = j.estado === 'sin_entrada' && j.horario_entrada && ahora.toTimeString().slice(0, 5) > String(j.horario_entrada).slice(0, 5)
  return (
    <div className="pagina">
      <PageHeader titulo="Mi jornada" subtitulo={`${j.nombre}${j.sede ? ` · ${j.sede}` : ''} · ${fechaCorta(j.fecha)}`} />
      <div className="card" style={{ padding: 24, textAlign: 'center', maxWidth: 520, margin: '0 auto 16px' }}>
        <div style={{ fontSize: 40, fontWeight: 700 }}>{hora(ahora.toISOString())}</div>
        <div style={{ margin: '6px 0 16px' }}><span className={`bd ${j.estado === 'en_turno' ? 'v' : j.estado === 'cerrada' ? 'b' : tarde ? 'a' : 'n'}`}>{ETQ[j.estado]}</span></div>
        {j.horario_entrada && <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>Tu horario de entrada hoy: {String(j.horario_entrada).slice(0, 5)}</div>}
        {j.estado === 'sin_entrada' && <button className="btn" style={{ width: '100%', padding: 16, fontSize: 16 }} disabled={ocupado} onClick={() => registrar('entrada')}><LogIn size={18} style={{ verticalAlign: -4 }} /> Registrar entrada</button>}
        {j.estado === 'en_turno' && <button className="btn" style={{ width: '100%', padding: 16, fontSize: 16 }} disabled={ocupado} onClick={() => { if (window.confirm('¿Registrar tu salida ahora?')) registrar('salida') }}><LogOut size={18} style={{ verticalAlign: -4 }} /> Registrar salida</button>}
        {j.estado === 'cerrada' && <div style={{ fontSize: 13 }}>Hoy entraste a las <b>{hora(j.entrada)}</b> y saliste a las <b>{hora(j.salida)}</b>.</div>}
        {j.estado === 'en_turno' && <div style={{ fontSize: 13, marginTop: 10 }}>Entraste a las <b>{hora(j.entrada)}</b>.</div>}
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 12 }}>La hora la registra el sistema. Si te equivocas, avisa a Administración para que lo corrija.</div>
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
