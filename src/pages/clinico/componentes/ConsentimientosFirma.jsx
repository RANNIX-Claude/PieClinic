// Aviso de privacidad y consentimientos con UNA firma en pantalla (P-142). Lo usan el alta, «Editar ficha» y el botón «Firmar aviso ahora» del expediente:
// así un alta rápida (Caja, cita, portal) también puede firmar después.
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import toast from 'react-hot-toast'
import FirmaPad from '../../../components/ui/FirmaPad'
import Modal from '../../../components/ui/Modal'
import ImprimirHoja from '../../../components/ui/ImprimirHoja'
import { useApp } from '../../../context/AppContext'
import { leer, insertar } from '../../../lib/api'
import { registrarFirma } from '../../../lib/clinico/firmas'
import { consentimientosFaltantes } from '../../../lib/clinico/pacientes'
import { useAccion, useVista, Aviso } from './comunes'

export const CONSENT_VACIO = { aviso: false, datosSalud: false, fotos: false, docencia: false, recordatorios: true, promociones: false }
const TIPOS = [
  ['aviso', 'aviso_privacidad', 'aviso_privacidad', 'Leí el Aviso de privacidad', true],
  ['datosSalud', 'datos_salud', 'consentimiento_datos_salud', 'Consentimiento expreso para tratamiento de datos de salud (datos sensibles)', true],
  ['fotos', 'fotos_clinicas', 'autorizacion_fotos', 'Autorización de fotografías clínicas dentro del expediente'],
  ['docencia', 'fotos_docencia', 'autorizacion_fotos_docencia', 'Autorización de uso de fotos para docencia / difusión (opcional; siempre difuminadas)'],
]

export function usePlantillas() {
  const q = useQuery({ queryKey: ['clinico', 'plantillas-activas'], queryFn: async () => { const r = await leer('plantillas_documento', { sedeCol: false, filtros: { estado: 'activa' }, columnas: 'id,tipo,codigo,nombre,version,contenido' }); if (r.error) throw r.error; return r.data } })
  return tipo => q.data?.find(p => p.tipo === tipo)
}

/** Guarda la firma y una fila por consentimiento aceptado. Lanza si algo falla. */
export async function guardarConsentimientos({ consent, blob, plantilla, rol, pacienteId, nombre, menor }) {
  const firma = await registrarFirma({ blob, rol, canal: 'recepcion_pantalla', firmante: { tipo: menor ? 'tutor' : 'paciente', pacienteId, nombre }, documento: { tipo: 'consentimiento', id: pacienteId, version: plantilla('aviso_privacidad')?.version } })
  const filas = TIPOS.filter(([k]) => consent[k]).map(([, tipo, pl]) => ({
    paciente_id: pacienteId, tipo, plantilla_id: plantilla(pl)?.id ?? null, aceptado: true, firma_id: firma.id, canal: 'recepcion_pantalla', dispositivo: navigator.userAgent.slice(0, 200), estado: 'firmado',
  }))
  if (filas.length) { const x = await insertar('consentimientos', filas); if (x.error) throw x.error }
}

/** Casillas + firma. `contacto` muestra también recordatorios y promociones (solo en el alta). */
export function CamposConsentimiento({ consent, setConsent, firmaRef, onFirma, menor, plantilla, contacto = false }) {
  const [verTexto, setVerTexto] = useState(null)
  const poner = (k, v) => setConsent(s => ({ ...s, [k]: v }))
  const aviso = plantilla('aviso_privacidad')
  return (
    <>
      {TIPOS.map(([k, , pl, txt, req]) => (
        <div key={k} className="consent-fila">
          <label><input type="checkbox" checked={consent[k]} onChange={e => poner(k, e.target.checked)} />
            <span>{txt}{k === 'aviso' && aviso ? ` (v${aviso.version})` : ''}{req && <b style={{ color: 'var(--red)' }}> *</b>}</span></label>
          {plantilla(pl) ? <button type="button" className="chip-quick" onClick={() => setVerTexto(plantilla(pl))}>ver texto</button> : <span className="bd a">Sin plantilla activa</span>}
        </div>
      ))}
      {contacto && <div className="consent-fila"><label><input type="checkbox" checked={consent.recordatorios} onChange={e => poner('recordatorios', e.target.checked)} /><span>Acepto recibir recordatorios de cita</span></label></div>}
      {contacto && <div className="consent-fila"><label><input type="checkbox" checked={consent.promociones} onChange={e => poner('promociones', e.target.checked)} /><span>Acepto recibir promociones y encuestas (consentimiento aparte, con baja en cada mensaje)</span></label></div>}
      <div style={{ maxWidth: 520, marginTop: 10 }}>
        <FirmaPad ref={firmaRef} onChange={onFirma} etiqueta={menor ? 'Firma del tutor en pantalla' : 'Firma del paciente en pantalla'} />
      </div>
      {aviso && <button type="button" className="btn o sm" style={{ marginTop: 8 }} onClick={() => setVerTexto({ ...aviso, imprimir: true })}><Printer size={13} style={{ verticalAlign: -2 }} /> Imprimir aviso</button>}
      <Modal open={!!verTexto} onClose={() => setVerTexto(null)} title={verTexto?.nombre ?? ''} size="md"
        footer={<>{verTexto?.imprimir && <ImprimirHoja titulo={verTexto.nombre} className="btn"><div style={{ whiteSpace: 'pre-wrap' }}>{verTexto.contenido}</div></ImprimirHoja>}<button type="button" className="btn o" onClick={() => setVerTexto(null)}>Cerrar</button></>}>
        <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.55 }}>{verTexto?.contenido}</div>
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8 }}>Versión {verTexto?.version} · texto pendiente de validación legal (P-139).</div>
      </Modal>
    </>
  )
}

/** Ventana para firmar cuando el paciente ya existe y aún no ha firmado el aviso. */
export default function FirmarAviso({ paciente, onClose }) {
  const { rol } = useApp()
  const plantilla = usePlantillas()
  const firmaRef = useRef(null)
  const [consent, setConsent] = useState(CONSENT_VACIO)
  const [hay, setHay] = useState(false)
  const { ejecutar, ocupado } = useAccion()
  const menor = !!paciente.es_menor
  const tutor = useVista('tutor-firma-' + paciente.id, 'tutores', { sedeCol: false, filtros: { paciente_id: paciente.id, vigente: true }, limite: 1 }, { enabled: menor })
  const nombre = menor ? tutor.data?.filas?.[0]?.nombre_completo : paciente.nombre_completo
  const guardar = async () => {
    const falta = consentimientosFaltantes({ ...consent, firmaVacia: !hay })
    if (falta.length) return toast.error(`Falta: ${falta.join(', ')}.`)
    const r = await ejecutar(async () => { await guardarConsentimientos({ consent, blob: await firmaRef.current.toBlob(), plantilla, rol, pacienteId: paciente.id, nombre, menor }); return { data: true } }, { ok: 'Aviso y consentimiento firmados', invalidar: ['clinico'] })
    if (r) onClose()
  }
  const sinTutor = menor && !tutor.isLoading && !nombre
  return (
    <Modal open onClose={onClose} title={`Firma de ${nombre ?? paciente.nombre_completo}`} size="md"
      footer={<><button type="button" className="btn o" onClick={onClose}>Cancelar</button><button type="button" className="btn green" disabled={ocupado || !nombre} onClick={guardar}>{ocupado ? 'Guardando…' : 'Guardar firma'}</button></>}>
      {sinTutor ? <Aviso tipo="err">Es menor de edad y no tiene tutor registrado: captúralo primero en «Editar ficha».</Aviso>
        : <CamposConsentimiento {...{ consent, setConsent, firmaRef, menor, plantilla }} onFirma={setHay} />}
    </Modal>
  )
}
