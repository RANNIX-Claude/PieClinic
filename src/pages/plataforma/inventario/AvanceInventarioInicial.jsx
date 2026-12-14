// Tablero de avance del inventario inicial (pedido del dueño, 2026-12-14; migración 433, RPC inv_avance_tablero).
// Lo que los operarios van capturando con el celular, concentrado para dueños, gerente y supervisora:
//   · cifras: productos contados, capturas, piezas, monto a precio de venta, % con foto, personas, última captura
//   · avance por sucursal (barra contra el catálogo con semáforo, piezas y monto)
//   · curva de avance: barras de lo capturado cada día + línea del acumulado, por sucursal
//   · productividad por persona (barras horizontales coloreadas por sucursal) y su tabla con días, ritmo y última captura
//   · mapa de calor día × hora: cuándo se está capturando
// Se actualiza sola cada minuto. Clic en una sucursal o persona filtra todo el tablero.
import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { RefreshCw } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { moneda, fechaHora } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import MenuExportar from '../../../components/ui/MenuExportar'
import { filtrarSerie, totalesSerie, porPersona, curvaAvance, mapaCalor, avanceSucursal } from '../../../lib/plataforma/avanceInicial'
import { msgError } from './comun'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const COLORES = ['#6d28d9', '#0891b2', '#F07A1A', '#16a34a', '#db2777', '#ca8a04', '#2563eb', '#64748b']
const SEMAFORO = { verde: '#16a34a', ambar: '#d97706', rojo: '#dc2626', gris: '#9ca3af' }
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const METRICAS = { capturas: 'Capturas', piezas: 'Piezas', monto: 'Monto $' }
const corto = s => String(s ?? '').replace(/^Pie Clinic\s*/i, '')
const fmt = (m, v) => (m === 'monto' ? moneda(v) : Number(v ?? 0).toLocaleString('es-MX'))
const diaCorto = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', timeZone: 'UTC' })

function Barra({ pct, color }) {
  return <div style={{ height: 10, background: '#eef0f3', borderRadius: 6, overflow: 'hidden' }} role="progressbar" aria-valuenow={pct}>
    <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 6, transition: 'width .4s' }} /></div>
}

export default function AvanceInventarioInicial() {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [f, setF] = useState({ sede: '', persona: '', desde: '', hasta: '' })
  const [metrica, setMetrica] = useState('capturas')
  const cargar = async () => {
    const { data, error: e } = await rpc('inv_avance_tablero')
    if (e) setError(msgError(e)); else { setError(null); setDatos(data) }
  }
  useEffect(() => { cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t) }, [])

  const sedes = datos?.sedes ?? []
  const color = useMemo(() => Object.fromEntries(sedes.map((s, i) => [s.sede_id, COLORES[i % COLORES.length]])), [sedes])
  const nombre = useMemo(() => Object.fromEntries(sedes.map(s => [s.sede_id, corto(s.sede)])), [sedes])
  const serie = useMemo(() => filtrarSerie(datos?.serie, f), [datos, f])
  const tot = useMemo(() => totalesSerie(serie), [serie])
  const personas = useMemo(() => porPersona(serie), [serie])
  const todasPersonas = useMemo(() => porPersona(datos?.serie), [datos])
  const curva = useMemo(() => curvaAvance(serie, metrica), [serie, metrica])
  const calor = useMemo(() => mapaCalor(serie), [serie])
  const sedesConSerie = useMemo(() => [...new Set(serie.map(r => r.sede_id))], [serie])
  const verSedes = sedes.filter(s => !f.sede || s.sede_id === f.sede)
  const prodDistintos = verSedes.reduce((a, s) => a + Number(s.productos ?? 0), 0)
  const ultima = verSedes.map(s => s.ultima).filter(Boolean).sort().pop()
  const colsPersona = useMemo(() => [
    columna('persona', 'Persona', p => p.persona), columna('sede', 'Sucursal', p => nombre[p.sede_id]),
    columna('capturas', 'Capturas', p => Number(p.capturas), { align: 'right' }), columna('piezas', 'Piezas', p => Number(p.piezas), { align: 'right' }),
    columna('monto', 'Monto', p => Number(p.monto), { align: 'right', texto: v => moneda(v) }), columna('foto', 'Con foto', p => Number(p.pctFoto), { texto: v => `${v} %` }),
    columna('nuevos', 'Nuevos', p => Number(p.nuevos), { align: 'right' }), columna('inconsistencia', 'Inconsist.', p => Number(p.con_inconsistencia), { align: 'right' }),
    columna('dias', 'Días', p => Number(p.dias), { align: 'right' }), columna('porDia', 'Por día', p => Number(p.porDia), { align: 'right' }),
    columna('ultima', 'Última captura', p => p.ultima, { texto: v => `${diaCorto(String(v).slice(0, 10))} ${String(v).slice(11)}:00` }),
  ], [nombre])
  const tPer = useTablaOrdenable(personas, colsPersona)
  const fil = (k, v) => setF(o => ({ ...o, [k]: o[k] === v ? '' : v }))

  if (error) return <div className="card" style={{ color: 'var(--red)' }}>{error}</div>
  if (!datos) return <div className="card">Cargando…</div>
  const exportar = () => ({
    columnas: ['Persona', 'Sucursal', 'Capturas', 'Piezas', 'Monto', '% con foto', 'Nuevos', 'Con inconsistencia', 'Días', 'Capturas por día', 'Última captura'],
    filas: personas.map(p => [p.persona, nombre[p.sede_id] ?? '', p.capturas, p.piezas, p.monto, p.pctFoto, p.nuevos, p.con_inconsistencia, p.dias, p.porDia, p.ultima ? `${p.ultima}:00` : '']),
  })
  return (
    <div className="pagina">
      <PageHeader titulo="Avance del inventario inicial" subtitulo="Lo que los operarios van capturando con el celular, por sucursal y por persona. Se actualiza solo cada minuto; toque una sucursal o una persona para filtrar todo el tablero." />

      <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select aria-label="Sucursal" value={f.sede} onChange={e => setF(o => ({ ...o, sede: e.target.value }))}><option value="">Todas las sucursales</option>{sedes.map(s => <option key={s.sede_id} value={s.sede_id}>{corto(s.sede)}</option>)}</select>
        <select aria-label="Persona" value={f.persona} onChange={e => setF(o => ({ ...o, persona: e.target.value }))}><option value="">Todas las personas</option>{todasPersonas.map(p => <option key={p.persona_id ?? p.persona} value={p.persona_id ?? ''}>{p.persona}</option>)}</select>
        <label style={{ fontSize: 13 }}>Desde <input type="date" value={f.desde} onChange={e => setF(o => ({ ...o, desde: e.target.value }))} /></label>
        <label style={{ fontSize: 13 }}>Hasta <input type="date" value={f.hasta} onChange={e => setF(o => ({ ...o, hasta: e.target.value }))} /></label>
        {Object.values(f).some(Boolean) && <button className="btn sm o" onClick={() => setF({ sede: '', persona: '', desde: '', hasta: '' })}>Quitar filtros</button>}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Actualizado {fechaHora(datos.generado)}</span>
        <button className="btn sm o" onClick={cargar} title="Actualizar ahora"><RefreshCw size={14} /></button>
        <MenuExportar obtener={exportar} nombre="avance_inventario_inicial" entidad="personas" titulo="Avance del inventario inicial por persona" deshabilitado={!personas.length} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 12 }}>
        <KPICard title="Productos contados" value={prodDistintos.toLocaleString('es-MX')} subtitle={`de ${Number(datos.catalogo).toLocaleString('es-MX')} del catálogo`} />
        <KPICard title="Capturas" value={tot.capturas.toLocaleString('es-MX')} subtitle="registros hechos en el celular" />
        <KPICard title="Piezas" value={tot.piezas.toLocaleString('es-MX')} subtitle="contadas" />
        <KPICard title="Monto" value={moneda(tot.monto)} subtitle="a precio de venta" />
        <KPICard title="Con foto" value={`${tot.capturas ? Math.round((tot.con_foto / tot.capturas) * 100) : 0} %`} subtitle={`${tot.nuevos} productos nuevos`} />
        <KPICard title="Personas" value={personas.length} subtitle={ultima ? `última captura ${String(ultima).replace('T', ' ').slice(0, 16)}` : 'sin capturas'} />
      </div>

      <h3 style={{ margin: '4px 2px 8px' }}>Avance por sucursal</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10, marginBottom: 14 }}>
        {sedes.filter(s => Number(s.capturas) > 0).sort((x, y) => Number(y.productos) - Number(x.productos)).map(s => { const a = avanceSucursal(s, Number(datos.catalogo)); const sel = f.sede === s.sede_id; return (
          <button key={s.sede_id} className="card" onClick={() => fil('sede', s.sede_id)} style={{ textAlign: 'left', cursor: 'pointer', borderTop: `4px solid ${color[s.sede_id]}`, outline: sel ? `2px solid ${color[s.sede_id]}` : undefined, opacity: f.sede && !sel ? 0.55 : 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <b>{corto(s.sede)}</b>
              <span style={{ fontSize: 11, fontWeight: 700, color: Number(s.capturas) ? (s.captura_cerrada_en || s.estado === 'aprobado' ? SEMAFORO.verde : SEMAFORO.ambar) : SEMAFORO.gris }}>{!Number(s.capturas) ? 'SIN CAPTURA' : s.estado === 'aprobado' ? 'APLICADO' : s.captura_cerrada_en ? 'CAPTURA CERRADA' : 'EN CAPTURA'}</span>
            </div>
            <div style={{ fontSize: 26, fontWeight: 800, color: Number(s.capturas) ? color[s.sede_id] : SEMAFORO.gris, margin: '4px 0' }}>{Number(s.productos).toLocaleString('es-MX')} <span style={{ fontSize: 13, fontWeight: 600 }}>productos</span></div>
            <Barra pct={a.pct} color={color[s.sede_id]} />
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>{a.pct} % del catálogo ({Number(datos.catalogo).toLocaleString('es-MX')}): ninguna sucursal maneja todo</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginTop: 8, fontSize: 12.5 }}>
              <div><span style={{ color: 'var(--muted)' }}>Piezas</span><br /><b>{Number(s.piezas).toLocaleString('es-MX')}</b></div>
              <div><span style={{ color: 'var(--muted)' }}>Monto</span><br /><b>{moneda(s.monto)}</b></div>
              <div><span style={{ color: 'var(--muted)' }}>Con foto</span><br /><b>{a.pctFoto} %</b></div>
              <div><span style={{ color: 'var(--muted)' }}>Personas</span><br /><b>{s.personas}</b></div>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
              {Number(s.nuevos)} nuevos · {Number(s.precios_pendientes)} precios por aprobar{Number(s.con_inconsistencia) ? ` · ${s.con_inconsistencia} con inconsistencia` : ''}{Number(s.sin_precio) ? ` · ${s.sin_precio} sin precio` : ''}
              {s.ultima && <div>Última captura: {String(s.ultima).replace('T', ' ').slice(0, 16)}</div>}
            </div>
          </button>) })}
      </div>

      {sedes.some(s => !Number(s.capturas)) && <div style={{ fontSize: 12.5, color: 'var(--muted)', margin: '-6px 2px 14px' }}>
        Sin captura todavía: {sedes.filter(s => !Number(s.capturas)).map(s => corto(s.sede)).join(', ')}</div>}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
          <h3 style={{ margin: 0 }}>Curva de avance</h3>
          <span style={{ fontSize: 12.5, color: 'var(--muted)', flex: 1 }}>Barras: lo capturado cada día por sucursal · Línea: acumulado total</span>
          {Object.entries(METRICAS).map(([k, t]) => <button key={k} className={`btn sm${metrica === k ? '' : ' o'}`} onClick={() => setMetrica(k)}>{t}</button>)}
        </div>
        {!curva.length ? <div style={{ textAlign: 'center', color: 'var(--muted)', padding: 30 }}>Sin capturas en el periodo.</div> : (
          <div style={{ width: '100%', height: 320 }}><ResponsiveContainer>
            <ComposedChart data={curva} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="dia" tickFormatter={diaCorto} fontSize={11} />
              <YAxis yAxisId="d" fontSize={11} tickFormatter={v => (metrica === 'monto' ? `$${Math.round(v / 1000)}k` : v)} />
              <YAxis yAxisId="a" orientation="right" fontSize={11} tickFormatter={v => (metrica === 'monto' ? `$${Math.round(v / 1000)}k` : v)} />
              <Tooltip labelFormatter={diaCorto} formatter={(v, k) => [fmt(metrica, v), k]} />
              <Legend />
              {sedesConSerie.map(s => <Bar key={s} yAxisId="d" dataKey={`d_${s}`} name={nombre[s] ?? 'Sucursal'} stackId="dia" fill={color[s]} />)}
              <Line yAxisId="a" type="monotone" dataKey="acumulado" name="Acumulado" stroke="#111827" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer></div>)}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 14, marginBottom: 14 }}>
        <div className="card">
          <h3 style={{ margin: '0 0 6px' }}>Productividad por persona</h3>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>{METRICAS[metrica]} por persona; el color es su sucursal. Toque una barra para filtrar.</div>
          {!personas.length ? <div style={{ textAlign: 'center', color: 'var(--muted)', padding: 30 }}>Sin capturas.</div> : (
            <div style={{ width: '100%', height: Math.max(160, personas.length * 34 + 40) }}><ResponsiveContainer>
              <BarChart data={personas} layout="vertical" margin={{ top: 4, right: 30, left: 8, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" fontSize={11} tickFormatter={v => (metrica === 'monto' ? `$${Math.round(v / 1000)}k` : v)} />
                <YAxis type="category" dataKey="persona" width={140} fontSize={11.5} />
                <Tooltip formatter={v => fmt(metrica, v)} labelFormatter={(l, p) => `${l} · ${nombre[p?.[0]?.payload?.sede_id] ?? ''}`} />
                <Bar dataKey={metrica} name={METRICAS[metrica]} cursor="pointer" onClick={d => fil('persona', d.persona_id)} label={{ position: 'right', fontSize: 11, formatter: v => fmt(metrica, v) }}>
                  {personas.map(p => <Cell key={p.persona_id ?? p.persona} fill={color[p.sede_id] ?? '#64748b'} opacity={f.persona && f.persona !== p.persona_id ? 0.4 : 1} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer></div>)}
        </div>

        <div className="card">
          <h3 style={{ margin: '0 0 6px' }}>¿Cuándo se captura?</h3>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 8 }}>Capturas por día de la semana y hora (más oscuro = más capturas).</div>
          {!calor.horas.length ? <div style={{ textAlign: 'center', color: 'var(--muted)', padding: 30 }}>Sin capturas.</div> : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ borderCollapse: 'separate', borderSpacing: 2, fontSize: 10.5 }}>
                <thead><tr><th />{calor.horas.map(h => <th key={h} style={{ fontWeight: 400, color: 'var(--muted)', minWidth: 22 }}>{h}</th>)}</tr></thead>
                <tbody>{[1, 2, 3, 4, 5, 6, 0].map(d => (
                  <tr key={d}><th style={{ fontWeight: 600, textAlign: 'right', paddingRight: 4 }}>{DIAS[d]}</th>
                    {calor.horas.map(h => { const v = calor.celdas[`${d}-${h}`] ?? 0; const a = calor.max ? v / calor.max : 0; return (
                      <td key={h} title={`${DIAS[d]} ${h}:00 · ${v} capturas`} style={{ width: 22, height: 22, borderRadius: 4, textAlign: 'center', background: v ? `rgba(109,40,217,${0.12 + a * 0.88})` : '#f3f4f6', color: a > 0.5 ? '#fff' : '#374151' }}>{v || ''}</td>) })}
                  </tr>))}</tbody>
              </table>
            </div>)}
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}><h3 style={{ margin: 0 }}>Detalle por persona</h3><LimpiarTabla tabla={tPer.tabla} /></div>
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
          <thead><tr style={{ textAlign: 'left' }}>{colsPersona.map(c => <ThCol key={c.key} t={tPer} k={c.key} style={c.key === 'foto' ? { minWidth: 110 } : undefined} />)}</tr></thead>
          <tbody>{tPer.visibles.map(p => (
            <tr key={p.persona_id ?? p.persona} onClick={() => fil('persona', p.persona_id)} style={{ borderTop: '1px solid var(--border, #e5e7eb)', cursor: 'pointer', background: f.persona === p.persona_id ? 'rgba(109,40,217,.06)' : undefined }}>
              <td><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: color[p.sede_id] ?? '#64748b', marginRight: 6 }} /><b>{p.persona}</b></td>
              <td>{nombre[p.sede_id] ?? '—'}</td>
              <td style={{ textAlign: 'right' }}>{p.capturas.toLocaleString('es-MX')}</td>
              <td style={{ textAlign: 'right' }}>{p.piezas.toLocaleString('es-MX')}</td>
              <td style={{ textAlign: 'right' }}>{moneda(p.monto)}</td>
              <td><Barra pct={p.pctFoto} color={p.pctFoto >= 90 ? '#16a34a' : p.pctFoto >= 60 ? '#d97706' : '#dc2626'} /><span style={{ fontSize: 11 }}>{p.pctFoto} %</span></td>
              <td style={{ textAlign: 'right' }}>{p.nuevos}</td>
              <td style={{ textAlign: 'right', color: p.con_inconsistencia ? '#b91c1c' : undefined }}>{p.con_inconsistencia}</td>
              <td style={{ textAlign: 'right' }}>{p.dias}</td>
              <td style={{ textAlign: 'right' }}>{p.porDia}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{p.ultima ? `${diaCorto(p.ultima.slice(0, 10))} ${p.ultima.slice(11)}:00` : '—'}</td>
            </tr>))}</tbody>
        </table></div>
        {!tPer.visibles.length && <div style={{ textAlign: 'center', color: 'var(--muted)' }}>{personas.length ? 'Nadie con esos filtros de columna.' : 'Nadie ha capturado en el periodo.'}</div>}
      </div>
    </div>
  )
}
