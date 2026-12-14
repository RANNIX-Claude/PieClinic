// Consulta de producto: se escanea el QR / código de barras (o se escribe ID del modelo, SKU, nombre, color o talla) y se ve el MODELO con su matriz de variantes
// (color × talla) y cuántas piezas hay en CADA sucursal de la red, con filtros por sucursal, color y talla y el detalle de movimientos de cada variante.
// Desde ahí, «Solicitar traspaso»: se piden piezas a otra sucursal con fecha límite («para cuándo las necesito»); la sucursal que surte la ve en Traspasos,
// imprime la cédula, empaca y envía. Administración y supervisión abren además el expediente del modelo (alta de variantes e inventario por sucursal).
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Search, Camera, CameraOff, Send, History, ExternalLink } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso } from '../../../lib/permisos'
import { rpc } from '../../../lib/api'
import { moneda, hoyISO, fechaHora } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import EscanerCamara from '../../../components/ui/EscanerCamara'
import Modal from '../../../components/ui/Modal'
import { agruparModelos, filtrarVariantes, matrizColorTalla, totalVariante, rangoPrecios } from '../../../lib/plataforma/modelos'
import { useLectura, msgError, num, qty, CLAVE, TIPO_MOV } from './comun'

export default function ConsultaProducto() {
  const nav = useNavigate()
  const qc = useQueryClient()
  const { sedes, sedeActivaId } = useApp()
  const puedeSolicitar = usePermiso('inventario.ver')   // 380: podólogo, operario, encargada, supervisora y propietarios piden; la supervisora o un propietario autoriza
  const puedeModelos = usePermiso('modelos.editar')
  const [q, setQ] = useState('')
  const [filas, setFilas] = useState([])
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState(null)
  const [camara, setCamara] = useState(false)
  const [errCam, setErrCam] = useState('')
  const [mov, setMov] = useState(null)         // variante cuyos movimientos se ven
  const inputRef = useRef(null)
  const seq = useRef(0)

  const buscar = async texto => {
    const t = texto.trim()
    const n = ++seq.current
    if (t.length < 2) { setFilas([]); setError(null); return }
    setCargando(true)
    const r = await rpc('modelo_existencias', { p_texto: t })
    if (n !== seq.current) return           // llegó una búsqueda más nueva
    setCargando(false); setError(r.error); setFilas(r.data ?? [])
  }
  useEffect(() => { const h = setTimeout(() => buscar(q), 350); return () => clearTimeout(h) }, [q])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { inputRef.current?.focus() }, [])

  const grupos = useMemo(() => agruparModelos(filas), [filas])
  // Sucursales de la red que salen en la consulta (el podólogo o el operario solo «tienen» la suya, pero pueden pedir a cualquiera).
  const sedesRed = useMemo(() => [...new Map(grupos.flatMap(g => g.sedes ?? []).map(x => [x.id, x])).values()], [grupos])
  const [pedir, setPedir] = useState({})        // { producto_id: cantidad }
  const todas = useMemo(() => Object.fromEntries(grupos.flatMap(g => g.variantes).map(v => [v.producto_id, v])), [grupos])
  const lineas = Object.entries(pedir).filter(([, c]) => num(c) > 0).map(([id, c]) => ({ producto_id: id, cantidad: num(c), v: todas[id] })).filter(l => l.v)

  const alEscanear = texto => { setQ(texto); setCamara(false); buscar(texto) }

  return (
    <div className="pagina">
      <PageHeader titulo="Consulta de producto" subtitulo="Escanea el QR o código de barras (o escribe el ID del modelo, SKU, nombre, color o talla) y mira cuántas piezas hay en cada sucursal" />
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="toolbar" style={{ gap: 8 }}>
          <Search size={16} />
          <input ref={inputRef} style={{ flex: 1, minWidth: 260 }} placeholder="Escanea o escribe: SCN1, rodillera negro M, 7502249090000…" value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') buscar(q) }} aria-label="Buscar producto" data-testid="consulta-buscar" />
          <button className="btn o" onClick={() => { setErrCam(''); setCamara(c => !c) }}>{camara ? <><CameraOff size={14} /> Cerrar cámara</> : <><Camera size={14} /> Escanear</>}</button>
        </div>
        {camara && <EscanerCamara onCodigo={alEscanear} onError={m => { setErrCam(m); setCamara(false) }} />}
        {errCam && <div style={{ color: 'var(--red)', fontSize: 13, marginTop: 8 }}>{errCam}</div>}
        {error && <div style={{ color: 'var(--red)', fontSize: 13, marginTop: 8 }}>{msgError(error)}</div>}
        {!cargando && q.trim().length < 2 && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>El lector de códigos de barras escribe aquí solo. También puedes combinar palabras: «medias beige M».</div>}
        {cargando && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>Buscando…</div>}
        {!cargando && q.trim().length >= 2 && !grupos.length && !error && <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>Sin coincidencias.</div>}
      </div>

      {grupos.map(g => <Modelo key={g.clave} g={g} sedeActivaId={sedeActivaId} pedir={pedir} setPedir={setPedir} puedeSolicitar={puedeSolicitar} puedeModelos={puedeModelos} nav={nav} setMov={setMov} />)}

      {mov && <ModalMovimientos v={mov} onClose={() => setMov(null)} />}
      {puedeSolicitar && lineas.length > 0 && (
        <Solicitud lineas={lineas} sedes={sedes} sedesRed={sedesRed} sedeActivaId={sedeActivaId} onLimpiar={() => setPedir({})}
          onListo={() => { setPedir({}); qc.invalidateQueries({ queryKey: [CLAVE] }); toast.success('Solicitud enviada: la autoriza la supervisora o un propietario; sigue su avance en Traspasos'); nav('/traspasos') }} />
      )}
    </div>
  )
}

function Modelo({ g, sedeActivaId, pedir, setPedir, puedeSolicitar, puedeModelos, nav, setMov }) {
  const [sedeId, setSedeId] = useState('')
  const [color, setColor] = useState('')
  const [talla, setTalla] = useState('')
  const [soloConExistencia, setSolo] = useState(false)
  const [vista, setVista] = useState('lista')
  const colores = [...new Set(g.variantes.map(v => v.color).filter(Boolean))]
  const tallas = [...new Set(g.variantes.map(v => v.talla).filter(Boolean))]
  const vars = filtrarVariantes(g.variantes, { color, talla, sedeId, soloConExistencia })
  const sedesVer = sedeId ? g.sedes.filter(s => s.id === sedeId) : g.sedes
  const totalModelo = g.variantes.reduce((a, v) => a + totalVariante(v), 0)
  const totalVista = vars.reduce((a, v) => a + totalVariante(v, sedeId), 0)
  const r = rangoPrecios(g.variantes)
  const rango = r ? (r.min === r.max ? moneda(r.min) : `${moneda(r.min)} – ${moneda(r.max)}`) : 'sin precio'
  const mx = matrizColorTalla(vars, sedeId)
  const hayEjes = colores.length > 0 || tallas.length > 0
  return (
    <div className="card" style={{ marginBottom: 12 }} data-testid="consulta-modelo">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{g.codigo} <span style={{ fontWeight: 400 }}>· {g.nombre}</span></div>
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>{g.marca ?? 'Sin marca'} · {g.categoria} · {g.variantes.length} variante{g.variantes.length === 1 ? '' : 's'} · precio {rango}</div>
          {puedeModelos && g.modelo_id && <button className="btn o sm" style={{ marginTop: 6 }} onClick={() => nav(`/inventario/modelos/${g.modelo_id}`)}><ExternalLink size={12} /> Abrir modelo</button>}
        </div>
        <div style={{ textAlign: 'right' }}><div style={{ fontSize: 24, fontWeight: 800 }}>{qty(totalModelo)}</div><div style={{ color: 'var(--muted)', fontSize: 12 }}>pzas en toda la red</div></div>
      </div>
      {hayEjes && (
        <div className="toolbar" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <label style={{ fontSize: 12 }}>Sucursal<br /><select value={sedeId} onChange={e => setSedeId(e.target.value)} aria-label="Filtrar por sucursal"><option value="">Todas</option>{g.sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
          {colores.length > 0 && <label style={{ fontSize: 12 }}>Color<br /><select value={color} onChange={e => setColor(e.target.value)} aria-label="Filtrar por color"><option value="">Todos</option>{colores.map(c => <option key={c}>{c}</option>)}</select></label>}
          {tallas.length > 0 && <label style={{ fontSize: 12 }}>Talla<br /><select value={talla} onChange={e => setTalla(e.target.value)} aria-label="Filtrar por talla"><option value="">Todas</option>{tallas.map(c => <option key={c}>{c}</option>)}</select></label>}
          <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={soloConExistencia} onChange={e => setSolo(e.target.checked)} /> Solo con existencia</label>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
            <button className={`btn sm ${vista === 'lista' ? '' : 'o'}`} onClick={() => setVista('lista')}>Lista</button>
            <button className={`btn sm ${vista === 'matriz' ? '' : 'o'}`} onClick={() => setVista('matriz')} data-testid="vista-matriz">Color × talla</button>
            {(color || talla || sedeId || soloConExistencia) && <b style={{ fontSize: 13 }}>{qty(totalVista)} pzas con este filtro</b>}
          </div>
        </div>)}
      {vista === 'lista' && (
        <div className="tabla-wrap"><table>
          <thead><tr>{colores.length > 0 && <th>Color</th>}{tallas.length > 0 && <th>Talla</th>}<th>ID (SKU)</th>
            {sedesVer.map(s => <th key={s.id} style={{ textAlign: 'right', background: s.id === sedeActivaId ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : undefined }}>{s.nombre}</th>)}
            <th style={{ textAlign: 'right' }}>Total</th>{puedeSolicitar && <th style={{ textAlign: 'right' }}>Solicitar</th>}<th /></tr></thead>
          <tbody>
            {vars.map(v => (
              <tr key={v.producto_id}>
                {colores.length > 0 && <td>{v.color ?? '—'}</td>}{tallas.length > 0 && <td><b>{v.talla ?? '—'}</b></td>}<td>{v.sku}</td>
                {sedesVer.map(s => { const e = v.porSede[s.id]; return <td key={s.id} style={{ textAlign: 'right', color: e == null || e <= 0 ? 'var(--muted)' : undefined, fontWeight: e > 0 ? 700 : 400 }}>{e == null ? '—' : qty(e)}</td> })}
                <td style={{ textAlign: 'right' }}><b>{qty(totalVariante(v, sedeId))}</b></td>
                {puedeSolicitar && <td style={{ textAlign: 'right' }}><input type="number" min="0" style={{ width: 70, textAlign: 'right' }} placeholder="0" value={pedir[v.producto_id] ?? ''} onChange={e => setPedir(p => ({ ...p, [v.producto_id]: e.target.value }))} aria-label={`Piezas a solicitar de ${v.sku}`} /></td>}
                <td><button className="btn o sm" title="Movimientos de esta variante" onClick={() => setMov(v)} aria-label={`Movimientos de ${v.sku}`}><History size={12} /></button></td>
              </tr>
            ))}
            {!vars.length && <tr><td colSpan={9} style={{ color: 'var(--muted)' }}>Ninguna variante cumple el filtro.</td></tr>}
          </tbody></table></div>)}
      {vista === 'matriz' && (
        <div className="tabla-wrap"><table data-testid="matriz-color-talla">
          <thead><tr><th>Color \ Talla</th>{mx.tallas.map(t => <th key={t} style={{ textAlign: 'right' }}>{t || '—'}</th>)}<th style={{ textAlign: 'right' }}>Total</th></tr></thead>
          <tbody>
            {mx.colores.map(c => (
              <tr key={c}><td><b>{c || '—'}</b></td>
                {mx.tallas.map(t => { const v = mx.celda(c, t); const e = v ? totalVariante(v, sedeId) : null
                  const detalle = v ? sedesVer.filter(s => num(v.porSede[s.id]) > 0).map(s => `${qty(v.porSede[s.id])} en ${s.nombre}`).join(' + ') : ''
                  return <td key={t} style={{ textAlign: 'right', color: e == null ? 'var(--muted)' : e <= 0 ? 'var(--red)' : undefined }} title={detalle || undefined}>
                    {e == null ? '·' : <><b>{qty(e)}</b>{detalle && !sedeId && <div style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 400 }}>{detalle}</div>}</>}</td> })}
                <td style={{ textAlign: 'right' }}><b>{qty(mx.totalColor(c))}</b></td></tr>))}
            <tr className="tot"><td><b>Total</b></td>{mx.tallas.map(t => <td key={t} style={{ textAlign: 'right' }}><b>{qty(mx.totalTalla(t))}</b></td>)}<td style={{ textAlign: 'right' }}><b>{qty(mx.total)}</b></td></tr>
          </tbody></table></div>)}
      <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 6 }}>«—» = la variante no se maneja en esa sucursal · «·» = no existe esa combinación.</div>
    </div>
  )
}

/** Detalle de movimientos de una variante (kardex de las sucursales a las que el usuario tiene acceso). */
function ModalMovimientos({ v, onClose }) {
  const k = useLectura('consulta-kardex', 'prp_kardex', { sedeId: null, sedeCol: false, filtros: { producto_id: v.producto_id }, orden: { columna: 'fecha', asc: false }, limite: 200 })
  return (
    <Modal open onClose={onClose} title={`Movimientos · ${v.sku}${v.color || v.talla ? ` (${[v.color, v.talla].filter(Boolean).join(' ')})` : ''}`} size="wide" footer={<button className="btn o" onClick={onClose}>Cerrar</button>}>
      {k.cargando && <div style={{ color: 'var(--muted)' }}>Cargando…</div>}
      {k.error && <div style={{ color: 'var(--red)' }}>{msgError(k.error)}</div>}
      {!k.cargando && !k.filas.length && <div style={{ color: 'var(--muted)' }}>Sin movimientos en las sucursales a las que tienes acceso.</div>}
      {k.filas.length > 0 && <div className="tabla-wrap"><table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Sucursal</th><th style={{ textAlign: 'right' }}>Cant.</th><th>Referencia</th><th>Nota</th></tr></thead>
        <tbody>{k.filas.map(m => <tr key={m.id}><td>{fechaHora(m.fecha)}</td><td>{TIPO_MOV[m.tipo] ?? m.tipo}</td><td>{m.sede_nombre}</td>
          <td style={{ textAlign: 'right' }}><b style={{ color: num(m.cantidad) < 0 ? 'var(--red)' : 'var(--green)' }}>{num(m.cantidad) > 0 ? '+' : ''}{qty(m.cantidad)}</b></td><td>{m.referencia_folio ?? m.referencia_tipo ?? '—'}</td><td>{m.nota ?? ''}</td></tr>)}</tbody></table></div>}
    </Modal>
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
