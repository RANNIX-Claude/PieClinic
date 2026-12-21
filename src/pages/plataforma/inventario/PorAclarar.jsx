// Inventario inicial · POR ACLARAR (migración 501). Productos que se contaron pero no se pudieron resolver en el momento (sin precio, precio distinto entre
// sucursales, producto nuevo sin datos). Se marcan desde «Inventario inicial (consolidado)»; la sucursal se aplica sin ellos y aquí quedan a la vista hasta que
// Administración los resuelve: «Aplicar al inventario» (cuando ya tienen datos y precio) o «Descartar» (con nota). Solo consulta para la supervisión.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Search, CheckCircle2, HelpCircle } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda, fechaHora } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import { useConfirmacion } from '../../../components/ui/ConfirmDialog'
import { useLectura, msgError } from './comun'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const sinAcentos = t => (t ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const num = v => Number(v ?? 0)
const CTL = { border: '1px solid #d1d5db', borderRadius: 8, padding: '8px 10px', background: '#fff' }
export const MOTIVOS = { sin_precio: 'Sin precio', precio_distinto: 'Precio distinto entre sucursales', producto_nuevo: 'Producto nuevo sin datos', otro: 'Otro' }
const SITUACION = { pendiente: 'Por aclarar', aplicado: 'Aplicado', descartado: 'Descartado' }

const COLS = [
  columna('sede', 'Sucursal', f => f.sede_nombre), columna('producto', 'Producto', f => f.nombre),
  columna('piezas', 'Piezas', f => num(f.piezas), { align: 'right' }),
  columna('capturado', 'Precio capturado', f => (f.precio_capturado != null ? num(f.precio_capturado) : null), { align: 'right', texto: v => moneda(v) }),
  columna('catalogo', 'Precio catálogo', f => (f.precio_catalogo != null ? num(f.precio_catalogo) : null), { align: 'right', texto: v => moneda(v) }),
  columna('motivo', 'Motivo', f => MOTIVOS[f.motivo] ?? f.motivo), columna('marcado', 'Marcado', f => f.marcado_en, { texto: v => fechaHora(v) }),
  columna('situacion', 'Situación', f => SITUACION[f.estado] ?? f.estado),
]

export default function PorAclarar() {
  const esAdmin = usePermiso('inventario.autorizar')
  const { confirmar, dialogo } = useConfirmacion()
  const q = useLectura('inv-por-aclarar', 'prp_inv_por_aclarar', { sedeId: null, sedeCol: false, orden: [{ columna: 'marcado_en', asc: false }], limite: 5000 })
  const [texto, setTexto] = useState('')
  const [sede, setSede] = useState('')
  const [situacion, setSituacion] = useState('pendiente')   // pendiente | resueltos | todos
  const [ocupado, setOcupado] = useState(null)

  const sedes = useMemo(() => [...new Map(q.filas.map(f => [f.sede_id, f.sede_nombre])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'es')), [q.filas])
  const filas = useMemo(() => {
    const t = sinAcentos(texto.trim())
    return q.filas.filter(f => (!sede || f.sede_id === sede)
      && (situacion === 'todos' || (situacion === 'pendiente' ? f.estado === 'pendiente' : f.estado !== 'pendiente'))
      && (!t || sinAcentos(`${f.nombre} ${f.sku} ${f.codigo_barras} ${f.categoria} ${f.nota ?? ''}`).includes(t)))
  }, [q.filas, texto, sede, situacion])
  const t = useTablaOrdenable(filas, COLS)
  const pend = q.filas.filter(f => f.estado === 'pendiente')
  const piezasPend = pend.reduce((s, f) => s + num(f.piezas), 0)
  const valorPend = pend.reduce((s, f) => s + num(f.piezas) * num(f.precio_catalogo ?? f.precio_capturado), 0)
  const listos = pend.filter(f => f.listo).length

  const resolver = async (f, accion) => {
    let nota = null
    if (accion === 'descartar') {
      nota = await confirmar({ titulo: `Descartar «${f.nombre}»`, mensaje: `Las ${num(f.piezas)} pieza(s) de ${f.sede_nombre} NO entrarán al inventario. Escribe por qué.`, textoConfirmar: 'Descartar', peligro: true, pedirMotivo: true })
      if (!nota) return
    } else if (accion === 'aplicar') {
      const ok = await confirmar({ titulo: `Aplicar «${f.nombre}»`, mensaje: `Entran ${num(f.piezas)} pieza(s) al inventario de ${f.sede_nombre} a ${moneda(f.precio_catalogo)}.`, textoConfirmar: 'Aplicar al inventario' })
      if (!ok) return
    } else if (accion === 'quitar') {
      const ok = await confirmar({ titulo: `Quitar la marca de «${f.nombre}»`, mensaje: 'Vuelve a la lista normal de su sucursal y la vuelve a bloquear si le falta algo.', textoConfirmar: 'Quitar marca' })
      if (!ok) return
    }
    setOcupado(f.id)
    const { error } = await rpc('invm_por_aclarar_resolver', { p_id: f.id, p_accion: accion, p_nota: typeof nota === 'string' ? nota : null })
    setOcupado(null)
    if (error) return toast.error(msgError(error))
    toast.success(accion === 'aplicar' ? 'Aplicado al inventario' : accion === 'descartar' ? 'Descartado' : 'Marca quitada')
    q.refrescar()
  }

  if (q.error) return <div className="card" style={{ color: 'var(--red)' }}>{msgError(q.error)}</div>
  return (
    <div className="pagina">
      <PageHeader titulo="Por aclarar · inventario inicial"
        subtitulo="Productos que se contaron pero no se pudieron resolver (sin precio, precio distinto entre sucursales, producto nuevo sin datos). Su sucursal ya se aplicó sin ellos; aquí quedan a la vista hasta que se aclaren y entren al inventario, o se descarten." />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
        <KPICard title="Por aclarar" value={pend.length} subtitle={pend.length ? 'aún no están en el inventario' : 'nada pendiente'} />
        <KPICard title="Piezas fuera del inventario" value={piezasPend.toLocaleString('es-MX')} />
        <KPICard title="Valor a precio" value={moneda(valorPend)} subtitle="con el precio de catálogo o el capturado" />
        <KPICard title="Listos para aplicar" value={listos} subtitle="ya tienen datos y precio" />
      </div>
      <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
          <input aria-label="Buscar producto" placeholder="Buscar producto, SKU, código o nota…" value={texto} onChange={e => setTexto(e.target.value)} style={{ ...CTL, padding: '8px 10px 8px 32px', width: '100%' }} />
        </div>
        <select style={CTL} value={sede} onChange={e => setSede(e.target.value)} aria-label="Sucursal"><option value="">Todas las sucursales</option>{sedes.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
        <select style={CTL} value={situacion} onChange={e => setSituacion(e.target.value)} aria-label="Situación">
          <option value="pendiente">Por aclarar</option><option value="resueltos">Ya resueltos</option><option value="todos">Todos</option>
        </select>
        <LimpiarTabla tabla={t.tabla} />
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Para fijar precio, proveedor y categoría: <Link to="/inventario/diferencias-precios">Diferencias de precios</Link> · <Link to="/inventario/inicial">Inventario inicial</Link></span>
      </div>
      <div className="card" style={{ overflowX: 'auto' }}>
        {q.cargando ? 'Cargando…' : (
          <table className="tabla" style={{ width: '100%', minWidth: 980 }}>
            <thead><tr>{COLS.map(c => <ThCol key={c.key} t={t} k={c.key} />)}<th>Nota</th>{esAdmin && <th />}</tr></thead>
            <tbody>
              {t.visibles.map(f => (
                <tr key={f.id} style={f.estado === 'pendiente' ? undefined : { opacity: 0.75 }}>
                  <td>{f.sede_nombre}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.folio}</div></td>
                  <td><div style={{ fontWeight: 600 }}>{f.nombre}{f.producto_estado === 'provisional' ? ' · PROVISIONAL' : ''}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{[f.codigo_barras || f.sku, f.categoria].filter(Boolean).join(' · ')}</div></td>
                  <td style={{ textAlign: 'right' }}>{num(f.piezas)}</td>
                  <td style={{ textAlign: 'right' }}>{f.precio_capturado != null ? moneda(f.precio_capturado) : '—'}{f.en_conflicto ? <div style={{ fontSize: 11, color: '#b91c1c' }}>precios distintos</div> : null}</td>
                  <td style={{ textAlign: 'right' }}>{f.precio_catalogo != null ? moneda(f.precio_catalogo) : '—'}</td>
                  <td>{MOTIVOS[f.motivo] ?? f.motivo}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fechaHora(f.marcado_en)}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.marcado_por_nombre ?? ''}</div></td>
                  <td>{f.estado === 'pendiente'
                    ? <span style={{ color: '#b45309' }}><HelpCircle size={13} style={{ verticalAlign: -2 }} /> Por aclarar{f.listo ? <div style={{ fontSize: 11, color: '#15803d' }}>listo para aplicar</div> : <div style={{ fontSize: 11, color: 'var(--muted)' }}>{f.producto_estado === 'provisional' ? 'falta completar el producto' : f.en_conflicto ? 'falta decidir el precio' : 'falta precio'}</div>}</span>
                    : <span style={{ color: f.estado === 'aplicado' ? '#15803d' : 'var(--muted)' }}>{f.estado === 'aplicado' ? <CheckCircle2 size={13} style={{ verticalAlign: -2 }} /> : null} {SITUACION[f.estado]}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{fechaHora(f.resuelto_en)} · {f.resuelto_por_nombre ?? ''}</div></span>}</td>
                  <td style={{ fontSize: 12.5, maxWidth: 260 }}>{[f.nota, f.resuelto_nota].filter(Boolean).join(' → ') || '—'}</td>
                  {esAdmin && <td style={{ whiteSpace: 'nowrap' }}>{f.estado === 'pendiente' && <>
                    <button className="btn sm" disabled={ocupado === f.id || !f.listo} title={f.listo ? 'Lo contado entra al inventario de su sucursal' : 'Primero completa el producto y fija su precio'} onClick={() => resolver(f, 'aplicar')}>Aplicar al inventario</button>{' '}
                    <button className="btn sm o" disabled={ocupado === f.id} onClick={() => resolver(f, 'descartar')}>Descartar</button>
                    {!f.sucursal_aplicada && <>{' '}<button className="btn sm ghost" disabled={ocupado === f.id} onClick={() => resolver(f, 'quitar')}>Quitar marca</button></>}</>}</td>}
                </tr>))}
              {!t.visibles.length && <tr><td colSpan={COLS.length + 2}>{situacion === 'pendiente' ? 'Nada por aclarar.' : 'Sin resultados.'}</td></tr>}
            </tbody>
          </table>
        )}
      </div>
      {dialogo}
    </div>
  )
}
