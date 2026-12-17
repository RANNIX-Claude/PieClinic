// «Sucursal de hoy»: la supervisora (y Administración) elige en qué sucursal trabaja; todo lo demás de la captura móvil (buscar por código, contar,
// dar de alta un producto, ver el resumen) se hace en ESA sucursal. No aparece para el inventarista (su sucursal la asigna Administración).
// RPC invm_sedes_trabajo / invm_elegir_sede (migración 460). Lo usan la web móvil y la app instalable /inv/.
import { useCallback, useEffect, useState } from 'react'
import { rpc } from '../../lib/api.js'

export default function SedeDeTrabajo({ onCambio, bloqueado = null }) {
  const [d, setD] = useState(null)
  const [cambiando, setCambiando] = useState(false)
  const [error, setError] = useState(null)
  const cargar = useCallback(async () => { const r = await rpc('invm_sedes_trabajo'); if (!r.error) setD(r.data) }, [])
  useEffect(() => { cargar() }, [cargar])
  if (!d?.puede_elegir) return null
  const elegir = async e => {
    const id = e.target.value; if (!id || id === d.actual) return
    setCambiando(true); setError(null)
    const r = await rpc('invm_elegir_sede', { p_sede: id })
    setCambiando(false)
    if (r.error) { setError(r.error.message || 'No se pudo cambiar de sucursal.'); return }
    setD(x => ({ ...x, actual: id })); await onCambio?.()
  }
  return (
    <div style={{ border: '1.5px solid var(--ac, var(--primary, #1B3F7A))', borderRadius: 12, padding: '10px 12px', margin: '0 0 12px', background: 'var(--card, var(--white, #fff))' }}>
      <label style={{ display: 'block', fontWeight: 800, fontSize: 14, marginBottom: 6 }} htmlFor="invm-sede-trabajo">📍 Sucursal en la que trabajas hoy</label>
      <select id="invm-sede-trabajo" value={d.actual ?? ''} onChange={elegir} disabled={cambiando || !!bloqueado}
        style={{ width: '100%', minHeight: 48, fontSize: 16, padding: '0 10px', borderRadius: 10, border: '1.5px solid var(--bd, var(--border, #d1d5db))', background: 'var(--card, var(--white, #fff))', color: 'inherit' }}>
        {!d.actual && <option value="">— Elige la sucursal —</option>}
        {d.sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}{s.conteo_abierto ? '' : ' (sin conteo abierto)'}</option>)}
      </select>
      {bloqueado && <div style={{ fontSize: 12.5, color: '#b45309', marginTop: 6 }}>{bloqueado}</div>}
      {error && <div role="alert" style={{ fontSize: 12.5, color: '#b91c1c', marginTop: 6 }}>{error}</div>}
    </div>
  )
}
