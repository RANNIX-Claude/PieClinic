// Conceptos de gasto (/gastos/conceptos): Luz, Agua, Renta, Sueldos… bajo cada grupo. El grupo decide en qué renglón del estado de resultados cae.
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Pencil, Plus } from 'lucide-react'
import { usePermiso } from '../../lib/permisos'
import { actualizar, insertar } from '../../lib/api'
import PageHeader from '../../components/ui/PageHeader'
import DataTable from '../../components/ui/DataTable'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import { useVista, mensajeError } from './componentes/comunes.jsx'

const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40)
export default function ConceptosGasto() {
  const qc = useQueryClient()
  const puede = usePermiso('finanzas.editar')
  const c = useVista('conceptos', 'prp_conceptos_gasto', { sedeCol: false, orden: [{ columna: 'orden' }], limite: 1000 })
  const grupos = useVista('grupos', 'grupos_gasto', { sedeCol: false, filtros: { activo: true }, orden: [{ columna: 'orden' }], limite: 100 })
  const [ed, setEd] = useState(null)
  const filas = useMemo(() => [...c.filas].sort((a, b) => (a.grupo_orden ?? 0) - (b.grupo_orden ?? 0) || a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es')), [c.filas])
  const guardar = async () => {
    const nombre = ed.nombre.trim()
    if (!nombre || !ed.grupo_id) return toast.error('Escribe el nombre y elige el grupo')
    if (c.filas.some(x => x.id !== ed.id && x.grupo_id === ed.grupo_id && slug(x.nombre) === slug(nombre))) return toast.error('Ese concepto ya existe en el grupo')
    const r = ed.id ? await actualizar('conceptos_gasto', ed.id, { nombre, activo: ed.activo }) : await insertar('conceptos_gasto', { nombre, grupo_id: ed.grupo_id, clave: `${slug(nombre)}_${Date.now().toString(36)}` })
    if (r.error) return toast.error(mensajeError(r.error))
    toast.success('Concepto guardado.'); setEd(null); qc.invalidateQueries({ queryKey: ['finanzas'] })
  }
  return (
    <div className="pagina">
      <PageHeader titulo="Conceptos de gasto" subtitulo="En qué se gasta, dentro de cada grupo. El grupo define el renglón del estado de resultados."
        acciones={puede && <button className="btn" onClick={() => setEd({ nombre: '', grupo_id: '', activo: true })}><Plus size={14} /> Nuevo concepto</button>} />
      <DataTable filas={filas} cargando={c.cargando} error={c.error} exportarNombre="conceptos_gasto" tamanoPagina={50} placeholderBusqueda="Buscar concepto…" columnas={[
        { key: 'grupo_nombre', label: 'Grupo', filtro: true }, { key: 'nombre', label: 'Concepto', render: x => <b>{x.nombre}</b> }, { key: 'renglon_nombre', label: 'Renglón del estado de resultados', render: x => x.renglon_nombre ?? '—' },
        { key: 'activo', label: 'Estatus', filtro: true, valor: x => (x.activo ? 'Activo' : 'Inactivo'), render: x => <span className={`bd ${x.activo ? 'v' : 'n'}`}>{x.activo ? 'Activo' : 'Inactivo'}</span> },
        { key: 'acc', label: '', exportar: false, sortable: false, render: x => puede && <button className="btn o sm" title="Editar" onClick={() => setEd({ ...x })}><Pencil size={12} /></button> },
      ]} />
      {ed && <Modal open onClose={() => setEd(null)} title={ed.id ? 'Editar concepto' : 'Nuevo concepto'} footer={<><button className="btn o" onClick={() => setEd(null)}>Cancelar</button><button className="btn" onClick={guardar}>Guardar</button></>}>
        <FormField label="Grupo" required as="select" disabled={!!ed.id} value={ed.grupo_id} onChange={e => setEd({ ...ed, grupo_id: e.target.value })} options={grupos.filas.map(g => ({ value: g.id, label: g.nombre }))} />
        <FormField label="Concepto" required value={ed.nombre} onChange={e => setEd({ ...ed, nombre: e.target.value })} />
        {ed.id && <label style={{ fontSize: 13 }}><input type="checkbox" checked={ed.activo} onChange={e => setEd({ ...ed, activo: e.target.checked })} /> Activo (se ofrece al capturar)</label>}
      </Modal>}
    </div>)
}
