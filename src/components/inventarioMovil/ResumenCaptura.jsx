// Resumen de lo capturado en el inventario inicial móvil (RPC invm_resumen, migración 406): cifras, por fabricante (marca) y por línea.
// Lo usan el operario («Mi resumen» en la app instalable y en /app/inventario-movil) y el propietario (pantalla Inventario inicial móvil).
// Estilos en línea con respaldo de variables para verse igual en las dos apps.
import { useState } from 'react'

const moneda = n => Number(n ?? 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })
const entero = n => Number(n ?? 0).toLocaleString('es-MX')
const BORDE = '1px solid var(--bd, var(--border, #d1d5db))'
const MUTED = 'var(--mu, var(--muted, #6b7280))'

export function Cifra({ titulo, valor, aviso }) {
  return (
    <div style={{ border: BORDE, borderRadius: 12, padding: '10px 12px', background: 'var(--card, var(--white, #fff))' }}>
      <div style={{ fontSize: 11.5, color: MUTED }}>{titulo}</div>
      <div style={{ fontSize: 24, fontWeight: 800, lineHeight: 1.15 }}>{valor}</div>
      {aviso && <div style={{ fontSize: 11.5, color: MUTED }}>{aviso}</div>}
    </div>
  )
}

function Lista({ titulo, filas }) {
  const [abierto, setAbierto] = useState(true)
  return (
    <div style={{ border: BORDE, borderRadius: 12, marginTop: 10, background: 'var(--card, var(--white, #fff))' }}>
      <button type="button" onClick={() => setAbierto(v => !v)} aria-expanded={abierto}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '12px 14px', background: 'none', border: 0, fontSize: 15, fontWeight: 800, color: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
        <span>{titulo} <span style={{ fontWeight: 400, color: MUTED, fontSize: 13 }}>({filas.length})</span></span><span aria-hidden="true">{abierto ? '▾' : '▸'}</span>
      </button>
      {abierto && (
        <div style={{ padding: '0 14px 10px' }}>
          {!filas.length && <div style={{ fontSize: 13, color: MUTED }}>Aún no hay captura.</div>}
          {filas.map(f => (
            <div key={f.nombre} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderTop: BORDE, fontSize: 14 }}>
              <span style={{ minWidth: 0, wordBreak: 'break-word' }}>{f.nombre}</span>
              <span style={{ whiteSpace: 'nowrap' }}><b>{entero(f.productos)}</b> prod. · {entero(f.piezas)} pzas</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function ResumenCaptura({ datos, cargando, error }) {
  if (cargando) return <div style={{ fontSize: 14, color: MUTED, padding: 8 }}>Cargando el resumen…</div>
  if (error) return <div style={{ fontSize: 14, color: '#b91c1c', padding: 8 }}>{error}</div>
  if (!datos) return null
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <Cifra titulo="Productos distintos" valor={entero(datos.productos)} />
        <Cifra titulo="Piezas" valor={entero(datos.piezas)} />
        <Cifra titulo="Con foto" valor={entero(datos.con_foto)} aviso={datos.productos ? `${Math.round(100 * datos.con_foto / datos.productos)} %` : null} />
        <Cifra titulo="Nuevos (por dar de alta)" valor={entero(datos.nuevos)} />
        <Cifra titulo="Valor a precio visto" valor={moneda(datos.importe)} />
        <Cifra titulo="Ya autorizados" valor={entero(datos.aplicados)} aviso="forman parte del inventario" />
      </div>
      <Lista titulo="Por fabricante (marca)" filas={datos.por_marca ?? []} />
      <Lista titulo="Por línea de producto" filas={datos.por_linea ?? []} />
    </div>
  )
}
