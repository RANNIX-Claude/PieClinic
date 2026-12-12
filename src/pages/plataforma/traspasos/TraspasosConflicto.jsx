// TRASPASOS › En conflicto: paquetes que no llegaron completos. Cada partida faltante queda abierta hasta que se aclara
// (llegó después, regresa al origen o pérdida — esta última solo Administración) y el ajuste mueve el inventario (migración 364).
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import EmptyState from '../../../components/ui/EmptyState'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import { fecha } from '../../../lib/formato'
import { conflictos } from '../../../lib/plataforma/traspasosRegistro'
import { msgError, qty } from '../inventario/comun'
import { useDatosTraspasos } from './comunTraspasos'

export default function TraspasosConflicto() {
  const nav = useNavigate()
  const d = useDatosTraspasos()
  const grupos = useMemo(() => conflictos(d.traspasos, d.lineas, d.productos), [d.traspasos, d.lineas, d.productos])
  const piezas = grupos.reduce((s, g) => s + g.piezas, 0)
  return (
    <div className="pagina">
      <PageHeader titulo="Traspasos en conflicto" subtitulo={grupos.length ? `${grupos.length} traspaso(s) con ${qty(piezas)} pieza(s) que no llegaron y siguen sin aclararse` : 'Paquetes que no llegaron completos'} />
      <div className="card" style={{ marginBottom: 12, fontSize: 13 }}>
        Cuando la sucursal que recibe no recibe el paquete completo, la partida queda aquí. Ábrela para <b>aclararla</b>: «llegó después» (entra al destino),
        «regresa al origen» (vuelve a la sucursal que envió) o «pérdida» (solo un propietario). Cada aclaración ajusta el inventario y queda en la bitácora del traspaso.
      </div>
      {d.cargando ? <LoadingSpinner /> : d.error ? <div className="card" style={{ color: 'var(--red)' }}>{msgError(d.error)}</div>
        : !grupos.length ? <div className="card"><EmptyState icon={CheckCircle2} title="Sin traspasos en conflicto" description="Todos los traspasos recibidos llegaron completos o ya se aclararon." /></div>
        : grupos.map(g => (
          <div key={g.id} className="card" style={{ marginBottom: 10, borderLeft: '4px solid var(--red)' }} data-testid="traspaso-conflicto">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
              <div><AlertTriangle size={15} color="var(--red)" style={{ verticalAlign: -3 }} /> <b>{g.folio}</b> · {g.origen} → {g.destino}
                <span style={{ color: 'var(--muted)', fontSize: 12.5 }}> · recibido {g.recibido_en ? fecha(g.recibido_en.slice(0, 10)) : '—'} · {g.dias ?? 0} día(s) abierto</span></div>
              <button className="btn" onClick={() => nav(`/traspasos?abrir=${g.id}`)}>Aclarar y ajustar</button>
            </div>
            <div className="tabla-wrap"><table>
              <thead><tr><th>Producto</th><th>Código</th><th style={{ textAlign: 'right' }}>Enviadas</th><th style={{ textAlign: 'right' }}>Recibidas</th><th style={{ textAlign: 'right' }}>Ya aclaradas</th><th style={{ textAlign: 'right' }}>Sin llegar</th><th>Motivo</th></tr></thead>
              <tbody>{g.partidas.map(p => <tr key={p.linea_id}><td>{p.producto}</td><td>{p.sku}</td><td style={{ textAlign: 'right' }}>{qty(p.enviada)}</td><td style={{ textAlign: 'right' }}>{qty(p.recibida)}</td>
                <td style={{ textAlign: 'right' }}>{p.resuelta ? qty(p.resuelta) : '—'}</td><td style={{ textAlign: 'right' }}><b style={{ color: 'var(--red)' }}>{qty(p.pendiente)}</b></td><td>{p.motivo || '—'}</td></tr>)}</tbody>
            </table></div>
          </div>))}
    </div>
  )
}
