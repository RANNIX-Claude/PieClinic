// Consulta de producto: se escanea el QR / código de barras (o se escribe SKU, modelo, nombre, color o talla) y se ve el MODELO con su matriz de variantes
// (color × talla) y cuántas piezas hay en CADA sucursal de la red. Desde ahí, «Solicitar traspaso»: se piden piezas a otra sucursal con fecha límite
// («para cuándo las necesito»); la sucursal que surte la ve en Traspasos, imprime la cédula, empaca y envía.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Search, Camera, CameraOff, Send } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda, hoyISO } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import EscanerCamara from '../../../components/ui/EscanerCamara'
import { agruparRed } from '../../../lib/plataforma/redInventario'
import { msgError, num, qty, CLAVE } from './comun'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

export default function ConsultaProducto() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const { sedes, sedeActivaId } = useApp()
  const puedeSolicitar = usePermiso('inventario.ver')   // 380: podólogo, operario, encargada, supervisora y propietarios piden; la supervisora o un propietario autoriza
  const [q, setQ] = useState('')
  const [filas, setFilas] = useState([])
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState(null)
  const [camara, setCamara] = useState(false)
  const [errCam, setErrCam] = useState('')
  const inputRef = useRef(null)
  const seq = useRef(0)

  const buscar = async texto => {
    const t = texto.trim()
    const n = ++seq.current
    if (t.length < 2) { setFilas([]); setError(null); return }
    setCargando(true)
    const r = await rpc('inventario_red', { p_texto: t })
    if (n !== seq.current) return           // llegó una búsqueda más nueva
    setCargando(false); setError(r.error); setFilas(r.data ?? [])
  }
  useEffect(() => { const h = setTimeout(() => buscar(q), 350); return () => clearTimeout(h) }, [q])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { inputRef.current?.focus() }, [])

  const grupos = useMemo(() => agruparRed(filas), [filas])
  const sedesRed = useMemo(() => [...new Map(filas.map(r => [r.sede_id, r.sede_nombre])).entries()].map(([id, nombre]) => ({ id, nombre })), [filas])
  const [pedir, setPedir] = useState({})        // { producto_id: cantidad }
  const todas = useMemo(() => Object.fromEntries(grupos.flatMap(g => g.variantes).map(v => [v.producto_id, v])), [grupos])
  const lineas = Object.entries(pedir).filter(([, c]) => num(c) > 0).map(([id, c]) => ({ producto_id: id, cantidad: num(c), v: todas[id] })).filter(l => l.v)

  const alEscanear = texto => { setQ(texto); setCamara(false); buscar(texto) }

  return (
    <div className="pagina">
      <PageHeader titulo="Consulta de producto" subtitulo="Escanea el QR o código de barras (o escribe modelo, SKU, nombre, color o talla) y mira cuántas piezas hay en cada sucursal" />
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="toolbar" style={{ gap: 8 }}>
          <Search size={16} />
          <input ref={inputRef} style={{ flex: 1, minWidth: 260 }} placeholder="Escanea o escribe: SCN1, rodillera negro M, 7502249090000…" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') buscar(q) }} aria-label="Buscar producto" />
          <button className="btn o" onClick={() => { setErrCam(''); setCamara(c => !c) }}>{camara ? <><CameraOff size={14} /> Cerrar cámara</> : <><Camera size={14} /> Escanear</>}</button>
        </div>
        {camara && <EscanerCamara onCodigo={alEscanear} onError={m => { setErrCam(m); setCamara(false) }} />}
        {errCam && <div style={{ color: 'var(--red)', fontSize: 13, marginTop: 8 }}>{errCam}</div>}
        {error && <div style={{ color: 'var(--red)', fontSize: 13, marginTop: 8 }}>{msgError(error)}</div>}
        {!cargando && q.trim().length < 2 && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>El lector de códigos de barras escribe aquí solo. También puedes combinar palabras: «medias beige M».</div>}
        {cargando && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>Buscando…</div>}
        {!cargando && q.trim().length >= 2 && !grupos.length && !error && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>Sin coincidencias.</div>}
      </div>

      {grupos.map(g => <Modelo key={g.clave} g={g} sedesRed={sedesRed} sedeActivaId={sedeActivaId} pedir={pedir} setPedir={setPedir} puedeSolicitar={puedeSolicitar} />)}

      {puedeSolicitar && lineas.length > 0 && (
        <Solicitud lineas={lineas} sedes={sedes} sedesRed={sedesRed} sedeActivaId={sedeActivaId} onLimpiar={() => setPedir({})}
          onListo={() => { setPedir({}); qc.invalidateQueries({ queryKey: [CLAVE] }); toast.success('Solicitud enviada: la autoriza la supervisora o un propietario; sigue su avance en Traspasos'); nav('/traspasos') }} />
      )}
    </div>
  )
}

function Modelo({ g, sedesRed, sedeActivaId, pedir, setPedir, puedeSolicitar }) {
  const total = v => Object.values(v.porSede).reduce((a, b) => a + b, 0)
  const totalModelo = g.variantes.reduce((a, v) => a + total(v), 0)
  const precios = g.variantes.map(v => v.precio).filter(p => p != null && p > 0)
  const cols = useMemo(() => [
    columna('color', 'Color', v => v.color), columna('talla', 'Talla', v => v.talla), columna('sku', 'ID (SKU)', v => v.sku),
    ...sedesRed.map(s => columna(`s_${s.id}`, s.nombre, v => num(v.porSede[s.id] ?? 0), { align: 'right' })),
    columna('total', 'Total', v => Object.values(v.porSede).reduce((a, b) => a + b, 0), { align: 'right' }),
  ], [sedesRed])
  const t = useTablaOrdenable(g.variantes, cols)
  const rango = precios.length ? (Math.min(...precios) === Math.max(...precios) ? moneda(precios[0]) : `${moneda(Math.min(...precios))} – ${moneda(Math.max(...precios))}`) : 'sin precio'
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{g.modelo} <span style={{ fontWeight: 400 }}>· {g.nombre}</span></div>
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>{g.marca ?? 'Sin marca'} · {g.categoria} · {g.variantes.length} variante{g.variantes.length === 1 ? '' : 's'} · precio {rango}</div>
        </div>
        <LimpiarTabla tabla={t.tabla} />
        <div style={{ textAlign: 'right', marginLeft: 'auto' }}><div style={{ fontSize: 24, fontWeight: 800 }}>{qty(totalModelo)}</div><div style={{ color: 'var(--muted)', fontSize: 12 }}>pzas en toda la red</div></div>
      </div>
      <div className="tabla-wrap"><table>
        <thead><tr><ThCol t={t} k="color" /><ThCol t={t} k="talla" /><ThCol t={t} k="sku" />
          {sedesRed.map(s => <ThCol key={s.id} t={t} k={`s_${s.id}`} style={{ background: s.id === sedeActivaId ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : undefined }} />)}
          <ThCol t={t} k="total" />{puedeSolicitar && <th style={{ textAlign: 'right' }}>Solicitar</th>}</tr></thead>
        <tbody>
          {t.visibles.map(v => (
            <tr key={v.producto_id}>
              <td>{v.color ?? '—'}</td><td><b>{v.talla ?? '—'}</b></td><td>{v.sku}</td>
              {sedesRed.map(s => { const e = v.porSede[s.id] ?? 0; return <td key={s.id} style={{ textAlign: 'right', color: e <= 0 ? 'var(--muted)' : undefined, fontWeight: e > 0 ? 700 : 400 }}>{qty(e)}</td> })}
              <td style={{ textAlign: 'right' }}><b>{qty(total(v))}</b></td>
              {puedeSolicitar && <td style={{ textAlign: 'right' }}><input type="number" min="0" style={{ width: 70, textAlign: 'right' }} placeholder="0" value={pedir[v.producto_id] ?? ''} onChange={e => setPedir(p => ({ ...p, [v.producto_id]: e.target.value }))} aria-label={`Piezas a solicitar de ${v.sku}`} /></td>}
            </tr>
          ))}
          {!t.visibles.length && <tr><td colSpan={sedesRed.length + 4 + (puedeSolicitar ? 1 : 0)} style={{ color: 'var(--muted)' }}>Ninguna variante con esos filtros de columna.</td></tr>}
        </tbody></table></div>
    </div>
  )
}

function Solicitud({ lineas, sedes, sedesRed = [], sedeActivaId, onLimpiar, onListo }) {
  const [destino, setDestino] = useState(sedeActivaId ?? (sedes.length === 1 ? sedes[0].id : ''))
  const [origen, setOrigen] = useState('')
  const [fecha, setFecha] = useState('')
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  // origen sugerido: la sucursal (distinta al destino) con más piezas de lo pedido
  const candidatos = (sedesRed.length ? sedesRed : sedes).filter(s => s.id !== destino)
  const piezasEn = sid => lineas.reduce((a, l) => a + Math.min(l.v.porSede[sid] ?? 0, l.cantidad), 0)
  const sugerido = [...candidatos].sort((a, b) => piezasEn(b.id) - piezasEn(a.id))[0]?.id ?? ''
  const origenEf = origen || sugerido
  const faltantes = lineas.filter(l => (l.v.porSede[origenEf] ?? 0) < l.cantidad)
  const invalido = !destino || !origenEf || !fecha || fecha < hoyISO()

  const enviar = async () => {
    if (invalido) return toast.error('Elige quién surte y para cuándo lo necesitas')
    setOcupado(true)
    const r = await rpc('traspaso_solicitar', { p_origen: origenEf, p_destino: destino, p_fecha_requerida: fecha, p_lineas: lineas.map(l => ({ producto_id: l.producto_id, cantidad: l.cantidad })), p_nota: nota || null })
    setOcupado(false)
    if (r.error) return toast.error(r.error.message || 'No se pudo enviar la solicitud')
    onListo()
  }
  return (
    <div className="card" style={{ position: 'sticky', bottom: 8, border: '1px solid var(--accent)' }}>
      <h3 style={{ marginBottom: 8 }}>Solicitar traspaso · {lineas.length} producto{lineas.length === 1 ? '' : 's'}, {qty(lineas.reduce((a, l) => a + l.cantidad, 0))} pzas</h3>
      <div className="tabla-wrap" style={{ marginBottom: 8 }}><table><tbody>
        {lineas.map(l => <tr key={l.producto_id}><td>{l.v.sku}</td><td>{[l.v.color, l.v.talla].filter(Boolean).join(' · ') || l.v.nombre}</td><td style={{ textAlign: 'right' }}><b>{qty(l.cantidad)}</b></td>
          <td style={{ textAlign: 'right', color: (l.v.porSede[origenEf] ?? 0) < l.cantidad ? 'var(--red)' : 'var(--muted)', fontSize: 12 }}>{origenEf ? `hay ${qty(l.v.porSede[origenEf] ?? 0)} en el origen` : ''}</td></tr>)}
      </tbody></table></div>
      <div className="toolbar" style={{ gap: 10, flexWrap: 'wrap' }}>
        {!sedeActivaId && sedes.length !== 1 && <label style={{ fontSize: 13 }}>La necesita<br /><select value={destino} onChange={e => setDestino(e.target.value)}><option value="">Elige sucursal…</option>{sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>}
        <label style={{ fontSize: 13 }}>Que surta<br /><select value={origenEf} onChange={e => setOrigen(e.target.value)}>{candidatos.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
        <label style={{ fontSize: 13 }}>Para cuándo lo necesito<br /><input type="date" min={hoyISO()} value={fecha} onChange={e => setFecha(e.target.value)} /></label>
        <label style={{ fontSize: 13, flex: 1, minWidth: 200 }}>Nota (opcional)<br /><input style={{ width: '100%' }} value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej. cliente espera en sucursal" /></label>
      </div>
      {faltantes.length > 0 && <div style={{ color: 'var(--gold)', fontSize: 13, marginTop: 6 }}>El origen elegido no tiene todo lo pedido ({faltantes.map(l => l.v.sku).join(', ')}). Puedes enviar la solicitud: la sucursal decide cuánto surte.</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button className="btn" disabled={ocupado || invalido} onClick={enviar}><Send size={14} /> {ocupado ? 'Enviando…' : 'Enviar solicitud'}</button>
        <button className="btn o" disabled={ocupado} onClick={onLimpiar}>Quitar selección</button>
      </div>
    </div>
  )
}
