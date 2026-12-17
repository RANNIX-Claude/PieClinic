// KIT TRACE › Tablero semanal del dueño: por sucursal cuántos kits se enviaron, recibieron, usaron y cobraron, cuáles se usaron sin cobro, cuáles no se localizan
// y cuánto dinero está en riesgo; las alertas de Kit Trace y el costo real del servicio (receta congelada de cada lote).
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { RefreshCw } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import Tabs from '../../../components/ui/Tabs'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { rpc } from '../../../lib/api'
import { fecha, fechaHora, moneda, porcentaje } from '../../../lib/formato'
import { semaforoSucursal, COLOR_SEMAFORO, totalesTablero, margenServicio } from '../../../lib/plataforma/kitTrace'
import { useCargar, msgError } from './comun'

const hoy = () => new Date().toLocaleDateString('en-CA')
const haceDias = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA') }

export default function KitTablero() {
  const [tab, setTab] = useState('tablero')
  const [desde, setDesde] = useState(haceDias(6))
  const [hasta, setHasta] = useState(hoy())
  const t = useCargar(() => rpc('kit_tablero', { p_desde: desde, p_hasta: hasta }), [desde, hasta])
  const c = useCargar(() => (tab === 'costo' ? rpc('kit_costo_servicio', { p_desde: desde, p_hasta: hasta }) : Promise.resolve({ data: null })), [tab, desde, hasta])
  const tot = useMemo(() => totalesTablero(t.data?.sucursales), [t.data])
  const evaluar = async () => {
    const { data, error } = await rpc('kit_alertas_evaluar_ahora', { p_que: 'todas' })
    if (error) return toast.error(msgError(error))
    toast.success(`Alertas evaluadas: ${data.kit_usado_sin_cobro} usado sin cobro · ${data.kit_cobro_sin_kit} cobro sin kit · ${data.kit_diferencia_arqueo} diferencia de arqueo`)
    t.recargar()
  }
  return (
    <div className="pagina">
      <PageHeader titulo="Kit Trace · Tablero del dueño" subtitulo="Qué kits salieron, se usaron y se cobraron en cada sucursal, y cuánto dinero está en riesgo."
        acciones={<button className="btn o" onClick={evaluar}><RefreshCw size={14} style={{ verticalAlign: -2 }} /> Evaluar alertas ahora</button>} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap', marginBottom: 10 }}>
        <label style={{ fontSize: 12 }}>Desde<br /><input type="date" value={desde} onChange={e => setDesde(e.target.value)} /></label>
        <label style={{ fontSize: 12 }}>Hasta<br /><input type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></label>
        <button className="btn o sm" onClick={() => { setDesde(haceDias(6)); setHasta(hoy()) }}>Esta semana</button>
        <button className="btn o sm" onClick={() => { setDesde(haceDias(29)); setHasta(hoy()) }}>30 días</button>
      </div>
      <Tabs items={[{ id: 'tablero', label: 'Por sucursal' }, { id: 'alertas', label: 'Alertas', badge: t.data?.alertas?.length || undefined }, { id: 'costo', label: 'Costo real del servicio' }]} value={tab} onChange={setTab} />
      {t.cargando ? <LoadingSpinner /> : t.error ? <div className="card" style={{ color: 'var(--red)' }}>{msgError(t.error)}</div> : <>
        {tab === 'tablero' && <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, margin: '10px 0' }}>
            <KPICard title="Kits enviados" value={tot.enviados} />
            <KPICard title="Kits usados" value={tot.usados} subtitle={`${tot.cobrados} ya cobrados`} />
            <KPICard title="% cobrado" value={tot.pctCobrado == null ? '—' : porcentaje(tot.pctCobrado)} color={tot.pctCobrado != null && tot.pctCobrado < 90 ? 'var(--red)' : 'var(--accent)'} ayuda="Kits cobrados entre kits usados" />
            <KPICard title="Usados sin cobro" value={tot.sin_cobro} subtitle={moneda(tot.pesos_sin_cobro)} color={tot.sin_cobro ? '#d97706' : 'var(--accent)'} />
            <KPICard title="Sin localizar" value={tot.sin_localizar} subtitle={moneda(tot.pesos_sin_localizar)} color={tot.sin_localizar ? 'var(--red)' : 'var(--accent)'} />
            <KPICard title="Cobros sin kit" value={tot.cobros_sin_kit} color={tot.cobros_sin_kit ? '#d97706' : 'var(--accent)'} ayuda="Servicios con kit que se cobraron sin escanear ninguno" />
            <KPICard title="Dinero en riesgo" value={moneda(tot.pesos_en_riesgo)} color={tot.pesos_en_riesgo ? 'var(--red)' : 'var(--accent)'} ayuda="Usados sin cobro + sin localizar, a precio de servicio" />
          </div>
          <div className="card" style={{ overflowX: 'auto' }}>
            <table className="tabla" style={{ width: '100%' }}>
              <thead><tr><th /><th>Sucursal</th><th style={{ textAlign: 'right' }}>Enviados</th><th style={{ textAlign: 'right' }}>Recibidos</th><th style={{ textAlign: 'right' }}>En anaquel</th><th style={{ textAlign: 'right' }}>Usados</th><th style={{ textAlign: 'right' }}>Cobrados</th>
                <th style={{ textAlign: 'right' }}>Sin cobro</th><th style={{ textAlign: 'right' }}>Sin localizar</th><th style={{ textAlign: 'right' }}>Cobros sin kit</th><th style={{ textAlign: 'right' }}>En riesgo</th><th>Último arqueo</th></tr></thead>
              <tbody>{(t.data?.sucursales ?? []).map(s => { const sem = semaforoSucursal(s); return (
                <tr key={s.sede_id} data-testid="kit-tablero-fila">
                  <td><span title={sem} style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: COLOR_SEMAFORO[sem] }} /></td>
                  <td><b>{s.sucursal}</b></td><td style={{ textAlign: 'right' }}>{s.enviados}</td><td style={{ textAlign: 'right' }}>{s.recibidos}</td><td style={{ textAlign: 'right' }}>{s.en_anaquel}</td>
                  <td style={{ textAlign: 'right' }}>{s.usados}</td><td style={{ textAlign: 'right' }}>{s.cobrados}</td>
                  <td style={{ textAlign: 'right', color: s.sin_cobro ? '#d97706' : undefined, fontWeight: s.sin_cobro ? 700 : undefined }}>{s.sin_cobro}</td>
                  <td style={{ textAlign: 'right', color: s.sin_localizar ? 'var(--red)' : undefined, fontWeight: s.sin_localizar ? 700 : undefined }}>{s.sin_localizar}</td>
                  <td style={{ textAlign: 'right' }}>{s.cobros_sin_kit}</td><td style={{ textAlign: 'right' }}>{moneda(s.pesos_en_riesgo)}</td>
                  <td>{s.ultimo_arqueo ? fecha(s.ultimo_arqueo) : <span style={{ color: 'var(--muted)' }}>nunca</span>}</td></tr>) })}</tbody>
            </table>
          </div>
          <div className="card" style={{ marginTop: 12 }}>
            <h4 style={{ margin: '0 0 8px' }}>Últimas 8 semanas · usados contra cobrados</h4>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', height: 120 }}>
              {(t.data?.serie ?? []).map(w => { const max = Math.max(1, ...(t.data.serie).map(x => Number(x.usados))); return (
                <div key={w.desde} style={{ flex: 1, textAlign: 'center', fontSize: 11 }} title={`${fecha(w.desde)} – ${fecha(w.hasta)}: ${w.usados} usados, ${w.cobrados} cobrados`}>
                  <div style={{ display: 'flex', gap: 2, alignItems: 'flex-end', justifyContent: 'center', height: 90 }}>
                    <div style={{ width: 14, height: `${(Number(w.usados) / max) * 90}px`, background: '#d97706' }} />
                    <div style={{ width: 14, height: `${(Number(w.cobrados) / max) * 90}px`, background: '#16a34a' }} />
                  </div>{fecha(w.hasta).slice(0, 5)}</div>) })}
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}><span style={{ color: '#d97706' }}>■</span> usados · <span style={{ color: '#16a34a' }}>■</span> cobrados</div>
          </div>
        </>}
        {tab === 'alertas' && <div className="card" style={{ marginTop: 10 }}>
          {!t.data?.alertas?.length ? <div style={{ color: 'var(--muted)' }}>Sin alertas de Kit Trace en el periodo.</div>
            : <table className="tabla" style={{ width: '100%' }}><thead><tr><th>Fecha</th><th>Sucursal</th><th>Alerta</th><th>Severidad</th></tr></thead>
              <tbody>{t.data.alertas.map(a => <tr key={a.id}><td style={{ whiteSpace: 'nowrap' }}>{fechaHora(a.en)}</td><td>{a.sucursal ?? '—'}</td><td>{a.mensaje}</td>
                <td><span className={`bd ${a.severidad === 'critica' || a.severidad === 'alta' ? 'r' : 'm'}`}>{a.severidad}</span></td></tr>)}</tbody></table>}
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>Las cuatro alertas: usado sin cobro (cada hora) · folio repetido (al instante) · cobro sin kit (cada día) · diferencia de arqueo (cada semana). Los envíos por push, WhatsApp y correo son simulados mientras no haya proveedor configurado.</div>
        </div>}
        {tab === 'costo' && (c.cargando ? <LoadingSpinner /> : c.error ? <div className="card" style={{ color: 'var(--red)' }}>{msgError(c.error)}</div> : <div className="card" style={{ marginTop: 10, overflowX: 'auto' }}>
          <table className="tabla" style={{ width: '100%' }}>
            <thead><tr><th>Tipo</th><th>Servicio</th><th style={{ textAlign: 'right' }}>Cobrados</th><th style={{ textAlign: 'right' }}>Ingreso</th><th style={{ textAlign: 'right' }}>Costo real</th><th style={{ textAlign: 'right' }}>Costo por kit</th><th style={{ textAlign: 'right' }}>Margen</th><th style={{ textAlign: 'right' }}>Costo receta hoy</th><th style={{ textAlign: 'right' }}>Usados sin cobro</th></tr></thead>
            <tbody>{(c.data?.tipos ?? []).map(x => { const m = margenServicio(x.ingreso, x.costo); return (
              <tr key={x.kit_tipo_id}><td><b>{x.codigo}</b></td><td>{x.servicio}</td><td style={{ textAlign: 'right' }}>{x.kits_cobrados}</td><td style={{ textAlign: 'right' }}>{moneda(x.ingreso)}</td><td style={{ textAlign: 'right' }}>{moneda(x.costo)}</td>
                <td style={{ textAlign: 'right' }}>{x.costo_promedio == null ? '—' : moneda(x.costo_promedio)}</td><td style={{ textAlign: 'right' }}>{moneda(x.margen)}{m.pct != null ? ` (${porcentaje(m.pct)})` : ''}</td>
                <td style={{ textAlign: 'right' }}>{moneda(x.costo_receta_hoy)}</td><td style={{ textAlign: 'right' }}>{x.usados_sin_cobro}{Number(x.costo_usados_sin_cobro) ? ` · ${moneda(x.costo_usados_sin_cobro)}` : ''}</td></tr>) })}</tbody>
          </table>
          <h4 style={{ margin: '14px 0 6px' }}>Lotes del periodo (receta congelada al armar)</h4>
          {!c.data?.lotes?.length ? <div style={{ color: 'var(--muted)' }}>Sin lotes en el periodo.</div> : c.data.lotes.map(l => (
            <div key={l.lote_id} style={{ fontSize: 13, marginBottom: 4 }}><b>{l.folio}</b> · {l.sucursal} · {l.cantidad} kits · {moneda(l.costo_kit)} por kit ({moneda(l.costo_total)}) — {(l.receta ?? []).map(r => `${r.por_kit} × ${r.nombre ?? 'insumo'}`).join(', ')}</div>))}
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>El costo sale de la receta y el costo promedio de cada insumo al momento de armar el lote; no cambia si después sube el insumo.</div>
        </div>)}
      </>}
    </div>
  )
}
