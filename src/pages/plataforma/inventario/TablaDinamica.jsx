// Tabla dinámica de productos (/inventario/tabla-dinamica): agrupa el catálogo por las variables principales —proveedor, fabricante,
// línea, tipo, zona del cuerpo, color, talla, comprado en nota, estatus, sucursal— con contador de productos, piezas y valor a precio de
// compra y de venta, para una sucursal o todas. Hasta dos agrupaciones en filas y una en columnas, como en Excel.
// Lógica en src/lib/plataforma/tablaDinamica.js. Costos: solo administrador y supervisor (inventario.ver_costos).
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import MenuExportar from '../../../components/ui/MenuExportar'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'
import { useApp } from '../../../context/AppContext'
import { leer } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { indexarCompras } from '../../../lib/comercial/comprasProducto'
import { aURL, CRITERIOS_VACIOS } from '../../../lib/comercial/criteriosProductos'
import { DIMENSIONES, NOMBRE_DIM, MEDIDAS, NOMBRE_MEDIDA, TIPO_MEDIDA, hechos, dinamica, precioCompra, criteriosCatalogo } from '../../../lib/plataforma/tablaDinamica'
import { msgError } from './comun'

// Lee una vista o tabla completa por páginas de 1,000 (límite del servidor). opcional = si falla (columna o tabla que no existe en ese ambiente), devuelve [].
async function leerTodo(vista, columnas, opcional = false) {
  const out = []
  for (let pagina = 0; pagina < 50; pagina++) {
    const r = await leer(vista, { sedeCol: false, columnas, orden: { columna: 'id' }, pagina, tamano: 1000 })
    if (r.error) { if (opcional) return []; throw r.error }
    out.push(...r.data)
    if (r.data.length < 1000) break
  }
  return out
}

function useDatos() {
  const { organizacion } = useApp()
  return useQuery({
    queryKey: ['tabla-dinamica', organizacion?.id],
    enabled: !!organizacion?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const [productos, zonas, tipos, nomTipos, inv, pp, provs, docs, ren] = await Promise.all([
        leerTodo('prp_productos', 'id,nombre,marca,categoria,color,talla,precio_lista,costo_promedio,estado'),
        leerTodo('productos', 'id,zona_cuerpo', true),
        leerTodo('productos', 'id,tipo_producto_id', true),
        leerTodo('tipos_producto', 'id,nombre', true),
        leerTodo('prp_inventario', 'id,producto_id,sede_id,existencia'),
        leerTodo('proveedor_productos', 'id,producto_id,proveedor_id,ultimo_costo,ultima_compra,updated_at', true),
        leerTodo('prp_proveedores', 'id,nombre', true),
        leerTodo('compras_documentos', 'id,folio,serie,fecha,proveedor_id,proveedor_texto', true),
        leerTodo('compras_renglones', 'id,producto_id,documento_id,cantidad,costo_unitario,importe', true),
      ])
      const zonaDe = Object.fromEntries(zonas.map(x => [x.id, x.zona_cuerpo]))
      const nomTipo = Object.fromEntries(nomTipos.map(t => [t.id, t.nombre]))
      const tipoDe = Object.fromEntries(tipos.map(x => [x.id, nomTipo[x.tipo_producto_id] ?? null]))
      const nomProv = Object.fromEntries(provs.map(p => [p.id, p.nombre]))
      // Proveedor actual y su último costo: la compra más reciente en proveedor_productos (misma regla que el catálogo).
      const ultimoProveedor = {}
      const clave = x => `${x.ultima_compra ?? ''}|${x.updated_at ?? ''}`
      for (const x of pp) if (nomProv[x.proveedor_id] && (!ultimoProveedor[x.producto_id] || clave(x) > clave(ultimoProveedor[x.producto_id]))) ultimoProveedor[x.producto_id] = x
      for (const k of Object.keys(ultimoProveedor)) ultimoProveedor[k] = { proveedor: nomProv[ultimoProveedor[k].proveedor_id], costo: ultimoProveedor[k].ultimo_costo }
      const comprasDe = indexarCompras(ren, docs.map(d => ({ ...d, proveedor: nomProv[d.proveedor_id] ?? d.proveedor_texto ?? '' })))
      return {
        productos: productos.map(p => ({ ...p, zona_cuerpo: zonaDe[p.id] ?? null, tipo_producto: tipoDe[p.id] ?? null })),
        inv, ultimoProveedor, comprasDe,
      }
    },
  })
}

const fmt = (k, v) => (v == null ? '—' : TIPO_MEDIDA[k] === 'moneda' ? moneda(v) : TIPO_MEDIDA[k] === 'pct' ? `${v.toLocaleString('es-MX')} %` : Number(v).toLocaleString('es-MX'))
const MEDIDAS_TABLA = ['productos', 'piezas', 'compra', 'venta', 'utilidad', 'margen']

export default function TablaDinamica() {
  const { sedes } = useApp()
  const q = useDatos()
  const [sede, setSede] = useState('')
  const [fila1, setFila1] = useState('linea')
  const [fila2, setFila2] = useState('')
  const [col, setCol] = useState('')
  const [medida, setMedida] = useState('piezas')
  const [soloExistencia, setSoloExistencia] = useState(true)
  const [activos, setActivos] = useState(true)

  const sedeNombre = useMemo(() => { const m = Object.fromEntries((sedes ?? []).map(s => [s.id, s.nombre])); return id => m[id] ?? 'Otra sucursal' }, [sedes])
  const filas = [fila1, fila2].filter(Boolean)
  const usaSucursal = filas.includes('sucursal') || col === 'sucursal'

  const res = useMemo(() => {
    if (!q.data) return null
    const { productos, inv, ultimoProveedor, comprasDe } = q.data
    const base = activos ? productos.filter(p => p.estado !== 'pausado') : productos
    const hs = hechos(base, inv, { sede: sede || null, porSucursal: usaSucursal, soloConExistencia: soloExistencia })
    const ctx = { proveedor: p => ultimoProveedor[p.id]?.proveedor, comprado: p => comprasDe.has(p.id), sedeNombre }
    return dinamica(hs, { filas, columna: col || null, ctx, costoDe: precioCompra({ comprasDe, ultimoProveedor }), ventaDe: p => (Number(p.precio_lista) > 0 ? Number(p.precio_lista) : null) })
  }, [q.data, sede, fila1, fila2, col, soloExistencia, activos, usaSucursal, sedeNombre]) // eslint-disable-line react-hooks/exhaustive-deps

  // Columnas de la tabla: las agrupaciones y luego las medidas (sin columna) o un valor de la medida por cada valor de la columna.
  const COLS = useMemo(() => {
    const cs = filas.map((k, i) => columna(`d${i}`, NOMBRE_DIM[k], f => f.claves[i]))
    if (!col) return [...cs, ...MEDIDAS_TABLA.map(m => columna(m, NOMBRE_MEDIDA[m], f => f.total[m], { texto: x => fmt(m, x) }))]
    return [...cs, ...(res?.columnas ?? []).map((c, i) => columna(`c${i}`, c, f => f.celdas[c]?.[medida] ?? null, { texto: x => fmt(medida, x) })), columna('total', 'Total', f => f.total[medida], { texto: x => fmt(medida, x) })]
  }, [fila1, fila2, col, medida, res?.columnas]) // eslint-disable-line react-hooks/exhaustive-deps
  const t = useTablaOrdenable(res?.filas ?? [], COLS)
  const vis = t.visibles

  // Totales de lo visible (respeta los filtros por columna).
  const totalVisible = useMemo(() => {
    const suma = (get, k) => { const v = vis.map(get).filter(x => x != null); return k === 'margen' ? null : v.reduce((a, b) => a + b, 0) }
    if (!col) { const o = Object.fromEntries(MEDIDAS_TABLA.map(m => [m, suma(f => f.total[m], m)])); const vc = suma(f => f.total.ventaConCosto); o.margen = vc > 0 ? Math.round(((vc - o.compra) / vc) * 1000) / 10 : null; o.productos = vis.length === res?.filas.length ? res?.total.productos : o.productos; return o }
    return Object.fromEntries([...(res?.columnas ?? []).map(c => [c, suma(f => f.celdas[c]?.[medida], medida)]), ['total', suma(f => f.total[medida], medida)]])
  }, [vis, col, medida, res])

  const exportar = () => ({ columnas: COLS.map(c => c.label), filas: vis.map(f => COLS.map(c => { const x = c.orden(f); return x ?? '' })) })
  const nombreUniverso = sede ? sedeNombre(sede) : 'Todas las sucursales'
  const verCatalogo = f => `/app/productos/catalogo?${new URLSearchParams(aURL({ ...CRITERIOS_VACIOS, ...criteriosCatalogo(filas, f.claves) })).toString()}`

  const Sel = ({ label, value, onChange, children }) => (
    <label className="field" style={{ margin: 0, minWidth: 170 }}><span style={{ fontSize: 12, color: 'var(--muted)' }}>{label}</span><select value={value} onChange={e => onChange(e.target.value)}>{children}</select></label>
  )
  const opcionesDim = (excluir = []) => DIMENSIONES.filter(([k]) => !excluir.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)

  return (
    <div className="pagina">
      <PageHeader titulo="Tabla dinámica de productos" subtitulo="Agrupa el catálogo por proveedor, fabricante, línea, tipo, zona del cuerpo, color o talla y ve cuántos productos, cuántas piezas y cuánto valen a precio de compra y de venta, en una sucursal o en todas." />

      <div className="card" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Sel label="Universo" value={sede} onChange={setSede}><option value="">Todas las sucursales</option>{(sedes ?? []).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</Sel>
        <Sel label="Agrupar filas por" value={fila1} onChange={v => { setFila1(v); if (v === fila2) setFila2(''); if (v === col) setCol('') }}>{opcionesDim()}</Sel>
        <Sel label="Y después por" value={fila2} onChange={v => { setFila2(v); if (v && v === col) setCol('') }}><option value="">(nada)</option>{opcionesDim([fila1])}</Sel>
        <Sel label="Columnas" value={col} onChange={setCol}><option value="">(medidas en columnas)</option>{opcionesDim([fila1, fila2])}</Sel>
        {col && <Sel label="Valor de las celdas" value={medida} onChange={setMedida}>{MEDIDAS.filter(([k]) => k !== 'margen').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Sel>}
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={soloExistencia} onChange={e => setSoloExistencia(e.target.checked)} /> Solo productos con piezas</label>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={activos} onChange={e => setActivos(e.target.checked)} /> Sin pausados</label>
        <LimpiarTabla tabla={t.tabla} />
        <MenuExportar obtener={exportar} nombre="tabla_dinamica_productos" titulo={`Tabla dinámica · ${filas.map(k => NOMBRE_DIM[k]).join(' › ')}${col ? ` × ${NOMBRE_DIM[col]}` : ''} · ${nombreUniverso}`} deshabilitado={!vis.length} />
      </div>

      {res && <div className="card" style={{ display: 'flex', gap: 22, flexWrap: 'wrap', fontSize: 13 }}>
        <span>Universo: <b>{nombreUniverso}</b></span>
        <span>Productos: <b>{res.total.productos.toLocaleString('es-MX')}</b></span>
        <span>Piezas: <b>{res.total.piezas.toLocaleString('es-MX')}</b></span>
        <span>A precio de compra: <b>{moneda(res.total.compra)}</b></span>
        <span>A precio de venta: <b>{moneda(res.total.venta)}</b></span>
        <span>Utilidad esperada (solo piezas con costo): <b>{res.total.utilidad == null ? '—' : moneda(res.total.utilidad)}</b>{res.total.margen != null && ` (${res.total.margen} %)`}</span>
        {res.total.sinCosto > 0 && <span style={{ color: '#b45309' }}>{res.total.sinCosto.toLocaleString('es-MX')} productos con piezas no tienen precio de compra (no suman al valor de compra)</span>}
      </div>}

      <div className="card" style={{ padding: 0, overflow: 'auto', maxHeight: '70vh' }}>
        {q.error && <p style={{ color: 'var(--danger)', padding: 12 }}>{msgError(q.error)}</p>}
        {q.isLoading && <p style={{ padding: 12 }}>Leyendo catálogo, existencias y compras…</p>}
        {res && <table className="tabla" style={{ fontSize: 13 }}>
          <thead style={{ position: 'sticky', top: 0, zIndex: 1, background: 'var(--card, #fff)' }}><tr>
            {COLS.map((c, i) => <ThCol key={c.key} t={t} k={c.key} style={i >= filas.length ? { textAlign: 'right' } : undefined} />)}
            <th />
          </tr></thead>
          <tbody>
            {vis.map(f => (
              <tr key={f.claves.join('|')}>
                {COLS.map((c, i) => <td key={c.key} style={i >= filas.length ? { textAlign: 'right', whiteSpace: 'nowrap', fontWeight: c.key === 'total' ? 600 : undefined } : undefined}>{i < filas.length ? f.claves[i] : c.valor(f) === '(vacío)' ? '—' : c.valor(f)}</td>)}
                <td>{!usaSucursal && <a href={verCatalogo(f)} target="_blank" rel="noreferrer" title="Ver estos productos en el Catálogo"><ExternalLink size={13} /></a>}</td>
              </tr>
            ))}
            {!vis.length && <tr><td colSpan={COLS.length + 1} style={{ color: 'var(--muted)' }}>No hay productos con este criterio.</td></tr>}
          </tbody>
          {vis.length > 0 && <tfoot><tr style={{ fontWeight: 700, background: 'var(--bg-soft, #f6f6f8)' }}>
            <td colSpan={filas.length}>Total{vis.length !== res.filas.length ? ' de lo filtrado' : ''} ({vis.length} grupos)</td>
            {(col ? [...res.columnas, 'total'] : MEDIDAS_TABLA).map(k => <td key={k} style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmt(col ? medida : k, totalVisible[k])}</td>)}
            <td />
          </tr></tfoot>}
        </table>}
      </div>
      {col && medida === 'productos' && <small style={{ color: 'var(--muted)' }}>Con productos en las celdas, el total de una fila cuenta cada producto una vez aunque esté en varias columnas (por ejemplo, en dos sucursales).</small>}
    </div>
  )
}
