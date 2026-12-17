// KIT TRACE › Uso en el cubículo: el podólogo escanea el kit y queda ligado al paciente (o a su cita). Un segundo intento con el mismo kit se rechaza,
// queda registrado con usuario y hora y avisa al dueño. El kit usado entra después a Caja por QR con servicio y precio amarrados.
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Search } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import { leer, rpc } from '../../../lib/api'
import { CampoEscaneo, ResultadoEscaneo, useSedeKit, msgError } from './comun'

export default function KitUso() {
  const { sedeId, selector } = useSedeKit()
  const [q, setQ] = useState('')
  const [lista, setLista] = useState([])
  const [paciente, setPaciente] = useState(null)
  const [citas, setCitas] = useState([])
  const [cita, setCita] = useState('')
  const [resultado, setResultado] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [recientes, setRecientes] = useState([])

  useEffect(() => {
    if (paciente || q.trim().length < 2) { setLista([]); return }
    let vivo = true
    const t = setTimeout(async () => {
      const { data } = await leer('prp_pacientes', { sedeCol: false, buscar: { columnas: ['nombre_completo', 'telefono_celular'], texto: q }, columnas: 'id,nombre_completo,telefono_celular', orden: [{ columna: 'nombre_completo', asc: true }], limite: 8 })
      if (vivo) setLista(data)
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [q, paciente])
  useEffect(() => {
    setCitas([]); setCita('')
    if (!paciente) return
    let vivo = true
    leer('prp_agenda', { sedeCol: false, filtros: { paciente_id: paciente.id }, orden: [{ columna: 'inicio', asc: false }], limite: 5 }).then(({ data, error }) => { if (vivo && !error) setCitas(data) })
    return () => { vivo = false }
  }, [paciente])

  const usar = async codigo => {
    if (!sedeId) return toast.error('Elige la sucursal')
    if (!paciente) return toast.error('Elige primero al paciente que se atiende')
    setOcupado(true)
    const { data, error } = await rpc('kit_usar', { p_sede: sedeId, p_codigo: codigo, p_paciente: paciente.id, p_cita: cita || null, p_hora_cliente: new Date().toISOString() })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    setResultado(data)
    if (data.ok) { toast.success(`Kit ${data.folio} ligado a ${paciente.nombre_completo}`); setRecientes(r => [{ folio: data.folio, servicio: data.servicio, paciente: paciente.nombre_completo }, ...r].slice(0, 6)) }
    else toast.error(data.mensaje)
  }
  return (
    <div className="pagina">
      <PageHeader titulo="Kit Trace · Uso en el cubículo" subtitulo="Escanea el kit que abres con el paciente. Cada kit se usa una sola vez." />
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end', marginBottom: 8 }}>{selector}</div>
        <div style={{ marginBottom: 10 }}>
          {paciente
            ? <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><span>Paciente: <b data-testid="kit-paciente">{paciente.nombre_completo}</b></span>
                {citas.length > 0 && <select value={cita} onChange={e => setCita(e.target.value)} aria-label="Cita del paciente"><option value="">Sin ligar a una cita</option>
                  {citas.map(c => <option key={c.id} value={c.id}>{new Date(c.inicio).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })} · {c.servicio ?? c.servicio_nombre ?? 'cita'}</option>)}</select>}
                <button className="btn o sm" onClick={() => { setPaciente(null); setQ(''); setResultado(null) }}>Cambiar paciente</button></div>
            : <>
              <label style={{ fontSize: 12 }}>Paciente<br /><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Search size={14} aria-hidden /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Nombre o teléfono" style={{ width: 280 }} aria-label="Buscar paciente" /></span></label>
              {lista.length > 0 && <div style={{ border: '1px solid var(--border)', borderRadius: 8, marginTop: 4, maxWidth: 420 }}>
                {lista.map(p => <button type="button" key={p.id} className="btn o" style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', borderRadius: 0 }} onClick={() => setPaciente(p)}>{p.nombre_completo}{p.telefono_celular ? ` · ${p.telefono_celular}` : ''}</button>)}</div>}
            </>}
        </div>
        <CampoEscaneo onCodigo={usar} ocupado={ocupado || !sedeId || !paciente} placeholder={paciente ? 'Escanea el kit que vas a usar' : 'Elige al paciente para escanear'} />
        <ResultadoEscaneo r={resultado} />
        {recientes.length > 0 && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Usados en esta sesión: {recientes.map(r => `${r.folio} (${r.paciente})`).join(' · ')}</div>}
      </div>
    </div>
  )
}
