// Inventario móvil · REVISIÓN (Administración y supervisión): arrancar el conteo en todas las sucursales, ligas por sucursal, personas por aprobar,
// avance por sucursal, precios propuestos y reportes de venta. La existencia entra al inventario con «Aprobar conteo» (Conteo inicial), no aquí.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Link2, Copy, MessageCircle, Check, X, Play } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { urlFirmada, BUCKETS } from '../../../lib/urlFirmada'
import { resumenSucursal, totalesAvance, enlaceRegistro, ESTADO_VENTA } from '../../../lib/plataforma/inventarioMovil'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { useConfirmacion } from '../../../components/ui/ConfirmDialog'
import { msgError } from './comun'

const PESTAÑAS = [['avance', 'Avance'], ['personas', 'Personas'], ['ligas', 'Ligas'], ['precios', 'Precios'], ['ventas', 'Ventas']]
const fechaCorta = v => (v ? new Date(v).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')

function Barra({ pct, color = 'var(--primary, #1B3F7A)' }) {
  return <div style={{ background: '#e5e7eb', borderRadius: 6, height: 10, overflow: 'hidden' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%`, height: '100%', background: color }} /></div>
}

export default function InventarioMovilAdmin() {
  const esAdmin = usePermiso('inventario.autorizar')
  const { confirmar, dialogo } = useConfirmacion()
  const [tab, setTab] = useState('avance')
  const [avance, setAvance] = useState(null)
  const [personas, setPersonas] = useState([])
  const [precios, setPrecios] = useState([])
  const [ventas, setVentas] = useState([])
  const [ligas, setLigas] = useState({})      // sede_id → { token, expira_en } (el token solo se ve al crearla)
  const [ciego, setCiego] = useState(false)
  const [sel, setSel] = useState([])
  const [ocupado, setOcupado] = useState(false)

  const cargar = useCallback(async () => {
    const [a, p, pr, v] = await Promise.all([rpc('invm_avance'), esAdmin ? rpc('invm_pendientes') : { data: [] }, rpc('invm_precios_lista', { p_estado: 'pendiente' }), rpc('invm_ventas_lista', { p_estado: null })])
    if (a.error) toast.error(msgError(a.error))
    setAvance(a.data ?? []); setPersonas(p.data ?? []); setPrecios(pr.data ?? []); setVentas(v.data ?? [])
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
        {PESTAÑAS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={`btn ${tab === k ? '' : 'ghost'}`} onClick={() => setTab(k)}>{t}{k === 'personas' && tot.personasPendientes ? ` (${tot.personasPendientes})` : ''}{k === 'precios' && precios.length ? ` (${precios.length})` : ''}{k === 'ventas' && ventas.some(v => v.estado === 'por_revisar') ? ' •' : ''}</button>)}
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

      {tab === 'personas' && (
        <div style={{ display: 'grid', gap: 8 }}>
          {!personas.length ? <div className="card"><EmptyState title="Nadie se ha registrado" description="Manda las ligas desde la pestaña Ligas." /></div> : personas.map(p => (
            <div key={p.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div><b>{p.nombre}</b> · {p.sede}<div style={{ fontSize: 12, color: 'var(--muted)' }}>{p.email} · {p.telefono || 'sin teléfono'} · {p.activo ? 'activo' : 'pendiente'} · {fechaCorta(p.creado)}</div></div>
              {esAdmin && <div style={{ display: 'flex', gap: 6 }}>
                {!p.activo && <button className="btn" disabled={ocupado} onClick={() => correr(() => rpc('invm_usuario_resolver', { p_perfil: p.id, p_aprobar: true }), 'Aprobada')}><Check size={16} /> Aprobar</button>}
                <button className="btn ghost" disabled={ocupado} onClick={() => correr(() => rpc('invm_usuario_resolver', { p_perfil: p.id, p_aprobar: false }), p.activo ? 'Desactivada' : 'Rechazada')}><X size={16} /> {p.activo ? 'Desactivar' : 'Rechazar'}</button>
              </div>}
            </div>))}
        </div>
      )}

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

      {tab === 'ventas' && (
        <div style={{ display: 'grid', gap: 8 }}>
          {!ventas.length ? <div className="card"><EmptyState title="Sin reportes de venta" description="Aquí llegan la nota a mano y el ticket que mandan las sucursales." /></div> : ventas.map(v => (
            <div key={v.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <div><b>{v.sede}</b> · folio {v.folio || '—'}<div style={{ fontSize: 12, color: 'var(--muted)' }}>nota {v.monto_nota != null ? moneda(v.monto_nota) : '—'} · ticket {v.monto_ticket != null ? moneda(v.monto_ticket) : '—'} · {v.por} · {fechaCorta(v.cuando)}{v.comentario ? ` · ${v.comentario}` : ''}</div></div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: v.estado === 'por_revisar' ? 'var(--bd-a-fg)' : 'var(--muted)' }}>{ESTADO_VENTA[v.estado]}</span>
                {v.nota_foto_path && <button className="btn ghost" onClick={() => verFoto(v.nota_foto_path)}>Nota</button>}
                {v.ticket_foto_path && <button className="btn ghost" onClick={() => verFoto(v.ticket_foto_path)}>Ticket</button>}
                {v.estado !== 'conciliado' && <button className="btn" disabled={ocupado} onClick={() => correr(() => rpc('invm_venta_resolver', { p_id: v.id }), 'Conciliado')}>Conciliar</button>}
              </div>
            </div>))}
        </div>
      )}
      {dialogo}
    </div>
  )
}
