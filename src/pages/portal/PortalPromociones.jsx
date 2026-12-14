// Portal público: promociones vigentes SIN SESIÓN. Es el destino del QR del ticket. Ruta /app/promociones/:clinica[?sede=<id>]
// Usa SOLO la RPC anónima portal_promociones (migración 341): campañas activas y vigentes hoy; sin cupos ni datos internos.
import { useEffect, useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { CalendarDays, Tag } from 'lucide-react'
import { rpc } from '../../lib/api'
import Marco, { Cargando, Problema, mensajePortal } from './componentes/Marco'

const fechaCorta = f => String(f).slice(0, 10).split('-').reverse().join('/')
const esImagen = u => /^data:image\/(png|jpeg|webp);base64,/.test(u ?? '')
/** «Válida: Lun, Mié · 10:00 a 14:00» (vacío si aplica todos los días y a todas horas). */
const cuando = p => {
  const dias = p.dias_semana?.length ? p.dias_semana.join(', ') : ''
  const horas = p.hora_inicio === '00:00' && p.hora_fin === '23:59' ? '' : `${p.hora_inicio} a ${p.hora_fin}`
  return [dias, horas].filter(Boolean).join(' · ')
}

export default function PortalPromociones() {
  const { clinica: slug } = useParams()
  const [params, setParams] = useSearchParams()
  const sedeId = params.get('sede') || ''
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let vivo = true
    setDatos(null); setError(null)
    rpc('portal_promociones', { p_slug: slug, p_sede: sedeId || null }).then(({ data, error: e }) => {
      if (!vivo) return
      if (e || !data) setError(e ?? { message: 'no disponible' }); else setDatos(data)
    })
    return () => { vivo = false }
  }, [slug, sedeId])

  const promos = datos?.promociones ?? []
  const sedes = datos?.sedes ?? []
  const nombreSede = id => sedes.find(s => s.id === id)?.nombre

  return (
    <Marco clinica={datos?.clinica} titulo="Promociones" subtitulo="Aprovecha las campañas vigentes. Presenta tu ticket o el código al pagar.">
      {error && <Problema titulo="No encontramos esta página" texto={mensajePortal(error)} />}
      {!error && !datos && <Cargando />}
      {datos && sedes.length > 1 && (sedeId || promos.some(p => p.sede_id)) && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          {[{ id: '', nombre: 'Todas las sucursales' }, ...sedes].map(s => (
            <button key={s.id || 'todas'} className="btn" aria-pressed={sedeId === s.id} style={sedeId === s.id ? { outline: '3px solid var(--text)', outlineOffset: 1 } : { opacity: .75 }} onClick={() => setParams(s.id ? { sede: s.id } : {})}>{s.nombre}</button>
          ))}
        </div>
      )}
      {datos && !promos.length && <Problema titulo="Por ahora no hay promociones vigentes" texto="Vuelve pronto; publicamos campañas nuevas cada temporada." />}
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
        {promos.map(p => (
          <article key={p.id} className="card" style={{ padding: 16, textAlign: 'center' }}>
            {esImagen(p.logo) && <img src={p.logo} alt="" style={{ maxWidth: 160, maxHeight: 80, objectFit: 'contain', margin: '0 auto 8px', display: 'block' }} />}
            {p.subtitulo && <div style={{ fontWeight: 700, fontSize: 13, letterSpacing: .4 }}>{p.subtitulo}</div>}
            <div style={{ background: 'var(--accent)', color: '#fff', fontSize: 28, fontWeight: 800, padding: '6px 8px', borderRadius: 8, margin: '6px 0' }}>{p.titulo}</div>
            {p.texto && <p style={{ margin: '8px 0', fontSize: 14 }}>{p.texto}</p>}
            {p.codigo && <div style={{ border: '1px dashed var(--accent)', borderRadius: 6, padding: '4px 8px', fontWeight: 800, fontSize: 18, margin: '8px 0', display: 'inline-flex', gap: 6, alignItems: 'center' }}><Tag size={15} /> {p.codigo}</div>}
            <div className="text-muted" style={{ fontSize: 12.5, display: 'flex', gap: 4, justifyContent: 'center', alignItems: 'center' }}><CalendarDays size={13} /> Vigente hasta {fechaCorta(p.fecha_fin)}</div>
            {cuando(p) && <div className="text-muted" style={{ fontSize: 12.5 }}>Válida: {cuando(p)}</div>}
            <div className="text-muted" style={{ fontSize: 12.5 }}>{p.sede_id ? nombreSede(p.sede_id) ?? 'Sucursal participante' : 'En todas las sucursales'}</div>
          </article>
        ))}
      </div>
      {datos && <div style={{ textAlign: 'center', marginTop: 22 }}><Link className="btn btn-primary" to={`/reservar/${slug}`}>Reservar una cita</Link></div>}
    </Marco>
  )
}
