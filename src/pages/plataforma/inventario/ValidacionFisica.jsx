// Inventario › «Validación física»: hoja de trabajo para ir al piso de la sucursal a palomear lo que dice el sistema (existencia y precio) y anotar la
// cantidad y el precio reales. Se elige qué sale (línea, tipo, con o sin foto), el orden y el grupo; la vista previa es lo mismo que se imprime.
// No mueve inventario: las correcciones se capturan después (Editar producto, o Conteo / merma).
import { useDeferredValue, useMemo, useRef, useState } from 'react'
import { Printer } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { bitacoraImprimir } from '../../../lib/bitacora'
import { AGRUPAR, CRITERIOS_HOJA, FOTO, gruposHoja, htmlHojaValidacion, ORDEN, textoCriteriosHoja, valoresHoja } from '../../../lib/plataforma/hojaValidacion'
import PageHeader from '../../../components/ui/PageHeader'
import FormField from '../../../components/ui/FormField'
import { AvisoError, useLeer, useLeerPorIds } from '../../comercial/componentes/comun'

const opc = l => l.map(([value, label]) => ({ value, label }))
const lista = l => l.map(v => ({ value: v, label: v }))

export default function ValidacionFisica() {
  const { sedes, sedeActivaId, organizacion } = useApp()
  const [sedeSel, setSedeSel] = useState('')
  const sedeId = sedeSel || sedeActivaId || ''
  const sede = sedes.find(s => s.id === sedeId)
  const [c, setC] = useState(CRITERIOS_HOJA)
  const set = k => e => setC(x => ({ ...x, [k]: e.target.value }))
  const marco = useRef(null)

  const inv = useLeer('validacion-inv', 'inventario_sede', { sedeCol: false, columnas: 'producto_id,existencia', filtros: { sede_id: sedeId, existencia: { neq: 0 } }, orden: { columna: 'id' }, limite: 20000 }, !!sedeId)
  const ids = useMemo(() => (inv.cargando ? null : inv.filas.map(i => i.producto_id).sort()), [inv.cargando, inv.filas])
  const prod = useLeerPorIds('validacion-prod', 'prp_productos', { columnas: 'id,precio_lista' }, ids)
  const datos = useLeerPorIds('validacion-datos', 'productos', { columnas: 'id,sku,codigo_barras,nombre,modelo,color,talla,marca,categoria,tipo_producto_id,imagen_path,foto_inventario_path' }, ids)
  const tipos = useLeer('cat-tipos-nombre', 'tipos_producto', { sedeCol: false, columnas: 'id,nombre', limite: 500 })
  const propios = useLeer('validacion-precios', 'prp_precios_historial', { sedeCol: false, columnas: 'item_id,precio', filtros: { situacion: 'vigente', item_tipo: 'producto', sede_id: sedeId }, limite: 1000 }, !!sedeId)
  const error = inv.error ?? prod.error ?? datos.error ?? tipos.error ?? propios.error
  const cargando = inv.cargando || prod.cargando || datos.cargando || tipos.cargando || propios.cargando || prod.fetching || datos.fetching

  const filas = useMemo(() => {
    if (cargando || error) return []
    const mapa = (l, k, v) => Object.fromEntries(l.map(x => [x[k], x[v]]))
    const piezas = mapa(inv.filas, 'producto_id', 'existencia'), precio = mapa(prod.filas, 'id', 'precio_lista'), propio = mapa(propios.filas, 'item_id', 'precio'), tipo = mapa(tipos.filas, 'id', 'nombre')
    return datos.filas.map(p => ({ ...p, existencia: piezas[p.id], precio: Number(propio[p.id] ?? precio[p.id]) || null, tipo_producto: tipo[p.tipo_producto_id], con_foto: !!(p.imagen_path || p.foto_inventario_path) }))
  }, [cargando, error, inv.filas, prod.filas, datos.filas, tipos.filas, propios.filas])
  const grupos = useMemo(() => gruposHoja(filas, c), [filas, c])
  const productos = grupos.reduce((t, g) => t + g.filas.length, 0)
  const criterios = textoCriteriosHoja(c)
  const html = useMemo(() => (productos ? htmlHojaValidacion({ grupos, sede: sede?.nombre ?? '', organizacion: organizacion?.nombre, criterios, logo: `${location.origin}${import.meta.env.BASE_URL}logo.png` }) : ''), [grupos, productos, sede?.nombre, organizacion?.nombre, criterios])
  const vista = useDeferredValue(html)
  const imprimir = () => {
    marco.current.contentWindow.focus(); marco.current.contentWindow.print()
    bitacoraImprimir('inventario_validacion', null, { sede: sede?.nombre, criterios, productos }, sedeId)
  }
  return (
    <div className="pagina">
      <PageHeader titulo="Validación física" subtitulo="Hoja para revisar en el piso de la sucursal que la existencia y el precio del sistema sean los reales."
        acciones={<button className="btn" disabled={!vista || vista !== html} onClick={imprimir}><Printer size={14} /> Imprimir o guardar PDF</button>} />
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0 12px' }}>
          <FormField label="Sucursal" as="select" value={sedeId} onChange={e => { setSedeSel(e.target.value); setC(x => ({ ...x, linea: '', tipo: '' })) }} placeholder="Elige…" options={sedes.map(s => ({ value: s.id, label: s.nombre }))} />
          <FormField label="Línea" as="select" value={c.linea} onChange={set('linea')} placeholder="Todas" options={lista(valoresHoja(filas, 'linea'))} />
          <FormField label="Tipo de producto" as="select" value={c.tipo} onChange={set('tipo')} placeholder="Todos" options={lista(valoresHoja(filas, 'tipo'))} />
          <FormField label="Fotografía" as="select" value={c.foto} onChange={set('foto')} placeholder={FOTO[0][1]} options={opc(FOTO.slice(1))} />
          <FormField label="Ordenar por" as="select" value={c.orden} onChange={set('orden')} options={opc(ORDEN)} />
          <FormField label="Agrupar por" as="select" value={c.agrupar} onChange={set('agrupar')} placeholder="Sin agrupar" options={opc(AGRUPAR.slice(0, 2))} />
        </div>
        {sedeId && !cargando && !error && <div style={{ fontSize: 13 }}><b>{productos.toLocaleString('es-MX')}</b> productos · <b>{grupos.reduce((t, g) => t + g.piezas, 0).toLocaleString('es-MX')}</b> piezas en la hoja</div>}
      </div>
      <AvisoError error={error} />
      {!sedeId ? <div className="card">Elige la sucursal que se va a revisar.</div>
        : error ? null : cargando ? <div className="card">Preparando la hoja…</div>
        : !html ? <div className="card">Ningún producto con piezas cumple estos criterios.</div>
        : <iframe ref={marco} title="Vista previa de la hoja de validación" srcDoc={vista} style={{ width: '100%', height: '70vh', border: '1px solid var(--border)', borderRadius: 8, background: '#fff' }} />}
    </div>
  )
}
