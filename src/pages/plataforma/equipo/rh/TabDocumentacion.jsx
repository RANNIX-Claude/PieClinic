// Documentación de los trabajadores (/rh/documentacion): una fila por persona y una columna por documento obligatorio. Se sube desde el expediente.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import DataTable from '../../../../components/ui/DataTable'
import KPICard from '../../../../components/ui/KPICard'
import { fecha } from '../../../../lib/formato'
import { useVista, Estado, OBLIGATORIOS, etiquetaPuesto, hoy, nombreDoc } from '../comun'

export default function TabDocumentacion() {
  const nav = useNavigate()
  const [bajas, setBajas] = useState(false)
  const [solo, setSolo] = useState('')
  const q = useVista('empleados', 'prp_empleados', { orden: [{ columna: 'numero_empleado' }], limite: 1000 })
  const qd = useVista('empleados-docs', 'prp_empleado_documentos', { orden: { columna: 'id' }, limite: 10000 }, { conSede: false })
  const en30 = new Date(new Date(`${hoy()}T12:00:00Z`).getTime() + 30 * 864e5).toISOString().slice(0, 10)
  const filas = useMemo(() => {
    const m = {}
    for (const d of qd.data ?? []) (m[d.empleado_id] ||= []).push(d)
    return (q.data ?? []).filter(e => bajas || e.estado !== 'baja').map(e => {
      const docs = m[e.id] ?? []
      // de cada tipo vale el vigente que vence más tarde (sin fecha = no vence)
      const por = Object.fromEntries(OBLIGATORIOS.map(t => [t, docs.filter(d => d.tipo === t).sort((a, b) => (b.vence_el ?? '9999').localeCompare(a.vence_el ?? '9999'))[0]]))
      const vigentes = Object.values(por).filter(Boolean)
      return { ...e, por, total: docs.length, faltan: OBLIGATORIOS.filter(t => !por[t]).length, vencidos: vigentes.filter(d => d.vencido).length, pronto: vigentes.filter(d => !d.vencido && d.vence_el && d.vence_el <= en30).length }
    })
  }, [q.data, qd.data, bajas, en30])
  const ver = filas.filter(f => !solo || f[solo] > 0)
  const estado = d => (!d ? 'Falta' : d.vencido ? 'Vencido' : 'Sí')
  const cargando = q.isLoading || qd.isLoading
  return (
    <>
      <div className="grid-kpis">
        <KPICard title="Documentación completa" value={`${filas.filter(f => !f.faltan && !f.vencidos).length} de ${filas.length}`} color="var(--green)" loading={cargando} />
        <KPICard title="Les falta algo" value={filas.filter(f => f.faltan).length} color="var(--red)" subtitle={`${filas.reduce((a, f) => a + f.faltan, 0)} documentos por conseguir`} loading={cargando} />
        <KPICard title="Con documentos vencidos" value={filas.filter(f => f.vencidos).length} color="var(--gold)" subtitle={`${filas.filter(f => f.pronto).length} vencen en 30 días`} loading={cargando} />
      </div>
      <div className="toolbar">
        <select value={solo} onChange={e => setSolo(e.target.value)} aria-label="Mostrar"><option value="">Todo el personal</option><option value="faltan">Solo a quien le falta algo</option><option value="vencidos">Solo con vencidos</option><option value="pronto">Vencen en 30 días</option></select>
        <label style={{ fontSize: 12, display: 'flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={bajas} onChange={e => setBajas(e.target.checked)} /> Ver bajas</label>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Toca a una persona para abrir su expediente y subir documentos.</span>
      </div>
      <Estado q={q.error ? q : qd} esVacio={() => !q.isLoading && !filas.length} vacio={{ title: 'Sin personal', description: 'Da de alta al primer empleado.' }}>
        <DataTable filas={ver} cargando={cargando} exportarNombre="documentacion_personal" tamanoPagina={50} placeholderBusqueda="Buscar persona…" onFila={e => nav(`/rh/empleado/${e.id}`)} columnas={[
          { key: 'nombre_completo', label: 'Empleado', render: e => <b>{e.nombre_completo}</b> }, { key: 'puesto', label: 'Puesto', filtro: true, valor: e => etiquetaPuesto(e.puesto) }, { key: 'sede_nombre', label: 'Sucursal', filtro: true },
          ...OBLIGATORIOS.map(t => ({ key: t, label: nombreDoc(t), valor: e => estado(e.por[t]), render: e => { const d = e.por[t]; return <span className={`bd ${!d ? 'r' : d.vencido ? 'a' : 'v'}`} title={d?.vence_el ? `Vence ${fecha(d.vence_el)}` : ''}>{estado(d)}</span> } })),
          { key: 'faltan', label: 'Faltan', align: 'right' }, { key: 'total', label: 'Archivos', align: 'right' },
        ]} />
      </Estado>
    </>)
}
