// Trae una imagen de producto desde una URL (migración 374, pantalla «Fotografías de productos»).
// La URL puede ser la imagen directa o la PÁGINA del producto (Mercado Libre, fabricante, tienda): en ese caso se toma la imagen
// principal que declara la página (og:image, twitter:image, link image_src o el "image" del JSON-LD).
// Devuelve { contentType, base64, origen } y el navegador la reduce y la sube a la galería con la sesión del usuario (RLS).
// Seguridad: solo usuarios con permiso de fotos (Administrador o función «fotos_catalogo»); solo http/https a hosts PÚBLICOS
// (se resuelve el DNS y se rechazan IP privadas, de loopback, link-local, etc.; cada redirección se vuelve a validar);
// máximo 8 MB, 12 s por petición y 4 redirecciones.
import dns from 'node:dns/promises'
import net from 'node:net'
import { json, identificar, leerCuerpo, rest } from './_lib/comun.js'

const MAX_IMG = 8 * 1024 * 1024
const MAX_HTML = 2 * 1024 * 1024
const TIEMPO = 12000
const TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
const AGENTE = 'Mozilla/5.0 (compatible; PieFirme-catalogo/1.0)'

function ipPrivada(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  const x = ip.toLowerCase()
  if (x.startsWith('::ffff:')) return ipPrivada(x.slice(7))
  return x === '::' || x === '::1' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe8') || x.startsWith('fe9') || x.startsWith('fea') || x.startsWith('feb') || x.startsWith('ff')
}

async function validarUrl(texto) {
  let u
  try { u = new URL(texto) } catch { throw new Error('La URL no es válida') }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Solo se aceptan ligas http o https')
  if (u.username || u.password) throw new Error('La URL no debe llevar usuario ni contraseña')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error('Esa dirección no está permitida')
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map(r => r.address)
  if (!ips.length) throw new Error('No se encontró el sitio de esa liga')
  if (ips.some(ipPrivada)) throw new Error('Esa dirección no está permitida')
  return u
}

async function traer(texto, aceptar) {
  let actual = texto
  for (let salto = 0; salto <= 4; salto++) {
    const u = await validarUrl(actual)
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), TIEMPO)
    try {
      const r = await fetch(u, { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': AGENTE, Accept: aceptar, 'Accept-Language': 'es-MX,es;q=0.9' } })
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { actual = new URL(r.headers.get('location'), u).toString(); continue }
      if (!r.ok) throw new Error(`El sitio respondió ${r.status}`)
      const tipo = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      const tope = tipo.startsWith('image/') ? MAX_IMG : MAX_HTML
      if (Number(r.headers.get('content-length') || 0) > tope) throw new Error('El archivo es demasiado grande')
      const partes = []; let n = 0
      for await (const c of r.body) { n += c.length; if (n > tope) throw new Error('El archivo es demasiado grande'); partes.push(c) }
      return { url: u.toString(), tipo, cuerpo: Buffer.concat(partes.map(c => Buffer.from(c))) }
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'El sitio tardó demasiado en responder' : e.message)
    } finally { clearTimeout(t) }
  }
  throw new Error('Demasiadas redirecciones')
}

/** Imagen principal que declara una página HTML. */
export function imagenDePagina(html, base) {
  const meta = (attr, valor) => {
    const re = new RegExp(`<meta[^>]+${attr}=["']${valor}["'][^>]*>`, 'i')
    const m = html.match(re)
    return m && (m[0].match(/content=["']([^"']+)["']/i) || [])[1]
  }
  let src = meta('property', 'og:image:secure_url') || meta('property', 'og:image') || meta('name', 'og:image') || meta('name', 'twitter:image') || meta('property', 'twitter:image')
  if (!src) src = (html.match(/<link[^>]+rel=["']image_src["'][^>]*href=["']([^"']+)["']/i) || [])[1]
  if (!src) {
    for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const lista = [].concat(JSON.parse(m[1]))
        for (const o of lista.flatMap(x => (x['@graph'] ? x['@graph'] : [x]))) {
          const img = o?.image; const v = Array.isArray(img) ? img[0] : img
          src = typeof v === 'string' ? v : v?.url
          if (src) break
        }
      } catch { /* JSON-LD inválido */ }
      if (src) break
    }
  }
  return src ? new URL(src.replace(/&amp;/g, '&'), base).toString() : null
}

export default async req => {
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })
  const quien = await identificar(req)
  if (quien.error) return json(quien.status, { error: quien.error })
  const { perfil, ctx } = quien
  if (!perfil?.activo) return json(403, { error: 'Usuario inactivo' })
  if (perfil.rol !== 'administrador') {
    const f = await rest(ctx, 'GET', `/rest/v1/perfiles?id=eq.${perfil.id}&select=funciones`)
    if (!(f.data?.[0]?.funciones ?? []).includes('fotos_catalogo')) return json(403, { error: 'No tienes el permiso de fotografías del catálogo' })
  }
  const b = await leerCuerpo(req)
  if (!b?.url || typeof b.url !== 'string') return json(400, { error: 'Falta la URL' })
  try {
    let r = await traer(b.url.trim(), 'image/*,text/html;q=0.8,*/*;q=0.5')
    let origen = r.url
    if (!TIPOS.includes(r.tipo)) {
      if (!/html/.test(r.tipo)) return json(415, { error: `La liga no es una imagen ni una página (${r.tipo || 'tipo desconocido'})` })
      const src = imagenDePagina(r.cuerpo.toString('utf8'), r.url)
      if (!src) return json(422, { error: 'La página no declara una imagen principal; copia la liga directa de la foto (clic derecho › Copiar dirección de imagen)' })
      r = await traer(src, 'image/*')
      origen = r.url
      if (!TIPOS.includes(r.tipo)) return json(415, { error: `La imagen de la página no es JPG, PNG, WebP, GIF ni AVIF (${r.tipo})` })
    }
    return json(200, { contentType: r.tipo, base64: r.cuerpo.toString('base64'), origen })
  } catch (e) {
    return json(422, { error: e.message || 'No se pudo traer la imagen' })
  }
}
