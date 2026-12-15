// Buscador de paciente por nombre, teléfono o expediente (prp_pacientes). Devuelve el paciente elegido por onElegir.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { leer, insertar, rpc } from '../../../lib/api'
import { useApp } from '../../../context/AppContext'
import { leerSnapshot } from '../../../lib/offline/almacen'
import { telefono } from '../../../lib/formato'
import { terminoServidor, coincideCliente, pareceFolioMonedero } from '../../../lib/comercial/buscarCliente'
import { moneda } from '../../../lib/formato'

const campo = { width: '100%', padding: '8px 10px', fontSize: 14, border: '1.5px solid var(--accent)', borderRadius: 8, background: '#fff' }   // campos del alta rápida con su contorno bien marcado

export default function PacienteBuscador({ valor, onElegir, placeholder = 'Buscar cliente por nombre, teléfono, expediente o folio de monedero…', deshabilitado, inputRef, autoFocus, destacado, listarAlEnfocar, onGeneral }) {
  const { sedeActivaId } = useApp()
  const [nuevo, setNuevo] = useState(null) // { nombre, apellido, tel } mientras se da de alta un cliente
  const [guardando, setGuardando] = useState(false)
  const crearCliente = async () => {
    setGuardando(true); setError(null)
    const r = await insertar('pacientes', { nombre: nuevo.nombre.trim(), apellido_paterno: nuevo.apellido.trim() || null, telefono_celular: nuevo.tel.trim() || null, sede_registro_id: sedeActivaId, alta_rapida: true, tipo_registro: 'cliente', origen_registro: 'recepcion' })
    setGuardando(false)
    if (r.error) { setError(r.error.message); return }
    const fila = Array.isArray(r.data) ? r.data[0] : r.data
    onElegir({ ...fila, nombre_completo: [fila.nombre, fila.apellido_paterno].filter(Boolean).join(' ') }); setNuevo(null); setTexto('')
  }
  const [texto, setTexto] = useState('')
  const [res, setRes] = useState([])
  const [buscando, setBuscando] = useState(false)
  const [error, setError] = useState(null)
  const [abierto, setAbierto] = useState(false)   // lista ordenada al enfocar el campo (solo si listarAlEnfocar)
  const listando = !!listarAlEnfocar && abierto && texto.trim().length < 2

  useEffect(() => {
    if (texto.trim().length < 2 && !listando) { setRes([]); return }
    const id = setTimeout(async () => {
      setBuscando(true)
      if (!navigator.onLine) {   // sin internet: se busca en la copia de pacientes (solo datos mínimos) guardada al abrir la caja
        const copia = (await leerSnapshot('pacientes-min')) ?? []
        const t = texto.trim().toLowerCase()
        setBuscando(false); setError(null)
        setRes(copia.filter(p => coincideCliente(p, t)).sort((a, b) => String(a.nombre_completo ?? '').localeCompare(String(b.nombre_completo ?? ''), 'es')).slice(0, listando ? 30 : 8))
        return
      }
      if (pareceFolioMonedero(texto)) {   // folio del monedero (453): trae a su dueño con su saldo
        const m = await rpc('monedero_por_folio', { p_folio: texto })
        setBuscando(false); setError(m.error?.message ?? (m.data ? null : `No hay monedero con el folio ${texto.trim().toUpperCase()}`))
        setRes(m.data ? [m.data] : []); return
      }
      const r = await leer('prp_pacientes', { sedeCol: false, ...(listando ? {} : { buscar: { columnas: ['nombre', 'apellido_paterno', 'apellido_materno', 'telefono_celular', 'numero_expediente'], texto: terminoServidor(texto) } }), orden: [{ columna: 'nombre', asc: true }, { columna: 'apellido_paterno', asc: true }], limite: listando ? 30 : 60,
        columnas: 'id,nombre,apellido_paterno,apellido_materno,nombre_completo,telefono_celular,numero_expediente,fecha_nacimiento,es_menor,tiene_datos_fiscales,tipo_registro' })
      setBuscando(false); setError(r.error?.message ?? null); setRes(listando ? r.data : (r.data ?? []).filter(p => coincideCliente(p, texto)).slice(0, 8))
    }, 300)
    return () => clearTimeout(id)
  }, [texto, listando])

  if (valor) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--border)', borderRadius: 8, padding: '7px 10px', background: 'var(--accent-light)' }}>
        <div style={{ flex: 1, fontSize: 13 }}><b>{valor.nombre_completo ?? valor.nombre}</b> · {valor.numero_expediente ?? 'cliente'} · {telefono(valor.telefono_celular)}</div>
        {!deshabilitado && <button type="button" className="btn o" onClick={() => onElegir(null)} aria-label="Quitar paciente"><X size={13} /></button>}
      </div>
    )
  }
  return (
    <div style={{ position: 'relative' }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setAbierto(false) }}>
      <input ref={inputRef} autoFocus={autoFocus} value={texto} onChange={e => setTexto(e.target.value)} onFocus={() => setAbierto(true)} onKeyDown={e => { if (e.key === 'Escape') setAbierto(false) }} placeholder={placeholder} disabled={deshabilitado}
        style={{ width: '100%', ...(destacado ? { fontSize: 17, padding: '11px 14px', border: '2px solid var(--accent)', borderRadius: 12 } : {}) }} />
      {(texto.trim().length >= 2 || listando) && (
        <div className="card" style={{ position: 'absolute', zIndex: 30, left: 0, right: 0, top: '100%', marginTop: 2, padding: 4, maxHeight: 260, overflow: 'auto' }}>
          {onGeneral && <button type="button" className="btn" style={{ margin: 4, width: 'calc(100% - 8px)' }} onClick={() => { onGeneral(); setAbierto(false); setTexto('') }}>Cliente general (no quiere dar su nombre)</button>}
          {listando && !buscando && res.length > 0 && <div className="text-muted" style={{ padding: '4px 10px', fontSize: 11.5 }}>Clientes en orden alfabético — escribe para filtrar</div>}
          {buscando && <div className="text-muted" style={{ padding: 8, fontSize: 12.5 }}>Buscando…</div>}
          {error && <div className="text-red" style={{ padding: 8, fontSize: 12.5 }}>{error}</div>}
          {!buscando && !error && res.length === 0 && <div className="text-muted" style={{ padding: 8, fontSize: 12.5 }}>Sin coincidencias.</div>}
          {navigator.onLine && !nuevo && <button type="button" className="btn o" style={{ margin: 4 }} onClick={() => { const [n, ...r] = texto.trim().split(/\s+/); setNuevo({ nombre: n ?? '', apellido: r.join(' '), tel: '' }) }}>+ Nuevo cliente (nombre y teléfono)</button>}
          {nuevo && (
            <div style={{ padding: 8, display: 'grid', gap: 6 }}>
              <input aria-label="Nombre del cliente" style={campo} placeholder="Nombre" value={nuevo.nombre} onChange={e => setNuevo(n => ({ ...n, nombre: e.target.value }))} />
              <input aria-label="Apellido del cliente" style={campo} placeholder="Apellido" value={nuevo.apellido} onChange={e => setNuevo(n => ({ ...n, apellido: e.target.value }))} />
              <input aria-label="Teléfono del cliente" style={campo} placeholder="Teléfono celular" value={nuevo.tel} onChange={e => setNuevo(n => ({ ...n, tel: e.target.value }))} />
              <button type="button" className="btn" disabled={!nuevo.nombre.trim() || guardando} onClick={crearCliente}>{guardando ? 'Guardando…' : 'Guardar cliente y usarlo'}</button>
              <span className="text-muted" style={{ fontSize: 11.5 }}>Es solo cliente: no tiene expediente. Si después se atiende en podología, se le da de alta como paciente y conserva su historial.</span>
            </div>)}
          {res.map(p => (
            <button type="button" key={p.id} onClick={() => { onElegir(p); setTexto('') }}
              style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', padding: '7px 10px', cursor: 'pointer', fontSize: 13, color: 'var(--text)', borderRadius: 6 }}>
              <b>{p.nombre_completo}</b> <span className="text-muted">· {p.tipo_registro === 'cliente' ? 'cliente' : (p.numero_expediente ?? 's/exp.')} · {telefono(p.telefono_celular)}</span>
              {p.folio && <span className="bd v" style={{ marginLeft: 6 }}>Monedero {p.folio} · {moneda(p.saldo)}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
