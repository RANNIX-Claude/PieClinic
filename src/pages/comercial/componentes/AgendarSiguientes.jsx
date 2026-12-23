// «Agenda las siguientes citas»: se abre al cobrar un servicio que las pide (parámetro del servicio en el catálogo). Propone día y hora con lugar libre;
// solo elige: Caja guarda las citas después de cobrar y salen impresas en el ticket.
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarCheck } from 'lucide-react'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import { leer, rpc } from '../../../lib/api'
import { fechaLarga, hora as fmtHora, hoyISO } from '../../../lib/formato'
import { DIAS_RECORRER, fechasCitas, mejorHorario, sumarDias, textoRegla } from '../../../lib/comercial/citasSiguientes'
import { hhmmAMin, isoDe, minutosDe, nombrePerfil } from './comun'

const CAMPO = { padding: '8px 10px', fontSize: 14, border: '1px solid var(--border)', borderRadius: 8, background: '#fff', maxWidth: '100%' }
const seEmpalma = (a, b) => new Date(a.inicio) < new Date(b.fin) && new Date(b.inicio) < new Date(a.fin)

export default function AgendarSiguientes({ series, paciente, sedeId, podologoInicial = '', podologos, onConfirmar, onClose }) {
  const [hora, setHora] = useState('10:00')
  const [podologo, setPodologo] = useState(() => [...series.map(s => s.podologoId), podologoInicial].find(id => podologos.some(p => p.id === id)) ?? '')   // quien atendió; si «atendió» es alguien de caja, cualquiera
  const [filas, setFilas] = useState([])       // { serie, n, dia, pedido, slots, inicio } · sin slots = la hora se escribe a mano
  const [buscando, setBuscando] = useState(true)
  const [yaTiene, setYaTiene] = useState([])
  const cache = useRef({})

  const libres = async (servicio, dia) => {
    const k = `${servicio}|${dia}`
    if (!cache.current[k]) {
      const r = await rpc('disponibilidad', { p_sede: sedeId, p_servicio: servicio, p_podologo: null, p_desde: dia, p_hasta: dia, p_tipo: 'presencial' }).catch(e => ({ error: e }))
      if (r.error) return []
      cache.current[k] = Array.isArray(r.data) ? r.data : []
    }
    return cache.current[k].filter(s => !podologo || s.podologo_id === podologo)
  }
  // Sin horario ese día, la cita se recorre al siguiente con lugar. `fijo` = el día lo eligió la persona: no se mueve.
  const armar = async (serie, n, pedido, ocupadas, fijo) => {
    for (let i = 0; i <= (fijo ? 0 : DIAS_RECORRER); i++) {
      const dia = sumarDias(pedido, i), slots = (await libres(serie.servicio.id, dia)).filter(s => !ocupadas.some(o => seEmpalma(s, o)))
      const s = mejorHorario(slots, hhmmAMin(hora), minutosDe, podologo || null)
      if (s) return { serie, n, pedido, dia, slots: [...slots].sort((a, b) => new Date(a.inicio) - new Date(b.inicio)), slot: s }
    }
    return { serie, n, pedido, dia: pedido, slots: [], slot: null, manual: hora }
  }

  useEffect(() => {
    if (!paciente) { setBuscando(false); return }
    if (!hora) return
    let vivo = true
    setBuscando(true)
    const t = setTimeout(async () => {
      const r = [], ocupadas = []
      for (const serie of series) {
        let previo = null
        for (const [i, f] of fechasCitas(serie.regla, hoyISO()).entries()) {
          const x = await armar(serie, i + 1, previo && f <= previo ? sumarDias(previo, 1) : f, ocupadas)
          if (!vivo) return
          previo = x.dia; r.push(x); if (x.slot) ocupadas.push(x.slot)
        }
      }
      setFilas(r); setBuscando(false)
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [series, hora, podologo, sedeId, paciente?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!paciente) return
    leer('prp_agenda', { sedeCol: false, filtros: { paciente_id: paciente.id, estado: ['por_confirmar', 'confirmada'], inicio: { gte: new Date().toISOString() } }, orden: { columna: 'inicio' }, limite: 6 })
      .then(r => setYaTiene(r.data ?? [])).catch(() => {})
  }, [paciente?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const cambiarDia = async (i, dia) => {
    if (!dia) return
    setBuscando(true)
    const x = await armar(filas[i].serie, filas[i].n, dia, filas.filter((f, j) => j !== i && f.slot).map(f => f.slot), true)
    setFilas(fs => fs.map((f, j) => (j === i ? x : f))); setBuscando(false)
  }
  const cambiar = (i, k) => setFilas(fs => fs.map((f, j) => (j === i ? { ...f, ...k } : f)))

  const aMano = filas.some(f => !f.slot)
  const citas = useMemo(() => filas.map(f => {
    const comun = { serie: f.serie, n: f.n, servicio_id: f.serie.servicio.id, seguimiento_garantia: f.serie.regla.sin_costo }
    if (f.slot) return { ...comun, podologo_id: f.slot.podologo_id, cabina_id: f.slot.cabina_id ?? null, inicio: f.slot.inicio, fin: f.slot.fin, duracion_min: Math.round((new Date(f.slot.fin) - new Date(f.slot.inicio)) / 60000) }
    if (!f.manual) return null
    const min = Number(f.serie.servicio.duracion_min) || 30, inicio = isoDe(f.dia, hhmmAMin(f.manual))
    return { ...comun, podologo_id: podologo || null, cabina_id: null, inicio, fin: new Date(new Date(inicio).getTime() + min * 60000).toISOString(), duracion_min: min }
  }), [filas, podologo])
  const falta = citas.some(c => !c) ? 'Falta la hora de una cita' : citas.some(c => !c.podologo_id) ? 'Elige al podólogo: ese día no tiene horario cargado en la agenda' : citas.some(c => new Date(c.inicio) <= new Date()) ? 'Una cita quedó en una hora que ya pasó' : null

  return (
    <Modal open onClose={onClose} title="Agenda las siguientes citas" cerrarAlClicFuera={false} footer={<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
      <button type="button" className="btn o" onClick={onClose}>Regresar</button>
      <button type="button" className="btn o" onClick={() => onConfirmar([])}>{yaTiene.length ? 'Cobrar sin agendar más' : 'Cobrar sin agendar'}</button>
      {paciente && <button type="button" className="btn" disabled={buscando || !filas.length || !!falta} onClick={() => onConfirmar(citas)}><CalendarCheck size={16} /> Agendar {filas.length} y cobrar</button>}
    </div>}>
      {series.map(s => <div key={s.clave} style={{ fontSize: 14, marginBottom: 4 }}><b>{s.nombre}</b>: {textoRegla(s.regla)}{s.servicio.id !== s.clave ? ` (${s.servicio.nombre})` : ''}{s.regla.sin_costo ? ', sin costo' : ''}</div>)}
      {!paciente ? <div role="alert" className="text-red" style={{ fontSize: 14, marginTop: 10 }}>Para agendar hace falta el nombre del cliente. Regresa y elígelo en el paso 1, o cobra sin agendar.</div> : (<>
        {yaTiene.length > 0 && <div style={{ background: 'var(--bd-a-bg)', color: 'var(--bd-a-fg)', borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0' }}><b>Ya tiene citas:</b> {yaTiene.map(c => `${fechaLarga(c.inicio)} ${fmtHora(c.inicio)} (${c.servicio_nombre})`).join(' · ')}</div>}
        <div className="grid2" style={{ marginTop: 10 }}>
          <FormField label="¿A qué hora puede venir?" type="time" step="900" value={hora} onChange={e => setHora(e.target.value)} />
          <FormField label="Podólogo" as="select" value={podologo} onChange={e => setPodologo(e.target.value)} options={podologos.map(p => ({ value: p.id, label: nombrePerfil(p) }))} placeholder="Cualquiera disponible" />
        </div>
        {buscando && <div className="text-muted" style={{ fontSize: 13 }}>Buscando horarios…</div>}
        {filas.map((f, i) => {
          const quien = f.slot && podologos.find(p => p.id === f.slot.podologo_id)
          return (
            <div key={`${f.serie.clave}-${f.n}`} style={{ borderTop: '1px solid var(--border)', padding: '8px 0', opacity: buscando ? 0.5 : 1 }}>
              <div style={{ fontSize: 13.5, marginBottom: 4 }}><b>Cita {f.n} de {f.serie.regla.citas}</b> · {fechaLarga(f.dia)}{f.dia !== f.pedido && <span className="text-muted"> (se recorrió: el {fechaLarga(f.pedido).split(',')[0]} no hay lugar)</span>}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input type="date" style={CAMPO} aria-label={`Día de la cita ${f.n}`} min={hoyISO()} value={f.dia} disabled={buscando} onChange={e => cambiarDia(i, e.target.value)} />
                {f.slot
                  ? <select style={CAMPO} aria-label={`Hora de la cita ${f.n}`} value={`${f.slot.inicio}|${f.slot.podologo_id}`} disabled={buscando} onChange={e => cambiar(i, { slot: f.slots.find(s => `${s.inicio}|${s.podologo_id}` === e.target.value) })}>
                      {f.slots.map(s => <option key={`${s.inicio}|${s.podologo_id}`} value={`${s.inicio}|${s.podologo_id}`}>{fmtHora(s.inicio)}{podologo ? '' : ` · ${nombrePerfil(podologos.find(p => p.id === s.podologo_id)) || 'podólogo'}`}</option>)}
                    </select>
                  : <input type="time" style={CAMPO} aria-label={`Hora de la cita ${f.n}`} step="900" value={f.manual ?? ''} disabled={buscando} onChange={e => cambiar(i, { manual: e.target.value })} />}
                {quien && podologo && <span className="text-muted" style={{ fontSize: 13 }}>{nombrePerfil(quien)}</span>}
              </div>
            </div>
          )
        })}
        {!buscando && aMano && <div className="text-muted" style={{ fontSize: 12.5 }}>Donde la agenda no tiene horarios libres, la hora se escribe a mano; al guardar se revisa que no se empalme.</div>}
        {!buscando && filas.length > 0 && falta && <div role="alert" className="text-red" style={{ fontSize: 13, marginTop: 6 }}>{falta}</div>}
      </>)}
    </Modal>
  )
}
