// Lectura con IA de la FOTO de una nota de venta en papel (VENTAS › Importar fotos de notas).
// SIN LLAVE responde {modo:'no_configurado'} y la pantalla usa la lectura de prueba incrustada (solo notas generadas) o la captura a mano.
// Con llave: manda la imagen al modelo con visión y devuelve lo que dice la nota en el mismo formato que la lectura de prueba (v1).
// La IA solo PROPONE: la persona revisa cada nota antes de guardarla y vuelve a confirmar («¿Es correcto?») antes de aplicar.
import { json, identificar, leerCuerpo } from './_lib/comun.js'

const MODELO = process.env.IA_MODELO_VISION || process.env.IA_MODELO || 'claude-sonnet-5-5'
const ROLES = ['administrador', 'encargado', 'operario']
const TIPOS = ['image/jpeg', 'image/png', 'image/webp']

const PROMPT = 'Es la foto de una nota de venta en papel de una clínica de podología y ortopedia en México, llenada a mano. ' +
  'Lee SOLO lo que está escrito; no inventes. Responde únicamente un JSON con esta forma:\n' +
  '{"sucursal":"texto o null","fecha":"AAAA-MM-DD o null","folio":"número impreso o null","cliente":"texto o null","vendedora":"texto o null",' +
  '"renglones":[{"cantidad":número,"descripcion":"texto tal cual o null si no se lee","precio":número unitario,"importe":número,"legible":true|false}],' +
  '"total":número o null,"pagos":{"efectivo":número,"tarjeta":número,"transferencia":número},"confianza":0-100}\n' +
  'Reglas: fechas como 3/dic/26 o 03-12-26 son 2026-12-03. Si una forma de pago está marcada sin monto, su monto es el total. ' +
  'Si un renglón no se alcanza a leer, descripcion null y legible false. Números sin signo de pesos ni comas.'

export default async req => {
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })
  const quien = await identificar(req)
  if (quien.error) return json(quien.status, { error: quien.error })
  if (!quien.perfil?.activo || !ROLES.includes(quien.perfil.rol)) return json(403, { error: 'Tu rol no captura notas de venta' })
  const llave = process.env.ANTHROPIC_API_KEY || process.env.IA_API_KEY
  if (!llave) return json(200, { modo: 'no_configurado', proveedor: null })

  const b = await leerCuerpo(req)
  if (!b?.imagen || !TIPOS.includes(b.media_type)) return json(400, { error: 'Manda la imagen en base64 (jpeg, png o webp)' })
  if (b.imagen.length > 7_000_000) return json(413, { error: 'La imagen es muy grande; redúcela antes de enviarla' })
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': llave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODELO, max_tokens: 2000, messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: b.media_type, data: b.imagen } },
        { type: 'text', text: PROMPT },
      ] }] }),
    })
    if (!r.ok) return json(502, { error: 'El proveedor de IA no respondió correctamente' })
    const j = await r.json()
    const texto = (j.content ?? []).map(c => c.text ?? '').join('')
    const m = texto.match(/\{[\s\S]*\}/)
    const lectura = m ? JSON.parse(m[0]) : null
    if (!Array.isArray(lectura?.renglones)) return json(502, { error: 'La IA no devolvió una lectura válida' })
    return json(200, { modo: 'activo', proveedor: process.env.IA_PROVEEDOR || 'anthropic', lectura: { v: 1, ...lectura } })
  } catch (e) {
    return json(502, { error: 'No se pudo contactar a la IA: ' + e.message })
  }
}
