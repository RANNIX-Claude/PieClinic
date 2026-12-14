// Calidad de las notas y facturas de compra (Catálogo de productos › «Revisar notas de compra»): una fila por nota con sus
// renglones, productos distintos, piezas, suma de importes contra el total y avisos (sin folio, no cuadra, renglones sin capturar).
// Si una nota trae 10 productos, aquí deben salir 10; un clic filtra el catálogo a los productos de esa nota.
import { useState } from 'react'
import Modal from '../../../components/ui/Modal'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../../components/ui/EncabezadoOrdenable'
import { moneda } from '../../../lib/formato'

const COLS = [
  columna('ref', 'Nota / factura', n => n.ref),
  columna('fecha', 'Fecha', n => n.fecha),
  columna('proveedor', 'Proveedor', n => n.proveedor || '(sin proveedor)'),
  columna('renglones', 'Renglones', n => n.renglones),
  columna('productos', 'Productos', n => n.productos),
  columna('piezas', 'Piezas', n => n.piezas),
  columna('suma', 'Suma renglones', n => n.sumaImportes, { texto: x => moneda(x) }),
  columna('total', 'Total de la nota', n => n.total || null, { texto: x => moneda(x) }),
  columna('avisos', 'Revisión', n => (n.avisos.length ? n.avisos.join(' · ') : 'Correcta')),
]

export default function CalidadNotasCompra({ notas, onClose, onElegir }) {
  const [soloAvisos, setSoloAvisos] = useState(false)
  const base = soloAvisos ? notas.filter(n => n.avisos.length) : notas
  const t = useTablaOrdenable(base, COLS)
  const conAviso = notas.filter(n => n.avisos.length).length
  return (
    <Modal open onClose={onClose} size="wide" title={`Notas de compra capturadas (${notas.length})`}>
      <p style={{ marginTop: 0, color: 'var(--muted)', fontSize: 13 }}>
        Cada nota o factura cargada desde su foto, con lo que se capturó de ella. Compara «Productos» contra lo que trae la nota en papel
        y la suma de renglones contra su total. Toca una nota para ver sus productos en el catálogo.
      </p>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={soloAvisos} onChange={e => setSoloAvisos(e.target.checked)} /> Solo las que tienen algo que revisar ({conAviso})</label>
        <LimpiarTabla tabla={t.tabla} />
        <small style={{ color: 'var(--muted)' }}>{notas.reduce((s, n) => s + n.renglones, 0)} renglones · {notas.reduce((s, n) => s + n.productos, 0)} productos por nota</small>
      </div>
      <div style={{ overflowX: 'auto', maxHeight: '65vh' }}>
        <table className="tabla" style={{ fontSize: 13 }}>
          <thead style={{ position: 'sticky', top: 0, background: 'var(--card, #fff)' }}><tr>{COLS.map(c => <ThCol key={c.key} t={t} k={c.key} />)}</tr></thead>
          <tbody>
            {t.visibles.map(n => (
              <tr key={n.id} onClick={() => onElegir(n.id)} style={{ cursor: 'pointer' }} title="Ver los productos de esta nota en el catálogo">
                <td><b>{n.ref}</b></td><td>{n.fecha}</td><td>{n.proveedor || <span style={{ color: 'var(--muted)' }}>(sin proveedor)</span>}</td>
                <td style={{ textAlign: 'right' }}>{n.renglones}</td><td style={{ textAlign: 'right' }}><b>{n.productos}</b></td><td style={{ textAlign: 'right' }}>{n.piezas}</td>
                <td style={{ textAlign: 'right' }}>{moneda(n.sumaImportes)}</td><td style={{ textAlign: 'right' }}>{n.total ? moneda(n.total) : '—'}</td>
                <td style={{ color: n.avisos.length ? '#b45309' : 'var(--green)' }}>{n.avisos.length ? n.avisos.join(' · ') : 'Correcta'}</td>
              </tr>
            ))}
            {!t.visibles.length && <tr><td colSpan={COLS.length} style={{ color: 'var(--muted)' }}>No hay notas con este criterio.</td></tr>}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
