// Detalle de «Mi ritmo» / Productividad (invm_productividad_detalle, migraciones 409 y 410): al tocar un indicador, una hora o una persona
// se abre esta hoja a pantalla completa (pensada para el celular) con los productos capturados: nombre, código, piezas, precio,
// hora, quién, fotos (frente y vuelta) e inconsistencias. Se busca por nombre o código. Compartido por /inv/ y /app.
import { useEffect, useMemo, useState } from 'react'
import { rpc } from '../../lib/api.js'
import { urlFirmada, BUCKETS } from '../../lib/urlFirmada.js'
import { moneda } from '../../lib/formato.js'

const CSS = `
.dcp { position:fixed; inset:0; z-index:1000; background:var(--bg, #f2f2f7); color:var(--tx, var(--text, #1c1c1e)); display:flex; flex-direction:column; }
.dcp-top { display:flex; gap:10px; align-items:flex-start; padding:12px 14px calc(10px); padding-top:max(12px, env(safe-area-inset-top)); background:var(--card, var(--white, #fff)); border-bottom:1px solid var(--bd, var(--border, #e5e7eb)); }
.dcp-top h2 { margin:0; font-size:19px; line-height:1.2; }
.dcp-sub { font-size:13px; color:var(--mu, var(--muted, #6b7280)); }
.dcp-x { flex:none; width:44px; height:44px; border-radius:12px; border:1.5px solid var(--bd, #d1d5db); background:transparent; font-size:20px; color:inherit; cursor:pointer; }
.dcp-ctl { padding:10px 14px 4px; display:flex; flex-direction:column; gap:8px; }
.dcp-ctl input { min-height:44px; font-size:16px; border-radius:12px; border:1.5px solid var(--bd, #d1d5db); padding:0 12px; background:var(--card, #fff); color:inherit; }
.dcp-chips { display:flex; gap:6px; flex-wrap:wrap; }
.dcp-chip { min-height:36px; border-radius:18px; border:1.5px solid var(--ac, var(--primary, #1B3F7A)); background:transparent; color:var(--ac, var(--primary, #1B3F7A)); font-weight:600; padding:0 14px; font-size:14px; cursor:pointer; }
.dcp-chip.on { background:var(--ac, var(--primary, #1B3F7A)); color:#fff; }
.dcp-lista { flex:1; overflow-y:auto; padding:6px 14px max(20px, env(safe-area-inset-bottom)); -webkit-overflow-scrolling:touch; }
.dcp-it { width:100%; text-align:left; display:block; background:var(--card, var(--white, #fff)); border:1px solid var(--bd, var(--border, #e5e7eb)); border-radius:14px; padding:12px; margin:8px 0; color:inherit; font:inherit; cursor:pointer; }
.dcp-it.alerta { border-color:#f59e0b; }
.dcp-n { font-weight:700; font-size:15.5px; line-height:1.25; }
.dcp-r { display:flex; justify-content:space-between; gap:8px; align-items:baseline; margin-top:4px; }
.dcp-pz { font-size:20px; font-weight:800; white-space:nowrap; }
.dcp-tag { display:inline-block; font-size:11px; font-weight:800; padding:2px 7px; border-radius:8px; margin-right:6px; }
.dcp-tag.nuevo { background:#fef3c7; color:#92400e; }
.dcp-tag.inc { background:#fee2e2; color:#991b1b; }
.dcp-fotos { display:flex; gap:8px; margin-top:10px; }
.dcp-fotos figure { margin:0; flex:1; min-width:0; }
.dcp-fotos img, .dcp-fotos .vacia { width:100%; height:170px; object-fit:contain; border-radius:10px; background:#e5e5ea; display:grid; place-items:center; color:#8e8e93; font-size:13px; }
.dcp-fotos figcaption { text-align:center; font-size:12px; color:var(--mu, #6b7280); margin-top:2px; }
.dcp-inc { margin-top:8px; font-size:13.5px; background:#fff7ed; border-radius:10px; padding:8px 10px; color:#9a3412; }
.dcp-inc ul { margin:4px 0 0; padding-left:18px; }
`
const hora = t => (t ? new Date(t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '—')
const sinAcentos = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function Foto({ path, titulo, bucket = BUCKETS.invMovil }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let vivo = true; if (path) urlFirmada(bucket, path, 600).then(u => vivo && setUrl(u)); return () => { vivo = false } }, [path, bucket])
  return (
    <figure>
      {url ? <a href={url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}><img src={url} alt={titulo} /></a>
        : <div className="vacia">{path ? 'Cargando…' : 'Sin foto'}</div>}
      <figcaption>{titulo}</figcaption>
    </figure>
  )
}

function Renglon({ f, verPersona }) {
  const [abierto, setAbierto] = useState(false)
  const precio = f.precio_capturado ?? f.precio_lista
  const fotos = (f.foto_catalogo ? 1 : 0) + (f.foto_path ? 1 : 0) + (f.foto_atras_path ? 1 : 0)
  return (
    <button type="button" className={`dcp-it ${f.con_inconsistencia ? 'alerta' : ''}`} onClick={() => setAbierto(v => !v)} aria-expanded={abierto}>
      <div>{f.nuevo && <span className="dcp-tag nuevo">NUEVO</span>}{f.con_inconsistencia && <span className="dcp-tag inc">⚠ INCONSISTENCIA</span>}</div>
      <div className="dcp-n">{f.producto}</div>
      <div className="dcp-sub">{[f.codigo, f.talla && `Talla ${f.talla}`, f.color, f.marca].filter(Boolean).join(' · ')}</div>
      <div className="dcp-r">
        <span className="dcp-sub">{hora(f.hora_exacta)}{verPersona ? ` · ${f.persona}` : ''}{fotos ? ` · 📷 ${fotos}` : ''}</span>
        <span><span className="dcp-pz">{Number(f.cantidad)}</span> <span className="dcp-sub">pzas{precio != null ? ` · ${moneda(precio)}` : ''}</span></span>
      </div>
      {abierto && <>
        <div className="dcp-sub" style={{ marginTop: 8 }}>
          Precio capturado: <b>{f.precio_capturado != null ? moneda(f.precio_capturado) : '—'}</b> · Precio del sistema: <b>{f.precio_lista != null ? moneda(f.precio_lista) : 'sin precio'}</b>
          {f.sede && <> · {f.sede}</>}{f.actualizado_en && f.actualizado_en !== f.hora_exacta && <> · corregido {hora(f.actualizado_en)}</>}
        </div>
        {f.con_inconsistencia && f.inconsistencias?.length > 0 && <div className="dcp-inc"><b>Lo que no coincidió:</b><ul>{f.inconsistencias.map((i, n) => <li key={n}>{i.mensaje}{i.capturado ? ` (anotado: ${i.capturado})` : ''}</li>)}</ul></div>}
        {f.foto_catalogo && <div className="dcp-fotos"><Foto path={f.foto_catalogo} bucket={BUCKETS.catalogo} titulo="Foto del catálogo" /></div>}
        <div className="dcp-fotos"><Foto path={f.foto_path} titulo="Frente (al contar)" /><Foto path={f.foto_atras_path} titulo="Vuelta (etiqueta)" /></div>
      </>}
      {!abierto && <div className="dcp-sub" style={{ marginTop: 4, fontSize: 12 }}>Toca para ver fotos y detalle</div>}
    </button>
  )
}

/** filtro: { titulo, alcance: 'yo'|'sucursal'|'todos', hora?, perfil?, inconsistencia?, nuevos? } */
export default function DetalleCapturas({ filtro, dia, sede, todas, onCerrar }) {
  const [alcance, setAlcance] = useState(filtro.alcance)
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState(null)
  const [texto, setTexto] = useState('')
  useEffect(() => {
    let vivo = true
    setFilas(null)
    rpc('invm_productividad_detalle', { p_dia: dia || null, p_sede: sede || null, p_alcance: alcance, p_hora: filtro.hora ?? null, p_perfil: filtro.perfil ?? null,
      p_solo_inconsistencia: !!filtro.inconsistencia, p_solo_nuevos: !!filtro.nuevos })
      .then(r => { if (!vivo) return; if (r.error) setError(r.error.message); else { setError(null); setFilas(r.data ?? []) } })
    return () => { vivo = false }
  }, [alcance, dia, sede, filtro])
  useEffect(() => { const k = e => { if (e.key === 'Escape') onCerrar() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onCerrar])
  const vis = useMemo(() => { const t = sinAcentos(texto.trim()); return (filas ?? []).filter(f => !t || sinAcentos(`${f.producto} ${f.codigo} ${f.sku} ${f.persona}`).includes(t)) }, [filas, texto])
  const piezas = vis.reduce((s, f) => s + Number(f.cantidad || 0), 0)
  const verPersona = todas || alcance !== 'yo'
  return (
    <div className="dcp" role="dialog" aria-modal="true" aria-label={filtro.titulo}>
      <style>{CSS}</style>
      <div className="dcp-top">
        <div style={{ flex: 1 }}>
          <h2>{filtro.titulo}</h2>
          <div className="dcp-sub">{filas ? `${vis.length} producto${vis.length === 1 ? '' : 's'} · ${piezas} pzas` : 'Cargando…'}</div>
        </div>
        <button type="button" className="dcp-x" onClick={onCerrar} aria-label="Cerrar">✕</button>
      </div>
      <div className="dcp-ctl">
        {!todas && !filtro.perfil && <div className="dcp-chips">
          <button type="button" className={`dcp-chip ${alcance === 'yo' ? 'on' : ''}`} onClick={() => setAlcance('yo')}>Lo mío</button>
          <button type="button" className={`dcp-chip ${alcance === 'sucursal' ? 'on' : ''}`} onClick={() => setAlcance('sucursal')}>Toda la sucursal</button>
        </div>}
        <input type="search" value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar producto, código o persona" aria-label="Buscar" />
      </div>
      <div className="dcp-lista">
        {error && <p className="dcp-sub" role="alert" style={{ color: '#b91c1c' }}>{error}</p>}
        {filas && !vis.length && <p className="dcp-sub" style={{ textAlign: 'center', marginTop: 30 }}>No hay capturas con este filtro.</p>}
        {vis.map(f => <Renglon key={f.id} f={f} verPersona={verPersona} />)}
      </div>
    </div>
  )
}
