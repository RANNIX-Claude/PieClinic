// Traspasos · Por surtir: solicitudes AUTORIZADAS (migración 380) de todas las sucursales sumadas por producto, para que quien surte (p. ej. Centenario, que actúa
// como almacén) prepare los paquetes de una vez. Solo lectura; cada folio abre el traspaso para atenderlo.
import { useMemo, useState } from 'react'
import { useLectura, useProductos, num, qty } from './comun'
import { consolidarPorSurtir } from '../../../lib/plataforma/porSurtir'

export default function PorSurtir({ traspasos, onAbrir }) {
  const hay = traspasos.some(t => t.estado === 'autorizado')
  const lin = useLectura('tr-por-surtir', 'prp_traspaso_lineas', { sedeCol: false, limite: 20000 }, hay)
  const { mapa } = useProductos()
  const [abierto, setAbierto] = useState(true)
  const grupos = useMemo(() => consolidarPorSurtir(traspasos, lin.filas, mapa), [traspasos, lin.filas, mapa])
  if (!hay || !grupos.length) return null
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h4 style={{ margin: 0 }}>Por surtir · {grupos.reduce((s, g) => s + g.solicitudes, 0)} solicitud(es)</h4>
        <button className="btn o sm" onClick={() => setAbierto(a => !a)}>{abierto ? 'Ocultar' : 'Mostrar'}</button>
      </div>
      {abierto && grupos.map(g => (
        <div key={g.origen} style={{ marginTop: 10 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Surte {g.origen} · {g.solicitudes} solicitud(es)</div>
          <div className="tabla-wrap"><table>
            <thead><tr><th>Producto</th><th style={{ textAlign: 'right' }}>Pedido en total</th><th style={{ textAlign: 'right' }}>Existencia</th><th style={{ textAlign: 'right' }}>Faltante</th><th>Para quién (folio)</th></tr></thead>
            <tbody>{g.productos.map(p => (
              <tr key={p.producto_id}>
                <td><b>{p.nombre}</b><div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{p.sku}</div></td>
                <td style={{ textAlign: 'right' }}>{qty(p.total)}</td><td style={{ textAlign: 'right' }}>{qty(p.existencia)}</td>
                <td style={{ textAlign: 'right', color: p.faltante > 0 ? '#b91c1c' : undefined, fontWeight: p.faltante > 0 ? 700 : undefined }}>{p.faltante > 0 ? qty(p.faltante) : '—'}</td>
                <td style={{ fontSize: 12.5 }}>{p.destinos.map(d => (
                  <button key={d.id} type="button" className="btn o sm" style={{ marginRight: 4 }} onClick={() => onAbrir(d.id)}>{d.destino}: {num(d.cantidad)} · {d.folio}</button>))}</td>
              </tr>))}</tbody>
          </table></div>
        </div>))}
    </div>
  )
}
