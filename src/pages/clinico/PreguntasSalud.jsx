// Preguntas de salud de un toque: el podólogo las hace en el celular o la tableta ANTES de ponerse los guantes. Cada toque se guarda solo.
// Va antes de «Iniciar consulta» porque la consulta guarda una instantánea de los antecedentes al abrirse (P-030).
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Check, Stethoscope, X } from 'lucide-react'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import { usePermisos } from '../../lib/permisos'
import { useApp } from '../../context/AppContext'
import { leer, insertar, actualizar, rpc } from '../../lib/api'
import { actualizarPor, upsertPor } from '../../lib/clinico/db'
import { DIABETES_TIPO } from '../../lib/clinico/catalogos'
import { contestadas, preguntasPara } from '../../lib/clinico/preguntas'
import { Aviso, Volver, mensajeError, usePaciente, useVista } from './componentes/comunes'
import FirmarAviso from './componentes/ConsentimientosFirma'

const OPCIONES = [['si', 'Sí'], ['no', 'No'], ['no_sabe', 'No sabe']]

export default function PreguntasSalud() {
  const { id } = useParams()
  const nav = useNavigate()
  const qc = useQueryClient()
  const cita = useLocation().state?.cita ?? null          // { id, motivo } cuando se entra desde «Mi agenda»
  const p = usePermisos('expediente.ver', 'consultas.escribir', 'pacientes.editar')
  const pac = usePaciente(id)
  const ant = useQuery({ queryKey: ['clinico', 'antecedentes', id], enabled: p['expediente.ver'], queryFn: async () => { const r = await leer('antecedentes_paciente', { sedeCol: false, filtros: { paciente_id: id }, limite: 1 }); if (r.error) throw r.error; return r.data[0] ?? null } })
  const alergias = useVista('alergias-' + id, 'alergias_paciente', { sedeCol: false, filtros: { paciente_id: id, vigente: true } }, { enabled: p['expediente.ver'] })
  const medicinas = useVista('meds-' + id, 'medicamentos_paciente', { sedeCol: false, filtros: { paciente_id: id, vigente: true } }, { enabled: p['expediente.ver'] })
  const [r, setR] = useState(null)
  const [guardando, setGuardando] = useState(0)
  const [firmar, setFirmar] = useState(false)
  const { sedeActivaId } = useApp()
  const abierto = useRef(null)
  useEffect(() => {   // P-002: ver datos de salud queda en la bitácora, igual que al abrir el expediente
    if (!p['expediente.ver'] || abierto.current === id) return
    abierto.current = id
    rpc('abrir_expediente', { p_paciente: id, p_sede_trabajo: sedeActivaId }).then(x => { if (x.error && x.error.code !== 'SIN_CONEXION') toast.error(`No se registró la apertura del expediente: ${mensajeError(x.error)}`) })
  }, [id]) // eslint-disable-line
  useEffect(() => { if (!ant.isLoading && !ant.error && r === null) setR({ ...(ant.data ?? {}), motivo_consulta_inicial: ant.data?.motivo_consulta_inicial || cita?.motivo || '' }) }, [ant.isLoading, ant.data]) // eslint-disable-line

  if (!p['expediente.ver']) return <div className="pagina"><Aviso tipo="err">Las preguntas de salud solo las ven Podología y Administración.</Aviso><Volver a={`/pacientes/${id}`} /></div>
  if (pac.error || ant.error) return <div className="pagina"><Aviso tipo="err">{mensajeError(pac.error ?? ant.error)}</Aviso><Volver a={`/pacientes/${id}`} /></div>
  if (pac.isLoading || r === null) return <div className="pagina"><LoadingSpinner /></div>
  if (!pac.data) return <div className="pagina"><Aviso tipo="err">Paciente no encontrado.</Aviso><Volver a="/pacientes" /></div>

  const paciente = pac.data
  const editable = p['pacientes.editar'] && paciente.estado !== 'fusionado'
  const preguntas = preguntasPara(paciente)
  const hechas = contestadas(r, preguntas)

  // Guarda solo lo que cambió; si falla, la respuesta regresa a como estaba (nunca se ve contestado algo que no se guardó).
  async function guardar(cambios) {
    const antes = Object.fromEntries(Object.keys(cambios).map(k => [k, r[k] ?? null]))
    setR(s => ({ ...s, ...cambios })); setGuardando(n => n + 1)
    let error = null
    try {
      const x = await actualizarPor('antecedentes_paciente', 'paciente_id', id, cambios)
      error = x.error
      if (!error && !x.data) error = (await upsertPor('antecedentes_paciente', { paciente_id: id, ...cambios }, 'paciente_id')).error
    } catch (e) { error = e }
    setGuardando(n => n - 1)
    if (error) { setR(s => ({ ...s, ...antes })); toast.error(`No se guardó: ${mensajeError(error)}`); return false }
    return true
  }
  const contestar = (k, v) => guardar({ [k]: r[k] === v ? null : v })
  const guardarMotivo = async () => { const v = (r.motivo_consulta_inicial ?? '').trim() || null; return v === (ant.data?.motivo_consulta_inicial ?? null) || !editable || guardar({ motivo_consulta_inicial: v }) }
  const refrescar = () => qc.invalidateQueries({ queryKey: ['clinico'] })
  const iniciar = async () => { if (!(await guardarMotivo())) return; await refrescar(); nav(`/consultas/nueva?paciente=${id}${cita?.id ? `&cita=${cita.id}` : ''}`) }

  return (
    <div className="pagina ps-pagina">
      <div className="ps-cab">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2>{paciente.nombre_completo}</h2>
          <div className="text-muted" style={{ fontSize: 13 }}>{paciente.edad != null ? `${paciente.edad} años · ` : ''}Exp. {paciente.numero_expediente ?? '—'}</div>
        </div>
        <Volver a={`/pacientes/${id}`}>Expediente</Volver>
      </div>
      {paciente.alta_rapida && <Aviso tipo="err">Faltan datos básicos: sin ellos no se abre la consulta. {editable && <Link to={`/pacientes/${id}/editar`}>Completar ficha</Link>}</Aviso>}
      {!paciente.aviso_privacidad_firmado && <Aviso>Falta su firma del aviso de privacidad. {editable && <button type="button" className="btn sm" onClick={() => setFirmar(true)}>Firmar ahora</button>}</Aviso>}

      <div className="ps-preg">
        <label className="ps-texto" htmlFor="ps-motivo">¿A qué viene hoy?</label>
        <textarea id="ps-motivo" rows={2} value={r.motivo_consulta_inicial ?? ''} disabled={!editable} onChange={e => setR(s => ({ ...s, motivo_consulta_inicial: e.target.value }))}
          onBlur={guardarMotivo} />
      </div>
      {preguntas.map(q => (
        <div key={q.k} className={`ps-preg${r[q.k] ? ' ok' : ''}`}>
          <div className="ps-texto" id={`ps-${q.k}`}>{q.texto}</div>
          {q.ayuda && <div className="ps-ayuda">{q.ayuda}</div>}
          <div className="ps-ops" role="radiogroup" aria-labelledby={`ps-${q.k}`}>
            {OPCIONES.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={r[q.k] === v} disabled={!editable} className={`ps-op ${v}${r[q.k] === v ? ' on' : ''}`} onClick={() => contestar(q.k, v)}>{l}</button>)}
          </div>
          {q.k === 'diabetes' && r.diabetes === 'si' && (
            <div className="ps-extra">{DIABETES_TIPO.map(t => <button key={t.value} type="button" disabled={!editable} aria-pressed={r.diabetes_tipo === t.value} className={`chip${r.diabetes_tipo === t.value ? ' on' : ''}`} onClick={() => guardar({ diabetes_tipo: r.diabetes_tipo === t.value ? null : t.value })}>{t.label}</button>)}</div>)}
          {q.k === 'alergicos' && r.alergicos === 'si' && (
            <Lista editable={editable} filas={alergias.data?.filas ?? []} campo="sustancia" etiqueta="¿A qué es alérgico?" refrescar={refrescar}
              agregar={t => insertar('alergias_paciente', { paciente_id: id, sustancia: t })} quitar={x => actualizar('alergias_paciente', x.id, { vigente: false })} />)}
          {q.k === 'toma_medicamentos' && r.toma_medicamentos === 'si' && (
            <Lista editable={editable} filas={medicinas.data?.filas ?? []} campo="nombre_dosis" etiqueta="¿Cuál medicamento?" refrescar={refrescar}
              agregar={t => insertar('medicamentos_paciente', { paciente_id: id, nombre_dosis: t })} quitar={x => actualizar('medicamentos_paciente', x.id, { vigente: false })} />)}
        </div>
      ))}
      <p className="text-muted" style={{ fontSize: 12.5 }}>Lo demás del expediente está en <Link to={`/pacientes/${id}/historia`}>Historia clínica</Link>.</p>

      <div className="ps-pie">
        <span role="status">{guardando ? 'Guardando…' : <><Check size={14} style={{ verticalAlign: -2 }} /> {hechas} de {preguntas.length} contestadas</>}</span>
        {p['consultas.escribir'] && <button type="button" className="btn green" disabled={guardando > 0 || paciente.alta_rapida} onClick={iniciar}><Stethoscope size={16} style={{ verticalAlign: -3 }} /> Iniciar consulta</button>}
      </div>
      {firmar && <FirmarAviso paciente={paciente} onClose={() => setFirmar(false)} />}
    </div>
  )
}

/** Alergias y medicamentos van en su propia lista: de ahí salen los avisos de la consulta (P-012). */
function Lista({ filas, campo, etiqueta, agregar, quitar, refrescar, editable }) {
  const [t, setT] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const hacer = async fn => {
    setOcupado(true)
    let error = null
    try { error = (await fn()).error } catch (e) { error = e }
    if (!error) await refrescar()
    setOcupado(false)
    if (error) toast.error(`No se guardó: ${mensajeError(error)}`)
    return !error
  }
  const meter = async () => { if (t.trim() && await hacer(() => agregar(t.trim()))) setT('') }
  return (
    <div className="ps-extra">
      {filas.map(x => <span key={x.id} className="ps-item">{x[campo]}{editable && <button type="button" disabled={ocupado} aria-label={`Quitar ${x[campo]}`} onClick={() => hacer(() => quitar(x))}><X size={14} /></button>}</span>)}
      {editable && <div className="ps-agregar"><input value={t} onChange={e => setT(e.target.value)} onKeyDown={e => e.key === 'Enter' && meter()} placeholder={etiqueta} aria-label={etiqueta} /><button type="button" className="btn" disabled={ocupado || !t.trim()} onClick={meter}>Agregar</button></div>}
    </div>
  )
}
