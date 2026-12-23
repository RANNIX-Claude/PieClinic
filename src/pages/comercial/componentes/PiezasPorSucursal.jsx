// Editar producto › «Piezas por sucursal» (563): Administración escribe cuántas piezas hay en cada una. Cada cambio queda en el kardex y en la
// bitácora con su motivo; si alguien vendió o movió piezas mientras tanto, la base lo rechaza y aquí se vuelve a leer.
import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { rpc } from '../../../lib/api'
import { cambiosDePiezas } from '../../../lib/comercial/piezasSucursal'
import { CLAVE as CLAVE_INV } from '../../plataforma/inventario/comun'
import FormField from '../../../components/ui/FormField'
import { textoError } from './comun'

const MOTIVOS = ['Conteo físico', 'Corrección de captura', 'Pieza no registrada', 'Pieza dañada o perdida']
const corto = s => s.replace(/^pie clinic\s+/i, '')

/** sedeActivaId: esa sucursal sale primero y con el cursor puesto. motivoInicial: motivo ya elegido (se puede cambiar). */
export default function PiezasPorSucursal({ productoId, provisional, sedeActivaId, motivoInicial = '', onListo, onPendiente }) {
  const qc = useQueryClient()
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState(null)
  const [escrito, setEscrito] = useState({})
  const [motivo, setMotivo] = useState(motivoInicial)
  const [guardando, setGuardando] = useState(false)
  const cargar = useCallback(() => rpc('producto_piezas', { p_producto: productoId }).then(({ data, error: e }) => {
    if (e) setError(e.code === 'PGRST202' || e.code === '42883' ? 'Este ambiente todavía no tiene activada la edición de piezas.' : textoError(e))
    else { setError(null); setFilas(data ?? []) }
  }), [productoId])
  useEffect(() => { cargar() }, [cargar])
  const { cambios, error: errorCaptura } = cambiosDePiezas(filas, escrito)
  const pendiente = cambios.length > 0 || !!errorCaptura
  useEffect(() => { onPendiente?.(pendiente) }, [pendiente]) // eslint-disable-line react-hooks/exhaustive-deps

  const guardar = async () => {
    if (errorCaptura) return toast.error(errorCaptura)
    if (!motivo) return toast.error('Elige el motivo del cambio')
    setGuardando(true)
    const { data, error: e } = await rpc('producto_piezas_fijar', { p_producto: productoId, p_cambios: cambios.map(({ sede_id, antes, piezas }) => ({ sede_id, antes, piezas })), p_motivo: motivo }).catch(x => ({ error: x }))
    setGuardando(false)
    if (e) { toast.error(textoError(e)); cargar(); return }
    toast.success(cambios.map(c => `${corto(c.nombre)}: ${c.antes} → ${c.piezas}`).join(' · '))
    setFilas(data.filas); setEscrito({}); setMotivo(motivoInicial)
    qc.invalidateQueries({ queryKey: [CLAVE_INV] })
    onListo?.()
  }

  const total = (filas ?? []).reduce((s, f) => { const c = cambios.find(x => x.sede_id === f.sede_id); return s + Number(c ? c.piezas : f.existencia) }, 0)
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <h4 style={{ marginBottom: 6 }}>Piezas por sucursal</h4>
      {provisional ? <div className="text-muted" style={{ fontSize: 13 }}>Primero da de alta el producto; después podrás cambiar sus piezas.</div>
        : error ? <div className="hint" style={{ fontSize: 13 }}>{error}</div>
        : !filas ? <div className="text-muted" style={{ fontSize: 13 }}>Cargando…</div> : (<>
          {[...filas].sort((a, b) => (b.sede_id === sedeActivaId) - (a.sede_id === sedeActivaId)).map(f => {
            const c = cambios.find(x => x.sede_id === f.sede_id)
            return (
              <div key={f.sede_id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 0', borderBottom: '1px solid var(--row-line)', fontSize: 13 }}>
                <label htmlFor={`pz-${f.sede_id}`} style={{ flex: 1, minWidth: 0 }}>{corto(f.nombre)}
                  {f.bloqueo && <small style={{ display: 'block', color: 'var(--muted)' }}>{f.bloqueo}</small>}</label>
                {c && <small style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>antes {c.antes}</small>}
                <input id={`pz-${f.sede_id}`} type="number" min="0" step="1" autoFocus={!!sedeActivaId && f.sede_id === sedeActivaId} inputMode="numeric" disabled={!!f.bloqueo || guardando} value={escrito[f.sede_id] ?? String(f.existencia)}
                  onWheel={e => e.currentTarget.blur()} onFocus={e => e.currentTarget.select()} onChange={e => { const v = e.target.value; setEscrito(x => ({ ...x, [f.sede_id]: v })) }}
                  style={{ width: 80, textAlign: 'center', padding: '6px 8px', border: `1.5px solid ${c ? 'var(--accent)' : 'var(--border)'}`, borderRadius: 8, fontWeight: 700, opacity: f.bloqueo ? 0.55 : 1 }} />
              </div>)
          })}
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', fontSize: 13 }}><b>Total</b><b style={{ width: 80, textAlign: 'center' }}>{total.toLocaleString('es-MX')}</b></div>
          {pendiente && <>
            <FormField label="Motivo" required as="select" value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Elige…" options={MOTIVOS.map(m => ({ value: m, label: m }))} />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><button className="btn" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar piezas'}</button><button className="btn o" disabled={guardando} onClick={() => { setEscrito({}); setMotivo(motivoInicial) }}>Deshacer</button></div>
          </>}
        </>)}
    </div>
  )
}
