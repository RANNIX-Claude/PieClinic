// Avance (solo administrador y supervisor): cuánto lleva cada sucursal. Solo lectura; aprobar personas, precios y conteos se hace en el sistema de escritorio.
import { useEffect, useState } from 'react'
import { rpc } from '../../../src/lib/api.js'
import { resumenSucursal, totalesAvance } from '../../../src/lib/plataforma/inventarioMovil.js'

const Barra = ({ pct, color }) => <div className="barra" role="progressbar" aria-valuenow={pct}><i style={{ width: `${pct}%`, ...(color ? { background: color } : {}) }} /></div>

export default function Avance() {
  const [filas, setFilas] = useState(null)
  const [error, setError] = useState(null)
  const cargar = async () => { const r = await rpc('invm_avance'); if (r.error) setError(r.error.message); else { setError(null); setFilas(r.data ?? []) } }
  useEffect(() => { cargar(); const t = setInterval(cargar, 30000); return () => clearInterval(t) }, [])
  if (error) return <div className="aviso rojo">{error}</div>
  if (!filas) return <p className="hint">Cargando…</p>
  const t = totalesAvance(filas)
  return (<>
    <h2>Avance por sucursal</h2>
    <p className="hint">{t.pctGeneral}% contado en las abiertas · {t.aprobadas}/{t.sucursales} aprobadas · {t.preciosPendientes} precios y {t.personasPendientes} personas por aprobar (en escritorio)</p>
    <button className="btn o sm" onClick={cargar}>Actualizar</button>
    <div className="lista-cap" style={{ marginTop: 10 }}>
      {filas.map(f => { const r = resumenSucursal(f); return (
        <div key={f.sede_id} className="card">
          <div className="fila sp"><b>{f.sede}</b><span>{f.captura_cerrada_en && <span className="chip" style={{ marginRight: 4 }}>🔒 Captura cerrada</span>}<span className={`chip ${r.listo ? 'v' : r.sinConteo ? '' : 'a'}`}>{r.sinConteo ? 'Sin conteo' : r.aprobado ? 'Aprobado' : r.listo ? 'Listo' : 'En captura'}</span></span></div>
          {!r.sinConteo && <>
            <div className="sub" style={{ margin: '6px 0 3px' }}>Contado {f.contados}/{f.catalogo} ({r.pctContado}%)</div><Barra pct={r.pctContado} />
            <div className="sub" style={{ margin: '6px 0 3px' }}>Con foto {f.con_foto}/{f.contados} ({r.pctFoto}%)</div><Barra pct={r.pctFoto} color="#F07A1A" />
            <div className="sub" style={{ marginTop: 6 }}>{r.personasActivas} personas · {r.nuevos} productos nuevos · {r.preciosPendientes} precios por aprobar{f.con_inconsistencia ? <> · <b style={{ color: 'var(--ambar)' }}>{f.con_inconsistencia} con inconsistencia</b></> : null}</div>
            {(f.personas ?? []).length > 0 && <div className="sub" style={{ marginTop: 4 }}>Capturan: {f.personas.map(p => p.nombre + (p.cerrada ? ' 🔒' : '')).join(', ')}</div>}</>}
        </div>) })}
    </div>
  </>)
}
