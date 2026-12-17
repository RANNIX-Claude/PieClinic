// KIT TRACE › Arqueo: la supervisora cuenta por folio los kits que hay en una sucursal. El sistema sabe cuáles debería haber (recibidos o usados sin cobrar);
// al cerrar con firma, los que no se escanearon quedan «sin localizar», se valúan a precio de servicio y abren un caso diferencia_kits.
// El resultado lo ven administrador y supervisor; la sucursal no.
import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { ClipboardCheck } from 'lucide-react'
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

export default function KitArqueo() {
  const { sedeId, selector } = useSedeKit()
  const [arqueo, setArqueo] = useState(null)         // { id, folio, esperados, encontrados }
  const [resultado, setResultado] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [cierre, setCierre] = useState(false)
  const [escaneados, setEscaneados] = useState([])
  const historial = useCargar(() => leer('prp_kit_arqueos', { sedeCol: 'sede_id', orden: [{ columna: 'abierto_en', asc: false }], limite: 20 }), [sedeId])

  const abrir = async () => {
    setOcupado(true)
    const { data, error } = await rpc('kit_arqueo_abrir', { p_sede: sedeId })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    setArqueo({ id: data.id, folio: data.folio, esperados: data.esperados, encontrados: 0 }); setEscaneados([]); setResultado(null)
    if (data.idempotente) toast('Ya había un arqueo abierto en esta sucursal: se continúa con él.')
  }
  const escanear = async codigo => {
    setOcupado(true)
    const { data, error } = await rpc('kit_arqueo_escanear', { p_arqueo: arqueo.id, p_codigo: codigo })
    setOcupado(false)
    if (error) return toast.error(msgError(error))
    setResultado(data)
    if (data.ok && data.encontrados != null) { setArqueo(a => ({ ...a, encontrados: data.encontrados })); setEscaneados(l => (l.includes(data.folio) ? l : [data.folio, ...l])) }
  }
  const cancelar = async () => {
    const motivo = prompt('Motivo de la cancelación (mínimo 5 letras):')
    if (!motivo) return
    const { error } = await rpc('kit_arqueo_cancelar', { p_arqueo: arqueo.id, p_motivo: motivo })
    if (error) return toast.error(msgError(error))
    setArqueo(null); historial.recargar()
  }
  return (
    <div className="pagina">
      <PageHeader titulo="Kit Trace · Arqueo por folio" subtitulo="Cuenta los kits que hay en la sucursal escaneándolos. Los que falten se valúan a precio de servicio y abren un caso." />
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', marginBottom: 8 }}>
          {selector}
          {!arqueo && <button className="btn" onClick={abrir} disabled={!sedeId || ocupado}><ClipboardCheck size={14} style={{ verticalAlign: -2 }} /> Iniciar arqueo</button>}
        </div>
        {arqueo && <>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '6px 0' }}>
            <div>Arqueo <b>{arqueo.folio}</b> · llevas <b data-testid="kit-arqueo-encontrados">{arqueo.encontrados}</b> de <b>{arqueo.esperados}</b> esperados</div>
            <div style={{ display: 'flex', gap: 8 }}><button className="btn o" onClick={cancelar}>Cancelar arqueo</button><button className="btn" onClick={() => setCierre(true)} disabled={ocupado}>Terminar y firmar</button></div>
          </div>
          <CampoEscaneo onCodigo={escanear} ocupado={ocupado} placeholder="Escanea cada kit que ves en la sucursal" />
          <ResultadoEscaneo r={resultado} />
          {escaneados.length > 0 && <div style={{ fontSize: 12, color: 'var(--muted)' }}>Contados: {escaneados.slice(0, 12).join(' · ')}{escaneados.length > 12 ? ` … (${escaneados.length})` : ''}</div>}
        </>}
      </div>
      <div className="card">
        <h4 style={{ margin: '0 0 8px' }}>Arqueos anteriores</h4>
        {historial.cargando ? <LoadingSpinner /> : !historial.data?.length ? <EmptyState icon={ClipboardCheck} title="Sin arqueos" description="Inicia el primero cuando visites una sucursal." />
          : <table className="tabla" style={{ width: '100%' }}><thead><tr><th>Arqueo</th><th>Sucursal</th><th>Fecha</th><th>Estado</th><th style={{ textAlign: 'right' }}>Esperados</th><th style={{ textAlign: 'right' }}>Encontrados</th><th style={{ textAlign: 'right' }}>Faltan</th><th style={{ textAlign: 'right' }}>Valor</th><th>Caso</th></tr></thead>
            <tbody>{historial.data.map(a => <tr key={a.id}><td><b>{a.folio}</b></td><td>{a.sucursal}</td><td>{fechaHora(a.cerrado_en ?? a.abierto_en)}</td><td>{a.estado}</td>
              <td style={{ textAlign: 'right' }}>{a.esperados}</td><td style={{ textAlign: 'right' }}>{a.encontrados}</td>
              <td style={{ textAlign: 'right', color: a.faltantes > 0 ? 'var(--red)' : undefined, fontWeight: a.faltantes > 0 ? 700 : undefined }}>{a.faltantes ?? '—'}</td>
              <td style={{ textAlign: 'right' }}>{a.estado === 'cerrado' ? moneda(a.valor_faltante) : '—'}</td><td>{a.caso ?? '—'}</td></tr>)}</tbody></table>}
      </div>
      {cierre && <CierreArqueo a={arqueo} onClose={() => setCierre(false)} onListo={() => { setCierre(false); setArqueo(null); setResultado(null); historial.recargar() }} />}
    </div>
  )
}

function CierreArqueo({ a, onClose, onListo }) {
  const { organizacion } = useApp()
  const [nota, setNota] = useState('')
  const [hayFirma, setHayFirma] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const firma = useRef(null)
  const faltan = a.esperados - a.encontrados
  const cerrar = async () => {
    setOcupado(true)
    try {
      const png = await firma.current.toBlob()
      const ruta = `${organizacion.id}/kits/arqueos/${a.id}/firma-${Date.now()}.png`
      const up = await supabase.storage.from(BUCKETS.documentos).upload(ruta, png, { contentType: 'image/png', upsert: false })
      if (up.error) throw new Error(`No se pudo subir la firma: ${up.error.message}`)
      const { data, error } = await rpc('kit_arqueo_cerrar', { p_arqueo: a.id, p_firma_path: ruta, p_nota: nota.trim() || null })
      if (error) throw error
      toast.success(data.faltantes ? `Arqueo cerrado: ${data.faltantes} kit(s) sin localizar por ${moneda(data.valor_faltante)}. Se abrió un caso.` : 'Arqueo cerrado: todo cuadra')
      onListo()
    } catch (e) { toast.error(msgError(e)) } finally { setOcupado(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Cerrar arqueo ${a.folio}`} size="wide"
      footer={<><button className="btn o" onClick={onClose} disabled={ocupado}>Seguir contando</button><button className="btn" onClick={cerrar} disabled={ocupado || !hayFirma}>{ocupado ? 'Guardando…' : 'Firmar y cerrar'}</button></>}>
      <div className={`bd ${faltan > 0 ? 'r' : 'g'}`} style={{ display: 'block', marginBottom: 10 }}>
        {faltan > 0 ? <>Faltan <b>{faltan}</b> de {a.esperados} kit(s). Quedarán «sin localizar», valuados a precio de servicio, con un caso de diferencia.</> : <>Cuadra: contaste los {a.esperados} kit(s) esperados.</>}
      </div>
      <label style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>Nota (opcional)<br /><textarea rows={2} value={nota} onChange={e => setNota(e.target.value)} style={{ width: '100%' }} /></label>
      <FirmaPad ref={firma} etiqueta="Firma de quien hace el arqueo (obligatoria)" onChange={setHayFirma} />
    </Modal>
  )
}
