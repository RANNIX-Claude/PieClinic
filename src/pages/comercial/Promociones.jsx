// Promociones (campañas) del ticket y de la página pública del QR. Migraciones 334, 335 y 341.
// El administrador las crea y las consulta aquí; cada una lleva sus parámetros (sucursal, vigencia, días, horario, tope, logotipo).
// Interruptor «Habilitada»: mientras esté encendida y vigente, sale impresa en los tickets de su sucursal y aparece en la página del QR.
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, Megaphone } from 'lucide-react'
import { leer, insertar, actualizar, borrar } from '../../lib/api'
import { useApp } from '../../context/AppContext'
import PageHeader from '../../components/ui/PageHeader'
import DataTable from '../../components/ui/DataTable'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import StatusBadge from '../../components/ui/StatusBadge'
import { useDatos, errMsg } from '../plataforma/admin/comun'
import { DIAS, estadoPromocion } from '../../lib/comercial/promocionesTicket'
import { promoVistaPreviaHtml } from './componentes/ticket'

const ETQ_ESTADO = { vigente: 'Vigente', programada: 'Programada', vencida: 'Vencida', apagada: 'Apagada', agotada: 'Agotada' }
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const VACIA = () => ({ nombre: '', titulo: '', subtitulo: '', texto: '', codigo: '', sede_id: '', logo_data: '', fecha_inicio: hoyLocal(), fecha_fin: '', dias_semana: [], hora_inicio: '00:00', hora_fin: '23:59', tope_impresiones: '', habilitada: true })

/** Reduce el logotipo a 320 px de ancho máx. y lo devuelve como data URL JPEG (cabe en el límite de la base). */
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

export default function Promociones() {
  const qc = useQueryClient()
  const { sedes } = useApp()
  const q = useDatos(['promociones'], () => leer('promociones', { sedeCol: false, orden: { columna: 'fecha_fin', asc: false } }))
  const [f, setF] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [filtro, setFiltro] = useState('todas')
  const nombreSede = id => (id ? (sedes ?? []).find(s => s.id === id)?.nombre ?? 'Sucursal' : 'Todas las sucursales')
  const refrescar = () => qc.invalidateQueries({ queryKey: ['promociones'] })

  const filas = useMemo(() => (q.data?.data ?? []).map(p => ({ ...p, estado: estadoPromocion(p) })), [q.data])
  const conteo = useMemo(() => filas.reduce((a, p) => ({ ...a, [p.estado]: (a[p.estado] ?? 0) + 1 }), {}), [filas])
  const visibles = filtro === 'todas' ? filas : filas.filter(p => p.estado === filtro)

  const abrir = p => setF(p ? { ...p, sede_id: p.sede_id ?? '', subtitulo: p.subtitulo ?? '', texto: p.texto ?? '', codigo: p.codigo ?? '', logo_data: p.logo_data ?? '', tope_impresiones: p.tope_impresiones ?? '', hora_inicio: String(p.hora_inicio).slice(0, 5), hora_fin: String(p.hora_fin).slice(0, 5), habilitada: !!(p.activa && p.imprimir_en_ticket) } : VACIA())
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const conmutaDia = d => set('dias_semana', f.dias_semana.includes(d) ? f.dias_semana.filter(x => x !== d) : [...f.dias_semana, d])
  const mal = f && (!f.nombre.trim() || !f.titulo.trim() || !f.fecha_fin || f.fecha_fin < f.fecha_inicio || f.hora_fin < f.hora_inicio)

  async function guardar() {
    setOcupado(true)
    const cuerpo = {
      nombre: f.nombre.trim(), titulo: f.titulo.trim(), subtitulo: f.subtitulo.trim() || null, texto: f.texto.trim() || null, codigo: f.codigo.trim() || null,
      sede_id: f.sede_id || null, logo_data: f.logo_data || null, fecha_inicio: f.fecha_inicio, fecha_fin: f.fecha_fin, dias_semana: f.dias_semana,
      hora_inicio: f.hora_inicio, hora_fin: f.hora_fin, tope_impresiones: f.tope_impresiones ? Number(f.tope_impresiones) : null,
      activa: f.habilitada, imprimir_en_ticket: f.habilitada,   // un solo interruptor: habilitada = sale en ticket y en la página del QR
    }
    const r = f.id ? await actualizar('promociones', f.id, cuerpo) : await insertar('promociones', cuerpo)
    setOcupado(false)
    if (r.error) return toast.error(errMsg(r.error))
    toast.success(f.id ? 'Promoción actualizada' : 'Promoción creada'); setF(null); refrescar()
  }
  async function alternar(p) {
    const nueva = !(p.activa && p.imprimir_en_ticket)
    const r = await actualizar('promociones', p.id, { activa: nueva, imprimir_en_ticket: nueva })
    if (r.error) toast.error(errMsg(r.error)); else { toast.success(nueva ? 'Habilitada: saldrá en los tickets' : 'Apagada: ya no sale en los tickets'); refrescar() }
  }
  async function quitar() {
    if (!window.confirm(`¿Eliminar la promoción «${f.nombre}»? También se elimina su historial de impactos y no se puede deshacer. Para pausarla, apáguela.`)) return
    const r = await borrar('promociones', f.id)
    if (r.error) return toast.error(errMsg(r.error))
    toast.success('Promoción eliminada'); setF(null); refrescar()
  }

  const columnas = [
    { key: 'nombre', label: 'Promoción', valor: p => `${p.nombre} ${p.titulo}`, render: p => <><b>{p.nombre}</b><div className="hint">{p.titulo}{p.logo_data ? ' · con logotipo' : ''}</div></> },
    { key: 'sucursal', label: 'Sucursal', valor: p => nombreSede(p.sede_id), filtro: true },
    { key: 'vigencia', label: 'Vigencia', valor: p => `${p.fecha_inicio} → ${p.fecha_fin}`, render: p => `${String(p.fecha_inicio).slice(0, 10)} → ${String(p.fecha_fin).slice(0, 10)}` },
    { key: 'impresiones', label: 'Impresas', align: 'right', valor: p => p.impresiones, render: p => `${p.impresiones}${p.tope_impresiones ? ` / ${p.tope_impresiones}` : ''}` },
    { key: 'estado', label: 'Estado', valor: p => ETQ_ESTADO[p.estado], render: p => <StatusBadge estado={p.estado === 'vigente' ? 'activo' : p.estado === 'apagada' || p.estado === 'vencida' ? 'inactivo' : 'pendiente'} label={ETQ_ESTADO[p.estado]} /> },
    { key: 'hab', label: 'Habilitada', sortable: false, exportar: false, align: 'center', render: p => <input type="checkbox" aria-label={`Habilitar ${p.nombre}`} checked={!!(p.activa && p.imprimir_en_ticket)} onChange={() => alternar(p)} onClick={e => e.stopPropagation()} /> },
  ]

  return (
    <div className="pagina">
      <PageHeader titulo="Promociones" subtitulo="Crea y consulta las campañas. Las habilitadas y vigentes salen impresas en el ticket y en la página pública del QR."
        acciones={<button className="btn btn-primary" onClick={() => abrir(null)}><Plus size={15} /> Nueva promoción</button>}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
          {['todas', 'vigente', 'programada', 'agotada', 'vencida', 'apagada'].map(k => (
            <button key={k} className="btn" aria-pressed={filtro === k} style={filtro === k ? { outline: '2px solid var(--text)', outlineOffset: 1 } : { opacity: .8 }} onClick={() => setFiltro(k)}>
              {k === 'todas' ? `Todas (${filas.length})` : `${ETQ_ESTADO[k]} (${conteo[k] ?? 0})`}
            </button>
          ))}
        </div>
      </PageHeader>

      <DataTable columnas={columnas} filas={visibles} cargando={q.isLoading} exportarNombre="promociones" onFila={abrir}
        vacio={{ title: 'Sin promociones', description: 'Cree la primera con «Nueva promoción».', icon: Megaphone }} />

      <Modal open={!!f} onClose={() => setF(null)} title={f?.id ? 'Parámetros de la promoción' : 'Nueva promoción'} size="wide" cerrarAlClicFuera={false}
        footer={f && <>
          {f.id && <button className="btn" style={{ marginRight: 'auto' }} onClick={quitar}>Eliminar</button>}
          <button className="btn" onClick={() => setF(null)}>Cancelar</button>
          <button className="btn btn-primary" disabled={mal || ocupado} onClick={guardar}>Guardar</button>
        </>}>
        {f && (
          <div style={{ display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
            <div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, marginBottom: 10 }}>
                <input type="checkbox" checked={f.habilitada} onChange={e => set('habilitada', e.target.checked)} /> Habilitada (sale en los tickets y en la página del QR)
              </label>
              <FormField label="Nombre interno" value={f.nombre} onChange={e => set('nombre', e.target.value)} />
              <FormField label="Título grande (ej. 2×1, 20% DESC.)" value={f.titulo} onChange={e => set('titulo', e.target.value)} />
              <FormField label="Subtítulo" value={f.subtitulo} onChange={e => set('subtitulo', e.target.value)} />
              <FormField label="Texto" value={f.texto} onChange={e => set('texto', e.target.value)} />
              <FormField label="Código promocional (opcional)" value={f.codigo} onChange={e => set('codigo', e.target.value)} />
              <div className="hint">Logotipo de la marca que se promueve (opcional)</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async e => { const a = e.target.files?.[0]; e.target.value = ''; if (!a) return; try { set('logo_data', await reducirLogo(a)) } catch (x) { toast.error(x.message) } }} />
                {f.logo_data && <button className="btn" type="button" onClick={() => set('logo_data', '')}>Quitar logotipo</button>}
              </div>
            </div>
            <div>
              <label className="hint">Sucursal<br />
                <select value={f.sede_id} onChange={e => set('sede_id', e.target.value)}><option value="">Todas las sucursales</option>{(sedes ?? []).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
              </label>
              <FormField label="Desde" type="date" value={f.fecha_inicio} onChange={e => set('fecha_inicio', e.target.value)} />
              <FormField label="Hasta" type="date" value={f.fecha_fin} onChange={e => set('fecha_fin', e.target.value)} />
              <div className="hint">Días en que se imprime (ninguno = todos)</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>{DIAS.map(d => <label key={d}><input type="checkbox" checked={f.dias_semana.includes(d)} onChange={() => conmutaDia(d)} /> {d}</label>)}</div>
              <FormField label="Hora inicio" type="time" value={f.hora_inicio} onChange={e => set('hora_inicio', e.target.value)} />
              <FormField label="Hora fin" type="time" value={f.hora_fin} onChange={e => set('hora_fin', e.target.value)} />
              <FormField label="Tope de impresiones (vacío = sin tope)" type="number" min="1" value={f.tope_impresiones} onChange={e => set('tope_impresiones', e.target.value)} />
              {f.id && <div className="hint">Impresas hasta hoy: {f.impresiones}{f.tope_impresiones ? ` de ${f.tope_impresiones}` : ''}</div>}
              {f.fecha_fin && f.fecha_fin < f.fecha_inicio && <div className="hint" style={{ color: 'crimson' }}>La fecha final no puede ser anterior a la inicial.</div>}
              {f.hora_fin < f.hora_inicio && <div className="hint" style={{ color: 'crimson' }}>La hora final no puede ser anterior a la inicial.</div>}
            </div>
            <div>
              <div className="hint" style={{ marginBottom: 4 }}>Así sale en el ticket</div>
              <iframe title="Vista previa del ticket" srcDoc={promoVistaPreviaHtml({ ...f, fecha_fin: f.fecha_fin || hoyLocal() })} style={{ width: '100%', height: 300, border: '1px solid var(--border)', background: '#fff' }} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
