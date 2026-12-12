// Inventario inicial · versión MÓVIL para el propietario (administrador) y la supervisión (pedido del dueño, 2026-12-12).
//  · Avance: cuánto lleva capturado cada persona (Luis, Irma…), por sucursal; al tocar a una persona se entra a lo que registró y a la cédula de cada producto.
//  · Productos: lo capturado por sucursal con «Aplicar» (autoriza el producto: su existencia y su precio pasan a ser del inventario de esa sucursal y
//    ya aparecen al cobrar y al generar tickets) y «Aplicar sucursal» para autorizar todo lo que está listo de una vez. Solo Administración autoriza.
//  · Resumen: productos, piezas, por fabricante (marca) y por línea, de la sucursal elegida o de todas.
// Usa las funciones de la web (invm_avance, invm_resumen, invm_levantamiento, inventario_inicial_aplicar[_producto]); no hay lógica nueva de autorización.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ChevronRight, CheckCircle2, ArrowLeft } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { usePermiso } from '../../../lib/permisos'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { useConfirmacion } from '../../../components/ui/ConfirmDialog'
import ResumenCaptura, { Cifra } from '../../../components/inventarioMovil/ResumenCaptura.jsx'
import CedulaCaptura from '../../../components/inventarioMovil/CedulaCaptura.jsx'
import { useLectura, msgError } from './comun'

const num = v => Number(v ?? 0)
const sinAcentos = t => (t ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const cuando = t => (t ? new Date(t).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')
const CTL = { minHeight: 46, fontSize: 16, padding: '0 10px', border: '1.5px solid var(--border)', borderRadius: 8, background: '#fff' }
const TABS = [['avance', 'Avance'], ['productos', 'Productos'], ['resumen', 'Resumen']]

export default function InventarioInicialMovil() {
  const esAdmin = usePermiso('inventario.autorizar')
  const { confirmar, dialogo } = useConfirmacion()
  const [tab, setTab] = useState('avance')
  const [sede, setSede] = useState('')
  const [avance, setAvance] = useState(null)
  const [errAvance, setErrAvance] = useState(null)
  const [resumen, setResumen] = useState(null)
  const [cargandoRes, setCargandoRes] = useState(false)
  const [persona, setPersona] = useState(null)        // { id, nombre } a la que se le abre lo capturado
  const [capturas, setCapturas] = useState(null)
  const [cedula, setCedula] = useState(null)
  const [texto, setTexto] = useState('')
  const [pendientes, setPendientes] = useState(true)
  const [ocupado, setOcupado] = useState(null)
  const q = useLectura('inventario-inicial', 'prp_inventario_inicial', { sedeId: null, sedeCol: false, orden: [{ columna: 'sede_nombre' }, { columna: 'nombre' }], limite: 20000 })

  const cargarAvance = useCallback(async () => {
    const a = await rpc('invm_avance')
    if (a.error) { setErrAvance(msgError(a.error)); return }
    setAvance(a.data ?? []); setErrAvance(null)
  }, [])
  const cargarResumen = useCallback(async () => {
    setCargandoRes(true)
    const r = await rpc('invm_resumen', { p_sede: sede || null })
    setResumen(r.error ? { error: msgError(r.error) } : r.data); setCargandoRes(false)
  }, [sede])
  useEffect(() => { cargarAvance() }, [cargarAvance])
  useEffect(() => { cargarResumen() }, [cargarResumen])

  const abrirPersona = async p => {
    setPersona({ id: p.persona_id, nombre: p.persona }); setCapturas(null)
    const r = await rpc('invm_levantamiento', { p_sede: sede || null, p_limite: 2000 })
    if (r.error) { toast.error(msgError(r.error)); setPersona(null); return }
    setCapturas((r.data ?? []).filter(x => x.persona === p.persona))
  }

  const sedes = avance ?? []
  const filasSede = useMemo(() => q.filas.filter(f => !sede || f.sede_id === sede), [q.filas, sede])
  const productos = useMemo(() => {
    const t = sinAcentos(texto.trim())
    return filasSede.filter(f => (!pendientes || (f.conteo_estado !== 'autorizado' && !f.aplicado)) && (!t || sinAcentos(`${f.nombre} ${f.sku} ${f.codigo_barras} ${f.categoria} ${f.marca}`).includes(t)))
  }, [filasSede, texto, pendientes])
  const porAplicar = useMemo(() => filasSede.filter(f => f.conteo_estado !== 'autorizado' && !f.aplicado).length, [filasSede])

  const refrescar = async () => { await Promise.all([q.refrescar(), cargarAvance(), cargarResumen()]) }

  const aplicarProducto = async f => {
    const ok = await confirmar({
      titulo: `Autorizar «${f.nombre}»`,
      mensaje: `${f.sede_nombre}: la existencia queda en ${num(f.piezas)} pza(s) (hoy ${num(f.existencia_sistema)})${f.precio_propuesto != null && num(f.precio_propuesto) !== num(f.precio_vigente) ? ` y el precio de venta pasa a ${moneda(f.precio_propuesto)}` : ''}. Ya podrá cobrarse y salir en tickets.`,
      textoConfirmar: 'Autorizar producto',
    })
    if (!ok) return
    setOcupado(`${f.conteo_id}-${f.producto_id}`)
    try {
      const { data, error } = await rpc('inventario_inicial_aplicar_producto', { p_conteo: f.conteo_id, p_producto: f.producto_id })
      if (error) throw new Error(msgError(error))
      toast.success(`Autorizado: existencia ${num(data?.contado)}${data?.precio != null ? ` · precio ${moneda(data.precio)}` : ''}`)
      await refrescar()
    } catch (e) { toast.error(e.message) } finally { setOcupado(null) }
  }

  const aplicarSucursal = async s => {
    const ok = await confirmar({
      titulo: `Autorizar todo el inventario de ${s.sede}`,
      mensaje: 'Se aprueban los precios propuestos, se cierran las zonas de captura y la existencia entra al inventario de la sucursal. Después ya no se captura más ahí. Una sucursal con productos nuevos sin completar no se puede autorizar completa.',
      textoConfirmar: 'Autorizar sucursal',
    })
    if (!ok) return
    setOcupado(`sede-${s.sede_id}`)
    try {
      const { data, error } = await rpc('inventario_inicial_aplicar', { p_sede: s.sede_id })
      if (error) throw new Error(msgError(error))
      const r = (data?.sedes ?? [])[0]
      if (r?.estado === 'aplicada') toast.success(`${s.sede}: inventario autorizado`)
      else toast.error(r?.estado === 'bloqueada' ? `${s.sede}: ${[r.provisionales > 0 && `${r.provisionales} producto(s) nuevo(s) sin completar`, r.conflictos > 0 && `${r.conflictos} con precios distintos entre sucursales`].filter(Boolean).join(' · ') || 'bloqueada'}` : `${s.sede}: no se pudo autorizar${r?.error ? ` (${r.error})` : ''}`)
      await refrescar()
    } catch (e) { toast.error(e.message) } finally { setOcupado(null) }
  }

  if (!avance && !errAvance) return <div className="pagina"><LoadingSpinner /></div>
  if (errAvance) return <div className="pagina"><PageHeader titulo="Inventario inicial" /><div className="card"><EmptyState title="No se pudo cargar" description={errAvance} /></div></div>

  return (
    <div className="pagina">
      <PageHeader titulo="Inventario inicial" subtitulo="Avance de la captura por persona y por sucursal; autoriza lo capturado para que forme parte del inventario." />
      <div className="card" style={{ display: 'grid', gap: 10 }}>
        <select style={CTL} value={sede} onChange={e => { setSede(e.target.value); setPersona(null) }} aria-label="Sucursal">
          <option value="">Todas las sucursales</option>
          {sedes.map(s => <option key={s.sede_id} value={s.sede_id}>{s.sede}</option>)}
        </select>
        <div style={{ display: 'flex', gap: 6 }} role="tablist">
          {TABS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={`btn ${tab === k ? '' : 'ghost'}`} style={{ flex: 1, minHeight: 46 }} onClick={() => { setTab(k); setPersona(null) }}>{t}{k === 'productos' && porAplicar > 0 ? ` (${porAplicar})` : ''}</button>)}
        </div>
      </div>

      {tab === 'avance' && !persona && (<>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginTop: 12 }}>
          <Cifra titulo="Productos capturados" valor={resumen?.productos ?? '…'} />
          <Cifra titulo="Piezas" valor={resumen ? num(resumen.piezas).toLocaleString('es-MX') : '…'} />
          <Cifra titulo="Por autorizar" valor={porAplicar} aviso="productos" />
          <Cifra titulo="Autorizados" valor={resumen?.aplicados ?? '…'} aviso="ya son inventario" />
        </div>

        <h3 style={{ margin: '18px 4px 8px', fontSize: 15 }}>Quién ha capturado</h3>
        {resumen?.error ? <div className="card" style={{ color: 'var(--red)' }}>{resumen.error}</div>
          : !(resumen?.por_persona ?? []).length ? <div className="card"><EmptyState compacto title="Todavía nadie captura" description="Cuando alguien cuente, aparece aquí con su avance." /></div>
          : (
            <div style={{ display: 'grid', gap: 8 }}>
              {resumen.por_persona.map(p => (
                <button key={p.persona_id ?? p.persona} type="button" className="card" onClick={() => abrirPersona(p)} aria-label={`Ver lo que capturó ${p.persona}`}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, textAlign: 'left', cursor: 'pointer', width: '100%' }}>
                  <div style={{ minWidth: 0 }}>
                    <b style={{ fontSize: 16 }}>{p.persona}</b>
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}><b style={{ color: 'inherit' }}>{p.productos}</b> productos · {num(p.piezas).toLocaleString('es-MX')} pzas · {p.con_foto} con foto{p.nuevos ? ` · ${p.nuevos} nuevos` : ''}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>Última captura: {cuando(p.ultima)}</div>
                  </div>
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

        <h3 style={{ margin: '18px 4px 8px', fontSize: 15 }}>Por sucursal</h3>
        <div style={{ display: 'grid', gap: 8 }}>
          {sedes.filter(s => !sede || s.sede_id === sede).map(s => {
            const abierta = s.estado === 'borrador' || s.estado === 'capturado'
            return (
              <div key={s.sede_id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                  <b>{s.sede}</b>
                  <span style={{ fontSize: 12, color: s.estado === 'autorizado' ? '#15803d' : 'var(--muted)' }}>{s.conteo_id ? (abierta ? 'Por autorizar' : s.estado === 'autorizado' ? 'Autorizado' : s.estado) : 'Sin conteo abierto'}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 8px' }}>{num(s.contados)} productos contados de {num(s.catalogo)} del catálogo · {num(s.con_foto)} con foto · {num(s.nuevos)} nuevos · {num(s.personas_activas)} persona(s) activa(s){s.ultima_captura ? ` · última ${cuando(s.ultima_captura)}` : ''}</div>
                <div style={{ height: 8, background: 'var(--border)', borderRadius: 6, overflow: 'hidden' }}><div style={{ width: `${Math.min(100, num(s.catalogo) ? (100 * num(s.contados)) / num(s.catalogo) : 0)}%`, height: '100%', background: 'var(--accent)' }} /></div>
                {esAdmin && abierta && num(s.contados) > 0 && (
                  <button className="btn" style={{ marginTop: 10, minHeight: 46, width: '100%' }} disabled={ocupado != null} onClick={() => aplicarSucursal(s)}>{ocupado === `sede-${s.sede_id}` ? 'Autorizando…' : 'Autorizar toda la sucursal'}</button>
                )}
              </div>
            )
          })}
        </div>
        <div style={{ marginTop: 12, fontSize: 13 }}><Link to="/inventario-movil/admin">Personas, ligas y cierre de captura →</Link></div>
      </>)}

      {tab === 'avance' && persona && (
        <div style={{ marginTop: 12 }}>
          <button className="btn ghost" onClick={() => setPersona(null)} style={{ minHeight: 44 }}><ArrowLeft size={16} style={{ verticalAlign: -3 }} /> Volver al avance</button>
          <h3 style={{ margin: '12px 4px 8px', fontSize: 16 }}>Lo que capturó {persona.nombre}</h3>
          {!capturas ? <LoadingSpinner /> : !capturas.length ? <div className="card"><EmptyState compacto title="Sin registros" description="No hay capturas de esta persona en la sucursal elegida." /></div> : (
            <div style={{ display: 'grid', gap: 8 }}>
              {capturas.map(r => (
                <button key={r.id} type="button" className="card" onClick={() => setCedula({ ...r, provisional: r.nuevo, abierta: !r.autorizado })}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, textAlign: 'left', cursor: 'pointer', width: '100%' }}>
                  <div style={{ minWidth: 0 }}>
                    <b>{r.producto}</b>{r.nuevo && <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--bd-a-fg)' }}>nuevo</span>}{r.con_inconsistencia && <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, color: '#b45309' }}>⚠ inconsistencia</span>}
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{num(r.cantidad)} pzas{r.precio_observado != null ? ` · precio visto ${moneda(r.precio_observado)}` : ''}{r.talla ? ` · talla ${r.talla}` : ''} · {r.sede} · {cuando(r.hora)}{r.autorizado ? ' · autorizado' : ''}</div>
                  </div>
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'productos' && (
        <div style={{ marginTop: 12 }}>
          <div className="card" style={{ display: 'grid', gap: 8 }}>
            <input style={CTL} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar producto, SKU, código, marca o línea…" aria-label="Buscar producto" />
            <label style={{ fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={pendientes} onChange={e => setPendientes(e.target.checked)} style={{ width: 20, height: 20 }} /> Solo los que faltan por autorizar</label>
          </div>
          {q.error ? <div className="card" style={{ color: 'var(--red)', marginTop: 8 }}>{msgError(q.error)}</div> : q.cargando ? <LoadingSpinner /> : !productos.length
            ? <div className="card" style={{ marginTop: 8 }}><EmptyState compacto title="Nada por mostrar" description={pendientes ? 'No hay productos por autorizar con ese filtro.' : 'Sin resultados.'} /></div>
            : (
              <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                {productos.slice(0, 200).map(f => {
                  const clave = `${f.conteo_id}-${f.producto_id}`
                  const hecho = f.conteo_estado === 'autorizado' || f.aplicado
                  return (
                    <div key={clave} className="card">
                      <div style={{ fontWeight: 700 }}>{f.nombre}{f.producto_estado === 'provisional' ? ' · NUEVO' : ''}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{[f.sede_nombre, f.sku, f.marca, f.categoria].filter(Boolean).join(' · ')}</div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 14 }}><b>{num(f.piezas)}</b> pzas · {f.precio_aplicar != null ? moneda(f.precio_aplicar) : 'sin precio'}{f.precio_propuesto != null && num(f.precio_propuesto) !== num(f.precio_vigente) ? <span style={{ color: '#b45309', fontSize: 12 }}> (precio propuesto)</span> : null}</span>
                        {hecho ? <span style={{ color: '#15803d', fontSize: 13 }}><CheckCircle2 size={14} style={{ verticalAlign: -2 }} /> Autorizado</span>
                          : !esAdmin ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>Lo autoriza Administración</span>
                          : f.producto_estado === 'provisional' ? <Link className="btn ghost" style={{ minHeight: 44 }} to="/productos-provisionales">Completar para autorizar</Link>
                          : <button className="btn" style={{ minHeight: 44 }} disabled={ocupado != null} onClick={() => aplicarProducto(f)}>{ocupado === clave ? 'Autorizando…' : 'Autorizar'}</button>}
                      </div>
                    </div>
                  )
                })}
                {productos.length > 200 && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Se muestran los primeros 200 de {productos.length}; usa el buscador o elige una sucursal.</div>}
              </div>
            )}
        </div>
      )}

      {tab === 'resumen' && <div style={{ marginTop: 12 }}><ResumenCaptura datos={resumen?.error ? null : resumen} cargando={cargandoRes && !resumen} error={resumen?.error} /></div>}

      {cedula && <CedulaCaptura c={cedula} onCerrar={() => setCedula(null)} />}
      {dialogo}
    </div>
  )
}
