// Reporte del mes › Detalle de notas: cada nota de venta del periodo (sucursal, fecha, folio, cliente, renglones, total, forma de pago,
// estado y foto), con búsqueda, filtro de estado, totales del universo filtrado y exportación. Lee nv_notas por RLS (de 1,000 en 1,000).
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Image as ImageIcon } from 'lucide-react'
import toast from 'react-hot-toast'
import KPICard from '../../../components/ui/KPICard'
import StatusBadge from '../../../components/ui/StatusBadge'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import MenuExportar from '../../../components/ui/MenuExportar'
import { leer } from '../../../lib/api'
import { moneda, fecha } from '../../../lib/formato'
import { BUCKETS, urlFirmada } from '../../../lib/urlFirmada'
import { diaSemana, ESTADO_NOTA, VARIANTE_NOTA } from '../../../lib/comercial/notasVenta'
import { normalizar } from '../../../lib/comercial/importarNotas'

const n = v => Number(v ?? 0)
const derecha = { textAlign: 'right' }
const POR_PAGINA = 100
const COLUMNAS = 'id,folio,cliente,total,pago_efectivo,pago_tarjeta,pago_transferencia,estado,modo,foto_path,sede_id,reporte_id,nota,' +
  'nv_reportes!inner(fecha),nv_renglones(orden,tipo,texto,cantidad,precio_unitario,importe,productos(nombre),servicios(nombre))'

const pago = x => [['Efectivo', x.pago_efectivo], ['Tarjeta', x.pago_tarjeta], ['Transf.', x.pago_transferencia]].filter(([, v]) => n(v) > 0)
const renglones = x => [...(x.nv_renglones ?? [])].sort((a, b) => a.orden - b.orden).map(g => ({ ...g, nombre: g.productos?.nombre ?? g.servicios?.nombre ?? g.texto ?? '' }))

export default function DetalleNotasMes({ desde, hasta, sede, sedes, titulo }) {
  const nav = useNavigate()
  const [notas, setNotas] = useState(null)
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState('')
  const [pagina, setPagina] = useState(0)

  useEffect(() => {
    let vivo = true
    setNotas(null); setPagina(0)
    ;(async () => {
      const todas = []
      for (let p = 0; ; p++) {
        const { data, error } = await leer('nv_notas', { sedeCol: false, columnas: COLUMNAS, pagina: p, tamano: 1000,
          filtros: { 'nv_reportes.fecha': { gte: desde, lte: hasta }, ...(sede ? { sede_id: sede } : {}) }, orden: { columna: 'folio' } })
        if (error) { toast.error(error.message); break }
        todas.push(...data)
        if (data.length < 1000) break
      }
      if (vivo) setNotas(todas.map(x => ({ ...x, fecha: x.nv_reportes?.fecha, sede: sedes.find(s => s.id === x.sede_id)?.nombre ?? '—', reng: renglones(x) }))
        .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || a.sede.localeCompare(b.sede) || String(a.folio).localeCompare(String(b.folio))))
    })()
    return () => { vivo = false }
  }, [desde, hasta, sede, sedes])

  const filtradas = useMemo(() => {
    const t = normalizar(texto)
    return (notas ?? []).filter(x => (!estado || x.estado === estado) &&
      (!t || normalizar([x.folio, x.cliente, x.sede, ...x.reng.map(g => g.nombre)].join(' ')).includes(t)))
  }, [notas, texto, estado])
  const vigentes = filtradas.filter(x => x.estado !== 'anulada')
  const t = vigentes.reduce((m, x) => ({ total: m.total + n(x.total), ef: m.ef + n(x.pago_efectivo), ta: m.ta + n(x.pago_tarjeta), tr: m.tr + n(x.pago_transferencia), fotos: m.fotos + (x.foto_path ? 1 : 0) }), { total: 0, ef: 0, ta: 0, tr: 0, fotos: 0 })
  const pag = filtradas.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA)
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA))
  const exportar = () => ({
    columnas: ['Fecha', 'Sucursal', 'Folio', 'Cliente', 'Detalle', 'Total', 'Efectivo', 'Tarjeta', 'Transferencia', 'Estado', 'Foto'],
    filas: filtradas.map(x => [x.fecha, x.sede, x.folio, x.cliente ?? '', x.reng.map(g => `${n(g.cantidad)} x ${g.nombre} ${n(g.precio_unitario)}`).join(' | '),
      n(x.total), n(x.pago_efectivo), n(x.pago_tarjeta), n(x.pago_transferencia), ESTADO_NOTA[x.estado] ?? x.estado, x.foto_path ? 'Sí' : 'No']),
  })
  async function verFoto(ruta) {
    const u = await urlFirmada(BUCKETS.comprobantes, ruta, 900)
    if (u) window.open(u, '_blank', 'noopener'); else toast.error('No se pudo abrir la foto')
  }

  if (!notas) return <LoadingSpinner />
  return <>
    <div className="grid-kpis" style={{ marginBottom: 12 }}>
      <KPICard title="Notas" value={vigentes.length} subtitle={`${filtradas.length - vigentes.length} anulada(s) · ${t.fotos} con foto`} />
      <KPICard title="Total" value={moneda(t.total)} />
      <KPICard title="Efectivo" value={moneda(t.ef)} color="var(--green, #059669)" />
      <KPICard title="Tarjeta + transferencia" value={moneda(t.ta + t.tr)} subtitle={`Tarjeta ${moneda(t.ta)} · Transf. ${moneda(t.tr)}`} />
    </div>
    <div className="card">
      <div className="form-suelto" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
        <input value={texto} onChange={e => { setTexto(e.target.value); setPagina(0) }} placeholder="Buscar folio, cliente o producto" style={{ maxWidth: 300 }} aria-label="Buscar en las notas" />
        <select value={estado} onChange={e => { setEstado(e.target.value); setPagina(0) }} style={{ maxWidth: 220 }} aria-label="Estado de la nota">
          <option value="">Todos los estados</option>{Object.entries(ESTADO_NOTA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span style={{ fontSize: 12.5, color: 'var(--muted)', marginRight: 'auto' }}>{filtradas.length} nota(s)</span>
        <MenuExportar obtener={exportar} nombre="notas_detalle" entidad="nv_notas" titulo={`Detalle de notas · ${titulo}`} criterios={[sede ? sedes.find(s => s.id === sede)?.nombre : 'Todas las sucursales', texto, estado && ESTADO_NOTA[estado]].filter(Boolean).join(' · ')} deshabilitado={!filtradas.length} />
      </div>
      <div className="tabla-wrap"><table data-testid="tabla-detalle-notas">
        <thead><tr><th>Fecha</th><th>Sucursal</th><th>Folio</th><th>Detalle</th><th style={derecha}>Total</th><th>Pago</th><th>Estado</th><th>Foto</th></tr></thead>
        <tbody>{pag.map(x => (
          <tr key={x.id} style={{ opacity: x.estado === 'anulada' ? 0.55 : 1 }}>
            <td style={{ whiteSpace: 'nowrap' }}><a href="#" onClick={e => { e.preventDefault(); nav(`/notas-venta/${x.reporte_id}`) }}>{diaSemana(x.fecha)} {fecha(x.fecha)}</a></td>
            <td>{x.sede}</td>
            <td><b>{x.folio}</b>{x.cliente ? <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{x.cliente}</div> : null}</td>
            <td style={{ fontSize: 12.5 }}>{x.reng.map((g, i) => <div key={i}>{n(g.cantidad)} × {g.nombre}{g.tipo === 'otro' ? ' (otro)' : ''} <span style={{ color: 'var(--muted)' }}>{moneda(g.precio_unitario)}</span></div>)}</td>
            <td style={{ ...derecha, fontWeight: 600 }}>{moneda(x.total)}</td>
            <td style={{ fontSize: 12 }}>{pago(x).map(([f, v]) => <div key={f}>{f} {moneda(v)}</div>)}</td>
            <td><StatusBadge estado={x.estado} label={ESTADO_NOTA[x.estado]} variante={VARIANTE_NOTA[x.estado]} /></td>
            <td>{x.foto_path ? <button className="btn ghost sm" onClick={() => verFoto(x.foto_path)} aria-label={`Foto de la nota ${x.folio}`}><ImageIcon size={14} /> Ver</button> : <span style={{ color: 'var(--muted)', fontSize: 12 }}>—</span>}</td>
          </tr>))}</tbody>
      </table></div>
      {paginas > 1 && <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end', marginTop: 8 }}>
        <button className="btn o sm" disabled={pagina === 0} onClick={() => setPagina(p => p - 1)}>Anterior</button>
        <span style={{ fontSize: 12.5 }}>Página {pagina + 1} de {paginas}</span>
        <button className="btn o sm" disabled={pagina + 1 >= paginas} onClick={() => setPagina(p => p + 1)}>Siguiente</button></div>}
    </div>
  </>
}
