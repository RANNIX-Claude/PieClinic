// Inventario móvil · REVISIÓN (Administración y supervisión): arrancar el conteo en todas las sucursales, ligas por sucursal, personas por aprobar,
// avance por sucursal, precios propuestos y reportes de venta. La existencia entra al inventario con «Aprobar conteo» (Conteo inicial), no aquí.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Link2, Copy, MessageCircle, Check, X, Play, AlertTriangle } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { resumenSucursal, totalesAvance, enlaceRegistro, ESTADO_VENTA, CRUCE_FOLIO, filtrarLevantamiento, tieneInconsistencia, inconsistenciasDe } from '../../../lib/plataforma/inventarioMovil'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { useConfirmacion } from '../../../components/ui/ConfirmDialog'
import { msgError } from './comun'
import FichaCapturaMovil from './FichaCapturaMovil'
import DiferenciaCapturasPrecio from './DiferenciaCapturasPrecio'
import { diferenciasDeCaptura } from '../../../lib/plataforma/diferenciaCapturas'

const PESTAÑAS = [['avance', 'Avance'], ['personas', 'Personas'], ['ligas', 'Ligas'], ['levantamiento', 'Levantamiento'], ['difprecio', 'Diferencia de capturas'], ['precios', 'Precios'], ['ventas', 'Ventas']]
const fechaCorta = v => (v ? new Date(v).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')

function Barra({ pct, color = 'var(--primary, #1B3F7A)' }) {
  return <div style={{ background: '#e5e7eb', borderRadius: 6, height: 10, overflow: 'hidden' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%`, height: '100%', background: color }} /></div>
}

export default function InventarioMovilAdmin() {
  const esAdmin = usePermiso('inventario.autorizar')
  const { confirmar, dialogo } = useConfirmacion()
  const [params, setParams] = useSearchParams()
  const [tab, setTabEstado] = useState(() => params.get('tab') || 'avance')
  const setTab = k => { setTabEstado(k); const p = new URLSearchParams(params); p.set('tab', k); setParams(p, { replace: true }) }
  const [avance, setAvance] = useState(null)
  const [personas, setPersonas] = useState([])
  const [personal, setPersonal] = useState([])    // usuarios existentes que se pueden habilitar a contar
  const [eleg, setEleg] = useState({})            // perfil_id → sucursal elegida en pantalla
  const [precios, setPrecios] = useState([])
  const [ventas, setVentas] = useState([])
  const [ligas, setLigas] = useState({})      // sede_id → { token, expira_en } (el token solo se ve al crearla)
  const [ciego, setCiego] = useState(false)
  const [sel, setSel] = useState([])
  const [ocupado, setOcupado] = useState(false)
  const [lev, setLev] = useState([])
  const [levSede, setLevSede] = useState('')
  const [levQ, setLevQ] = useState('')
  const [levRevisar, setLevRevisar] = useState(() => params.get('revisar') || '')   // '' · inconsistencia · precio · nuevo
  const [ficha, setFicha] = useState(null)

  const cargar = useCallback(async () => {
    const [a, p, pl, pr, v, lv] = await Promise.all([rpc('invm_avance'), esAdmin ? rpc('invm_pendientes') : { data: [] }, esAdmin ? rpc('invm_personal') : { data: [] }, rpc('invm_precios_lista', { p_estado: 'pendiente' }), rpc('invm_ventas_lista', { p_estado: null }), rpc('invm_levantamiento', { p_sede: null, p_limite: 2000 })])
    if (a.error) toast.error(msgError(a.error))
    setAvance(a.data ?? []); setPersonas(p.data ?? []); setPersonal(pl.data ?? []); setPrecios(pr.data ?? []); setVentas(v.data ?? []); setLev(lv.data ?? [])
  }, [esAdmin])
  useEffect(() => { cargar() }, [cargar])

  const tot = useMemo(() => totalesAvance(avance), [avance])
  const correr = async (fn, ok) => { setOcupado(true); try { const r = await fn(); if (r?.error) throw new Error(msgError(r.error)); if (ok) toast.success(typeof ok === 'function' ? ok(r.data) : ok); await cargar(); return r } catch (e) { toast.error(e.message) } finally { setOcupado(false) } }

  const arrancar = async () => {
    if (!(await confirmar({ titulo: 'Abrir el conteo en todas las sucursales', mensaje: `Se abre el conteo inicial de las sucursales que no lo tengan, SIN cortar las ventas${ciego ? ' y a ciegas (no verán lo registrado)' : ''}. ¿Continuar?`, textoConfirmar: 'Abrir conteo' }))) return
    await correr(() => rpc('invm_arrancar', { p_ciego: ciego }), d => `Conteos abiertos: ${d.abiertos} (ya estaban: ${d.ya_abiertos})`)
  }
  const crearLiga = async sede => {
    const r = await correr(() => rpc('invm_liga_crear', { p_sede: sede.sede_id, p_dias: 7 }))
    if (r?.data) setLigas(l => ({ ...l, [sede.sede_id]: r.data }))
  }
  const urlLiga = t => enlaceRegistro(window.location.origin, t)
  const copiar = async t => { try { await navigator.clipboard.writeText(urlLiga(t)); toast.success('Liga copiada') } catch { toast.error('No se pudo copiar') } }
  const whatsapp = (sede, t) => window.open(`https://wa.me/?text=${encodeURIComponent(`Hola, para contar el inventario de ${sede} regístrate aquí: ${urlLiga(t)}`)}`, '_blank', 'noopener')
  const verFoto = async path => { const u = await urlFirmada(BUCKETS.invMovil, path, 300); if (u) window.open(u, '_blank', 'noopener'); else toast.error('No se pudo abrir la foto') }
  const levFiltrado = useMemo(() => filtrarLevantamiento(lev, { sede: levSede, q: levQ, revisar: levRevisar }), [lev, levSede, levQ, levRevisar])
  const levPorRevisar = useMemo(() => lev.filter(tieneInconsistencia).length, [lev])
  const levDifPrecio = useMemo(() => diferenciasDeCaptura(lev.filter(x => !x.autorizado)).length, [lev])
  const [difFilas, setDifFilas] = useState([])
  const exportarLev = () => {
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`
    const filas = [['Hora', 'Sucursal', 'Persona', 'Producto', 'SKU', 'Código', 'Piezas', 'Precio visto', 'Importe', 'Nuevo', 'Existencia sistema', 'No cuadra con la etiqueta'], ...levFiltrado.map(x => [x.hora, x.sede, x.persona, x.producto, x.sku, x.codigo, x.cantidad, x.precio_observado, x.importe, x.nuevo ? 'sí' : 'no', x.existencia_sistema, inconsistenciasDe(x.inconsistencias).map(i => i.mensaje || i.etiqueta).join(' | ')])]
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + filas.map(f => f.map(esc).join(',')).join('\n')], { type: 'text/csv' })); a.download = 'levantamiento_inventario.csv'; a.click()
  }
  const resolverPrecios = async aprobar => {
    if (!sel.length) return toast.error('Elige al menos un precio.')
    await correr(() => rpc('invm_precio_resolver', { p_ids: sel, p_aprobar: aprobar }), d => `${aprobar ? 'Aprobados' : 'Rechazados'}: ${d.resueltos}${d.con_error ? ` · con error: ${d.con_error}` : ''}`)
    setSel([])
  }

  if (!avance) return <div className="pagina"><LoadingSpinner /></div>
  return (
    <div className="pagina">
      <PageHeader titulo="Inventario móvil · revisión" subtitulo={`${tot.pctGeneral}% contado en las sucursales abiertas · ${tot.aprobadas}/${tot.sucursales} aprobadas · ${tot.preciosPendientes} precios por aprobar · ${tot.personasPendientes} personas por aprobar`}
        acciones={<Link className="btn ghost" to="/conteo-inicial">Aprobar conteo (inventario)</Link>} />
      <div role="tablist" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {PESTAÑAS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={`btn ${tab === k ? '' : 'ghost'}`} onClick={() => setTab(k)}>{t}{k === 'personas' && tot.personasPendientes ? ` (${tot.personasPendientes})` : ''}{k === 'precios' && precios.length ? ` (${precios.length})` : ''}{k === 'ventas' && ventas.some(v => v.estado === 'por_revisar') ? ' •' : ''}{k === 'levantamiento' && levPorRevisar ? ` (${levPorRevisar} por revisar)` : ''}{k === 'difprecio' && levDifPrecio ? ` (${levDifPrecio})` : ''}</button>)}
      </div>

      {tab === 'avance' && (<>
        {esAdmin && <div className="card" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
          <button className="btn" disabled={ocupado} onClick={arrancar}><Play size={16} style={{ verticalAlign: -3 }} /> Abrir conteo en todas las sucursales</button>
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={ciego} onChange={e => setCiego(e.target.checked)} /> Conteo a ciegas</label>
        </div>}
        <div style={{ display: 'grid', gap: 10 }}>
          {avance.map(f => { const r = resumenSucursal(f); return (
            <div key={f.sede_id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <b>{f.sede}</b>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>{r.sinConteo ? 'Sin conteo abierto' : r.aprobado ? 'Aprobado' : r.listo ? 'Listo para aprobar' : 'En captura'} · {r.personasActivas} personas{r.personasPendientes ? ` (+${r.personasPendientes} por aprobar)` : ''} · última captura {fechaCorta(f.ultima_captura)}</span>
              </div>
              {!r.sinConteo && <>
                <div style={{ fontSize: 12, margin: '8px 0 4px' }}>Contado: {f.contados}/{f.catalogo} ({r.pctContado}%) · faltan {r.faltan}</div><Barra pct={r.pctContado} />
                <div style={{ fontSize: 12, margin: '8px 0 4px' }}>Con foto: {f.con_foto}/{f.contados} ({r.pctFoto}%)</div><Barra pct={r.pctFoto} color="#F07A1A" />
                <div style={{ fontSize: 12, marginTop: 8, color: 'var(--muted)' }}>{r.nuevos} productos nuevos · {r.preciosPendientes} precios por aprobar</div>
              </>}
            </div>) })}
          {!avance.length && <div className="card"><EmptyState title="Sin sucursales" description="No hay sucursales en la clínica." /></div>}
        </div>
      </>)}

      {tab === 'personas' && (<>
        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 4px 10px' }}>Cada cuenta cuenta SOLO en la sucursal que le asignes aquí (inventario inicial). Sin sucursal asignada no puede contar ni reportar ventas.</p>
        <div style={{ display: 'grid', gap: 8 }}>
          {!personas.length ? <div className="card"><EmptyState title="Nadie se ha registrado" description="Manda las ligas desde la pestaña Ligas (una por sucursal)." /></div> : personas.map(p => {
            const sedeElegida = eleg[p.id] ?? p.sede_id ?? ''
            return (
            <div key={p.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div><b>{p.nombre}</b> · <span style={{ color: p.sede ? 'inherit' : 'var(--red)' }}>{p.sede ?? 'SIN SUCURSAL'}</span><div style={{ fontSize: 12, color: 'var(--muted)' }}>{p.email} · {p.telefono || 'sin teléfono'} · {p.activo ? 'activo' : 'pendiente'} · {fechaCorta(p.creado)}</div></div>
              {esAdmin && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <select aria-label={`Sucursal de ${p.nombre}`} value={sedeElegida} onChange={e => setEleg({ ...eleg, [p.id]: e.target.value })}>
                  <option value="">Elige sucursal…</option>{avance.map(f => <option key={f.sede_id} value={f.sede_id}>{f.sede}</option>)}
                </select>
                {!p.activo && <button className="btn" disabled={ocupado || !sedeElegida} onClick={() => correr(() => rpc('invm_usuario_resolver', { p_perfil: p.id, p_aprobar: true, p_sede: sedeElegida }), 'Aprobada y asignada')}><Check size={16} /> Aprobar</button>}
                {p.activo && sedeElegida && sedeElegida !== p.sede_id && <button className="btn" disabled={ocupado} onClick={() => correr(() => rpc('invm_asignar_sede', { p_perfil: p.id, p_sede: sedeElegida }), 'Sucursal cambiada')}>Cambiar sucursal</button>}
                <button className="btn ghost" disabled={ocupado} onClick={() => correr(() => rpc('invm_usuario_resolver', { p_perfil: p.id, p_aprobar: false }), p.activo ? 'Desactivada' : 'Rechazada')}><X size={16} /> {p.activo ? 'Desactivar' : 'Rechazar'}</button>
              </div>}
            </div>) })}
        </div>
        {esAdmin && !!personal.length && <>
          <h3 style={{ margin: '18px 4px 8px', fontSize: 15 }}>Habilitar a un usuario que ya tiene cuenta</h3>
          <div style={{ display: 'grid', gap: 8 }}>
            {personal.map(u => { const sedeElegida = eleg[u.id] ?? u.sede_id ?? ''; return (
              <div key={u.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div><b>{u.nombre}</b> · {u.rol}<div style={{ fontSize: 12, color: u.sede ? 'var(--muted)' : 'var(--red)' }}>{u.sede ? `Cuenta en: ${u.sede}` : 'Sin sucursal asignada: no puede contar'}</div></div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select aria-label={`Sucursal de ${u.nombre}`} value={sedeElegida} onChange={e => setEleg({ ...eleg, [u.id]: e.target.value })}>
                    <option value="">Elige sucursal…</option>{avance.map(f => <option key={f.sede_id} value={f.sede_id}>{f.sede}</option>)}
                  </select>
                  <button className="btn" disabled={ocupado || !sedeElegida || sedeElegida === u.sede_id} onClick={() => correr(() => rpc('invm_asignar_sede', { p_perfil: u.id, p_sede: sedeElegida }), 'Sucursal asignada')}>Asignar</button>
                  {u.sede_id && <button className="btn ghost" disabled={ocupado} onClick={() => correr(() => rpc('invm_asignar_sede', { p_perfil: u.id, p_sede: null }), 'Asignación quitada')}>Quitar</button>}
                </div>
              </div>) })}
          </div>
        </>}
      </>)}

      {tab === 'ligas' && (
        <div style={{ display: 'grid', gap: 8 }}>
          {!esAdmin && <div className="card"><EmptyState title="Solo Administración" description="Las ligas las genera Administración." /></div>}
          {esAdmin && avance.map(f => { const l = ligas[f.sede_id]; return (
            <div key={f.sede_id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <b>{f.sede}</b>
                <button className="btn ghost" disabled={ocupado} onClick={() => crearLiga(f)}><Link2 size={16} style={{ verticalAlign: -3 }} /> {l ? 'Generar otra (revoca la anterior)' : 'Generar liga (7 días)'}</button>
              </div>
              {l && <div style={{ marginTop: 8 }}>
                <input readOnly value={urlLiga(l.token)} aria-label={`Liga de ${f.sede}`} onFocus={e => e.target.select()} style={{ width: '100%', padding: 8, fontSize: 12, border: '1px solid var(--border)', borderRadius: 6 }} />
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button className="btn" onClick={() => copiar(l.token)}><Copy size={16} /> Copiar</button>
                  <button className="btn ghost" onClick={() => whatsapp(f.sede, l.token)}><MessageCircle size={16} /> WhatsApp</button>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>Vence {fechaCorta(l.expira_en)}. Se muestra una sola vez: si la pierdes, genera otra.</div>
              </div>}
            </div>) })}
        </div>
      )}

      {tab === 'precios' && (<>
        {esAdmin && !!precios.length && <div className="card" style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn ghost" onClick={() => setSel(sel.length === precios.length ? [] : precios.map(p => p.id))}>{sel.length === precios.length ? 'Quitar selección' : 'Elegir todos'}</button>
          <button className="btn" disabled={ocupado || !sel.length} onClick={() => resolverPrecios(true)}>Aprobar ({sel.length})</button>
          <button className="btn ghost" disabled={ocupado || !sel.length} onClick={() => resolverPrecios(false)}>Rechazar</button>
        </div>}
        <div style={{ display: 'grid', gap: 8 }}>
          {!precios.length ? <div className="card"><EmptyState title="Sin precios por aprobar" description="Aquí caen los precios que ven los empleados en el anaquel." /></div> : precios.map(p => (
            <label key={p.id} className="card" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              {esAdmin && <input type="checkbox" checked={sel.includes(p.id)} onChange={() => setSel(s => (s.includes(p.id) ? s.filter(x => x !== p.id) : [...s, p.id]))} />}
              <div style={{ flex: 1 }}><b>{p.producto}</b>{p.provisional && <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--bd-a-fg)' }}>nuevo</span>}
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>{p.sede} · {p.por} · {fechaCorta(p.cuando)}</div></div>
              <div style={{ textAlign: 'right' }}><div style={{ fontWeight: 800 }}>{moneda(p.precio)}</div><div style={{ fontSize: 12, color: 'var(--muted)' }}>antes {p.precio_vigente != null ? moneda(p.precio_vigente) : 'sin precio'}</div></div>
            </label>))}
        </div>
      </>)}

      {tab === 'levantamiento' && (<>
        <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <select aria-label="Sucursal" value={levSede} onChange={e => setLevSede(e.target.value)}><option value="">Todas las sucursales</option>{avance.map(f => <option key={f.sede_id} value={f.sede_id}>{f.sede}</option>)}</select>
          <select aria-label="Qué revisar" value={levRevisar} onChange={e => setLevRevisar(e.target.value)}>
            <option value="">Todas las capturas</option>
            <option value="inconsistencia">No cuadra con la etiqueta ({levPorRevisar})</option>
            <option value="precio">Solo precio distinto a la etiqueta</option>
            <option value="nuevo">Solo productos nuevos</option>
          </select>
          <input aria-label="Buscar" placeholder="Buscar producto, código o persona" value={levQ} onChange={e => setLevQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>{levFiltrado.length} capturas · {levFiltrado.reduce((t, x) => t + (Number(x.importe) || 0), 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}</span>
          <button className="btn ghost" disabled={!levFiltrado.length} onClick={exportarLev}>Exportar CSV</button>
        </div>
        {!levFiltrado.length ? <div className="card"><EmptyState title="Sin capturas" description={levRevisar ? 'Ninguna captura cumple el filtro elegido.' : 'Aquí aparece lo que las sucursales van levantando, con la hora en que se guardó.'} /></div> : (
          <div className="card" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
              <thead><tr style={{ textAlign: 'left' }}><th>Hora</th><th>Sucursal</th><th>Producto</th><th>Piezas</th><th>Precio visto</th><th>Importe</th><th>Sistema</th><th>Persona</th><th></th></tr></thead>
              <tbody>{levFiltrado.map(x => (
                <tr key={x.id} style={{ borderTop: '1px solid var(--border, #e5e7eb)', cursor: 'pointer', background: tieneInconsistencia(x) ? '#fef2f2' : undefined }} onClick={() => setFicha(x)} title="Ver el registro y sus fotos">
                  <td>{fechaCorta(x.hora)}</td><td>{x.sede}</td>
                  <td>{x.producto}{x.nuevo && <b style={{ color: 'var(--bd-a-fg)', marginLeft: 6, fontSize: 11 }}>NUEVO</b>}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{x.sku || x.codigo || ''}</div><div>{tieneInconsistencia(x) ? <span style={{ color: '#b91c1c', fontWeight: 700, fontSize: 12 }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {inconsistenciasDe(x.inconsistencias).map(i => i.campo === 'precio' && i.capturado != null && i.esperado != null && !Number.isNaN(Number(i.capturado)) && !Number.isNaN(Number(i.esperado)) ?`Precio: ${moneda(Number(i.capturado))} vs etiqueta ${moneda(Number(i.esperado))}` : i.etiqueta).join(' · ') || 'No cuadra'}</span> : null}</div></td>
                  <td>{x.cantidad}</td><td>{x.precio_observado != null ? moneda(x.precio_observado) : '—'}</td><td>{x.importe != null ? moneda(x.importe) : '—'}</td><td>{x.existencia_sistema}</td><td>{x.persona}</td>
                  <td onClick={e => e.stopPropagation()}><button className="btn" onClick={() => setFicha(x)}>Ver</button>{x.foto_path && <button className="btn ghost" onClick={() => verFoto(x.foto_path)}>Foto</button>}{x.foto_atras_path && <button className="btn ghost" onClick={() => verFoto(x.foto_atras_path)}>Atrás</button>}{(x.modelo || x.talla || x.color) && <div className="hint" style={{ fontSize: 11 }}>{[x.modelo && `Mod. ${x.modelo}`, x.talla && `Talla ${x.talla}`, x.color].filter(Boolean).join(' · ')}</div>}</td>
                </tr>))}</tbody>
            </table>
          </div>)}
      </>)}

      {tab === 'difprecio' && <DiferenciaCapturasPrecio sedes={avance} esAdmin={esAdmin} onVer={setFicha} onFilas={setDifFilas} onCambio={cargar} />}

      {tab === 'ventas' && (
        <div style={{ display: 'grid', gap: 8 }}>
          {ventas.length > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>El folio se busca en las ventas de Caja: sucursal, estado y total del sistema.</span>
            <button className="btn ghost" disabled={ocupado || !ventas.some(v => v.estado !== 'conciliado' && v.cruce === 'encontrado' && v.nota_foto_path && v.ticket_foto_path && Number(v.monto_nota) === Number(v.monto_ticket))}
              onClick={() => correr(() => rpc('invm_ventas_conciliar_cuadradas'), n => `${n} reporte(s) conciliado(s)`)}>Conciliar las que cuadran</button>
          </div>}
          {!ventas.length ? <div className="card"><EmptyState title="Sin reportes de venta" description="Aquí llegan la nota a mano y el ticket que mandan las sucursales." /></div> : ventas.map(v => (
            <div key={v.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <div><b>{v.sede}</b> · folio {v.folio || '—'}<div style={{ fontSize: 12, color: 'var(--muted)' }}>nota {v.monto_nota != null ? moneda(v.monto_nota) : '—'} · ticket {v.monto_ticket != null ? moneda(v.monto_ticket) : '—'} · {v.por} · {fechaCorta(v.cuando)}{v.comentario ? ` · ${v.comentario}` : ''}</div>
                {v.cruce && <div style={{ fontSize: 12, fontWeight: 700, color: CRUCE_FOLIO[v.cruce]?.[1] ? 'var(--green)' : 'var(--bd-a-fg)' }}>
                  {CRUCE_FOLIO[v.cruce]?.[0] ?? v.cruce}{v.total_sistema != null ? ` · sistema ${moneda(v.total_sistema)}` : ''}{v.cruce === 'otra_sucursal' && v.sede_venta ? ` (${v.sede_venta})` : ''}</div>}</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: v.estado === 'por_revisar' ? 'var(--bd-a-fg)' : 'var(--muted)' }}>{ESTADO_VENTA[v.estado]}</span>
                {v.nota_foto_path && <button className="btn ghost" onClick={() => verFoto(v.nota_foto_path)}>Nota</button>}
                {v.ticket_foto_path && <button className="btn ghost" onClick={() => verFoto(v.ticket_foto_path)}>Ticket</button>}
                {v.estado !== 'conciliado' && <button className="btn" disabled={ocupado} onClick={() => correr(() => rpc('invm_venta_resolver', { p_id: v.id }), 'Conciliado')}>Conciliar</button>}
              </div>
            </div>))}
        </div>
      )}
      {ficha && <FichaCapturaMovil captura={ficha} lista={tab === 'difprecio' ? difFilas : levFiltrado} onCambiar={setFicha} onClose={() => setFicha(null)} />}
      {dialogo}
    </div>
  )
}
