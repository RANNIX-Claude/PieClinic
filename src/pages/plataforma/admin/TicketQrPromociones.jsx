// Sección «Ticket: QR y campañas» de Parámetros de los dueños (migraciones 334–335).
//  · Por sucursal: URL a donde lleva el QR del ticket, leyenda bajo el QR y líneas en blanco para liberar el corte.
//  · Campañas (promociones; idea del módulo de promociones de IwolPark): el administrador las crea y decide si salen impresas en el ticket.
import { useState } from 'react'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { QrCode, Megaphone } from 'lucide-react'
import { leer, insertar, actualizar, borrar } from '../../../lib/api'
import { useApp } from '../../../context/AppContext'
import FormField from '../../../components/ui/FormField'
import { DIAS, ESPACIO_CORTE_DEFECTO, urlValida } from '../../../lib/comercial/promocionesTicket'
import { useDatos, errMsg, EstadoConsulta } from './comun'

/** Reduce el logotipo a 320 px de ancho máx. y lo devuelve como data URL (PNG si trae transparencia, si no JPEG). */
function reducirLogo(archivo) {
  return new Promise((ok, mal) => {
    if (!/^image\/(png|jpeg|webp)$/.test(archivo.type)) return mal(new Error('Use una imagen PNG, JPG o WEBP'))
    const url = URL.createObjectURL(archivo), img = new Image()
    img.onload = () => {
      const k = Math.min(1, 320 / img.width), c = document.createElement('canvas')
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se pudo leer la imagen')) }
    img.src = url
  })
}
const hoy = () => new Date().toISOString().slice(0, 10)
const VACIA = { nombre: '', titulo: '', subtitulo: '', texto: '', codigo: '', sede_id: '', logo_data: '', fecha_inicio: hoy(), fecha_fin: '', dias_semana: [], hora_inicio: '00:00', hora_fin: '23:59', tope_impresiones: '', imprimir_en_ticket: true, activa: true }

function SucursalQr({ sede, onGuardado }) {
  const [url, setUrl] = useState(sede.ticket_qr_url ?? '')
  const [leyenda, setLeyenda] = useState(sede.ticket_qr_leyenda ?? '')
  const [espacio, setEspacio] = useState(String(sede.ticket_espacio_corte ?? ESPACIO_CORTE_DEFECTO))
  const [ocupado, setOcupado] = useState(false)
  const malUrl = !urlValida(url)
  const malEspacio = !(Number.isInteger(Number(espacio)) && Number(espacio) >= 0 && Number(espacio) <= 30)
  async function guardar() {
    setOcupado(true)
    const r = await actualizar('sedes', sede.id, { ticket_qr_url: url.trim() || null, ticket_qr_leyenda: leyenda.trim() || null, ticket_espacio_corte: Number(espacio) })
    setOcupado(false)
    if (r.error) return toast.error(errMsg(r.error))
    toast.success(`QR de ${sede.nombre} guardado`); onGuardado()
  }
  return (
    <div style={{ borderTop: '1px solid var(--borde, #ddd)', paddingTop: 10, marginTop: 10 }}>
      <b>{sede.nombre}</b>
      <FormField label="URL a la que lleva el QR" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://miclinica.mx/promociones?folio={folio}" />
      {malUrl && <div className="hint" style={{ color: 'crimson' }}>Debe empezar con http:// o https://</div>}
      <div className="hint" style={{ marginBottom: 8 }}>Puede usar {'{folio}'} y {'{token}'} del ticket. Vacía = el QR trae el código para facturar.</div>
      <FormField label="Leyenda bajo el QR" value={leyenda} onChange={e => setLeyenda(e.target.value)} placeholder="Escanea y conoce nuestras promociones" />
      <FormField label="Líneas en blanco al final (0–30)" type="number" min="0" max="30" value={espacio} onChange={e => setEspacio(e.target.value)} />
      <div className="hint" style={{ marginBottom: 8 }}>Dejan avanzar el papel después del QR para que la cuchilla no lo corte.</div>
      <button className="btn" disabled={ocupado || malUrl || malEspacio} onClick={guardar}>Guardar QR de la sucursal</button>
    </div>
  )
}

export default function TicketQrPromociones() {
  const qc = useQueryClient()
  const { sedes } = useApp()
  const qs = useDatos(['ticket-sedes-qr'], () => leer('sedes', { sedeCol: false, orden: { columna: 'nombre' } }))
  const qp = useDatos(['promociones'], () => leer('promociones', { sedeCol: false, orden: { columna: 'fecha_fin', asc: false } }))
  const [f, setF] = useState(null)
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['ticket-sedes-qr'] }); qc.invalidateQueries({ queryKey: ['promociones'] }) }
  const nombreSede = id => (id ? (sedes ?? []).find(s => s.id === id)?.nombre ?? 'Sucursal' : 'Todas')

  async function guardar() {
    const cuerpo = { ...f, sede_id: f.sede_id || null, logo_data: f.logo_data || null, subtitulo: f.subtitulo || null, texto: f.texto || null, codigo: f.codigo || null, tope_impresiones: f.tope_impresiones ? Number(f.tope_impresiones) : null }
    delete cuerpo.id; delete cuerpo.impresiones; delete cuerpo.created_at; delete cuerpo.updated_at; delete cuerpo.organizacion_id; delete cuerpo.creado_por
    const r = f.id ? await actualizar('promociones', f.id, cuerpo) : await insertar('promociones', cuerpo)
    if (r.error) return toast.error(errMsg(r.error))
    toast.success('Campaña guardada'); setF(null); refrescar()
  }
  const alternar = async (p, campo) => { const r = await actualizar('promociones', p.id, { [campo]: !p[campo] }); if (r.error) toast.error(errMsg(r.error)); else refrescar() }
  const quitar = async p => { if (!window.confirm(`¿Eliminar la campaña «${p.nombre}»? Su historial de impactos también se elimina.`)) return; const r = await borrar('promociones', p.id); if (r.error) toast.error(errMsg(r.error)); else refrescar() }
  const mal = f && (!f.nombre.trim() || !f.titulo.trim() || !f.fecha_fin || f.fecha_fin < f.fecha_inicio || f.hora_fin < f.hora_inicio)
  const set = (k, v) => setF({ ...f, [k]: v })
  const conmutaDia = d => set('dias_semana', f.dias_semana.includes(d) ? f.dias_semana.filter(x => x !== d) : [...f.dias_semana, d])

  return (
    <>
      <div className="card" style={{ maxWidth: 560, marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}><QrCode size={16} style={{ verticalAlign: -3 }} /> Ticket: QR y espacio de corte</h3>
        <EstadoConsulta q={qs} />
        {(qs.data?.data ?? []).map(s => <SucursalQr key={s.id + (s.updated_at ?? '')} sede={s} onGuardado={refrescar} />)}
      </div>

      <div className="card" style={{ maxWidth: 760, marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}><Megaphone size={16} style={{ verticalAlign: -3 }} /> Campañas en el ticket</h3>
        <EstadoConsulta q={qp} />
        {(qp.data?.data ?? []).map(p => (
          <div key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center', borderTop: '1px solid var(--borde, #ddd)', padding: '6px 0', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <b>{p.nombre}</b> · {p.titulo}<br />
              <span className="hint">{p.logo_data ? '🖼 ' : ''}{nombreSede(p.sede_id)} · {p.fecha_inicio} → {p.fecha_fin} · {p.impresiones}{p.tope_impresiones ? ` / ${p.tope_impresiones}` : ''} impresas</span>
            </div>
            <label><input type="checkbox" checked={p.imprimir_en_ticket} onChange={() => alternar(p, 'imprimir_en_ticket')} /> Imprimir en ticket</label>
            <label><input type="checkbox" checked={p.activa} onChange={() => alternar(p, 'activa')} /> Activa</label>
            <button className="btn" onClick={() => setF({ ...p, sede_id: p.sede_id ?? '', subtitulo: p.subtitulo ?? '', texto: p.texto ?? '', codigo: p.codigo ?? '', logo_data: p.logo_data ?? '', tope_impresiones: p.tope_impresiones ?? '', hora_inicio: String(p.hora_inicio).slice(0, 5), hora_fin: String(p.hora_fin).slice(0, 5) })}>Editar</button>
            <button className="btn" onClick={() => quitar(p)}>Eliminar</button>
          </div>
        ))}
        {!f && <button className="btn" style={{ marginTop: 10 }} onClick={() => setF({ ...VACIA })}>Nueva campaña</button>}
        {f && (
          <div style={{ borderTop: '2px solid var(--borde, #ddd)', marginTop: 10, paddingTop: 10 }}>
            <FormField label="Nombre interno" value={f.nombre} onChange={e => set('nombre', e.target.value)} />
            <FormField label="Título grande (ej. 2×1, 20% DESC.)" value={f.titulo} onChange={e => set('titulo', e.target.value)} />
            <FormField label="Subtítulo" value={f.subtitulo} onChange={e => set('subtitulo', e.target.value)} />
            <FormField label="Texto" value={f.texto} onChange={e => set('texto', e.target.value)} />
            <div className="hint">Logotipo de la marca que se promueve (opcional)</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
              {f.logo_data && <img src={f.logo_data} alt="Logotipo" style={{ maxWidth: 120, maxHeight: 60, border: '1px solid #ddd' }} />}
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async e => { const a = e.target.files?.[0]; e.target.value = ''; if (!a) return; try { set('logo_data', await reducirLogo(a)) } catch (x) { toast.error(x.message) } }} />
              {f.logo_data && <button className="btn" type="button" onClick={() => set('logo_data', '')}>Quitar logotipo</button>}
            </div>
            <FormField label="Código promocional (opcional)" value={f.codigo} onChange={e => set('codigo', e.target.value)} />
            <label className="hint">Sucursal<br />
              <select value={f.sede_id} onChange={e => set('sede_id', e.target.value)}><option value="">Todas las sucursales</option>{(sedes ?? []).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
            </label>
            <FormField label="Desde" type="date" value={f.fecha_inicio} onChange={e => set('fecha_inicio', e.target.value)} />
            <FormField label="Hasta" type="date" value={f.fecha_fin} onChange={e => set('fecha_fin', e.target.value)} />
            <div className="hint">Días (ninguno = todos)</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>{DIAS.map(d => <label key={d}><input type="checkbox" checked={f.dias_semana.includes(d)} onChange={() => conmutaDia(d)} /> {d}</label>)}</div>
            <FormField label="Hora inicio" type="time" value={f.hora_inicio} onChange={e => set('hora_inicio', e.target.value)} />
            <FormField label="Hora fin" type="time" value={f.hora_fin} onChange={e => set('hora_fin', e.target.value)} />
            <FormField label="Tope de impresiones (vacío = sin tope)" type="number" min="1" value={f.tope_impresiones} onChange={e => set('tope_impresiones', e.target.value)} />
            <label><input type="checkbox" checked={f.imprimir_en_ticket} onChange={e => set('imprimir_en_ticket', e.target.checked)} /> Imprimir en el ticket</label>{' '}
            <label><input type="checkbox" checked={f.activa} onChange={e => set('activa', e.target.checked)} /> Activa</label>
            <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
              <button className="btn" disabled={mal} onClick={guardar}>Guardar campaña</button>
              <button className="btn" onClick={() => setF(null)}>Cancelar</button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
