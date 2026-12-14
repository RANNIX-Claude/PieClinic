// Asistencia del personal (menú de los dueños): quién llegó, a qué hora entró y salió, quién sigue en turno y quién no ha llegado.
// Solo consulta (los dueños no registran jornada); la corrección de un marcaje y la importación del reloj viven en RH › Asistencia.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Tabs from '../../../components/ui/Tabs'
import DataTable from '../../../components/ui/DataTable'
import { hora } from '../../../lib/formato'
import { useVista, Estado } from './comun'
import TabAsistencia from './rh/TabAsistencia'

const SIT = { sin_entrada: ['Sin entrada', 'r'], en_turno: ['En turno', 'v'], cerrada: ['Terminó', 'b'] }

function Hoy() {
  const q = useVista(['jornada-hoy'], 'prp_jornada_hoy', { orden: [{ columna: 'sede_nombre' }, { columna: 'nombre_completo' }], limite: 1000 })
  useQuery({ queryKey: ['jornada-tick'], queryFn: () => 0, refetchInterval: 60000 }) // refresco ligero
  const f = q.data ?? []
  const n = s => f.filter(x => x.situacion === s).length
  return (
    <>
      <div className="grid-kpis">
        <KPICard title="En turno ahora" value={n('en_turno')} color="var(--green)" loading={q.isLoading} />
        <KPICard title="Ya terminaron" value={n('cerrada')} loading={q.isLoading} />
        <KPICard title="Sin entrada" value={n('sin_entrada')} color="var(--red)" loading={q.isLoading} />
        <KPICard title="Con retardo hoy" value={f.filter(x => x.estado === 'retardo').length} color="var(--gold)" loading={q.isLoading} />
      </div>
      <Estado q={q}>
        <DataTable exportarNombre="jornada_hoy" filas={f} filaKey="empleado_id" vacio={{ title: 'Sin personal activo', description: 'Da de alta al personal en RH › Empleados.' }}
          columnas={[
            { key: 'sede_nombre', label: 'Sucursal', filtro: true },
            { key: 'nombre_completo', label: 'Empleado', render: r => <><b>{r.nombre_completo}</b>{r.numero_empleado && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.numero_empleado}</div>}</> , valor: r => r.nombre_completo },
            { key: 'puesto', label: 'Puesto', filtro: true },
            { key: 'hora_entrada', label: 'Entrada', render: r => (r.hora_entrada ? hora(r.hora_entrada) : '—'), valor: r => r.hora_entrada },
            { key: 'hora_salida', label: 'Salida', render: r => (r.situacion === 'cerrada' ? hora(r.hora_salida) : '—'), valor: r => r.hora_salida },
            { key: 'minutos_retardo', label: 'Min. tarde', align: 'right', render: r => r.minutos_retardo || '' },
            { key: 'situacion', label: 'Situación', filtro: true, render: r => <span className={`bd ${SIT[r.situacion][1]}`}>{SIT[r.situacion][0]}</span>, valor: r => SIT[r.situacion][0] },
          ]} />
      </Estado>
    </>
  )
}

export default function AsistenciaPersonal() {
  const [tab, setTab] = useState('hoy')
  return (
    <div className="pagina">
      <PageHeader titulo="Asistencia del personal" subtitulo="Entradas, salidas, retardos y horas por sucursal" />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'hoy', label: 'Hoy' }, { id: 'historial', label: 'Semana, checadas y mes' }]} />
      {tab === 'hoy' ? <Hoy /> : <TabAsistencia />}
    </div>
  )
}
