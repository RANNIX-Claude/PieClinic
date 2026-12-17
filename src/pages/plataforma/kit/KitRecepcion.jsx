// KIT TRACE › Recepción: la sucursal escanea los kits que llegan. Al terminar, firma quien recibe y lo que no se escaneó queda «sin localizar»
// y abre un caso diferencia_kits (la firma se sube al bucket de documentos en <org>/kits/<remisión>/). Un kit que llega tarde se puede recibir aunque ya se cerró la remisión.
import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { PackageCheck } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { supabase } from '../../../lib/supabase'
import PageHeader from '../../../components/ui/PageHeader'
import Modal from '../../../components/ui/Modal'
import FirmaPad from '../../../components/ui/FirmaPad'
import LoadingSpinner from '../../../components/ui/LoadingSpinner'
import EmptyState from '../../../components/ui/EmptyState'
import { BUCKETS } from '../../../lib/urlFirmada'
import { leer, rpc } from '../../../lib/api'
import { fechaHora, moneda } from '../../../lib/formato'
import { CampoEscaneo, ResultadoEscaneo, useCargar, useSedeKit, msgError } from './comun'

export default function KitRecepcion() {
  const { sedeId, selector } = useSedeKit()
  const [resultado, setResultado] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [cerrar, setCerrar] = useState(null)
  const pendientes = useCargar(() => (sedeId ? leer('prp_kit_remisiones', { sedeCol: 'sede_destino_id', filtros: { estado: 'enviada' }, orden: [{ columna: 'enviada_en', asc: false }], limite: 30 }) : Promise.resolve({ data: [] })), [sedeId])
  const recibidos = useCargar(() => (sedeId ? leer('prp_kits', { sedeCol: 'sede_id', filtros: { estado: 'recibido' }, orden: [{ columna: 'recibido_en', asc: false }], limite: 8 }) : Promise.resolve({ data: [] })), [sedeId])

  const recibir = async codigo => {
    if (!sedeId) return toast.error('Elige la sucursal que recibe')
    setOcupado(true)
    const { data, error } = await rpc('kit_recibir', { p_sede: sedeId, p_codigo: codigo, p_hora_cliente: new Date().toISOString() })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    setResultado(data); pendientes.recargar(); recibidos.recargar()
  }
  return (
    <div className="pagina">
      <PageHeader titulo="Kit Trace · Recepción en la sucursal" subtitulo="Escanea los kits que llegan. Al terminar la remisión, firma de recibido: lo que no se escaneó queda como diferencia." />
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>{selector}</div>
        <CampoEscaneo onCodigo={recibir} ocupado={ocupado || !sedeId} placeholder="Escanea cada kit que llega" />
        <ResultadoEscaneo r={resultado} />
        {recibidos.data?.length > 0 && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Últimos recibidos: {recibidos.data.map(k => k.folio).join(' · ')}</div>}
      </div>
      <div className="card">
        <h4 style={{ margin: '0 0 8px' }}>Remisiones en camino a esta sucursal</h4>
        {pendientes.cargando ? <LoadingSpinner /> : !pendientes.data?.length ? <EmptyState icon={PackageCheck} title="Nada pendiente de cerrar" description="Cuando el almacén despache una remisión aparecerá aquí." />
          : <table className="tabla" style={{ width: '100%' }}><thead><tr><th>Remisión</th><th>Origen</th><th>Enviada</th><th style={{ textAlign: 'right' }}>Kits</th><th style={{ textAlign: 'right' }}>Escaneados</th><th /></tr></thead>
            <tbody>{pendientes.data.map(r => <tr key={r.id} data-testid="kit-remision-pendiente"><td><b>{r.folio}</b></td><td>{r.origen}</td><td>{fechaHora(r.enviada_en)}</td>
              <td style={{ textAlign: 'right' }}>{r.kits_enviados}</td><td style={{ textAlign: 'right' }}>{r.kits_recibidos}</td>
              <td><button className="btn sm" onClick={() => setCerrar(r)}>Cerrar y firmar</button></td></tr>)}</tbody></table>}
      </div>
      {cerrar && <CierreRecepcion r={cerrar} sedeId={sedeId} onClose={() => setCerrar(null)} onListo={() => { setCerrar(null); pendientes.recargar(); recibidos.recargar() }} />}
    </div>
  )
}

function CierreRecepcion({ r, sedeId, onClose, onListo }) {
  const { organizacion, user } = useApp()
  const personal = useCargar(() => rpc('kit_personal_sucursal', { p_sede: sedeId }), [sedeId])
  const [sel, setSel] = useState('')
  const [texto, setTexto] = useState('')
  const [nota, setNota] = useState('')
  const [hayFirma, setHayFirma] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const firma = useRef(null)
  const lista = personal.data ?? []
  const conLista = lista.length > 0
  const elegido = conLista ? lista.find(x => `${x.tipo}:${x.id}` === sel) : null
  const nombre = conLista ? elegido?.nombre ?? '' : texto
  const faltan = r.kits_enviados - r.kits_recibidos
  const yo = lista.find(x => x.tipo === 'perfil' && x.id === user?.id)
  const aceptar = async () => {
    setOcupado(true)
    try {
      const png = await firma.current.toBlob()
      const ruta = `${organizacion.id}/kits/${r.id}/firma-${Date.now()}.png`
      const up = await supabase.storage.from(BUCKETS.documentos).upload(ruta, png, { contentType: 'image/png', upsert: false })
      if (up.error) throw new Error(`No se pudo subir la firma: ${up.error.message}`)
      const { data, error } = await rpc('kit_remision_cerrar_recepcion', { p_remision: r.id, p_recibio_tipo: elegido?.tipo ?? null, p_recibio_id: elegido?.id ?? null, p_recibio_nombre: nombre.trim(), p_firma_path: ruta, p_nota: nota.trim() || null })
      if (error) throw error
      toast.success(data.faltantes ? `Recepción cerrada con ${data.faltantes} kit(s) sin localizar (${moneda(data.valor_faltante)}): se abrió un caso` : 'Recepción cerrada: llegó completa')
      onListo()
    } catch (e) { toast.error(msgError(e)) } finally { setOcupado(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Cerrar recepción ${r.folio}`} size="wide"
      footer={<><button className="btn o" onClick={onClose} disabled={ocupado}>Cancelar</button><button className="btn" onClick={aceptar} disabled={ocupado || !nombre.trim() || !hayFirma}>{ocupado ? 'Guardando…' : 'Firmar y cerrar'}</button></>}>
      <div className={`bd ${faltan ? 'r' : 'g'}`} style={{ display: 'block', marginBottom: 10 }}>
        Escaneaste <b>{r.kits_recibidos}</b> de <b>{r.kits_enviados}</b> kit(s).{faltan ? ` Los ${faltan} que no se escanearon quedarán «sin localizar» y se abre un caso de diferencia a precio de servicio.` : ' Llegó completa.'}
      </div>
      <label style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>Quién recibe<br />
        {personal.cargando ? <span style={{ color: 'var(--muted)' }}>Cargando personal…</span>
          : conLista ? <select value={sel} onChange={e => setSel(e.target.value)} style={{ width: '100%' }} aria-label="Quién recibe">
              <option value="">— Elige a la persona de la sucursal —</option>
              {lista.map(x => <option key={`${x.tipo}:${x.id}`} value={`${x.tipo}:${x.id}`}>{x.nombre}{x.puesto ? ` · ${x.puesto}` : ''}</option>)}
            </select>
          : <input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Nombre completo" style={{ width: '100%' }} aria-label="Nombre de quien recibe" />}
      </label>
      {yo && !sel && <button type="button" className="btn o sm" onClick={() => setSel(`perfil:${yo.id}`)} style={{ marginBottom: 8 }}>Soy yo</button>}
      <label style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>Nota (opcional)<br /><textarea rows={2} value={nota} onChange={e => setNota(e.target.value)} style={{ width: '100%' }} /></label>
      <FirmaPad ref={firma} etiqueta={`Firma de quien recibe${nombre.trim() ? ` · ${nombre.trim()}` : ''} (obligatoria)`} onChange={setHayFirma} />
    </Modal>
  )
}
