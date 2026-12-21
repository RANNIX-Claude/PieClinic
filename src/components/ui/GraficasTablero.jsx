// Gráficas de los tableros operativos (SVG propio, sin dependencias): barras con línea, filas con barra, dona y mapa de calor.
// Los textos del tooltip viajan en data-t como líneas separadas por «\n» y se pintan como texto (nunca como HTML): los nombres vienen de la base.
import { useState } from 'react'

export const num = v => Number(v ?? 0)
export const ent = v => num(v).toLocaleString('es-MX')
export const mon = (v, d = 2) => '$' + num(v).toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d })
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export const fcorta = d => { const [, m, dd] = String(d).slice(0, 10).split('-'); return `${+dd} ${MES[+m - 1]}` }
export const sumar = (a, f) => (a ?? []).reduce((s, x) => s + num(f(x)), 0)
export const dia = d => String(d).slice(0, 10)

/** Días consecutivos entre el primero y el último con dato (los huecos se ven como días sin captura). */
export function diasRango(ds) {
  const a = ds.map(dia).sort(); if (!a.length) return []
  const out = []; let t = new Date(a[0] + 'T12:00:00Z'); const fin = new Date(a[a.length - 1] + 'T12:00:00Z')
  while (t <= fin) { out.push(t.toISOString().slice(0, 10)); t = new Date(t.getTime() + 864e5) }
  return out
}
const escala = mx => { const p = Math.pow(10, Math.floor(Math.log10(mx || 1))); for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= mx) return k * p; return mx }

/** Contenedor que muestra el tooltip de cualquier hijo con data-t. */
export function ConTooltip({ children, onPick }) {
  const [t, setT] = useState(null)
  const mueve = e => {
    const n = e.target.closest?.('[data-t]')
    if (!n) return t && setT(null)
    setT({ x: Math.min(e.clientX + 14, window.innerWidth - 240), y: e.clientY + 14, l: n.getAttribute('data-t').split('\n') })
  }
  const clic = e => { const n = e.target.closest?.('[data-f]'); if (n && onPick) onPick(n.getAttribute('data-f'), n.getAttribute('data-t')?.split('\n')[0]) }
  return <div onMouseMove={mueve} onMouseLeave={() => setT(null)} onClick={clic}>
    {children}
    {t && <div className="tb-tip" style={{ left: t.x, top: t.y }}>{t.l.map((x, i) => <div key={i} style={i === 0 ? { fontWeight: 700 } : undefined}>{x}</div>)}</div>}
  </div>
}

export function Kpi({ l, v, s, c = '', res = false }) {
  const largo = String(v).length > 9
  return <div className={`tb-kpi${res ? ' res' : ''}`}><div className="l">{l}</div><div className={`v ${c}`} style={largo ? { fontSize: 21, lineHeight: 1.9 } : undefined}>{v}</div><div className="s">{s}</div></div>
}
export function Tarjeta({ t, d, children, className = '' }) {
  return <div className={`tb-card ${className}`}><h3>{t}</h3><div className="d">{d}</div>{children}</div>
}
export const Leyenda = ({ items }) => <div className="tb-leg">{items.map(([n, c]) => <span key={n}><i style={{ background: c }} />{n}</span>)}</div>

/** Barras (agrupadas o apiladas) + línea opcional en el eje derecho. barras: [{ n, v: [..], color }] */
export function Combo({ claves, campo = 'd', labels, barras, linea, w = 760, h = 300, fmtB = ent, fmtL = ent, colorL = '#f5a623', nomL = '', apilar = false, etiqueta = true }) {
  if (!labels.length) return <div className="tb-vacio">Sin datos en este periodo</div>
  const m = { l: 46, r: linea ? 46 : 12, t: 22, b: 34 }, iw = w - m.l - m.r, ih = h - m.t - m.b
  const tot = labels.map((_, i) => (apilar ? sumar(barras, s => s.v[i]) : num(barras[0].v[i])))
  const agr = !apilar && barras.length > 1
  const maxS = Math.max(...labels.map((_, i) => Math.max(...barras.map(s => num(s.v[i])))), 1)
  const mx = escala(agr ? maxS : Math.max(...tot, 1)), mxL = linea ? escala(Math.max(...linea.map(num), 1)) : 1
  const bw = iw / labels.length, an = Math.min(bw * 0.62, agr ? 70 : 46), paso = Math.ceil(labels.length / 18)
  const el = []
  for (let i = 0; i <= 4; i++) {
    const y = m.t + ih - ih * i / 4
    el.push(<line key={'g' + i} x1={m.l} x2={w - m.r} y1={y} y2={y} stroke="#eceaf3" />, <text key={'y' + i} x={m.l - 7} y={y + 4} textAnchor="end" fontSize="10.5" fill="#8a87a0">{fmtB(mx * i / 4)}</text>)
    if (linea) el.push(<text key={'yl' + i} x={w - m.r + 7} y={y + 4} fontSize="10.5" fill="#c98a12">{fmtL(mxL * i / 4)}</text>)
  }
  labels.forEach((lb, i) => {
    const x0 = m.l + bw * i + (bw - an) / 2; let acc = 0
    const fk = claves ? `${campo}:${claves[i]}` : null
    const tt = [lb, ...barras.map(s => `${s.n}: ${fmtB(s.v[i])}`), ...(linea ? [`${nomL}: ${fmtL(linea[i])}`] : [])].join('\n')
    barras.forEach((s, k) => {
      const v = num(s.v[i]); if (!v) return
      const hh = ih * v / mx, y = m.t + ih - acc - hh; acc += apilar ? hh : 0
      const aw = agr ? an / barras.length : an
      el.push(<rect key={`b${i}-${k}`} data-t={tt} data-f={fk ? fk + (s.f ? ';' + s.f : '') : undefined} x={agr ? x0 + k * aw : x0} y={y} width={agr ? aw - 2 : an} height={Math.max(hh, 1)} rx="3" fill={s.color || '#7b5ea7'} opacity=".95" />)
    })
    if (etiqueta && tot[i] && !apilar) el.push(<text key={'e' + i} x={x0 + an / 2} y={m.t + ih - ih * tot[i] / mx - 5} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#5b4a85">{fmtB(tot[i])}</text>)
    if (i % paso === 0) el.push(<text key={'x' + i} x={m.l + bw * i + bw / 2} y={h - 12} textAnchor="middle" fontSize="10.5" fill="#6b6880">{lb}</text>)
  })
  if (linea) {
    const pts = linea.map((v, i) => [m.l + bw * i + bw / 2, m.t + ih - ih * num(v) / mxL])
    el.push(<polyline key="ln" fill="none" stroke={colorL} strokeWidth="2.5" points={pts.map(p => p.join(',')).join(' ')} />,
      ...pts.map((p, i) => <circle key={'c' + i} data-f={claves ? `${campo}:${claves[i]}` : undefined} data-t={`${labels[i]}\n${nomL}: ${fmtL(linea[i])}`} cx={p[0]} cy={p[1]} r="3.6" fill={colorL} stroke="#fff" strokeWidth="1.5" />))
  }
  return <svg viewBox={`0 0 ${w} ${h}`} width="100%" style={{ display: 'block' }}>{el}</svg>
}

/** Filas con barra: rows = [{ n, v, c? }] */
export function Filas({ rows, color = '#1565c0', fmt = ent, sub = () => '' }) {
  if (!rows.length) return <div className="tb-vacio">Sin datos en este periodo</div>
  const mx = Math.max(...rows.map(r => num(r.v)), 1), tot = sumar(rows, r => r.v) || 1
  return rows.map((r, i) => {
    const sb = sub(r)
    return <div className="tb-fila" key={r.n + i} data-f={r.f} data-t={r.f ? `${r.n}\nClic para ver el detalle` : undefined}>
      <div className="t"><b>{r.n}</b><span>{sb}{sb ? ' · ' : ''}{fmt(r.v)} · {Math.round(num(r.v) / tot * 100)}%</span></div>
      <div className="bar"><div style={{ width: `${num(r.v) / mx * 100}%`, background: r.c || (Array.isArray(color) ? color[i % color.length] : color) }} /></div>
    </div>
  })
}

export function Dona({ rows, w = 170, centro = '', fmt = ent }) {
  const tot = sumar(rows, r => r.v)
  if (!tot) return <div className="tb-vacio">Sin datos en este periodo</div>
  const r0 = 62, r1 = 40, cx = w / 2, cy = w / 2; let a0 = -Math.PI / 2
  const arcos = rows.filter(r => num(r.v) > 0).map(r => {
    const f = num(r.v) / tot, a1 = a0 + f * Math.PI * 2 - (f === 1 ? 0.0001 : 0), gr = a1 - a0 > Math.PI ? 1 : 0
    const p = (a, rr) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]
    const [x0, y0] = p(a0, r0), [x1, y1] = p(a1, r0), [x2, y2] = p(a1, r1), [x3, y3] = p(a0, r1)
    const d = `M${x0} ${y0}A${r0} ${r0} 0 ${gr} 1 ${x1} ${y1}L${x2} ${y2}A${r1} ${r1} 0 ${gr} 0 ${x3} ${y3}Z`
    a0 += f * Math.PI * 2
    return <path key={r.n} data-f={r.f} data-t={`${r.n}\n${fmt(r.v)} · ${Math.round(f * 100)}%`} d={d} fill={r.c} />
  })
  return <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
    <svg viewBox={`0 0 ${w} ${w}`} width={w} height={w}>{arcos}<text x={cx} y={cy + 6} textAnchor="middle" fontSize="19" fontWeight="800" fill="#5b4a85">{centro}</text></svg>
    <div>{rows.map(r => <div key={r.n} style={{ fontSize: 12.5, margin: '5px 0' }}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: r.c, marginRight: 7 }} /><b>{r.n}</b> <span style={{ color: '#6b6880' }}>{fmt(r.v)} · {Math.round(num(r.v) / tot * 100)}%</span></div>)}</div>
  </div>
}

/** Mapa de calor: dias (aaaa-mm-dd) × horas; mat['aaaa-mm-dd|hora'] = n */
export function Calor({ dias, horas, mat }) {
  if (!dias.length) return <div className="tb-vacio">Sin datos en este periodo</div>
  const mx = Math.max(...Object.values(mat), 1)
  const col = v => {
    if (!v) return '#f3f0fa'
    const t = v / mx, c = [[233, 226, 244], [164, 140, 200], [123, 94, 167], [74, 48, 120]], k = t * 3, i = Math.min(2, Math.floor(k)), f = k - i
    return `rgb(${c[i].map((x, j) => Math.round(x + (c[i + 1][j] - x) * f))})`
  }
  return <>
    <div className="tb-heat" style={{ gridTemplateColumns: `70px repeat(${horas.length},minmax(0,1fr))` }}>
      <div />{horas.map(x => <div className="h" key={x}>{x}</div>)}
      {dias.map(d => [<div className="f" key={d}>{fcorta(d)}</div>, ...horas.map(x => {
        const v = mat[d + '|' + x] || 0
        return <div className="c" key={d + x} data-f={v ? `d:${d};h:${x}` : undefined} data-t={`${fcorta(d)} · ${x}:00\n${ent(v)} capturas`} style={{ background: col(v), color: v / mx > 0.55 ? '#fff' : undefined }}>{v || ''}</div>
      })])}
    </div>
    <div className="tb-leg" style={{ marginTop: 8, alignItems: 'center' }}>Baja <span style={{ display: 'inline-flex', gap: 2 }}>{[0.05, 0.3, 0.6, 1].map(t => <i key={t} style={{ width: 18, height: 10, background: col(t * mx) }} />)}</span> Alta</div>
  </>
}
