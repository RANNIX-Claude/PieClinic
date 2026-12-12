// Editor de los catálogos de la clínica (catalogos_clinica): agregar, renombrar, ordenar, activar/desactivar y eliminar valores.
// Lo usan Configuración › Catálogos y Utilerías › Catálogos (Superadministrador). Con `catalogo` queda fijo en uno (p. ej. tallas).
// Columna «Descripción» = meta.descripcion (leyenda del combo: «CH · Chica»).
import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { leer, insertar, actualizar, borrar } from '../../lib/api'
import { olvidarCatalogo } from '../../lib/catalogosClinica'
import { NOMBRES_CATALOGO } from '../../lib/utilerias/catalogos'
import StatusBadge from '../ui/StatusBadge'
import EmptyState from '../ui/EmptyState'
import { useDatos, errMsg, EstadoConsulta } from '../../pages/plataforma/admin/comun'

const claveDe = nombre => nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'v'

export default function EditorCatalogosClinica({ puede = true, catalogo }) {
  const qc = useQueryClient()
  const cat = useDatos(['cfg-cat'], () => leer('prp_catalogos', { sedeCol: false, orden: [{ columna: 'catalogo' }, { columna: 'orden' }], limite: 5000 }))
  const [sel, setSel] = useState(catalogo ?? '')
  const [nuevo, setNuevo] = useState({ nombre: '', descripcion: '' })
  const catalogos = useMemo(() => [...new Set((cat.data?.data ?? []).map(c => c.catalogo))], [cat.data])
  useEffect(() => { if (catalogo) setSel(catalogo); else if (!sel && catalogos.length) setSel(catalogos[0]) }, [catalogos, catalogo])
  const filas = (cat.data?.data ?? []).filter(c => c.catalogo === sel)
  const ref = () => { olvidarCatalogo(sel); qc.invalidateQueries({ queryKey: ['cfg-cat'] }); qc.invalidateQueries({ queryKey: ['cat-conteos'] }) }
  async function agregar() {
    const nombre = nuevo.nombre.trim()
    if (!nombre || !sel) return
    let clave = claveDe(nombre)
    if (/^[0-9]/.test(clave)) clave = `n${clave}`
    if (filas.some(f => f.clave === clave || f.nombre.toLowerCase() === nombre.toLowerCase())) return toast.error('Ya existe ese valor')
    const meta = nuevo.descripcion.trim() ? { descripcion: nuevo.descripcion.trim() } : {}
    const r = await insertar('catalogos_clinica', { catalogo: sel, clave, nombre, orden: Math.max(0, ...filas.map(f => f.orden)) + 1, meta })
    r.error ? toast.error(errMsg(r.error)) : (setNuevo({ nombre: '', descripcion: '' }), toast.success('Agregado'), ref())
  }
  const guardar = async (c, cambios) => { const r = await actualizar('catalogos_clinica', c.id, cambios); r.error ? toast.error(errMsg(r.error)) : ref() }
  async function quitar(c) { const r = await borrar('catalogos_clinica', c.id); r.error ? toast.error(`${errMsg(r.error)} — desactívalo en su lugar`) : ref() }
  if (cat.isLoading || cat.isError || cat.data?.aviso) return <EstadoConsulta q={cat} />
  if (!catalogo && !catalogos.length) return <EmptyState title="Sin catálogos" description="Los catálogos se siembran al crear la clínica." />
  return (
    <div className="card">
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        {!catalogo && <select value={sel} onChange={e => setSel(e.target.value)} aria-label="Catálogo">{catalogos.map(c => <option key={c} value={c}>{NOMBRES_CATALOGO[c] ?? c}</option>)}</select>}
        <input placeholder="Nuevo valor…" value={nuevo.nombre} onChange={e => setNuevo({ ...nuevo, nombre: e.target.value })} onKeyDown={e => e.key === 'Enter' && agregar()} aria-label="Nuevo valor" />
        <input placeholder="Descripción (opcional)" value={nuevo.descripcion} onChange={e => setNuevo({ ...nuevo, descripcion: e.target.value })} onKeyDown={e => e.key === 'Enter' && agregar()} aria-label="Descripción" />
        <button className="btn" disabled={!puede || !nuevo.nombre.trim()} onClick={agregar}><Plus size={14} style={{ verticalAlign: -2 }} /> Agregar</button>
      </div>
      {!filas.length ? <div className="hint">Este catálogo aún no tiene valores.</div> : (
      <div className="tabla-wrap"><table>
        <thead><tr><th>Nombre</th><th>Descripción</th><th>Clave</th><th style={{ width: 90 }}>Orden</th><th>Estado</th><th /></tr></thead>
        <tbody>{filas.map(c => (
          <tr key={c.id} style={{ opacity: c.activo ? 1 : 0.55 }}>
            <td><input defaultValue={c.nombre} disabled={!puede || !c.editable} onBlur={e => e.target.value.trim() && e.target.value !== c.nombre && guardar(c, { nombre: e.target.value.trim() })} aria-label="Nombre" />{!c.editable && <span className="bd n" style={{ marginLeft: 6 }}>Fijo</span>}</td>
            <td><input defaultValue={c.meta?.descripcion ?? ''} disabled={!puede} onBlur={e => e.target.value.trim() !== (c.meta?.descripcion ?? '') && guardar(c, { meta: { ...(c.meta ?? {}), descripcion: e.target.value.trim() || undefined } })} aria-label="Descripción" /></td>
            <td><code>{c.clave}</code></td>
            <td><input type="number" style={{ width: 70 }} defaultValue={c.orden} disabled={!puede} onBlur={e => Number(e.target.value) !== c.orden && guardar(c, { orden: Number(e.target.value) })} aria-label="Orden" /></td>
            <td><StatusBadge estado={c.activo ? 'activo' : 'inactivo'} /></td>
            <td style={{ whiteSpace: 'nowrap' }}>
              <button className="btn o sm" disabled={!puede} onClick={() => guardar(c, { activo: !c.activo })}>{c.activo ? 'Desactivar' : 'Activar'}</button>{' '}
              {c.editable && <button className="btn red sm" disabled={!puede} onClick={() => quitar(c)}>Eliminar</button>}
            </td>
          </tr>))}</tbody>
      </table></div>)}
    </div>
  )
}
