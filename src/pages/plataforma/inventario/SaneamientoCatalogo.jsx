// Reporte de saneamiento del catálogo (un solo reporte, exportable por sección): sin precio, precio sospechoso, sin fotografía,
// códigos que no cumplen EAN-13 / UPC-A (con corrección sugerida), nombres con error ortográfico (con corrección sugerida),
// precios distintos entre sucursales y posibles duplicados. Lee inv_matriz_productos (migración 430); la lógica vive en
// src/lib/plataforma/saneamiento.js (con pruebas). Las correcciones se hacen en la Matriz o en la Validación de captura.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { reporteSaneamiento, grupoPrecio } from '../../../lib/plataforma/saneamiento'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import MenuExportar from '../../../components/ui/MenuExportar'
import { msgError } from './comun'
import DetalleDiferencia from './DetalleDiferencia'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const corto = n => String(n ?? '').replace(/^Pie Clinic\s*/i, '')

const SECCIONES = [
  { k: 'sinPrecio', t: 'Sin precio', d: 'No se venden en Caja hasta tener precio.' },
  { k: 'precioSospechoso', t: 'Precio sospechoso', d: 'Precio fuera del rango de su línea (p. ej. menos de $50 donde el promedio son cientos) o igual al número del modelo.' },
  { k: 'sinFoto', t: 'Sin fotografía', d: 'No se puede verificar nombre ni precio contra la etiqueta.' },
  { k: 'codigos', t: 'Código por confirmar', d: 'No cumple EAN-13 ni UPC-A (dígito de control). Se sugiere la corrección cuando es segura.' },
  { k: 'nombres', t: 'Nombre por corregir', d: 'Error ortográfico evidente, nombre en inglés o mayúsculas sostenidas.' },
  { k: 'discrepancias', t: 'Precios distintos', d: 'El precio es del producto: dos precios es siempre un error.' },
  { k: 'duplicados', t: 'Posibles duplicados', d: 'Sin código confiable y con nombre, marca y modelo parecidos. Los confirma una persona.' },
]

export default function SaneamientoCatalogo() {
  const { sedes } = useApp()
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState(null)
  const [todo, setTodo] = useState(false)
  const [abierta, setAbierta] = useState('sinPrecio')
  const [ver, setVer] = useState(null)   // producto cuyo registro / cédula está abierto (clic en el renglón)
  const cargar = async () => {
    setFilas(null)
    const { data, error: e } = await rpc('inv_matriz_productos', { p_todo: todo })
    if (e) setError(msgError(e)); else { setError(null); setFilas(data ?? []) }
  }
  useEffect(() => { cargar() }, [todo])   // eslint-disable-line react-hooks/exhaustive-deps
  const nombreSede = useMemo(() => Object.fromEntries((sedes ?? []).map(s => [s.id, corto(s.nombre)])), [sedes])
  const rep = useMemo(() => (filas ? reporteSaneamiento(filas) : null), [filas])

  const renglones = k => {
    if (!rep) return { columnas: [], filas: [] }
    const suc = f => (f.sedes ?? []).map(s => nombreSede[s.sede_id] ?? corto(s.sede)).join(', ')
    const base = f => [f.folio ?? f.id, f.codigo || f.sku || '', f.nombre, f.marca ?? '', grupoPrecio(f) ?? '', suc(f), f.creado_por ?? '']
    const cab = ['ID', 'Código', 'Nombre', 'Marca', 'Línea', 'Sucursales', 'Capturó']
    if (k === 'duplicados') return { columnas: ['Producto A', 'Código A', 'Producto B', 'Código B', 'Similitud %', 'Motivos'], filas: rep.duplicados.map(d => [d.a.nombre, d.a.codigo || '', d.b.nombre, d.b.codigo || '', d.puntos, d.motivos.join(' · ')]), prods: rep.duplicados.map(d => d.a) }
    const extra = { precioSospechoso: ['Precio', 'Motivo'], codigos: ['Problema', 'Corrección sugerida', 'Por qué'], nombres: ['Problema', 'Corrección sugerida'], discrepancias: ['Detalle'], sinPrecio: ['Detalle'], sinFoto: ['Detalle'] }[k]
    return {
      columnas: [...cab, ...extra],
      prods: rep[k].map(x => x.f),
      filas: rep[k].map(x => [...base(x.f), ...(k === 'precioSospechoso' ? [x.precio, x.detalle] : k === 'codigos' ? [x.detalle, x.sugerencia ?? '', x.motivo] : k === 'nombres' ? [x.detalle, x.sugerencia ?? ''] : [x.detalle])]),
    }
  }
  const todoJunto = () => {
    const columnas = ['Sección', 'ID', 'Código', 'Nombre', 'Marca', 'Línea', 'Sucursales', 'Capturó', 'Detalle', 'Corrección sugerida']
    const out = []
    for (const s of SECCIONES) {
      if (s.k === 'duplicados') { for (const d of rep.duplicados) out.push([s.t, '', d.a.codigo || '', `${d.a.nombre}  ⇄  ${d.b.nombre}`, '', '', '', '', `${d.puntos} % · ${d.motivos.join(' · ')}`, '']); continue }
      for (const x of rep[s.k]) { const f = x.f; out.push([s.t, f.folio ?? f.id, f.codigo || f.sku || '', f.nombre, f.marca ?? '', grupoPrecio(f) ?? '', (f.sedes ?? []).map(z => nombreSede[z.sede_id] ?? '').join(', '), f.creado_por ?? '', x.detalle + (x.precio ? ` (${moneda(x.precio)})` : ''), x.sugerencia ?? '']) }
    }
    return { columnas, filas: out }
  }

  // Las columnas cambian por sección: la llave lleva la sección para que un filtro no se aplique a la columna equivocada.
  const datos = useMemo(() => renglones(abierta), [rep, abierta, nombreSede])   // eslint-disable-line react-hooks/exhaustive-deps
  const filasTabla = useMemo(() => datos.filas.map((r, i) => ({ r, prod: datos.prods?.[i] })), [datos])
  const colsTabla = useMemo(() => datos.columnas.map((c, j) => columna(`${abierta}_${j}`, c, x => x.r[j], c === 'Precio' ? { align: 'right', texto: v => (typeof v === 'number' ? moneda(v) : String(v)) } : {})), [datos, abierta])
  const t = useTablaOrdenable(filasTabla, colsTabla)
  const limpiarTabla = t.tabla.limpiar
  useEffect(() => { limpiarTabla() }, [abierta, limpiarTabla])

  if (error) return <div className="card" style={{ color: 'var(--red)' }}>{error}</div>
  const sec = SECCIONES.find(s => s.k === abierta)
  return (
    <div className="pagina">
      <PageHeader titulo="Reporte de saneamiento del catálogo" subtitulo="Todo lo que hay que corregir en lo capturado, en un solo reporte. Dé clic en un renglón: abre la cédula con las fotografías y ahí mismo se corrige o elimina el registro." />
      <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={todo} onChange={e => setTodo(e.target.checked)} /> Todo el catálogo (también lo no capturado)</label>
        <button className="btn sm o" onClick={cargar}><RefreshCw size={14} /> Actualizar</button>
        <span style={{ flex: 1 }} />
        <Link className="btn sm o" to="/inventario/matriz">Ir a la Matriz de productos</Link>
        {rep && <MenuExportar obtener={todoJunto} nombre="saneamiento_catalogo" entidad="productos" titulo="Reporte de saneamiento del catálogo" etiqueta="Exportar todo" />}
      </div>
      {!rep ? <div className="card">Cargando…</div> : <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 12 }}>
          {SECCIONES.map(s => (
            <div key={s.k} onClick={() => setAbierta(s.k)} style={{ cursor: 'pointer', outline: abierta === s.k ? '2px solid var(--primary, #2563eb)' : undefined, borderRadius: 12 }}>
              <KPICard title={s.t} value={rep.resumen[s.k]} subtitle={`de ${rep.resumen.productos} productos`} />
            </div>))}
        </div>
        <div className="card">
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>{sec.t} ({t.tabla.hayCambios ? `${t.visibles.length} de ${datos.filas.length}` : datos.filas.length})</h3>
            <LimpiarTabla tabla={t.tabla} />
            <span style={{ fontSize: 13, color: 'var(--muted)', flex: 1 }}>{sec.d}</span>
            <MenuExportar obtener={() => datos} nombre={`saneamiento_${abierta}`} entidad="productos" titulo={`Saneamiento · ${sec.t}`} deshabilitado={!datos.filas.length} />
          </div>
          {!datos.filas.length ? <div style={{ textAlign: 'center', color: 'var(--muted)' }}>Nada que corregir en esta sección.</div> : (
            <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse' }}>
              <thead><tr style={{ textAlign: 'left' }}>{colsTabla.map(c => <ThCol key={c.key} t={t} k={c.key} />)}</tr></thead>
              <tbody>{t.visibles.slice(0, 500).map(({ r, prod }, i) => (
                <tr key={i} onClick={() => prod && setVer(prod)} title="Abrir la cédula con fotos para validar y corregir" style={{ borderTop: '1px solid var(--border, #e5e7eb)', verticalAlign: 'top', cursor: 'pointer' }}>
                  {r.map((v, j) => <td key={j} style={{ fontWeight: /Corrección/.test(datos.columnas[j]) ? 700 : undefined, color: /Corrección/.test(datos.columnas[j]) ? '#15803d' : undefined }}>{typeof v === 'number' && datos.columnas[j] === 'Precio' ? moneda(v) : String(v ?? '')}</td>)}
                </tr>))}
                {!t.visibles.length && <tr><td colSpan={colsTabla.length} style={{ color: 'var(--muted)', padding: 8 }}>Ningún renglón con esos filtros de columna.</td></tr>}</tbody>
            </table>{t.visibles.length > 500 && <div style={{ fontSize: 12, color: 'var(--muted)', padding: 8 }}>Se muestran 500 de {t.visibles.length}; la exportación lleva las {datos.filas.length}.</div>}</div>)}
        </div>
      </>}
      {ver && <DetalleDiferencia f={ver} sedesNombre={Object.fromEntries((sedes ?? []).map(s => [s.id, s.nombre]))} onCerrar={() => setVer(null)} onCorregido={() => { setVer(null); cargar() }} />}
    </div>
  )
}
