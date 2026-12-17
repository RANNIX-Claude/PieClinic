// Asistente operativo del Superadministrador: catálogo de registros que se pueden crear/editar con lenguaje natural y el intérprete
// local de esas frases (lógica pura, con pruebas en superadminRegistros.test.mjs). La lista blanca real vive en la base
// (migración 480, piefirme_app.sa_catalogo): este catálogo solo traduce lo que dice la persona a columnas y a valores válidos.
//   registros → editar_registro / crear_registro / buscar_registro  (clientes, proveedores, tickets —solo la nota—; productos por la vía de siempre)
//   usuarios  → crear_usuario / cambiar_usuario                       (función de servidor usuarios-admin)
// (no importa de asistenteOperativo.js: ese módulo importa este)
const normalizar = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9$%.,@+\s-]+/g, ' ').replace(/\s+/g, ' ').trim()

const plano = s => normalizar(s).replace(/[$%.,:;()-]+/g, ' ').replace(/\s+/g, ' ').trim()

/** entidad → { etiqueta, palabras que la nombran, columnas editables con sus alias, columnas que se dan al crear } */
export const ENTIDADES = {
  paciente: {
    etiqueta: 'cliente', palabras: ['cliente', 'paciente'], crea: true,
    campos: {
      nombre: { etiqueta: 'Nombre', alias: ['nombre'] },
      apellido_paterno: { etiqueta: 'Apellido paterno', alias: ['apellido paterno', 'primer apellido', 'apellido'] },
      apellido_materno: { etiqueta: 'Apellido materno', alias: ['apellido materno', 'segundo apellido'] },
      telefono_celular: { etiqueta: 'Celular', alias: ['telefono celular', 'telefono', 'celular', 'whatsapp', 'movil', 'cel', 'tel'] },
      telefono_fijo: { etiqueta: 'Teléfono fijo', alias: ['telefono fijo', 'telefono de casa', 'fijo'] },
      email: { etiqueta: 'Correo', alias: ['correo electronico', 'correo', 'email', 'mail'] },
      curp: { etiqueta: 'CURP', alias: ['curp'] },
      ocupacion: { etiqueta: 'Ocupación', alias: ['ocupacion', 'trabajo', 'profesion'] },
      sexo: { etiqueta: 'Sexo', alias: ['sexo', 'genero'] },
      fecha_nacimiento: { etiqueta: 'Fecha de nacimiento', alias: ['fecha de nacimiento', 'nacimiento', 'cumpleanos'] },
      calle: { etiqueta: 'Calle', alias: ['calle', 'domicilio', 'direccion'] },
      num_exterior: { etiqueta: 'Núm. exterior', alias: ['numero exterior', 'num exterior'] },
      colonia: { etiqueta: 'Colonia', alias: ['colonia'] },
      municipio: { etiqueta: 'Municipio', alias: ['municipio', 'alcaldia', 'ciudad'] },
      codigo_postal: { etiqueta: 'Código postal', alias: ['codigo postal', 'cp'] },
      alergias_resumen: { etiqueta: 'Alergias', alias: ['alergias', 'alergia'] },
    },
  },
  proveedor: {
    etiqueta: 'proveedor', palabras: ['proveedor'], crea: true,
    campos: {
      nombre: { etiqueta: 'Nombre', alias: ['nombre'] },
      razon_social: { etiqueta: 'Razón social', alias: ['razon social'] },
      rfc: { etiqueta: 'RFC', alias: ['rfc'] },
      telefono: { etiqueta: 'Teléfono', alias: ['telefono', 'celular', 'tel'] },
      email: { etiqueta: 'Correo', alias: ['correo electronico', 'correo', 'email', 'mail'] },
      contacto: { etiqueta: 'Contacto', alias: ['contacto', 'persona de contacto'] },
      condiciones_pago: { etiqueta: 'Condiciones de pago', alias: ['condiciones de pago', 'condiciones'] },
      categoria: { etiqueta: 'Categoría', alias: ['categoria'] },
      activo: { etiqueta: 'Activo', alias: ['activo', 'estado'] },
    },
  },
  ticket: {
    etiqueta: 'ticket', palabras: ['ticket', 'venta', 'folio'], crea: false,
    campos: { nota: { etiqueta: 'Nota', alias: ['nota', 'comentario', 'observacion', 'observaciones'] } },
  },
}

/** «cliente» → 'paciente'; «ticket» → 'ticket'; null si no es un tipo de registro del catálogo. */
export function entidadDe(palabra) {
  const w = plano(palabra)
  return Object.entries(ENTIDADES).find(([, e]) => e.palabras.includes(w))?.[0] ?? null
}

/** «teléfono» (de un cliente) → 'telefono_celular'. Gana el alias más largo contenido en el texto. null si no hay. */
export function campoDe(entidad, texto) {
  const t = ` ${plano(texto)} `
  let mejor = null
  for (const [col, c] of Object.entries(ENTIDADES[entidad]?.campos ?? {})) {
    for (const a of [col.replace(/_/g, ' '), ...c.alias]) {
      if (t.trim() === a || t.includes(` ${a} `)) { if (!mejor || a.length > mejor.largo) mejor = { col, largo: a.length } }
    }
  }
  return mejor?.col ?? null
}

/** Deja el valor en la forma que espera la base (correo en minúsculas, teléfono sin adornos, fecha ISO, sexo, sí/no). */
export function normalizarValor(columna, valor) {
  let v = String(valor ?? '').trim().replace(/^["“'«]|["”'»]$/g, '').trim()
  if (columna === 'email') return v.toLowerCase()
  if (['telefono_celular', 'telefono_fijo', 'telefono'].includes(columna)) return v.replace(/[^\d+]/g, '')
  if (columna === 'rfc' || columna === 'curp') return v.toUpperCase().replace(/\s+/g, '')
  if (columna === 'sexo') { const s = plano(v); return /^(mujer|femenino|f)$/.test(s) ? 'mujer' : /^(hombre|masculino|m)$/.test(s) ? 'hombre' : s ? 'otro' : '' }
  if (columna === 'activo') { const s = plano(v); return /^(si|activo|activa|true|1|sí)$/.test(s) ? 'true' : /^(no|inactivo|inactiva|false|0|baja)$/.test(s) ? 'false' : v }
  if (columna === 'fecha_nacimiento') {
    const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v
  }
  return v
}

// ───────────────────────────── usuarios ─────────────────────────────
export const ROLES_USUARIO = { administrador: 'administrador', dueno: 'administrador', podologo: 'podologo', podologa: 'podologo', operario: 'operario', operaria: 'operario',
  recepcion: 'operario', recepcionista: 'operario', encargado: 'encargado', encargada: 'encargado', supervisor: 'supervisor', supervisora: 'supervisor', inventarista: 'inventarista' }
export const rolDe = txt => ROLES_USUARIO[plano(txt).split(' ').pop()] ?? ROLES_USUARIO[plano(txt)] ?? null
const RE_ROL = String.raw`(administrador|due[ñn]o|pod[oó]log[oa]|operari[oa]|recepci[oó]n|recepcionista|encargad[oa]|supervisor[a]?|inventarista)`
const RE_CORREO = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/
const RE_TEL = /(?:tel[eé]fono|celular|cel|whatsapp|tel)\s*(?:es|:|=|de)?\s*(\+?[\d][\d\s()-]{6,})/i

/** «Ana María López Ruiz» → { nombre: 'Ana María', apellido_paterno: 'López', apellido_materno: 'Ruiz' } (heurística; se muestra antes de confirmar). */
export function partirNombre(txt) {
  const t = String(txt ?? '').trim().split(/\s+/).filter(Boolean)
  if (t.length <= 1) return { nombre: t[0] ?? '' }
  if (t.length === 2) return { nombre: t[0], apellido_paterno: t[1] }
  if (t.length === 3) return { nombre: t[0], apellido_paterno: t[1], apellido_materno: t[2] }
  return { nombre: t.slice(0, t.length - 2).join(' '), apellido_paterno: t[t.length - 2], apellido_materno: t[t.length - 1] }
}

const cortarNombre = resto => resto.split(/\s*(?:,|;|\bcon\b|\bcorreo\b|\bemail\b|\bmail\b|\btel[eé]fono\b|\bcelular\b|\bcel\b|\bwhatsapp\b|\btel\b|\bcomo\b|\brol\b|\bde\s+rol\b|\bpara\b|\bcuyo\b|\bque\b|@|\bregimen\b|\brfc\b)/i)[0].trim()
const limpiaArt = s => String(s ?? '').replace(/^(?:(?:el|la|al|a|un|una|nuev[oa])\s+)+/i, '').trim()

/**
 * Interpreta las frases de registros y usuarios. `frase` conserva mayúsculas; `suc` es lo que detectó detectarSucursal.
 * Devuelve { intencion, params } o null (no es una frase de este tipo).
 */
export function interpretarRegistros(frase, suc = { sedes: [], todas: false }) {
  const f = String(frase ?? '').trim()
  let m
  const sedesIds = suc.sedes?.length ? suc.sedes.map(s => s.id) : []

  // ── usuarios: alta
  m = f.match(/^\s*(?:agrega(?:r)?|crea(?:r)?|da(?:r)?(?:le)?\s+de\s+alta|d[eé](?:le)?\s+de\s+alta|alta\s+(?:de|del)|registra(?:r)?|a[ñn]ade)\s+(?:(?:un|una|al|a|el|la)\s+)?(?:nuev[oa]\s+)?usuari[oa]\s+(.+)$/i)
  if (m) {
    const resto = m[1]
    const email = resto.match(RE_CORREO)?.[1]?.toLowerCase()
    const rolTxt = resto.match(new RegExp(String.raw`(?:como|con\s+rol(?:\s+de)?|rol(?:\s+de)?|de\s+rol|de|con\s+perfil(?:\s+de)?)\s+${RE_ROL}\b`, 'i'))?.[1]
    const tel = resto.match(RE_TEL)?.[1]
    const nombre = limpiaArt(cortarNombre(resto.replace(RE_CORREO, ' @ ')))
    const p = { nombre: partirNombre(nombre).nombre, ...(partirNombre(nombre).apellido_paterno && { apellidos: nombre.split(/\s+/).slice(1).join(' ') }) }
    if (email) p.email = email
    if (rolTxt) p.rol = rolDe(rolTxt)
    if (tel) p.telefono = normalizarValor('telefono', tel)
    if (sedesIds.length) { p.sede_ids = sedesIds; p.sucursal = suc.sedes.map(s => s.nombre).join(', ') }
    else if (suc.todas) p.todas = true
    return { intencion: 'crear_usuario', params: p }
  }
  // ── usuarios: desactivar / activar
  m = f.match(/^\s*(desactiva(?:r)?|da(?:r)?(?:le)?\s+de\s+baja|suspende(?:r)?|bloquea(?:r)?|reactiva(?:r)?|activa(?:r)?)\s+(?:(?:al|a\s+la|el|la|a)\s+)?usuari[oa]\s+(.+)$/i)
  if (m) return { intencion: 'cambiar_usuario', params: { usuario: m[2].trim(), cambios: { activo: /^(reactiva|activa)/i.test(m[1]) } } }
  // ── usuarios: rol
  m = f.match(new RegExp(String.raw`^\s*(?:cambia(?:r|le)?|pon(?:le)?|asigna(?:le)?|actualiza(?:r)?)\s+(?:el\s+)?rol\s+(?:de|del)\s+(?:usuari[oa]\s+)?(.+?)\s+(?:a|como|por)\s+${RE_ROL}\s*$`, 'i'))
  if (m) return { intencion: 'cambiar_usuario', params: { usuario: m[1].trim(), cambios: { rol: rolDe(m[2]) } } }
  m = f.match(new RegExp(String.raw`^\s*(?:haz(?:lo|la)?|convierte|nombra|pon)\s+(?:a\s+)?(.+?)\s+(?:como\s+|de\s+|en\s+)?${RE_ROL}\s*$`, 'i'))
  if (m && /^(haz|convierte|nombra)/i.test(f) && !/\b(?:producto|cliente|proveedor|ticket)\b/i.test(f)) return { intencion: 'cambiar_usuario', params: { usuario: m[1].trim(), cambios: { rol: rolDe(m[2]) } } }
  // ── usuarios: contraseña
  m = f.match(/^\s*(?:restablece(?:r)?|resetea(?:r)?|reinicia(?:r)?|cambia(?:r|le)?|genera(?:r|le)?|nueva)\s+(?:una\s+)?(?:nueva\s+)?(?:la\s+)?(?:contrase[ñn]a|clave)\s+(?:de|del|a|para)\s+(?:usuari[oa]\s+)?(.+)$/i)
  if (m) return { intencion: 'cambiar_usuario', params: { usuario: m[1].trim(), cambios: { restablecer_clave: true } } }

  // ── registros: nota a un ticket
  m = f.match(/^\s*(?:agrega(?:r|le)?|pon(?:le)?|anota(?:r|le)?|escribe|a[ñn]ade|deja)\s+(?:(?:esta|la|una|otra)\s+)?(?:nota|comentario)\s+(?:al|a\s+la|en\s+el|del?)\s+(?:ticket|venta|folio)\s+(\S+?)\s*(?::|que\s+diga|diciendo|=|->)?\s+(.+)$/i)
  if (m) return { intencion: 'editar_registro', params: { entidad: 'ticket', registro: m[1], cambios: { nota: m[2].trim() } } }
  // ── registros: cambiar un dato («cambia el teléfono del cliente Ana a 555…»)
  m = f.match(/^\s*(?:cambia(?:r|le)?|c[aá]mbia(?:le)?|actualiza(?:r)?|modifica(?:r)?|corrige|ajusta(?:r)?|pon(?:le)?|agrega(?:r|le)?|asigna(?:r|le)?|anota(?:r|le)?)\s+(?:(?:el|la|su|un|una)\s+)?(.+?)\s+(?:del?|de\s+la|al|a\s+la)\s+(cliente|paciente|proveedor|ticket|venta|folio)\s+(.+?)\s+(?:a|por|como|=|->|:|que\s+diga)\s+(.+)$/i)
  if (m) {
    const entidad = entidadDe(m[2]); const col = entidad && campoDe(entidad, m[1])
    if (col) return { intencion: 'editar_registro', params: { entidad, registro: m[3].trim(), cambios: { [col]: normalizarValor(col, m[4]) } } }
    if (entidad) return { intencion: 'editar_registro', params: { entidad, registro: m[3].trim(), cambios: {}, campo_desconocido: m[1].trim() } }
  }
  // ── registros: crear cliente / proveedor
  m = f.match(/^\s*(?:agrega(?:r)?|crea(?:r)?|registra(?:r)?|da(?:r)?(?:le)?\s+de\s+alta|d[eé](?:le)?\s+de\s+alta|alta\s+(?:de|del)|a[ñn]ade|nuevo|nueva)\s+(?:(?:un|una|al|a\s+la|a|el|la)\s+)?(?:nuev[oa]\s+)?(cliente|paciente|proveedor)\s+(.+)$/i)
  if (m) {
    const entidad = entidadDe(m[1]); const resto = m[2]
    const email = resto.match(RE_CORREO)?.[1]?.toLowerCase()
    const tel = resto.match(RE_TEL)?.[1]
    const nombre = limpiaArt(cortarNombre(resto.replace(RE_CORREO, ' @ ')))
    const valores = entidad === 'paciente' ? partirNombre(nombre) : { nombre }
    if (email) valores.email = email
    if (tel) valores[entidad === 'paciente' ? 'telefono_celular' : 'telefono'] = normalizarValor('telefono', tel)
    const p = { entidad, valores }
    if (entidad === 'paciente' && suc.sedes?.length === 1) { p.sede_id = suc.sedes[0].id; p.sucursal = suc.sedes[0].nombre }
    return { intencion: 'crear_registro', params: p }
  }
  // ── registros: buscar
  m = f.match(/^\s*(?:busca(?:r|me)?|encuentra(?:me)?|mu[eé]strame|ens[eé][nñ]ame|ver|consulta(?:r)?|dame|qui[eé]n\s+es|datos\s+(?:de|del)|ficha\s+(?:de|del))\s+(?:(?:al|a\s+la|el|la|los|las|un|una)\s+)?(cliente|paciente|proveedor|ticket|venta|folio)\s+(.+)$/i)
  if (m) return { intencion: 'buscar_registro', params: { entidad: entidadDe(m[1]), texto: m[2].trim() } }
  return null
}
