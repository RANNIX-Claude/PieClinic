// FUNCIÓN DE UN SOLO USO (2026-12-17, decisión del dueño): autoriza el inventario inicial de UNA sucursal aunque tenga productos provisionales
// («nuevos») o precios en conflicto. inventario_inicial_aplicar los bloquea en la base; aquí se hace lo mismo que esa función pero SIN el candado.
// Los provisionales entran al inventario con su nombre y precio; la línea/clasificación se completa después en /productos-provisionales.
//
// Seguridad: NO usa la service_role. Todo corre con el JWT del Administrador que llama (RLS y permisos de siempre); si no es administrador activo, 403.
//   POST { sede_id }                  → informe de SOLO LECTURA: conteo, productos, provisionales, precios por aprobar.
//   POST { sede_id, confirmar: true } → aprueba precios propuestos (los que choquen quedan pendientes), cierra zonas y aprueba el conteo.
// RETIRAR después de usarla (borrar este archivo).
import { json, identificar, leerCuerpo, rpc, rest } from './_lib/comun.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async req => {
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })
  const quien = await identificar(req)
  if (quien.error) return json(quien.status, { error: quien.error })
  const { perfil, ctx, user } = quien
  if (!perfil?.activo || perfil.rol !== 'administrador') return json(403, { error: 'Solo el Administrador autoriza el inventario inicial' })
  const b = await leerCuerpo(req)
  if (!b) return json(400, { error: 'JSON inválido' })
  if (typeof b.sede_id !== 'string' && typeof b.sede === 'string' && b.sede.trim().length >= 3) {   // por nombre: debe coincidir con UNA sola sucursal
    const q = encodeURIComponent(`*${b.sede.trim().replace(/[*,()]/g, '')}*`)
    const s = await rest(ctx, 'GET', `/rest/v1/sedes?nombre=ilike.${q}&select=id,nombre`)
    if (!Array.isArray(s.data) || s.data.length !== 1) return json(409, { error: `«${b.sede}» coincide con ${Array.isArray(s.data) ? s.data.length : 0} sucursales: ${(s.data || []).map(x => x.nombre).join(', ')}` })
    b.sede_id = s.data[0].id
  }
  if (typeof b.sede_id !== 'string' || !UUID.test(b.sede_id)) return json(400, { error: 'Falta sede_id o sede (una sola sucursal)' })

  const c = await rest(ctx, 'GET', `/rest/v1/conteos_fisicos?sede_id=eq.${b.sede_id}&tipo=eq.inicial&estado=in.(borrador,capturado)&select=id,folio,estado&order=created_at.desc&limit=1`)
  const conteo = Array.isArray(c.data) ? c.data[0] : null
  if (!conteo) return json(404, { error: 'Esa sucursal no tiene un conteo inicial abierto' })

  const caps = await rest(ctx, 'GET', `/rest/v1/conteo_capturas?conteo_id=eq.${conteo.id}&select=producto_id`)
  const ids = [...new Set((Array.isArray(caps.data) ? caps.data : []).map(x => x.producto_id))]
  if (!ids.length) return json(409, { error: 'El conteo no tiene capturas' })
  let provisionales = 0
  for (let i = 0; i < ids.length; i += 100) {
    const p = await rest(ctx, 'GET', `/rest/v1/productos?id=in.(${ids.slice(i, i + 100).join(',')})&estado=eq.provisional&select=id`)
    provisionales += Array.isArray(p.data) ? p.data.length : 0
  }
  const obs = await rest(ctx, 'GET', `/rest/v1/inv_precios_observados?conteo_id=eq.${conteo.id}&estado=eq.pendiente&select=id,producto_id,precio,propuesto_en&order=propuesto_en.desc`)
  const pendientes = Array.isArray(obs.data) ? obs.data : []
  const zonas = await rest(ctx, 'GET', `/rest/v1/conteo_zonas?conteo_id=eq.${conteo.id}&estado=eq.abierta&select=id`)
  const abiertas = Array.isArray(zonas.data) ? zonas.data : []

  const informe = { conteo: conteo.folio, estado: conteo.estado, productos: ids.length, provisionales, precios_por_aprobar: pendientes.length, zonas_abiertas: abiertas.length }
  if (b.confirmar !== true) return json(200, { data: { ...informe, aplicado: false } })

  let precios_aplicados = 0, precios_pendientes = 0
  for (const o of pendientes) {
    const r = await rpc(ctx, 'conteo_precio_fijar', { p_conteo: conteo.id, p_producto: o.producto_id, p_precio: o.precio, p_confirmar: true })
    if (r.ok) {
      precios_aplicados++
      await rest(ctx, 'PATCH', `/rest/v1/inv_precios_observados?id=eq.${o.id}`, { estado: 'aprobado', resuelto_por: user.id, resuelto_en: new Date().toISOString() })
    } else precios_pendientes++   // otra sucursal ya fijó ese precio: queda pendiente para «Diferencias de precios»
  }
  for (const z of abiertas) {
    const r = await rpc(ctx, 'conteo_zona_cerrar', { p_zona: z.id })
    if (!r.ok) return json(409, { error: `No se pudo cerrar una zona: ${r.error}`, data: { ...informe, aplicado: false } })
  }
  const a = await rpc(ctx, 'conteo_inicial_aprobar', { p_conteo: conteo.id })
  if (!a.ok) return json(409, { error: `No se pudo aprobar el conteo: ${a.error}`, data: { ...informe, precios_aplicados, precios_pendientes, aplicado: false } })
  await rest(ctx, 'POST', '/rest/v1/bitacora', { organizacion_id: perfil.organizacion_id, usuario_id: user.id, accion: 'actualizar', entidad: 'inventario_inicial', entidad_id: b.sede_id, detalle: { via: 'inventario-inicial-forzar', ...informe, precios_aplicados, precios_pendientes, resultado: a.data } }).catch(() => {})
  return json(200, { data: { ...informe, precios_aplicados, precios_pendientes, aplicado: true, resultado: a.data } })
}
