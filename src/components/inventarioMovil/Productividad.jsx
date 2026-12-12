// Productividad del inventario inicial móvil (invm_productividad, migración 395): productos capturados por hora (8–9, 9–10…) y por persona.
// Quien captura ve lo suyo contra el total de su sucursal, para autorregularse; Administración y supervisión ven a todas las personas
// (y pueden filtrar por sucursal). Se cuenta cada producto la primera vez que se capturó. Compartido por /inv/ y /app.
// Cada indicador, hora y persona se toca para ver los productos capturados (DetalleCapturas, migración 409).
import { useCallback, useEffect, useState } from 'react'
import { rpc } from '../../lib/api.js'
import { horasDeProductividad, ritmo } from '../../lib/plataforma/capturaMovil.js'
import DetalleCapturas from './DetalleCapturas.jsx'

const CSS = `
.prd { --p-card:var(--card, var(--white, #fff)); --p-mu:var(--mu, var(--muted, #6b7280)); --p-bd:var(--bd, var(--border, #e5e7eb)); --p-ac:var(--ac, var(--primary, #1B3F7A)); }
.prd-kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(110px, 1fr)); gap:8px; margin:10px 0; }
.prd-kpi { background:var(--p-card); border:1px solid var(--p-bd); border-radius:12px; padding:10px; text-align:left; color:inherit; font:inherit; width:100%; }
button.prd-kpi { cursor:pointer; position:relative; }
button.prd-kpi::after { content:'›'; position:absolute; right:10px; top:8px; color:var(--p-mu); font-size:20px; }
button.prd-h { width:100%; background:none; border:0; padding:4px 0; color:inherit; font:inherit; cursor:pointer; text-align:left; }
button.prd-h::after { content:'›'; color:var(--p-mu); font-size:18px; }
button.prd-h:disabled { cursor:default; opacity:.6; }
button.prd-h:disabled::after { content:''; }
.prd-t tr.tocable { cursor:pointer; }
.prd-kpi b { display:block; font-size:24px; line-height:1.1; }
.prd-kpi span { font-size:12px; color:var(--p-mu); }
.prd-h { display:grid; grid-template-columns:52px 1fr 40px 10px; gap:8px; align-items:center; font-size:13px; margin:5px 0; }
.prd-barra { position:relative; height:18px; background:color-mix(in srgb, var(--p-bd) 55%, transparent); border-radius:6px; overflow:hidden; }
.prd-barra i { position:absolute; inset:0 auto 0 0; background:var(--p-ac); border-radius:6px; }
.prd-barra s { position:absolute; inset:0 auto 0 0; background:color-mix(in srgb, var(--p-ac) 28%, transparent); border-radius:6px; }
.prd-sub { font-size:12.5px; color:var(--p-mu); }
.prd-t { width:100%; border-collapse:collapse; font-size:13.5px; }
.prd-t th, .prd-t td { text-align:left; padding:7px 6px; border-bottom:1px solid var(--p-bd); vertical-align:top; }
.prd-t td.n, .prd-t th.n { text-align:right; font-variant-numeric:tabular-nums; }
.prd-fila { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
.prd-fila input, .prd-fila select { min-height:40px; font-size:15px; border-radius:10px; border:1.5px solid var(--p-bd); padding:4px 8px; background:var(--p-card); color:inherit; }
.prd-btn { min-height:40px; border-radius:10px; border:1.5px solid var(--p-ac); background:var(--p-card); color:var(--p-ac); font-weight:700; padding:0 12px; cursor:pointer; }
`
const hora = t => (t ? new Date(t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '—')
const hoyLocal = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }

export default function Productividad({ sedes = null, refrescarCada = 60000 }) {
  const [dia, setDia] = useState(hoyLocal())
  const [sede, setSede] = useState('')
  const [d, setD] = useState(null)
  const [error, setError] = useState(null)
  const [ver, setVer] = useState(null)   // filtro del detalle abierto
  const cargar = useCallback(async () => {
    const r = await rpc('invm_productividad', { p_dia: dia || null, p_sede: sede || null })
    if (r.error) setError(r.error.message); else { setError(null); setD(r.data) }
  }, [dia, sede])
  useEffect(() => { cargar(); if (!refrescarCada) return undefined; const t = setInterval(cargar, refrescarCada); return () => clearInterval(t) }, [cargar, refrescarCada])

  const horas = horasDeProductividad(d)
  const personas = d?.personas ?? []
  const yo = !d?.todas ? personas[0] : null
  const abrir = f => setVer({ ...f, alcance: f.alcance ?? (d?.todas ? 'todos' : 'yo') })
  const pico = horas.reduce((m, h) => (h.n > (m?.n ?? -1) ? h : m), null)
  return (
    <div className="prd">
      <style>{CSS}</style>
      <div className="prd-fila">
        <input type="date" value={dia} max={hoyLocal()} onChange={e => setDia(e.target.value)} aria-label="Día" />
        {d?.todas && sedes?.length > 0 && <select value={sede} onChange={e => setSede(e.target.value)} aria-label="Sucursal"><option value="">Todas las sucursales</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>}
        <button type="button" className="prd-btn" onClick={cargar}>Actualizar</button>
      </div>
      {error && <div className="prd-sub" role="alert" style={{ color: '#b91c1c', marginTop: 8 }}>{error}</div>}
      {!d && !error && <p className="prd-sub">Cargando…</p>}
      {d && <>
        <div className="prd-kpis">
          <button type="button" className="prd-kpi" onClick={() => abrir({ titulo: d.todas ? 'Productos capturados' : 'Lo que capturaste' })}><b>{d.total}</b><span>{d.todas ? 'productos capturados' : 'capturaste tú'}</span></button>
          {!d.todas && <button type="button" className="prd-kpi" onClick={() => abrir({ titulo: 'Toda tu sucursal', alcance: 'sucursal' })}><b>{d.total_sucursal}</b><span>toda tu sucursal</span></button>}
          {d.todas && <div className="prd-kpi"><b>{personas.length}</b><span>personas capturando</span></div>}
          {yo && <button type="button" className="prd-kpi" onClick={() => abrir({ titulo: 'Lo que capturaste' })}><b>{ritmo(yo)}</b><span>productos por hora</span></button>}
          {pico && pico.n > 0 && <button type="button" className="prd-kpi" onClick={() => abrir({ titulo: `De ${pico.hora} h`, hora: parseInt(pico.hora, 10) })}><b>{pico.hora}</b><span>{d.todas ? 'hora con más capturas' : 'tu mejor hora'} ({pico.n})</span></button>}
          {(yo ?? null) && <button type="button" className="prd-kpi" onClick={() => abrir({ titulo: 'Con inconsistencia', inconsistencia: true })}><b>{yo.inconsistencias}</b><span>con inconsistencia</span></button>}
          {d.todas && <button type="button" className="prd-kpi" onClick={() => abrir({ titulo: 'Con inconsistencia', inconsistencia: true })}><b>{personas.reduce((s, p) => s + Number(p.inconsistencias || 0), 0)}</b><span>con inconsistencia</span></button>}
        </div>

        <h3 style={{ margin: '14px 0 4px' }}>Por hora</h3>
        {!horas.some(h => h.sucursal) ? <p className="prd-sub">Sin capturas este día.</p> : <>
          <p className="prd-sub">{d.todas ? 'Toca una hora para ver qué se capturó.' : 'Barra fuerte: lo tuyo · barra clara: toda tu sucursal. Toca una hora para ver los productos.'}</p>
          {horas.map(h => (
            <button type="button" key={h.hora} className="prd-h" disabled={!h.n && !h.sucursal} onClick={() => abrir({ titulo: `De ${h.hora} h`, hora: parseInt(h.hora, 10), alcance: !d.todas && !h.n ? 'sucursal' : undefined })} aria-label={`Ver capturas de ${h.hora} h`}>
              <span>{h.hora}</span>
              <div className="prd-barra" title={`${h.n}${d.todas ? '' : ` tuyos · ${h.sucursal} en la sucursal`}`}>{!d.todas && <s style={{ width: `${h.pctSucursal}%` }} />}<i style={{ width: `${h.pct}%` }} /></div>
              <b style={{ textAlign: 'right' }}>{h.n}</b>
            </button>))}
        </>}

        {ver && <DetalleCapturas filtro={ver} dia={dia} sede={sede} todas={!!d.todas} onCerrar={() => setVer(null)} />}
        {d.todas && <>
          <h3 style={{ margin: '16px 0 4px' }}>Por persona</h3>
          {!personas.length ? <p className="prd-sub">Nadie ha capturado este día.</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="prd-t">
                <thead><tr><th>Persona</th><th className="n">Total</th><th className="n">Por hora</th><th className="n">Nuevos</th><th className="n">Con foto</th><th className="n">⚠</th><th>De — a</th><th>Detalle por hora</th></tr></thead>
                <tbody>{personas.map(p => (
                  <tr key={p.perfil_id ?? p.persona} className="tocable" onClick={() => p.perfil_id && abrir({ titulo: p.persona, perfil: p.perfil_id })} title="Ver lo que capturó">
                    <td><b>{p.persona}</b><div className="prd-sub">{p.sede}</div></td>
                    <td className="n"><b>{p.total}</b></td><td className="n">{ritmo(p)}</td><td className="n">{p.nuevos}</td><td className="n">{p.con_foto}</td>
                    <td className="n" style={{ color: p.inconsistencias ? '#b45309' : undefined }}>{p.inconsistencias}</td>
                    <td>{hora(p.primera)} — {hora(p.ultima)}</td>
                    <td className="prd-sub">{Object.entries(p.por_hora ?? {}).sort((a, b) => Number(a[0]) - Number(b[0])).map(([h, n]) => `${h}–${Number(h) + 1}: ${n}`).join(' · ')}</td>
                  </tr>))}</tbody>
              </table>
            </div>)}
        </>}
      </>}
    </div>
  )
}
