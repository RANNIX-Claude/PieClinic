// Tipos de producto (migración 371): QUÉ ES cada artículo (silla de ruedas, andadera, faja, rodillera…), distinto de la línea, el fabricante y el proveedor.
// Catálogo de la organización: alta, edición (nombre, palabras clave, orden), baja/activación y borrado si ningún producto lo usa.
// «Clasificar por nombre» sugiere el tipo de los productos que aún no tienen, con las palabras clave de cada tipo, y lo aplica por grupos.
// Un clic en un tipo abre el Catálogo de productos filtrado por ese tipo.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, Pencil, Trash2, Wand2, ListPlus } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { actualizar, actualizarVarios, borrar, insertar, rpc } from '../../../lib/api'
import { sugerirTipo } from '../../../lib/comercial/criteriosProductos'
import PageHeader from '../../../components/ui/PageHeader'
import DataTable from '../../../components/ui/DataTable'
import StatusBadge from '../../../components/ui/StatusBadge'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import { useLectura, useProductos, msgError, CLAVE } from './comun'

const pct = (n, d) => (d ? `${Math.round((n / d) * 1000) / 10} %` : '—')

export default function TiposProducto() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const puedeEditar = usePermiso('catalogo.editar')
  const tipos = useLectura('tipos-producto', 'prp_tipos_producto', { sedeCol: false, orden: [{ columna: 'orden' }, { columna: 'nombre' }], limite: 1000 })
  const { productos: prodVista, cargando: cargandoVista } = useProductos()
  // El tipo se lee de productos.tipo_producto_id (no de la vista prp_productos, que cambia según la instancia).
  const prodTipo = useLectura('tipos-prod-tipo', 'productos', { sedeId: null, sedeCol: false, columnas: 'id,tipo_producto_id', limite: 5000 })
  const productos = useMemo(() => {
    const tipoDe = Object.fromEntries(prodTipo.filas.map(x => [x.id, x.tipo_producto_id]))
    return prodVista.map(p => ({ ...p, tipo_producto_id: tipoDe[p.id] ?? p.tipo_producto_id ?? null }))
  }, [prodVista, prodTipo.filas])
  const cargandoProd = cargandoVista || prodTipo.cargando
  const [edit, setEdit] = useState(null)          // tipo en edición ({} = nuevo)
  const [ocupado, setOcupado] = useState(false)
  const [verSugerencias, setVerSugerencias] = useState(false)
  const [excluidos, setExcluidos] = useState({})  // tipo_id → true: grupo de sugerencias que no se aplicará

  const refrescar = () => { qc.invalidateQueries({ queryKey: [CLAVE] }); qc.invalidateQueries({ queryKey: ['comercial'] }) }

  const activos = productos.filter(p => p.estado !== 'pausado')
  const conTipo = activos.filter(p => p.tipo_producto_id).length

  // Sugerencias: solo productos SIN tipo; agrupadas por el tipo sugerido.
  const sugerencias = useMemo(() => {
    if (!verSugerencias) return { grupos: [], sinCoincidencia: 0 }
    const g = new Map()
    let sinCoincidencia = 0
    for (const p of productos) {
      if (p.tipo_producto_id) continue
      const s = sugerirTipo(p, tipos.filas)
      if (!s) { sinCoincidencia++; continue }
      if (!g.has(s.tipo.id)) g.set(s.tipo.id, { tipo: s.tipo, productos: [] })
      g.get(s.tipo.id).productos.push({ ...p, _palabra: s.palabra })
    }
    return { grupos: [...g.values()].sort((a, b) => b.productos.length - a.productos.length), sinCoincidencia }
  }, [verSugerencias, productos, tipos.filas])
  const porAplicar = sugerencias.grupos.filter(g => !excluidos[g.tipo.id])
  const nPorAplicar = porAplicar.reduce((a, g) => a + g.productos.length, 0)

  const cargarSugeridos = async () => {
    setOcupado(true)
    const r = await rpc('tipos_producto_sugeridos')
    setOcupado(false)
    if (r.error) return toast.error(r.error.message)
    toast.success(r.data ? `Se agregaron ${r.data} tipos` : 'Ya estaban todos los tipos sugeridos')
    refrescar()
  }

  const aplicar = async () => {
    if (!nPorAplicar) return
    setOcupado(true)
    let total = 0
    for (const g of porAplicar) {
      const r = await actualizarVarios('productos', g.productos.map(p => p.id), { tipo_producto_id: g.tipo.id })
      total += r.n
      if (r.error) { setOcupado(false); refrescar(); return toast.error(`Se clasificaron ${total}; falló «${g.tipo.nombre}»: ${r.error.message}`) }
    }
    setOcupado(false)
    toast.success(`${total.toLocaleString('es-MX')} productos clasificados`)
    setVerSugerencias(false); setExcluidos({})
    refrescar()
  }

  const eliminar = async t => {
    if (t.productos > 0) return toast.error('Ese tipo tiene productos: desactívalo en lugar de borrarlo.')
    if (!window.confirm(`¿Borrar el tipo «${t.nombre}»?`)) return
    const r = await borrar('tipos_producto', t.id)
    if (r.error) return toast.error(r.error.message)
    toast.success('Tipo borrado'); refrescar()
  }

  const cols = [
    { key: 'nombre', label: 'Tipo de producto', render: t => <b>{t.nombre}</b> },
    { key: 'palabras', label: 'Palabras clave (para clasificar por nombre)', render: t => (t.palabras_clave ?? []).join(', ') || '—', valor: t => (t.palabras_clave ?? []).join(', ') },
    { key: 'productos_activos', label: 'Productos activos', align: 'right', valor: t => Number(t.productos_activos) },
    { key: 'productos', label: 'Total', align: 'right', valor: t => Number(t.productos) },
    { key: 'activo', label: 'Estatus', render: t => <StatusBadge estado={t.activo ? 'activo' : 'pausado'} label={t.activo ? 'Activo' : 'Inactivo'} />, valor: t => (t.activo ? 'Activo' : 'Inactivo'), filtro: true },
    ...(puedeEditar ? [{ key: 'acc', label: '', sortable: false, exportar: false, render: t => (
      <div style={{ display: 'flex', gap: 4 }} onClick={e => e.stopPropagation()}>
        <button className="btn o" title="Editar" aria-label="Editar" onClick={() => setEdit(t)}><Pencil size={14} /></button>
        <button className="btn o" title={Number(t.productos) ? 'Tiene productos: solo se puede desactivar' : 'Borrar'} aria-label="Borrar" disabled={Number(t.productos) > 0} style={{ color: 'var(--danger, #b91c1c)' }} onClick={() => eliminar(t)}><Trash2 size={14} /></button>
      </div>) }] : []),
  ]

  return (
    <div className="pagina">
      <PageHeader titulo="Tipos de producto" subtitulo="Qué es cada artículo (silla de ruedas, andadera, faja…) · distinto de la línea, el fabricante y el proveedor · un clic abre el catálogo de ese tipo"
        acciones={puedeEditar && <>
          <button className="btn o" disabled={ocupado} onClick={cargarSugeridos} title="Agrega una lista de arranque; no duplica ni cambia los que ya tengas"><ListPlus size={14} /> Cargar tipos sugeridos</button>
          <button className="btn" onClick={() => setEdit({})}><Plus size={14} /> Nuevo tipo</button>
        </>} />

      <div className="card" style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center', padding: 12, marginBottom: 12, fontSize: 13 }}>
        <span>Tipos: <b>{tipos.filas.length}</b></span>
        <span>Productos activos clasificados: <b>{conTipo.toLocaleString('es-MX')} de {activos.length.toLocaleString('es-MX')}</b> ({pct(conTipo, activos.length)})</span>
        <span style={{ color: activos.length - conTipo ? 'var(--red)' : 'inherit' }}>Sin tipo: <b>{(activos.length - conTipo).toLocaleString('es-MX')}</b></span>
        {puedeEditar && tipos.filas.length > 0 && <button className="btn o sm" style={{ marginLeft: 'auto' }} onClick={() => setVerSugerencias(v => !v)} disabled={cargandoProd}>
          <Wand2 size={13} style={{ verticalAlign: -2 }} /> {verSugerencias ? 'Cerrar clasificación' : 'Clasificar por nombre'}</button>}
      </div>

      {verSugerencias && (
        <div className="card" style={{ padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 13, marginBottom: 8 }}>
            Sugerencias para los productos <b>sin tipo</b>, según las palabras clave de cada tipo en su nombre. Desmarca los grupos que no quieras aplicar;
            los que no coinciden con ninguna palabra (<b>{sugerencias.sinCoincidencia.toLocaleString('es-MX')}</b>) se clasifican a mano desde el catálogo o agregando palabras clave.
          </div>
          {!sugerencias.grupos.length ? <div style={{ color: 'var(--muted)', fontSize: 13 }}>No hay sugerencias: todos los productos ya tienen tipo o ninguno coincide con las palabras clave.</div> : (
            <>
              <div style={{ display: 'grid', gap: 6, maxHeight: 420, overflow: 'auto' }}>
                {sugerencias.grupos.map(g => (
                  <details key={g.tipo.id} style={{ border: '1px solid var(--border, #e5e5e5)', borderRadius: 8, padding: '6px 10px' }}>
                    <summary style={{ cursor: 'pointer', fontSize: 13 }}>
                      <label onClick={e => e.stopPropagation()} style={{ marginRight: 8 }}>
                        <input type="checkbox" checked={!excluidos[g.tipo.id]} onChange={e => setExcluidos(x => ({ ...x, [g.tipo.id]: !e.target.checked }))} aria-label={`Aplicar ${g.tipo.nombre}`} />
                      </label>
                      <b>{g.tipo.nombre}</b> · {g.productos.length.toLocaleString('es-MX')} productos
                    </summary>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, columns: 2 }}>
                      {g.productos.slice(0, 200).map(p => <li key={p.id}>{p.nombre} <span style={{ color: 'var(--muted)' }}>({p._palabra})</span></li>)}
                      {g.productos.length > 200 && <li style={{ color: 'var(--muted)' }}>… y {g.productos.length - 200} más</li>}
                    </ul>
                  </details>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                <button className="btn" disabled={ocupado || !nPorAplicar} onClick={aplicar}>{ocupado ? 'Aplicando…' : `Aplicar a ${nPorAplicar.toLocaleString('es-MX')} productos`}</button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="card" style={{ padding: 0 }}>
        <DataTable columnas={cols} filas={tipos.filas} cargando={tipos.cargando} error={msgError(tipos.error)} exportarNombre="tipos_producto" tamanoPagina={50}
          onFila={t => nav(`/productos/catalogo?tipo=${encodeURIComponent(t.nombre)}`)}
          vacio={{ title: 'Sin tipos de producto', description: puedeEditar ? 'Crea el primero con «Nuevo tipo» o usa «Cargar tipos sugeridos».' : 'Administración aún no da de alta los tipos.' }} />
      </div>

      {edit && <EditorTipo tipo={edit} orden={Math.max(0, ...tipos.filas.map(t => t.orden ?? 0)) + 1} onClose={() => setEdit(null)} onListo={() => { setEdit(null); refrescar() }} />}
    </div>
  )
}

function EditorTipo({ tipo, orden, onClose, onListo }) {
  const nuevo = !tipo.id
  const [f, setF] = useState({ nombre: tipo.nombre ?? '', palabras: (tipo.palabras_clave ?? []).join(', '), orden: tipo.orden ?? orden, activo: tipo.activo ?? true })
  const [ocupado, setOcupado] = useState(false)
  const guardar = async () => {
    if (!f.nombre.trim()) return toast.error('Escribe el nombre del tipo.')
    const datos = { nombre: f.nombre.trim(), palabras_clave: f.palabras.split(',').map(s => s.trim()).filter(Boolean), orden: Number(f.orden) || 0, activo: !!f.activo }
    setOcupado(true)
    const r = nuevo ? await insertar('tipos_producto', datos) : await actualizar('tipos_producto', tipo.id, datos)
    setOcupado(false)
    if (r.error) return toast.error(/duplicate|unique/i.test(r.error.message) ? 'Ya existe un tipo con ese nombre.' : r.error.message)
    toast.success(nuevo ? 'Tipo agregado' : 'Tipo actualizado')
    onListo()
  }
  return (
    <Modal open onClose={onClose} title={nuevo ? 'Nuevo tipo de producto' : `Editar «${tipo.nombre}»`}
      footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn" disabled={ocupado} onClick={guardar}>{ocupado ? 'Guardando…' : 'Guardar'}</button></>}>
      <FormField label="Nombre" value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} placeholder="Silla de ruedas" />
      <FormField label="Palabras clave" value={f.palabras} onChange={e => setF({ ...f, palabras: e.target.value })} placeholder="silla de ruedas, silla ruedas"
        hint="Separadas por comas. Sirven para «Clasificar por nombre»: si el nombre del producto contiene alguna (al inicio de una palabra, sin importar acentos), se sugiere este tipo." />
      <div className="grid2">
        <FormField label="Orden en las listas" type="number" value={f.orden} onChange={e => setF({ ...f, orden: e.target.value })} />
        <FormField label="Estatus" as="select" value={f.activo ? 'si' : 'no'} onChange={e => setF({ ...f, activo: e.target.value === 'si' })} options={[{ value: 'si', label: 'Activo' }, { value: 'no', label: 'Inactivo (no se ofrece al dar de alta)' }]} />
      </div>
    </Modal>
  )
}
