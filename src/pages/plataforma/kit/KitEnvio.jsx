// KIT TRACE › Envío: el almacén escanea los kits que salen y la remisión se arma sola (folio KR-AA-####, destino, kits, quién entrega).
// Despachar la deja «enviada» y los kits pasan a «enviado»; la sucursal los recibe escaneando (pantalla Recepción). La remisión se imprime con el listado de folios.
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Truck, X } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import PageHeader from '../../../components/ui/PageHeader'
import ImprimirHoja from '../../../components/ui/ImprimirHoja'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import EmptyState from '../../../components/ui/EmptyState'
import { leer, rpc } from '../../../lib/api'
import { fechaHora } from '../../../lib/formato'
import { resumenRemision } from '../../../lib/plataforma/kitTrace'
import { CampoEscaneo, ResultadoEscaneo, EstadoKit, useCargar, useSedeKit, msgError } from './comun'

export default function KitEnvio() {
  const { sedes } = useApp()
  const { sedeId, selector } = useSedeKit()
  const [destino, setDestino] = useState('')
  const [remision, setRemision] = useState(null)       // { id, folio }
  const [resultado, setResultado] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [entrego, setEntrego] = useState('')
  const [nota, setNota] = useState('')
  const abiertas = useCargar(() => leer('prp_kit_remisiones', { sedeCol: 'sede_origen_id', filtros: { estado: 'armando' }, orden: [{ columna: 'creado_en', asc: false }], limite: 20 }), [sedeId])
  const enCamino = useCargar(() => leer('prp_kit_remisiones', { sedeCol: 'sede_origen_id', filtros: { estado: ['enviada', 'recibida_con_faltantes'] }, orden: [{ columna: 'creado_en', asc: false }], limite: 15 }), [sedeId])
  const kits = useCargar(() => (remision ? leer('prp_kits', { sedeCol: false, filtros: { remision_id: remision.id }, orden: [{ columna: 'folio', asc: true }], limite: 500 }) : Promise.resolve({ data: [] })), [remision?.id])
  useEffect(() => { setRemision(null); setResultado(null) }, [sedeId])
  const destinos = sedes.filter(s => s.id !== sedeId)
  const resumen = resumenRemision(kits.data ?? [], 'armando')

  const asegurarRemision = async () => {
    if (remision) return remision
    if (!destino) { toast.error('Elige primero la sucursal destino'); return null }
    const { data, error } = await rpc('kit_remision_abrir', { p_origen: sedeId, p_destino: destino, p_nota: nota.trim() || null })
    if (error) { toast.error(msgError(error)); return null }
    const r = { id: data.id, folio: data.folio }
    setRemision(r); abiertas.recargar()
    return r
  }
  const escanear = async codigo => {
    if (!sedeId) return toast.error('Elige la sucursal de origen')
    setOcupado(true)
    try {
      const r = await asegurarRemision()
      if (!r) return
      const { data, error } = await rpc('kit_remision_escanear', { p_remision: r.id, p_codigo: codigo })
      if (error) return toast.error(msgError(error))
      setResultado(data); kits.recargar()
    } finally { setOcupado(false) }
  }
  const quitar = async k => {
    const { error } = await rpc('kit_remision_quitar', { p_remision: remision.id, p_kit: k.id })
    if (error) return toast.error(msgError(error))
    kits.recargar()
  }
  const despachar = async () => {
    if (!confirm(`¿Despachar la remisión ${remision.folio} con ${resumen.total} kit(s)? Los kits pasan a «enviado».`)) return
    setOcupado(true)
    const { data, error } = await rpc('kit_remision_enviar', { p_remision: remision.id, p_entrego_nombre: entrego.trim() || null })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    toast.success(`Remisión ${data.folio} enviada con ${data.kits} kit(s)`)
    setRemision(null); setResultado(null); setNota(''); abiertas.recargar(); enCamino.recargar()
  }
  const cancelar = async () => {
    const motivo = prompt('Motivo de la cancelación (mínimo 5 letras):')
    if (!motivo) return
    const { error } = await rpc('kit_remision_cancelar', { p_remision: remision.id, p_motivo: motivo })
    if (error) return toast.error(msgError(error))
    toast.success('Remisión cancelada: los kits vuelven a estar armados'); setRemision(null); setResultado(null); abiertas.recargar()
  }
  const destNombre = sedes.find(s => s.id === destino)?.nombre

  return (
    <div className="pagina">
      <PageHeader titulo="Kit Trace · Envío por escaneo" subtitulo="Escanea cada kit que sale del almacén: la remisión se arma sola y se imprime con el listado de folios." />
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end', marginBottom: 8 }}>
          {selector}
          <label style={{ fontSize: 12 }}>Destino<br />
            <select value={remision ? '' : destino} onChange={e => setDestino(e.target.value)} disabled={!!remision || !sedeId} aria-label="Sucursal destino">
              <option value="">{remision ? `Remisión ${remision.folio}` : '— Elige el destino —'}</option>
              {destinos.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            </select></label>
          {!remision && <label style={{ fontSize: 12 }}>Nota<br /><input value={nota} onChange={e => setNota(e.target.value)} placeholder="(opcional)" /></label>}
          {!remision && abiertas.data?.length > 0 && <label style={{ fontSize: 12 }}>Continuar una abierta<br />
            <select value="" onChange={e => { const a = abiertas.data.find(x => x.id === e.target.value); if (a) { setRemision({ id: a.id, folio: a.folio }); setDestino(a.sede_destino_id) } }} aria-label="Remisiones abiertas">
              <option value="">— {abiertas.data.length} abierta(s) —</option>{abiertas.data.map(a => <option key={a.id} value={a.id}>{a.folio} → {a.destino}</option>)}
            </select></label>}
        </div>
        <CampoEscaneo onCodigo={escanear} ocupado={ocupado || !sedeId || (!remision && !destino)} placeholder={destino || remision ? 'Escanea el QR de cada kit que sale' : 'Primero elige el destino'} />
        <ResultadoEscaneo r={resultado} />
        {remision && <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
            <div><b>{remision.folio}</b> → {abiertas.data?.find(a => a.id === remision.id)?.destino ?? destNombre} · <b data-testid="kit-remision-total">{resumen.total}</b> kit(s)</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input value={entrego} onChange={e => setEntrego(e.target.value)} placeholder="Quién entrega (nombre)" style={{ width: 200 }} aria-label="Quién entrega" />
              <button className="btn o" onClick={cancelar}>Cancelar remisión</button>
              <button className="btn" onClick={despachar} disabled={ocupado || !resumen.puedeDespachar}><Truck size={14} style={{ verticalAlign: -2 }} /> Despachar</button>
            </div>
          </div>
          {kits.cargando ? <LoadingSpinner /> : !kits.data?.length ? <div style={{ fontSize: 13, color: 'var(--muted)' }}>Aún no hay kits: escanea el primero.</div>
            : <>
              <table className="tabla" style={{ width: '100%' }}>
                <thead><tr><th>Folio</th><th>Tipo</th><th>Estado</th><th /></tr></thead>
                <tbody>{kits.data.map(k => <tr key={k.id}><td style={{ fontFamily: 'monospace' }}>{k.folio}</td><td>{k.tipo}</td><td><EstadoKit estado={k.estado} /></td>
                  <td><button className="btn o sm" onClick={() => quitar(k)} aria-label={`Quitar ${k.folio}`}><X size={12} /></button></td></tr>)}</tbody>
              </table>
              <div style={{ marginTop: 8 }}>
                <ImprimirHoja titulo={`Remisión de kits ${remision.folio}`} entidad="kit_remision" entidadId={remision.id} etiqueta="Imprimir remisión" className="btn o">
                  <p>Remisión <b>{remision.folio}</b> · destino <b>{abiertas.data?.find(a => a.id === remision.id)?.destino ?? destNombre}</b> · {resumen.total} kit(s)</p>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th align="left">#</th><th align="left">Folio</th><th align="left">Tipo</th></tr></thead>
                    <tbody>{kits.data.map((k, i) => <tr key={k.id}><td>{i + 1}</td><td style={{ fontFamily: 'monospace' }}>{k.folio}</td><td>{k.tipo}</td></tr>)}</tbody></table>
                  <p style={{ marginTop: 40 }}>Entrega: ______________________ &nbsp;&nbsp; Recibe: ______________________</p>
                </ImprimirHoja>
              </div>
            </>}
        </>}
      </div>
      <div className="card">
        <h4 style={{ margin: '0 0 8px' }}>Remisiones enviadas</h4>
        {enCamino.cargando ? <LoadingSpinner /> : !enCamino.data?.length ? <EmptyState icon={Truck} title="Sin envíos todavía" description="Las remisiones despachadas aparecen aquí hasta que la sucursal las recibe." />
          : <table className="tabla" style={{ width: '100%' }}><thead><tr><th>Remisión</th><th>Destino</th><th>Enviada</th><th style={{ textAlign: 'right' }}>Kits</th><th style={{ textAlign: 'right' }}>Recibidos</th><th>Estado</th></tr></thead>
            <tbody>{enCamino.data.map(r => <tr key={r.id}><td><b>{r.folio}</b></td><td>{r.destino}</td><td>{fechaHora(r.enviada_en)}</td><td style={{ textAlign: 'right' }}>{r.kits_enviados}</td><td style={{ textAlign: 'right' }}>{r.kits_recibidos}</td>
              <td>{r.estado === 'enviada' ? <span className="bd m">en camino</span> : <span className="bd r">con faltantes{r.caso ? ` · caso ${r.caso}` : ''}</span>}</td></tr>)}</tbody></table>}
      </div>
    </div>
  )
}
