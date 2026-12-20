// Validación de asistencia (menú del propietario, migración 498). Por sucursal y día, el propietario revisa la asistencia que
// generó el reloj y decide: validar, rechazar (con motivo) o registrar falta (asistencia «falta» + incidencia de inasistencia en RH).
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { rpc, leer } from '../../../lib/api'
import { textoError } from './comun'

const hoyISO = () => new Date().toISOString().slice(0, 10)
const horaCorta = t => (t ? new Date(t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '—')
const ETIQUETA = { pendiente: 'Pendiente', validada: 'Validada', rechazada: 'Rechazada' }
const COLOR = { pendiente: '#a16207', validada: '#15803d', rechazada: '#be123c' }

export default function ValidacionAsistencia() {
  const qc = useQueryClient()
  const [fecha, setFecha] = useState(hoyISO())
  const [sede, setSede] = useState('')
  const [ocupado, setOcupado] = useState(null)

  const sedes = useQuery({
    queryKey: ['val-sedes'],
    queryFn: async () => { const r = await leer('sedes', { sedeCol: false, orden: { columna: 'nombre' }, limite: 200 }); if (r.error) throw r.error; return r.data },
  })
  const filas = useQuery({
    queryKey: ['val-asistencia', fecha, sede],
    queryFn: async () => {
      const filtros = { fecha, ...(sede ? { sede_id: sede } : {}) }
      const r = await leer('prp_asistencia_validacion', { sedeCol: false, filtros, orden: { columna: 'nombre_completo' }, limite: 500 })
      if (r.error) throw r.error
      return r.data
    },
  })

  const decidir = async (fila, accion) => {
    let motivo = null
    if (accion !== 'validar') {
      const txt = window.prompt(accion === 'falta' ? `Motivo de la falta de ${fila.nombre_completo}:` : `Motivo para rechazar la jornada de ${fila.nombre_completo}:`)
      if (!txt || !txt.trim()) return
      motivo = txt.trim()
    }
    setOcupado(fila.id)
    const r = await rpc('asistencia_validar', { p_empleado: fila.empleado_id, p_fecha: fila.fecha, p_accion: accion, p_motivo: motivo })
    setOcupado(null)
    if (r.error) return toast.error(textoError(r.error))
    toast.success(accion === 'validar' ? 'Jornada validada' : accion === 'rechazar' ? 'Jornada rechazada' : 'Falta registrada')
    qc.invalidateQueries({ queryKey: ['val-asistencia'] })
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Validación de asistencia" description="Revisa la jornada de cada persona: valida, rechaza o registra la falta. Lo validado queda en bitácora." />

      <div className="flex flex-wrap gap-3 items-end">
        <label className="text-sm">Día
          <input type="date" className="block mt-1 border rounded px-2 py-1" value={fecha} onChange={e => setFecha(e.target.value)} />
        </label>
        <label className="text-sm">Sucursal
          <select className="block mt-1 border rounded px-2 py-1" value={sede} onChange={e => setSede(e.target.value)}>
            <option value="">Todas</option>
            {(sedes.data ?? []).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
      </div>

      {filas.isLoading && <LoadingSpinner />}
      {filas.error && <p className="text-sm text-red-600">{textoError(filas.error)}</p>}
      {filas.data && filas.data.length === 0 && (
        <EmptyState title="Sin asistencia este día" description="Aún no hay marcas del reloj para este día y sucursal." />
      )}

      {filas.data && filas.data.length > 0 && (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="py-2 pr-3">Persona</th><th className="pr-3">Entrada</th><th className="pr-3">Salida</th>
                <th className="pr-3">Marcas</th><th className="pr-3">Atención</th><th className="pr-3">Validación</th><th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filas.data.map(f => {
                const atencion = [
                  f.marcas_fuera_zona ? `${f.marcas_fuera_zona} fuera de zona` : null,
                  f.marcas_sin_ubicacion ? `${f.marcas_sin_ubicacion} sin ubicación` : null,
                  f.marcas_diferidas ? `${f.marcas_diferidas} diferidas` : null,
                ].filter(Boolean).join(' · ') || '—'
                const estado = f.estado_validacion ?? 'pendiente'
                return (
                  <tr key={f.id} className="border-t align-top">
                    <td className="py-2 pr-3"><div className="font-medium">{f.nombre_completo}</div><div className="text-xs text-gray-500">{f.puesto ?? ''}</div></td>
                    <td className="pr-3">{horaCorta(f.hora_entrada)}</td>
                    <td className="pr-3">{horaCorta(f.hora_salida)}</td>
                    <td className="pr-3">{f.marcas ?? 0}</td>
                    <td className="pr-3 text-xs">{atencion}</td>
                    <td className="pr-3">
                      <span style={{ color: COLOR[estado] }} className="font-semibold">{ETIQUETA[estado]}</span>
                      {f.motivo_validacion && <div className="text-xs text-gray-500">{f.motivo_validacion}</div>}
                    </td>
                    <td className="whitespace-nowrap">
                      <button className="btn-sm mr-2" disabled={ocupado === f.id || estado === 'validada'} onClick={() => decidir(f, 'validar')}>Validar</button>
                      <button className="btn-sm mr-2" disabled={ocupado === f.id} onClick={() => decidir(f, 'rechazar')}>Rechazar</button>
                      <button className="btn-sm" disabled={ocupado === f.id || f.estado_asistencia === 'falta'} onClick={() => decidir(f, 'falta')}>Falta</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
