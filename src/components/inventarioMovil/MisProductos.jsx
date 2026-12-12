// «Lo que llevo, producto por producto» (RPC invm_mis_productos, migración 424): quien captura el inventario inicial ve cada producto
// que ha alimentado y cuántas piezas puso, para cotejarlo contra el anaquel. Búsqueda por nombre, SKU, código, talla o color.
// Lo usan la app instalable (/inv/) y /app/inventario-movil; estilos en línea con respaldo de variables para verse igual en las dos.
import { useEffect, useState } from 'react'
import { rpc } from '../../lib/api.js'

const entero = n => Number(n ?? 0).toLocaleString('es-MX')
const BORDE = '1px solid var(--bd, var(--border, #d1d5db))'
const MUTED = 'var(--mu, var(--muted, #6b7280))'

export default function MisProductos() {
  const [buscar, setBuscar] = useState('')
  const [q, setQ] = useState('')
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let vivo = true
    setDatos(null); setError(null)
    rpc('invm_mis_productos', { p_buscar: q || null }).then(r => { if (!vivo) return; if (r.error) setError(navigator.onLine ? r.error.message : 'Sin señal: la lista se ve cuando vuelva la conexión.'); else setDatos(r.data) })
    return () => { vivo = false }
  }, [q])
  const lista = datos?.lista ?? []
  return (
    <div>
      {datos && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <Cifra t="Productos que llevo" v={entero(datos.productos)} /><Cifra t="Piezas" v={entero(datos.piezas)} />
        {datos.validados > 0 && <Cifra t="Ya validados" v={entero(datos.validados)} />}
      </div>}
      {datos?.aviso && <div style={{ fontSize: 13, color: MUTED }}>{datos.aviso}</div>}
      <form onSubmit={e => { e.preventDefault(); setQ(buscar.trim()) }} style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar: nombre, código, talla, color…" aria-label="Buscar en lo que llevo"
          style={{ flex: 1, minWidth: 0, padding: '10px 12px', borderRadius: 10, border: BORDE, fontSize: 15 }} />
        <button type="submit" className="btn" style={{ minWidth: 80 }}>Buscar</button>
        {q && <button type="button" className="btn o" onClick={() => { setBuscar(''); setQ('') }}>Todo</button>}
      </form>
      {error ? <div style={{ color: '#b91c1c', fontSize: 13 }}>{error}</div>
        : !datos ? <div style={{ fontSize: 13, color: MUTED }}>Cargando…</div>
        : !lista.length ? <div style={{ fontSize: 13, color: MUTED }}>{q ? 'Nada coincide con la búsqueda.' : 'Todavía no has capturado productos.'}</div>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {q && <div style={{ fontSize: 12, color: MUTED }}>{entero(lista.length)} producto(s) con «{q}»</div>}
            {lista.map(x => (
              <div key={x.producto_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '8px 10px', borderRadius: 10, border: BORDE, background: 'var(--card, var(--white, #fff))' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{x.nombre}{x.nuevo && <span style={{ marginLeft: 6, fontSize: 11, color: '#9a4b00' }}>NUEVO</span>}</div>
                  <div style={{ fontSize: 12, color: MUTED }}>{[x.codigo || x.sku, x.talla && `talla ${x.talla}`, x.color, x.modelo].filter(Boolean).join(' · ')}</div>
                </div>
                <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <div style={{ fontWeight: 800, fontSize: 18 }}>{entero(x.piezas)} <span style={{ fontSize: 12, fontWeight: 600 }}>pzas</span></div>
                  {x.validado && <div style={{ fontSize: 11.5, color: '#15803d' }}>✓ validado</div>}
                </div>
              </div>))}
          </div>}
    </div>
  )
}
const Cifra = ({ t, v }) => <div style={{ flex: '1 1 110px', border: BORDE, borderRadius: 10, padding: '6px 10px' }}><div style={{ fontSize: 11.5, color: MUTED }}>{t}</div><div style={{ fontWeight: 800, fontSize: 18 }}>{v}</div></div>
