// Mover a una persona a otra sucursal por un día desde Rotación de personal (propietarios y supervisor, migración 391).
// Misma regla que Asignación de personal (310): una sola sucursal por persona y día, hoy en adelante; el supervisor solo
// ve y mueve personal de sus sucursales (lo impone la base en asignar_personal_dia).
import { useState } from 'react'
import Modal from '../../../../components/ui/Modal'
import FormField from '../../../../components/ui/FormField'
import { rpc } from '../../../../lib/api'
import { useEscribir, etiquetaPuesto } from '../comun'

export default function AsignarDia({ open, onClose, emps, sedes, hoy, inicial }) {
  const { ejecutar, ocupado } = useEscribir()
  const [f, setF] = useState({ empleado_id: '', sede_id: '', fecha: hoy, motivo: '', cubre_a: '', ...inicial })
  const [err, setErr] = useState({})
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))

  async function guardar() {
    const e = {}
    if (!f.empleado_id) e.empleado_id = 'Elige a la persona'
    if (!f.sede_id) e.sede_id = 'Elige la sucursal'
    if (!f.fecha) e.fecha = 'Elige la fecha'
    else if (f.fecha < hoy) e.fecha = 'No se asigna a una fecha pasada'
    setErr(e)
    if (Object.keys(e).length) return
    const ok = await ejecutar(() => rpc('asignar_personal_dia', { p_empleado: f.empleado_id, p_sede: f.sede_id, p_fecha: f.fecha, p_motivo: f.motivo || null, p_cubre_a: f.cubre_a || null }),
      'Asignación guardada: ese día la persona opera solo en esa sucursal')
    if (ok) onClose(f)
  }

  return (
    <Modal open={open} onClose={() => onClose(null)} title="Mover a otra sucursal por un día" cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={() => onClose(null)} disabled={ocupado}>Cancelar</button><button className="btn" onClick={guardar} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Asignar'}</button></>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <FormField label="Persona *" as="select" error={err.empleado_id} value={f.empleado_id} onChange={e => set('empleado_id', e.target.value)}
          options={emps.map(e => ({ value: e.id, label: `${e.nombre_completo} · ${etiquetaPuesto(e.puesto)} · ${e.sede_nombre}` }))} />
        <FormField label="Sucursal donde trabajará *" as="select" error={err.sede_id} value={f.sede_id} onChange={e => set('sede_id', e.target.value)}
          options={sedes.map(s => ({ value: s.id, label: s.nombre }))} hint="Ese día solo podrá operar en esta sucursal y debe firmar su entrada ahí." />
        <FormField label="Fecha *" type="date" error={err.fecha} min={hoy} value={f.fecha} onChange={e => set('fecha', e.target.value)} />
        <FormField label="A quién cubre (opcional)" as="select" value={f.cubre_a} onChange={e => set('cubre_a', e.target.value)}
          options={emps.filter(e => e.id !== f.empleado_id).map(e => ({ value: e.id, label: `${e.nombre_completo} · ${e.sede_nombre}` }))} />
        <FormField label="Motivo (opcional)" value={f.motivo} onChange={e => set('motivo', e.target.value)} placeholder="Ausencia, incapacidad, evento…" />
      </div>
    </Modal>
  )
}
