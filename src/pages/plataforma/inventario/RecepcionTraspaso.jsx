// Recepción del traspaso con evidencia digital, «como el repartidor de Amazon» (migración 470, pedido del dueño 2026-12-17).
// Quien recibe en la tienda revisa cada partida (completa, faltante, caja vacía, dañada; foto si viene vacía o dañada),
// anota su nombre, toma la foto de la entrega, ve el resumen («¿estás de acuerdo con todo?»), deja una nota si hace falta
// («falta el documento tal») y firma en el celular. Al aceptar, el inventario entra a la sucursal que recibe y lo que no llegó
// queda como diferencia formal (se resuelve después en el detalle).
import { useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Camera, Check, PackageX, PackageMinus, AlertTriangle } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { supabase } from '../../../lib/supabase'
import { rpc } from '../../../lib/api'
import { BUCKETS } from '../../../lib/urlFirmada'
import Modal from '../../../components/ui/Modal'
import FirmaPad from '../../../components/ui/FirmaPad'
import CamaraFoto from '../../../components/ui/CamaraFoto'
import { num, qty } from './comun'
import { problemaPartida, cantidadRecibida } from '../../../lib/plataforma/recepcionTraspaso'

export const CONDICIONES = {
  completo: { label: 'Completo', icono: Check, color: 'var(--green, #16a34a)' },
  faltante: { label: 'Faltante', icono: PackageMinus, color: '#d97706' },
  vacio: { label: 'Caja vacía', icono: PackageX, color: 'var(--red)' },
  danado: { label: 'Dañado', icono: AlertTriangle, color: 'var(--red)' },
}

export default function RecepcionTraspaso({ tr, lineas, mapa, lleva, onClose }) {
  const { organizacion, perfil, rol, user } = useApp()
  const yo = [perfil?.nombre, perfil?.apellidos].filter(Boolean).join(' ')
  // El dueño o la dueña que lleva el paquete lo entrega con su celular («como el de Amazon»); la tienda también puede recibirlo en su equipo.
  const [quien, setQuien] = useState(rol === 'administrador' ? 'entrego' : 'recibo')
  const [v, setV] = useState(() => Object.fromEntries(lineas.map(l => [l.id, { condicion: '', cant: '', motivo: '', foto: null }])))
  // Quién recibe = alguien del personal de la sucursal que recibe (combo; migración 471). Si la sucursal aún no tiene personal registrado, se escribe.
  const [personal, setPersonal] = useState(null)   // [{ tipo, id, nombre, puesto }]
  const [sel, setSel] = useState('')               // 'tipo:id'
  const [recibeTexto, setRecibeTexto] = useState('')
  const miClave = lista => { const m = (lista ?? []).find(x => x.tipo === 'perfil' && x.id === user?.id); return m ? `perfil:${m.id}` : '' }
  useEffect(() => {
    let vivo = true
    rpc('traspaso_personal_destino', { p_traspaso: tr.id }).then(({ data, error }) => {
      if (!vivo) return
      if (error) { toast.error(`No se pudo leer el personal de la sucursal: ${error.message}`); setPersonal([]); return }
      setPersonal(data ?? [])
      if (quien === 'recibo') setSel(miClave(data))
    })
    return () => { vivo = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tr.id])
  const conLista = (personal?.length ?? 0) > 0
  const elegido = conLista ? personal.find(x => `${x.tipo}:${x.id}` === sel) : null
  const recibe = conLista ? (elegido?.nombre ?? '') : recibeTexto
  const [entrega, setEntrega] = useState(quien === 'entrego' ? yo : (lleva || ''))
  const cambiarQuien = q => { setQuien(q); if (q === 'entrego') { setEntrega(yo); if (sel && sel === miClave(personal)) setSel(''); if (recibeTexto === yo) setRecibeTexto('') } else { setSel(miClave(personal)); if (!conLista) setRecibeTexto(yo); if (entrega === yo) setEntrega(lleva && lleva !== yo ? lleva : '') } }
  const [fotoEntrega, setFotoEntrega] = useState(null)
  const [nota, setNota] = useState('')
  const [deAcuerdo, setDeAcuerdo] = useState(false)
  const [hayFirma, setHayFirma] = useState(false)
  const [hayFirmaEntrega, setHayFirmaEntrega] = useState(false)
  const [camara, setCamara] = useState(null)       // 'entrega' | linea_id
  const [guardando, setGuardando] = useState(false)
  const firma = useRef(null), firmaEntrega = useRef(null)

  const set = (id, k, val) => setV(x => ({ ...x, [id]: { ...x[id], [k]: val } }))
  const todasCompletas = () => setV(x => Object.fromEntries(lineas.map(l => [l.id, { ...x[l.id], condicion: 'completo' }])))
  const problemas = lineas.map(l => problemaPartida(l.cantidad_enviada, v[l.id]))
  const partidasListas = problemas.every(p => !p)
  const cuenta = Object.fromEntries(Object.keys(CONDICIONES).map(k => [k, lineas.filter(l => v[l.id].condicion === k).length]))
  const piezasEnv = lineas.reduce((s, l) => s + num(l.cantidad_enviada), 0)
  const piezasRec = lineas.reduce((s, l) => s + (v[l.id].condicion ? cantidadRecibida(l.cantidad_enviada, v[l.id]) : 0), 0)
  const hayDif = piezasRec < piezasEnv
  const faltan = [
    !partidasListas && 'revisa todas las partidas',
    !recibe.trim() && (conLista ? 'elegir quién recibe' : 'nombre de quien recibe'),
    !fotoEntrega && 'foto de la entrega',
    !deAcuerdo && 'confirmar el resumen',
    !hayFirma && 'firma de quien recibe',
  ].filter(Boolean)

  const subir = async (blob, nombre, tipo) => {
    const ruta = `${organizacion.id}/traspasos/${tr.id}/recepcion-${Date.now()}-${nombre}`
    const up = await supabase.storage.from(BUCKETS.documentos).upload(ruta, blob, { contentType: tipo, upsert: false })
    if (up.error) throw new Error(`No se pudo subir ${nombre}: ${up.error.message}`)
    return ruta
  }

  const aceptar = async () => {
    if (faltan.length) return toast.error(`Falta: ${faltan.join(', ')}`)
    setGuardando(true)
    try {
      const pngFirma = await firma.current.toBlob()
      const pngEntrega = hayFirmaEntrega ? await firmaEntrega.current.toBlob() : null
      const rutaFirma = await subir(pngFirma, 'firma-recibe.png', 'image/png')
      const rutaFirmaEntrega = pngEntrega ? await subir(pngEntrega, 'firma-entrega.png', 'image/png') : null
      const rutaFoto = await subir(fotoEntrega.blob, 'entrega.jpg', 'image/jpeg')
      const partidas = []
      for (const [i, l] of lineas.entries()) {
        const p = v[l.id]
        const ev = p.foto && p.condicion !== 'completo' ? await subir(p.foto.blob, `partida-${i + 1}.jpg`, 'image/jpeg') : null
        partidas.push({ linea_id: l.id, cantidad_recibida: cantidadRecibida(l.cantidad_enviada, p), condicion: p.condicion, motivo: p.motivo.trim() || null, evidencia_path: ev })
      }
      const { error } = await rpc('traspaso_recibir_firmado', {
        p_traspaso: tr.id, p_lineas: partidas, p_recibio_nombre: recibe.trim(), p_recibio_tipo: elegido?.tipo ?? null, p_recibio_id: elegido?.id ?? null, p_firma_path: rutaFirma, p_foto_path: rutaFoto,
        p_entrego_nombre: entrega.trim() || null, p_entrego_firma_path: rutaFirmaEntrega, p_nota: nota.trim() || null,
      })
      if (error) throw new Error(error.message)
      toast.success(hayDif ? 'Recepción firmada con diferencias: lo que llegó ya está en el inventario de la sucursal' : 'Recepción firmada: el producto ya está en el inventario de la sucursal')
      onClose(true)
    } catch (e) {
      toast.error(e.message || 'No se pudo registrar la recepción')
    } finally { setGuardando(false) }
  }

  const foto = blob => ({ blob, url: URL.createObjectURL(blob) })
  return (
    <Modal open onClose={() => onClose(false)} title={`Recibir traspaso ${tr.folio}`} size="wide"
      footer={<>
        <button className="btn o" onClick={() => onClose(false)} disabled={guardando}>Cancelar</button>
        <button className="btn" disabled={guardando || faltan.length > 0} onClick={aceptar} title={faltan.length ? `Falta: ${faltan.join(', ')}` : ''}>
          {guardando ? 'Guardando…' : 'Aceptar recepción'}
        </button>
      </>}>
      <div style={{ fontSize: 13, marginBottom: 10 }}>{tr.sede_origen} → <b>{tr.sede_destino}</b> · {lineas.length} partida(s), {qty(piezasEnv)} pieza(s) enviadas{lleva ? ` · lo trae ${lleva}` : ''}</div>

      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }} role="group" aria-label="Quién usa este equipo">
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>¿Quién usa este equipo?</span>
        <button type="button" className={`btn sm ${quien === 'entrego' ? '' : 'o'}`} aria-pressed={quien === 'entrego'} onClick={() => cambiarQuien('entrego')}>Yo entrego el paquete</button>
        <button type="button" className={`btn sm ${quien === 'recibo' ? '' : 'o'}`} aria-pressed={quien === 'recibo'} onClick={() => cambiarQuien('recibo')}>Yo recibo en la tienda</button>
      </div>
      {quien === 'entrego' && <div className="bd" style={{ display: 'block', marginBottom: 10, fontSize: 13 }}>Pásale el equipo a la persona de la tienda: que revise cada partida, escriba su nombre y firme de recibido. Tú tomas la foto de lo que entregas.</div>}
      <h4 style={{ margin: '4px 0 6px' }}>1 · Revisa cada partida</h4>
      <button type="button" className="btn o sm" style={{ marginBottom: 8 }} onClick={todasCompletas}><Check size={13} style={{ verticalAlign: -2 }} /> Todo llegó completo</button>
      <div style={{ display: 'grid', gap: 8 }}>
        {lineas.map((l, i) => { const p = v[l.id], prob = problemas[i]; return (
          <div key={l.id} className="card" style={{ padding: 10, borderLeft: `4px solid ${p.condicion ? CONDICIONES[p.condicion].color : 'var(--border)'}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div><b>{mapa[l.producto_id]?.nombre ?? 'Producto'}</b><div style={{ fontSize: 12, color: 'var(--muted)' }}>{mapa[l.producto_id]?.sku ?? ''} · enviadas {qty(l.cantidad_enviada)}</div></div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }} role="group" aria-label={`Cómo llegó ${mapa[l.producto_id]?.nombre ?? ''}`}>
                {Object.entries(CONDICIONES).map(([k, c]) => { const I = c.icono; return (
                  <button key={k} type="button" className={`btn sm ${p.condicion === k ? '' : 'o'}`} aria-pressed={p.condicion === k} onClick={() => set(l.id, 'condicion', k)}><I size={12} style={{ verticalAlign: -2 }} /> {c.label}</button>) })}
              </div>
            </div>
            {p.condicion && p.condicion !== 'completo' && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 8 }}>
              {p.condicion !== 'vacio' && <label style={{ fontSize: 12 }}>Llegaron bien<br /><input type="number" min="0" max={l.cantidad_enviada} step="any" style={{ width: 90 }} value={p.cant} onChange={e => set(l.id, 'cant', e.target.value)} /></label>}
              <label style={{ fontSize: 12, flex: 1, minWidth: 180 }}>Detalle<br /><input value={p.motivo} onChange={e => set(l.id, 'motivo', e.target.value)} placeholder="Qué pasó (opcional)" style={{ width: '100%' }} /></label>
              <button type="button" className="btn o sm" onClick={() => setCamara(l.id)}><Camera size={13} style={{ verticalAlign: -2 }} /> {p.foto ? 'Repetir foto' : `Foto${p.condicion === 'faltante' ? ' (opcional)' : ''}`}</button>
              {p.foto && <img src={p.foto.url} alt="Evidencia de la partida" style={{ height: 48, borderRadius: 6 }} />}
            </div>}
            {prob && p.condicion && <div style={{ fontSize: 12, color: 'var(--red)', marginTop: 4 }}>{prob}</div>}
          </div>) })}
      </div>

      <h4 style={{ margin: '14px 0 6px' }}>2 · Evidencia de la entrega</h4>
      <div className="grid2">
        <label style={{ fontSize: 12 }}>Quién recibe en {tr.sede_destino}<br />
          {personal == null ? <span style={{ color: 'var(--muted)' }}>Cargando personal…</span>
            : conLista ? <select value={sel} onChange={e => setSel(e.target.value)} style={{ width: '100%' }} aria-label="Quién recibe">
                <option value="">— Elige a la persona de la sucursal —</option>
                {personal.map(x => <option key={`${x.tipo}:${x.id}`} value={`${x.tipo}:${x.id}`}>{x.nombre}{x.puesto ? ` · ${x.puesto}` : ''}</option>)}
              </select>
            : <><input value={recibeTexto} onChange={e => setRecibeTexto(e.target.value)} placeholder="Nombre completo" style={{ width: '100%' }} /><span style={{ fontSize: 11, color: '#d97706' }}>Esta sucursal no tiene personal registrado: escribe el nombre.</span></>}
        </label>
        <label style={{ fontSize: 12 }}>Quién entrega<br /><input value={entrega} onChange={e => setEntrega(e.target.value)} placeholder="Nombre de quien trae el paquete" style={{ width: '100%' }} /></label>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <button type="button" className="btn o" onClick={() => setCamara('entrega')}><Camera size={14} style={{ verticalAlign: -2 }} /> {fotoEntrega ? 'Repetir foto de la entrega' : 'Tomar foto de la entrega'}</button>
        {fotoEntrega ? <img src={fotoEntrega.url} alt="Foto de la entrega" style={{ height: 64, borderRadius: 6 }} /> : <span style={{ fontSize: 12, color: 'var(--muted)' }}>El paquete abierto con el producto (obligatoria)</span>}
      </div>

      <h4 style={{ margin: '14px 0 6px' }}>3 · ¿Estás de acuerdo con todo?</h4>
      <div className={`bd ${hayDif ? 'r' : 'g'}`} style={{ display: 'block', marginBottom: 8 }}>
        Recibes <b>{qty(piezasRec)}</b> de {qty(piezasEnv)} pieza(s): {Object.entries(cuenta).filter(([, n]) => n).map(([k, n]) => `${n} ${CONDICIONES[k].label.toLowerCase()}`).join(', ') || 'falta revisar las partidas'}.
        {hayDif && ' Lo que no llegó queda como diferencia por aclarar.'}
      </div>
      <label style={{ fontSize: 12, display: 'block' }}>Nota al firmar (opcional)<br /><textarea rows={2} value={nota} onChange={e => setNota(e.target.value)} placeholder="Por ejemplo: falta el documento tal, la caja venía abierta…" style={{ width: '100%' }} /></label>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '8px 0', fontSize: 13 }}>
        <input type="checkbox" checked={deAcuerdo} onChange={e => setDeAcuerdo(e.target.checked)} disabled={!partidasListas} /> Revisé el paquete y estoy de acuerdo con lo que aquí dice
      </label>
      <div className="grid2">
        <FirmaPad ref={firma} etiqueta={`Firma de quien recibe${recibe.trim() ? ` · ${recibe.trim()}` : ''} (obligatoria)`} onChange={setHayFirma} />
        <FirmaPad ref={firmaEntrega} etiqueta={`Firma de quien entrega${entrega.trim() ? ` · ${entrega.trim()}` : ''} (opcional)`} onChange={setHayFirmaEntrega} />
      </div>
      {faltan.length > 0 && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>Para aceptar falta: {faltan.join(', ')}.</div>}

      <CamaraFoto open={!!camara} onClose={() => setCamara(null)} titulo={camara === 'entrega' ? 'Foto de la entrega' : 'Foto de la partida'}
        onFoto={async blob => { if (camara === 'entrega') setFotoEntrega(foto(blob)); else if (camara) set(camara, 'foto', foto(blob)) }} />
    </Modal>
  )
}
