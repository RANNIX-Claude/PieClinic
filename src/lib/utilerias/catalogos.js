// Catálogos (clon adaptado de IRP «Catálogos»): visor de solo lectura de los catálogos del sistema con búsqueda y exportación.
// Tallas, colores y los catálogos de la clínica se EDITAN aquí mismo (editable: true, migración 422). Para los demás la edición no se duplica: cada catálogo enlaza a la pantalla donde se edita (Configuración → Catálogos, Catálogo y precios, Proveedores…).
export const CATALOGOS_SISTEMA = [
  { id: 'tallas', vista: 'prp_catalogos', clinica: 'talla_producto', editable: true, nombre: 'Tallas de producto', grupo: 'Productos', sede: false },
  { id: 'colores', vista: 'prp_catalogos', clinica: 'color_producto', editable: true, nombre: 'Colores de producto', grupo: 'Productos', sede: false },
  { id: 'zonas_cuerpo', vista: 'prp_catalogos', clinica: 'zona_cuerpo', editable: true, nombre: 'Zonas del cuerpo (en qué parte va el producto)', grupo: 'Productos', sede: false },
  { id: 'tipos_producto', vista: 'prp_tipos_producto', nombre: 'Tipos de producto', grupo: 'Productos', sede: false, editar: '/productos/tipos', editarLabel: 'Productos → Tipos' },
  { id: 'cat_config', vista: 'prp_catalogos', editable: true, nombre: 'Catálogos de la clínica (estado civil, parentesco, orígenes, categorías…)', grupo: 'Configuración', sede: false, editar: '/configuracion', editarLabel: 'Configuración → Catálogos', orden: [{ columna: 'catalogo' }, { columna: 'orden' }] },
  { id: 'servicios', vista: 'prp_servicios', nombre: 'Servicios', grupo: 'Comercial', sede: false, editar: '/catalogo', editarLabel: 'Catálogo y precios' },
  { id: 'productos', vista: 'prp_productos', nombre: 'Productos', grupo: 'Comercial', sede: false, editar: '/catalogo', editarLabel: 'Catálogo y precios' },
  { id: 'precios', vista: 'prp_precios_historial', nombre: 'Histórico de precios', grupo: 'Comercial', sede: true, editar: '/catalogo', editarLabel: 'Catálogo y precios' },
  { id: 'proveedores', vista: 'prp_proveedores', nombre: 'Proveedores', grupo: 'Inventario', sede: false, editar: '/proveedores', editarLabel: 'Proveedores' },
  { id: 'grupos_gasto', vista: 'prp_grupos_gasto', nombre: 'Grupos de gasto', grupo: 'Finanzas', sede: false, editar: '/configuracion', editarLabel: 'Configuración' },
  { id: 'incidencias', vista: 'prp_tipos_incidencia', nombre: 'Tipos de incidencia de RH', grupo: 'Equipo', sede: false, editar: '/rh', editarLabel: 'Recursos humanos' },
  { id: 'esquemas', vista: 'prp_esquemas_comision', nombre: 'Esquemas de comisión', grupo: 'Equipo', sede: false, editar: '/comisiones', editarLabel: 'Comisiones' },
  { id: 'kit_tipos', vista: 'prp_kit_tipos', nombre: 'Tipos de kit (Kit Trace)', grupo: 'Kit Trace', sede: false, editar: '/kit/lotes', editarLabel: 'Kit Trace → Tipos de kit y recetas' },
  { id: 'horarios', vista: 'prp_horarios_atencion', nombre: 'Horarios de atención', grupo: 'Agenda', sede: false, editar: '/agenda/horarios', editarLabel: 'Agenda → Horarios' },
]

/** Nombre legible de un catálogo de la clínica (clave de catalogos_clinica.catalogo). */
export const NOMBRES_CATALOGO = { estado_civil: 'Estado civil', parentesco: 'Parentesco', origen_paciente: 'Origen del paciente', canal_contacto: 'Canal de contacto', categoria_servicio: 'Categorías de servicio', categoria_producto: 'Categorías de producto', categoria_proveedor: 'Categorías de proveedor', categoria_gasto: 'Categorías de gasto', categoria_ot: 'Categorías de mantenimiento (OT)', tipo_queja: 'Tipos de queja', transporte: 'Transporte', ciclo_autoclave: 'Ciclos de autoclave', origen_sistema_importacion: 'Origen de importación', talla_producto: 'Tallas de producto', color_producto: 'Colores de producto', zona_cuerpo: 'Zonas del cuerpo' }

export const textoCelda = v => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'boolean') return v ? 'Sí' : 'No'
  if (Array.isArray(v)) return v.join(', ')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}
export const esColumnaTecnica = c => c === 'id' || c === 'organizacion_id' || c === 'created_at' || c === 'updated_at' || /_id$/.test(c) || /_url$/.test(c)

/** Columnas visibles de un conjunto de filas (ids técnicos ocultos salvo `tecnicas`). */
export function columnasDe(filas, { tecnicas = false } = {}) {
  const todas = [...new Set(filas.flatMap(f => Object.keys(f)))]
  return tecnicas ? todas : todas.filter(c => !esColumnaTecnica(c))
}
export function filtrarFilas(filas, q) {
  const t = String(q ?? '').trim().toLowerCase()
  return t ? filas.filter(f => Object.values(f).some(v => textoCelda(v).toLowerCase().includes(t))) : filas
}
