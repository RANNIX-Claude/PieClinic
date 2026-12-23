// Catálogo › «Por sucursal»: matriz de producto contra sucursal. Todas las sucursales caben a lo ancho en computadora. Cada renglón dice cómo se reparte el total de un producto entre las sucursales.
// Existencias de TODO el grupo y sin costos (inv_matriz_existencias, 560: misma regla que la consulta de producto). Si el ambiente aún no tiene
// esa función, usa las existencias que la base ya entrega a la persona (las de sus sucursales) y lo avisa.
import { useMemo } from 'react'
import { matrizExistencias, renglonesMatriz } from '../../../lib/plataforma/matrizExistencias'
import DataTable from '../../../components/ui/DataTable'
import { AvisoError } from './comun'

const qty = v => Number(v ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 2 })
const corto = s => s.replace(/^pie clinic\s+/i, '')

/** red = respuesta de inv_matriz_existencias: null (cargando) · { sedes, filas } · { error }. Con setPedir (consulta de inventario) agrega
 *  la columna «Solicitar» (pedir = { producto_id: cantidad }) y pone primero la sucursal activa. La pide el catálogo, que con ella también filtra y suma. */
export default function MatrizSucursales({ red, productos, sedesPropias, invPropio, cargando, criterios, onAbrir, sedeActivaId, pedir, setPedir }) {
  const parcial = !!red?.error
  const conDatos = useMemo(() => new Set(invPropio.map(i => i.sede_id)), [invPropio])
  const sedes = useMemo(() => {
    const l = parcial ? sedesPropias.filter(s => conDatos.has(s.id)) : red?.sedes ?? []
    return sedeActivaId ? [...l.filter(s => s.id === sedeActivaId), ...l.filter(s => s.id !== sedeActivaId)] : l
  }, [parcial, red, sedesPropias, conDatos, sedeActivaId])
  const matriz = useMemo(() => matrizExistencias(sedes, parcial ? invPropio : red?.filas), [sedes, parcial, invPropio, red])
  const r = useMemo(() => renglonesMatriz(productos, sedes, matriz), [productos, sedes, matriz])
  const cols = useMemo(() => [
    // SKU y código van debajo del nombre para dejarle el ancho a las sucursales; al exportar siguen siendo columnas aparte.
    { key: 'sku', label: 'SKU (ID)', soloExportar: true }, { key: 'codigo_barras', label: 'Código de barras', soloExportar: true },
    { key: 'nombre', label: 'Producto', clase: 'mz-prod', render: p => <>
      <span className="mz-nombre">{p.nombre}</span>
      <small className="mz-cod">{[...new Set([p.sku, p.codigo_barras].filter(Boolean))].join(' · ')}</small>
      {(p.talla || p.color) && <small className="mz-cod mz-movil">{[p.talla && `Talla ${p.talla}`, p.color].filter(Boolean).join(' · ')}</small>}</> },
    { key: 'talla', label: 'Talla', clase: 'mz-attr' }, { key: 'color', label: 'Color', clase: 'mz-attr' },
    ...(setPedir ? [{ key: 'pedir', label: 'Solicitar', align: 'center', clase: 'mz-pedir', sortable: false, exportar: false, render: p => <input type="number" min="0" inputMode="numeric" placeholder="0" value={pedir[p.id] ?? ''} aria-label={`Piezas a solicitar de ${p.sku}`}
        onWheel={e => e.currentTarget.blur()} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} onChange={e => { const v = e.target.value; setPedir(x => ({ ...x, [p.id]: v })) }} /> }] : []),
    // El total va antes que las sucursales: así se ve siempre y a su derecha queda cómo se reparte.
    { key: 'total', label: 'Total', align: 'center', clase: 'mz-total', valor: p => matriz.total[p.id] ?? 0, render: p => <b>{qty(matriz.total[p.id])}</b> },
    ...sedes.map(s => ({ key: `s_${s.id}`, label: corto(s.nombre), align: 'center', clase: `mz-sede${s.id === sedeActivaId ? ' mz-aqui' : ''}`, valor: p => matriz.porProducto[p.id]?.[s.id] ?? 0,
      render: p => { const v = matriz.porProducto[p.id]?.[s.id]; return v ? <b className={v < 0 ? 'mz-neg' : 'mz-hay'}>{qty(v)}</b> : <span className="mz-cero">0</span> } })),
  ], [sedes, matriz, pedir, setPedir, sedeActivaId])
  const totales = c => c.key === 'nombre' ? <b>Total de la consulta</b> : c.key === 'total' ? <b>{qty(r.piezas)}</b> : c.key.startsWith('s_') ? <b>{qty(r.porSede[c.key.slice(2)])}</b> : null

  return (<>
    {parcial && red.error.code === 'SIN_CONEXION' && <AvisoError error={red.error} />}
    {parcial && red.error.code !== 'SIN_CONEXION' && <div style={{ margin: '0 12px 10px', padding: '8px 12px', borderRadius: 8, background: '#fffbeb', color: '#92400e', fontSize: 13 }}>Por ahora solo se muestran las sucursales que tienes asignadas; el total no incluye a las demás.</div>}
    <div style={{ padding: '0 12px 10px', fontSize: 13 }}><b>{qty(r.piezas)}</b> piezas · <b>{r.filas.length.toLocaleString('es-MX')}</b> productos
      {r.sinPiezas > 0 && <span className="text-muted"> · {r.sinPiezas.toLocaleString('es-MX')} sin piezas en ninguna sucursal no se muestran</span>}</div>
    <DataTable clase="mz" filaTotales={totales} buscador={false} columnas={cols} filas={r.filas} cargando={cargando || red === null} criterios={criterios} exportarNombre="existencias_por_sucursal" onFila={onAbrir}
      vacio={{ title: 'Sin existencias', description: 'Ningún producto de la consulta tiene piezas en las sucursales.' }} />
  </>)
}
