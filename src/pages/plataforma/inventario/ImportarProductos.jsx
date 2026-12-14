// PRODUCTOS · Importar productos (solo propietario y Superadministrador, capacidad 'productos.importar').
// Un archivo de Excel/CSV mantiene el catálogo sin pasar por Claude Code: (1) alta y actualización de productos y (2) actualización de precios de venta.
// La llave es el ID del producto (SKU). Siempre se muestra primero la revisión fila por fila; nada se escribe hasta confirmar.
import { useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Upload, Download, FileSpreadsheet, CheckCircle2, AlertTriangle } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { leer, insertar, actualizar } from '../../../lib/api'
import { leerTabla } from '../../../lib/plataforma/archivos'
import { planearCatalogo, planearPrecios, fechaNuevoPrecio, PLANTILLA_CATALOGO, PLANTILLA_PRECIOS } from '../../../lib/plataforma/importarProductos'
import { moneda } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import Tabs from '../../../components/ui/Tabs'
import KPICard from '../../../components/ui/KPICard'
import { useConfirmacion } from '../../../components/ui/ConfirmDialog'
import { msgError } from './comun'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const hoyISO = () => new Date().toISOString().slice(0, 10)

// PostgREST corta a ~1000 filas por consulta: se lee por páginas.
async function leerTodo(tabla, columnas, filtros = {}) {
  const todo = []
  for (let pagina = 0; pagina < 50; pagina++) {
    const r = await leer(tabla, { sedeCol: false, columnas, filtros, orden: { columna: 'id' }, pagina, tamano: 1000 })
    if (r.error) throw new Error(msgError(r.error))
    todo.push(...r.data)
    if (r.data.length < 1000) break
  }
  return todo
}

async function cargarCatalogo() {
  const [prods, precios] = await Promise.all([
    leerTodo('productos', 'id,sku,nombre,codigo_barras,categoria,marca,modelo,color,talla,presentacion,iva_tipo'),
    leerTodo('precios', 'id,producto_id,precio,vigente_desde,vigente_hasta', { item_tipo: 'producto', sede_id: { is: null }, vigente_hasta: { is: null } }),
  ])
  const abierto = new Map(precios.map(p => [p.producto_id, p]))
  return { productos: prods.map(p => ({ ...p, precio: abierto.get(p.id)?.precio ?? null })), abierto }
}

// Descarga la plantilla como .xlsx (la misma librería que lee los archivos).
async function descargarPlantilla(nombre, plantilla) {
  const XLSX = await import('xlsx')
  const ws = XLSX.utils.aoa_to_sheet([plantilla.columnas, plantilla.ejemplo])
  ws['!cols'] = plantilla.columnas.map(c => ({ wch: Math.max(14, c.length + 2) }))
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Productos')
  XLSX.writeFile(wb, nombre)
}

const ETIQ = { crear: ['Alta', 'bd v'], actualizar: ['Actualiza', 'bd a'], sin_cambios: ['Sin cambios', 'bd m'], error: ['Error', 'bd r'] }
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const COLS_BASE = [
  columna('fila', 'Fila', f => f.n, { align: 'left' }),
  columna('id', 'ID producto', f => f.id),
  columna('resultado', 'Resultado', f => ETIQ[f.accion]?.[0] ?? f.accion),
]
const COLS_CAT = [...COLS_BASE,
  columna('nombre', 'Nombre', f => f.datos?.nombre),
  columna('codigo', 'Código de barras', f => f.datos?.codigo_barras ?? f.datos?.cambio?.codigo_barras),
  columna('precio', 'Precio', f => num(f.precio?.nuevo), { align: 'right' }),
  columna('detalle', 'Detalle', f => f.error ?? (f.avisos?.length ? 'Con aviso' : f.cambios?.length ? 'Con cambios' : null)),
]
const COLS_PRE = [...COLS_BASE,
  columna('nombre', 'Producto', f => f.nombre),
  columna('actual', 'Actual', f => num(f.actual), { align: 'right' }),
  columna('nuevo', 'Nuevo', f => num(f.nuevo), { align: 'right' }),
  columna('detalle', 'Detalle', f => f.error ?? (f.avisos?.length ? 'Con aviso' : f.cambios?.length ? 'Con cambios' : null)),
]
const Chip = ({ a }) => <span className={ETIQ[a][1]}>{ETIQ[a][0]}</span>

export default function ImportarProductos() {
  const [modo, setModo] = useState('catalogo')
  return (
    <div>
      <PageHeader titulo="Importar productos" subtitulo="Mantenga el catálogo con un archivo de Excel: dé de alta productos, corrija sus datos o actualice los precios de venta. La llave es el ID del producto." />
      <Tabs value={modo} onChange={setModo} items={[{ id: 'catalogo', label: 'Altas y cambios del catálogo' }, { id: 'precios', label: 'Actualizar precios de venta' }]} />
      <div style={{ paddingTop: 14 }}>
        {modo === 'catalogo' ? <Asistente key="c" modo="catalogo" /> : <Asistente key="p" modo="precios" />}
      </div>
    </div>
  )
}

function Asistente({ modo }) {
  const esCat = modo === 'catalogo'
  const { organizacion } = useApp()
  const { confirmar, dialogo } = useConfirmacion()
  const input = useRef(null)
  const [archivo, setArchivo] = useState(null)
  const [plan, setPlan] = useState(null)
  const [abierto, setAbierto] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [resultado, setResultado] = useState(null)
  const [soloProblemas, setSoloProblemas] = useState(false)

  const revisar = async f => {
    setPlan(null); setResultado(null); setArchivo(f); setOcupado(true)
    try {
      const { hojas } = await leerTabla(f)
      const hoja = hojas.find(h => h.filas.length) ?? hojas[0]
      if (!hoja || !hoja.filas.length) { toast.error('El archivo no tiene filas con datos.'); return }
      const cat = await cargarCatalogo()
      setAbierto(cat.abierto)
      const p = (esCat ? planearCatalogo : planearPrecios)(hoja.filas, hoja.columnas, cat.productos)
      if (p.faltan.length) { toast.error(`Falta la columna ${p.faltan.map(c => (c === 'id' ? '«ID producto»' : '«Precio de venta»')).join(' y ')} en el archivo.`); return }
      setPlan(p)
    } catch (e) { toast.error(`No se pudo leer el archivo: ${e.message}`) } finally { setOcupado(false) }
  }

  const aplicar = async () => {
    const hacer = plan.filas.filter(f => f.accion === 'crear' || f.accion === 'actualizar')
    if (!hacer.length) return
    const txt = esCat ? `${plan.resumen.crear} altas y ${plan.resumen.actualizar} actualizaciones` : `${hacer.length} precios de venta`
    if (!(await confirmar({ titulo: esCat ? 'Aplicar al catálogo' : 'Actualizar precios de venta', mensaje: `Se aplicarán ${txt}. ${plan.resumen.errores ? `Las ${plan.resumen.errores} filas con error NO se importan. ` : ''}Los precios anteriores quedan en el histórico de Catálogo y precios.`, textoConfirmar: 'Aplicar' }))) return
    setOcupado(true)
    const res = { ok: 0, fallas: [] }
    const nuevoPrecio = async (productoId, monto, motivo) => {
      const desde = fechaNuevoPrecio(abierto?.get(productoId), hoyISO())
      return insertar('precios', { item_tipo: 'producto', producto_id: productoId, vigente_desde: desde, precio: monto, tipo_precio: 'fijo', motivo })
    }
    for (const f of hacer) {
      try {
        let r
        if (modo === 'precios') r = await nuevoPrecio(f.productoId, f.nuevo, 'Actualización por importación de Excel')
        else if (f.accion === 'crear') {
          r = await insertar('productos', { ...f.datos, tipo: 'venta', estado: 'activo', origen: 'importacion_excel' })
          if (!r.error && f.precio) { const pr = await insertar('precios', { item_tipo: 'producto', producto_id: r.data[0].id, vigente_desde: hoyISO(), precio: f.precio.nuevo, tipo_precio: 'fijo', motivo: 'Alta por importación de Excel' }); if (pr.error) r = pr }
        } else {
          r = Object.keys(f.datos.cambio).length ? await actualizar('productos', f.datos.id, f.datos.cambio) : { error: null }
          if (!r.error && f.precio) r = await nuevoPrecio(f.datos.id, f.precio.nuevo, 'Actualización por importación de Excel')
        }
        if (r.error) res.fallas.push(`Fila ${f.n} (${f.id}): ${msgError(r.error)}`); else res.ok++
      } catch (e) { res.fallas.push(`Fila ${f.n} (${f.id}): ${e.message}`) }
    }
    setOcupado(false); setResultado(res); setPlan(null); setArchivo(null); if (input.current) input.current.value = ''
    res.fallas.length ? toast.error(`${res.ok} aplicadas, ${res.fallas.length} con falla`) : toast.success(`${res.ok} filas aplicadas`)
  }

  const filas = useMemo(() => (plan ? plan.filas.filter(f => !soloProblemas || f.accion === 'error' || f.avisos?.length) : []), [plan, soloProblemas])
  const cols = esCat ? COLS_CAT : COLS_PRE
  const t = useTablaOrdenable(filas, cols)
  const plantilla = esCat ? PLANTILLA_CATALOGO : PLANTILLA_PRECIOS
  return (
    <div>
      {dialogo}
      <div className="card" style={{ padding: 14, marginBottom: 12 }}>
        <div style={{ fontSize: 13.5, marginBottom: 8 }}>
          {esCat
            ? <>Columnas: <b>ID producto</b> (obligatoria, es la llave y no se repite), <b>Nombre</b> (obligatorio en productos nuevos), Código de barras, Categoría, Marca, Modelo, Color, Talla y Precio de venta. Un producto cuyo ID ya existe se <b>actualiza</b> solo en las columnas que traigan valor; uno nuevo se <b>da de alta</b>. Si no trae código de barras se le genera un código interno único, y un código repetido se rechaza.</>
            : <>Columnas: <b>ID producto</b> y <b>Precio de venta</b> (con IVA incluido). Solo se actualizan productos que ya existen: un ID que no esté en el catálogo se marca como error y no crea nada. El precio anterior queda en el histórico.</>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn o" onClick={() => descargarPlantilla(esCat ? 'plantilla_catalogo_productos.xlsx' : 'plantilla_precios_venta.xlsx', plantilla)}><Download size={14} /> Descargar plantilla</button>
          <button className="btn" disabled={ocupado} onClick={() => input.current?.click()}><Upload size={14} /> {archivo ? 'Cambiar archivo' : 'Elegir archivo de Excel o CSV'}</button>
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={e => e.target.files?.[0] && revisar(e.target.files[0])} />
          {archivo && <span className="text-muted" style={{ alignSelf: 'center', fontSize: 13 }}><FileSpreadsheet size={14} style={{ verticalAlign: -2 }} /> {archivo.name}</span>}
        </div>
      </div>

      {ocupado && !plan && <div className="text-muted">Procesando…</div>}

      {resultado && (
        <div className="card" style={{ padding: 14, marginBottom: 12 }}>
          <div style={{ fontWeight: 600 }}><CheckCircle2 size={16} style={{ verticalAlign: -3, color: 'var(--green, #16a34a)' }} /> Importación terminada: {resultado.ok} filas aplicadas en {organizacion?.nombre ?? 'la clínica'}.</div>
          {resultado.fallas.length > 0 && <ul style={{ marginTop: 8, fontSize: 13 }}>{resultado.fallas.map((m, i) => <li key={i} className="text-red">{m}</li>)}</ul>}
        </div>
      )}

      {plan && (
        <>
          <div className="kpis" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginBottom: 12 }}>
            <KPICard title="Filas del archivo" value={plan.resumen.total} />
            {esCat && <KPICard title="Altas" value={plan.resumen.crear} />}
            <KPICard title={esCat ? 'Actualizaciones' : 'Precios a cambiar'} value={plan.resumen.actualizar} />
            <KPICard title="Sin cambios" value={plan.resumen.sin_cambios} />
            <KPICard title="Con error" value={plan.resumen.errores} />
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
            <button className="btn" disabled={ocupado || !(plan.resumen.crear + plan.resumen.actualizar)} onClick={aplicar}>{ocupado ? 'Aplicando…' : `Aplicar ${plan.resumen.crear + plan.resumen.actualizar} cambios`}</button>
            <label style={{ fontSize: 13 }}><input type="checkbox" checked={soloProblemas} onChange={e => setSoloProblemas(e.target.checked)} /> Ver solo errores y avisos</label>
            <LimpiarTabla tabla={t.tabla} />
          </div>
          <div className="tabla-wrap"><table>
            <thead><tr>{cols.map(c => <ThCol key={c.key} t={t} k={c.key} className={c.align === 'right' ? 'num' : undefined} />)}</tr></thead>
            <tbody>{t.visibles.map(f => (
              <tr key={f.n}>
                <td>{f.n}</td><td><code>{f.id}</code></td><td><Chip a={f.accion} /></td>
                {esCat
                  ? <><td>{f.datos?.nombre ?? '—'}</td><td>{f.datos?.codigo_barras ?? f.datos?.cambio?.codigo_barras ?? '—'}{f.generado && <span className="text-muted"> (generado)</span>}</td><td className="num">{f.precio ? moneda(f.precio.nuevo) : '—'}</td></>
                  : <><td>{f.nombre ?? '—'}</td><td className="num">{f.actual != null ? moneda(f.actual) : '—'}</td><td className="num">{f.nuevo != null ? moneda(f.nuevo) : '—'}</td></>}
                <td style={{ fontSize: 12.5 }}>
                  {f.error && <span className="text-red">{f.error}</span>}
                  {f.cambios?.length > 0 && <div>{f.cambios.join(' · ')}</div>}
                  {f.avisos?.map((a, i) => <div key={i} style={{ color: 'var(--amber, #b45309)' }}><AlertTriangle size={12} style={{ verticalAlign: -1 }} /> {a}</div>)}
                </td>
              </tr>))}
              {!t.visibles.length && <tr><td colSpan={7} className="text-muted">Nada que mostrar con este filtro.</td></tr>}
            </tbody>
          </table></div>
        </>
      )}
    </div>
  )
}
