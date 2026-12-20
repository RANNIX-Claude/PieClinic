// Ubicación y radio de cada sucursal para el registro de entrada y salida desde el celular (migración 496).
// Solo administración. «Usar mi ubicación» toma el GPS de este equipo: hazlo estando dentro de la sucursal.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import Modal from '../../../components/ui/Modal'
import { rpc, leer } from '../../../lib/api'
import { textoError } from './comun'

const numOrNull = v => (v === '' || v == null ? null : Number(v))

function Editor({ sede, onClose, onGuardado }) {
  const [f, setF] = useState({
    latitud: sede.latitud ?? '', longitud: sede.longitud ?? '',
    radio: sede.radio_geocerca_m ?? 80, precision: sede.precision_gps_max_m ?? 100,
  })
  const [ocupado, setOcupado] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })

  const usarMiUbicacion = () => {
    if (!navigator.geolocation) return toast.error('Este equipo no tiene ubicación.')
    setBuscando(true)
    navigator.geolocation.getCurrentPosition(
      p => { setBuscando(false); setF({ ...f, latitud: p.coords.latitude.toFixed(6), longitud: p.coords.longitude.toFixed(6) }); toast.success(`Ubicación tomada (precisión ${Math.round(p.coords.accuracy)} m)`) },
      () => { setBuscando(false); toast.error('No se pudo obtener la ubicación. Revisa el permiso del navegador.') },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  }

  const guardar = async () => {
    setOcupado(true)
    const r = await rpc('sede_ubicacion_fijar', {
      p_sede: sede.id, p_latitud: numOrNull(f.latitud), p_longitud: numOrNull(f.longitud),
      p_radio_m: Number(f.radio), p_precision_max_m: Number(f.precision),
    })
    setOcupado(false)
    if (r.error) return toast.error(textoError(r.error))
    toast.success(`Ubicación de ${sede.nombre} guardada`)
    onGuardado()
  }

  const quitar = async () => {
    setOcupado(true)
    const r = await rpc('sede_ubicacion_fijar', { p_sede: sede.id, p_latitud: null, p_longitud: null, p_radio_m: Number(f.radio), p_precision_max_m: Number(f.precision) })
    setOcupado(false)
    if (r.error) return toast.error(textoError(r.error))
    toast.success('Ubicación quitada: esa sucursal marca sin ubicación')
    onGuardado()
  }

  const valido = (f.latitud === '' && f.longitud === '') || (f.latitud !== '' && f.longitud !== '' && Number(f.radio) >= 20 && Number(f.radio) <= 1000 && Number(f.precision) >= 10 && Number(f.precision) <= 500)

  return (
    <Modal open onClose={onClose} title={`Ubicación: ${sede.nombre}`} size="sm"
      footer={<>
        {sede.latitud != null && <button className="btn o" disabled={ocupado} onClick={quitar}>Quitar ubicación</button>}
        <button className="btn o" onClick={onClose}>Cancelar</button>
        <button className="btn" disabled={ocupado || !valido} onClick={guardar}>Guardar</button>
      </>}>
      <div style={{ display: 'grid', gap: 10 }}>
        <button className="btn o" disabled={buscando} onClick={usarMiUbicacion}>{buscando ? 'Buscando ubicación…' : 'Usar mi ubicación actual'}</button>
        <label>Latitud<input className="input" inputMode="decimal" value={f.latitud} onChange={set('latitud')} placeholder="19.432600" /></label>
        <label>Longitud<input className="input" inputMode="decimal" value={f.longitud} onChange={set('longitud')} placeholder="-99.133200" /></label>
        <label>Radio de la zona (metros, 20 a 1000)<input className="input" type="number" min={20} max={1000} value={f.radio} onChange={set('radio')} /></label>
        <label>Precisión máxima del GPS (metros, 10 a 500)<input className="input" type="number" min={10} max={500} value={f.precision} onChange={set('precision')} /></label>
        {!valido && <div style={{ fontSize: 12, color: 'var(--red)' }}>Pon latitud y longitud juntas (o déjalas vacías) y revisa los rangos.</div>}
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Sin ubicación la sucursal marca sin ubicación y la checada queda señalada. Dejar vacío latitud y longitud quita la ubicación.</div>
      </div>
    </Modal>
  )
}

export default function UbicacionSucursales() {
  const qc = useQueryClient()
  const [sel, setSel] = useState(null)
  const q = useQuery({
    queryKey: ['ubicacion-sucursales'],
    queryFn: async () => { const r = await leer('sedes', { sedeCol: false, orden: { columna: 'nombre' }, limite: 200 }); if (r.error) throw r.error; return r.data },
  })
  if (q.isLoading) return <LoadingSpinner />
  if (q.error) return <div className="pagina"><EmptyState title="No se pudo cargar" description={textoError(q.error)} /></div>
  const sedes = (q.data ?? []).filter(s => s.activa !== false)
  return (
    <div className="pagina">
      <PageHeader titulo="Ubicación de sucursales" subtitulo="Dónde se puede marcar la entrada y la salida desde el celular" />
      {!sedes.length && <EmptyState title="No hay sucursales" description="Da de alta las sucursales primero." />}
      <div className="card" style={{ padding: 0 }}>
        <div className="tabla-wrap"><table>
          <thead><tr><th>Sucursal</th><th>Dirección</th><th>Latitud</th><th>Longitud</th><th style={{ textAlign: 'right' }}>Radio (m)</th><th style={{ textAlign: 'right' }}>Precisión máx. (m)</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {sedes.map(s => (
              <tr key={s.id}>
                <td>{s.nombre}</td><td>{s.direccion ?? '—'}</td>
                <td>{s.latitud ?? '—'}</td><td>{s.longitud ?? '—'}</td>
                <td style={{ textAlign: 'right' }}>{s.radio_geocerca_m ?? 80}</td>
                <td style={{ textAlign: 'right' }}>{s.precision_gps_max_m ?? 100}</td>
                <td>{s.latitud != null ? <span className="bd v">Con ubicación</span> : <span className="bd a">Sin ubicación</span>}</td>
                <td><button className="btn o sm" onClick={() => setSel(s)}>Editar</button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
      {sel && <Editor sede={sel} onClose={() => setSel(null)} onGuardado={() => { setSel(null); qc.invalidateQueries({ queryKey: ['ubicacion-sucursales'] }) }} />}
    </div>
  )
}
