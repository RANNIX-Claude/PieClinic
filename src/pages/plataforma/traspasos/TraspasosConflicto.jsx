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
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'

const n = v => Number(v ?? 0)
const COLS_PARTIDAS = [
  columna('producto', 'Producto', p => p.producto), columna('sku', 'Código', p => p.sku),
  columna('enviada', 'Enviadas', p => n(p.enviada), { align: 'right' }), columna('recibida', 'Recibidas', p => n(p.recibida), { align: 'right' }),
  columna('resuelta', 'Ya aclaradas', p => (p.resuelta ? n(p.resuelta) : null), { align: 'right' }),
  columna('pendiente', 'Sin llegar', p => n(p.pendiente), { align: 'right' }), columna('motivo', 'Motivo', p => p.motivo || null),
]

/** Partidas de un traspaso en conflicto, con orden y filtro por columna. */
function PartidasConflicto({ partidas }) {
  const t = useTablaOrdenable(partidas, COLS_PARTIDAS)
  return (
    <>
      {t.tabla.hayCambios && <div style={{ marginBottom: 6 }}><LimpiarTabla tabla={t.tabla} /></div>}
      <div className="tabla-wrap"><table>
        <thead><tr><ThCol t={t} k="producto" /><ThCol t={t} k="sku" /><ThCol t={t} k="enviada" style={{ textAlign: 'right' }} /><ThCol t={t} k="recibida" style={{ textAlign: 'right' }} /><ThCol t={t} k="resuelta" style={{ textAlign: 'right' }} /><ThCol t={t} k="pendiente" style={{ textAlign: 'right' }} /><ThCol t={t} k="motivo" /></tr></thead>
        <tbody>{t.visibles.length === 0 && <tr><td colSpan={7} style={{ color: 'var(--muted)', textAlign: 'center', padding: 14 }}>Sin resultados con los filtros de columna</td></tr>}
          {t.visibles.map(p => <tr key={p.linea_id}><td>{p.producto}</td><td>{p.sku}</td><td style={{ textAlign: 'right' }}>{qty(p.enviada)}</td><td style={{ textAlign: 'right' }}>{qty(p.recibida)}</td>
          <td style={{ textAlign: 'right' }}>{p.resuelta ? qty(p.resuelta) : '—'}</td><td style={{ textAlign: 'right' }}><b style={{ color: 'var(--red)' }}>{qty(p.pendiente)}</b></td><td>{p.motivo || '—'}</td></tr>)}</tbody>
      </table></div>
    </>
  )
}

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
            <PartidasConflicto partidas={g.partidas} />
          </div>))}
    </div>
  )
}
