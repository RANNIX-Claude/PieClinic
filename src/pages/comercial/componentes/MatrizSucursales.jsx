// Catálogo › «Por sucursal»: matriz de producto contra sucursal. Cada renglón dice cómo se reparte el total de un producto entre las sucursales.
// Existencias de TODO el grupo y sin costos (inv_matriz_existencias, 560: misma regla que la consulta de producto). Si el ambiente aún no tiene
// esa función, usa las existencias que la base ya entrega a la persona (las de sus sucursales) y lo avisa.
import { useEffect, useMemo, useState } from 'react'
import { rpc } from '../../../lib/api'
import { matrizExistencias, renglonesMatriz } from '../../../lib/plataforma/matrizExistencias'
import DataTable from '../../../components/ui/DataTable'
import { AvisoError } from './comun'

const qty = v => Number(v ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 2 })
const corto = s => s.replace(/^pie clinic\s+/i, '')

export default function MatrizSucursales({ productos, sedesPropias, invPropio, cargando, criterios, onAbrir }) {
  const [red, setRed] = useState(null)   // { sedes, filas } | { error }
  useEffect(() => {
    let vivo = true
    rpc('inv_matriz_existencias').then(({ data, error }) => { if (vivo) setRed(error || !data ? { error: error ?? {} } : data) })
    return () => { vivo = false }
  }, [])
  const parcial = !!red?.error
  const conDatos = useMemo(() => new Set(invPropio.map(i => i.sede_id)), [invPropio])
  const sedes = useMemo(() => (parcial ? sedesPropias.filter(s => conDatos.has(s.id)) : red?.sedes ?? []), [parcial, red, sedesPropias, conDatos])
  const matriz = useMemo(() => matrizExistencias(sedes, parcial ? invPropio : red?.filas), [sedes, parcial, invPropio, red])
  const r = useMemo(() => renglonesMatriz(productos, sedes, matriz), [productos, sedes, matriz])
  const cols = useMemo(() => [
    { key: 'sku', label: 'SKU (ID)' }, { key: 'codigo_barras', label: 'Código de barras', render: p => p.codigo_barras ?? '—' },
    { key: 'nombre', label: 'Producto', anchoMin: 320 },
    // El total va antes que las sucursales: así se ve siempre y a su derecha queda cómo se reparte.
    { key: 'total', label: 'Total', align: 'right', valor: p => matriz.total[p.id] ?? 0, render: p => <b style={{ fontSize: 15 }}>{qty(matriz.total[p.id])}</b> },
    ...sedes.map(s => ({ key: `s_${s.id}`, label: corto(s.nombre), align: 'right', valor: p => matriz.porProducto[p.id]?.[s.id] ?? 0,
      render: p => { const v = matriz.porProducto[p.id]?.[s.id]; return v ? <b style={{ color: v < 0 ? 'var(--red)' : undefined }}>{qty(v)}</b> : <span style={{ color: 'var(--muted)' }}>—</span> } })),
  ], [sedes, matriz])

  return (<>
    {parcial && red.error.code === 'SIN_CONEXION' && <AvisoError error={red.error} />}
    {parcial && red.error.code !== 'SIN_CONEXION' && <div style={{ margin: '0 12px 10px', padding: '8px 12px', borderRadius: 8, background: '#fffbeb', color: '#92400e', fontSize: 13 }}>Por ahora solo se muestran las sucursales que tienes asignadas; el total no incluye a las demás.</div>}
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '0 12px 10px', fontSize: 13 }}>
      {sedes.map(s => <span key={s.id} style={{ border: '1px solid var(--border, #e5e5e5)', borderRadius: 8, padding: '4px 10px' }}>{corto(s.nombre)} <b>{qty(r.porSede[s.id])}</b></span>)}
      <span style={{ border: '2px solid var(--accent)', borderRadius: 8, padding: '3px 10px' }}>Total <b>{qty(r.piezas)}</b> piezas · {r.filas.length.toLocaleString('es-MX')} productos</span>
      {r.sinPiezas > 0 && <span style={{ color: 'var(--muted)', alignSelf: 'center' }}>{r.sinPiezas.toLocaleString('es-MX')} sin piezas en ninguna sucursal no se muestran</span>}
    </div>
    <DataTable buscador={false} columnas={cols} filas={r.filas} cargando={cargando || red === null} criterios={criterios} exportarNombre="existencias_por_sucursal" onFila={onAbrir}
      vacio={{ title: 'Sin existencias', description: 'Ningún producto de la consulta tiene piezas en las sucursales.' }} />
  </>)
}
