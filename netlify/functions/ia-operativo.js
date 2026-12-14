// Asistente operativo de inventario: Claude convierte la frase del usuario en llamadas a herramientas (intenciones con parámetros).
// La función NO lee ni escribe la base: solo interpreta. El navegador resuelve productos y sucursales con la sesión del usuario (RLS),
// muestra «antes → después» y, al confirmar, ejecuta las RPC asistente_* (migración 440), que vuelven a validar rol y sucursal.
// SIN LLAVE responde { modo: 'no_configurado' } y el navegador usa su intérprete local (src/lib/plataforma/asistenteOperativo.js).
// Variables (solo servidor, panel de Netlify): ANTHROPIC_API_KEY · opcional IA_MODELO_OPERATIVO (por omisión claude-opus-5-5).
import Anthropic from '@anthropic-ai/sdk'
import { json, identificar, leerCuerpo } from './_lib/comun.js'

const MODELO = process.env.IA_MODELO_OPERATIVO || 'claude-opus-5-5'
const ROLES = ['administrador', 'supervisor', 'encargado']

const txt = d => ({ type: 'string', description: d })
const numero = d => ({ type: 'number', description: d })
const PRODUCTO = txt('El producto tal como lo dijo el usuario: nombre, SKU o código de barras. No lo inventes ni lo corrijas.')
const SUCURSAL = txt('Nombre EXACTO de una de las sucursales de la lista. Omítelo si el usuario no mencionó sucursal.')
const herramienta = (name, description, properties, required = []) => ({ name, description, input_schema: { type: 'object', properties, required, additionalProperties: false } })

const HERRAMIENTAS = [
  herramienta('cambiar_precio', 'Cambia el precio de venta (con IVA) de un producto. Sin sucursal = precio de lista para todas. Usa porcentaje para «sube 10 %» o «baja 5 %».',
    { producto: PRODUCTO, precio: numero('Precio nuevo en pesos.'), porcentaje: numero('Cambio porcentual: positivo sube, negativo baja.'), sucursal: SUCURSAL }, ['producto']),
  herramienta('fijar_existencia', 'Cambia la existencia de un producto en una sucursal. modo fijar = queda exactamente en cantidad; sumar = entraron piezas; restar = salieron piezas.',
    { producto: PRODUCTO, cantidad: numero('Piezas.'), modo: { type: 'string', enum: ['fijar', 'sumar', 'restar'] }, sucursal: SUCURSAL }, ['producto', 'cantidad', 'modo']),
  herramienta('alta_producto', 'Da de alta un producto en una sucursal. Si el producto ya existe en el catálogo solo se habilita ahí (nombre = el producto). Si es nuevo, incluye sus características.',
    { nombre: txt('Nombre del producto (nuevo o existente).'), categoria: txt('Línea o categoría (obligatoria para productos nuevos).'), precio: numero('Precio de venta con IVA (obligatorio si es nuevo).'),
      costo: numero('Costo unitario.'), marca: txt('Marca o fabricante.'), modelo: txt('Modelo.'), color: txt('Color.'), talla: txt('Talla.'), codigo: txt('Código de barras o SKU del proveedor.'),
      existencia: numero('Piezas iniciales en la sucursal.'), minimo: numero('Mínimo en la sucursal.'), maximo: numero('Máximo en la sucursal.'), sucursal: SUCURSAL }, ['nombre']),
  herramienta('fijar_minmax', 'Fija el mínimo y/o máximo de existencia de un producto en una sucursal.',
    { producto: PRODUCTO, minimo: numero('Mínimo.'), maximo: numero('Máximo.'), sucursal: SUCURSAL }, ['producto']),
  herramienta('editar_producto', 'Cambia datos de la ficha de un producto: nombre, categoría (línea), marca, modelo, color, talla, presentación, código de barras, clave alterna o estado (activo/pausado).',
    { producto: PRODUCTO, cambios: { type: 'object', additionalProperties: false, properties: { nombre: txt(''), categoria: txt(''), marca: txt(''), modelo: txt(''), color: txt(''), talla: txt(''), presentacion: txt(''), codigo_barras: txt(''), clave_alterna: txt(''), estado: { type: 'string', enum: ['activo', 'pausado'] } } } }, ['producto', 'cambios']),
  herramienta('consultar_existencia', 'Cuántas piezas hay de un producto, en una sucursal o en todas.', { producto: PRODUCTO, sucursal: SUCURSAL, todas: { type: 'boolean', description: 'true si pide todas las sucursales.' } }, ['producto']),
  herramienta('consultar_precio', 'Cuánto cuesta un producto (lista o en una sucursal).', { producto: PRODUCTO, sucursal: SUCURSAL }, ['producto']),
  herramienta('ficha_producto', 'Muestra los datos de un producto (buscar, «qué es», «dime cuál es», información de…).', { producto: PRODUCTO }, ['producto']),
  herramienta('contar', 'Cuenta registros: productos del catálogo (con filtro de texto opcional), productos dados de alta en una sucursal, sin existencia, bajo mínimo, sucursales, movimientos, líneas o marcas.',
    { que: { type: 'string', enum: ['productos', 'sin_existencia', 'bajo_minimo', 'sucursales', 'movimientos', 'categorias', 'marcas'] }, texto: txt('Filtro de nombre para contar productos.'), sucursal: SUCURSAL }, ['que']),
  herramienta('listar_inventario', 'Lista el inventario de una sucursal o de todas: todos, sin existencia, bajo mínimo o negativos.',
    { filtro: { type: 'string', enum: ['todos', 'sin_existencia', 'bajo_minimo', 'negativos'] }, sucursal: SUCURSAL }, ['filtro']),
  herramienta('ver_movimientos', 'Últimos movimientos del kardex (entradas, salidas, ajustes) de un producto y/o sucursal.', { producto: PRODUCTO, sucursal: SUCURSAL }),
  herramienta('quien_modifico', 'Quién cambió por última vez el precio o la existencia de un producto.', { producto: PRODUCTO }, ['producto']),
  herramienta('responsable_sucursal', 'Quién es el responsable de una sucursal (o de todas).', { sucursal: SUCURSAL }),
  herramienta('valor_inventario', 'Valor del inventario a costo, total o de una sucursal.', { sucursal: SUCURSAL }),
  herramienta('historial_asistente', 'Últimos cambios hechos con este asistente.', {}),
  herramienta('ayuda', 'Explica qué puede hacer el asistente.', {}),
]

const SISTEMA = `Eres el asistente operativo de inventario de una cadena de clínicas de podología en México. Conviertes lo que pide el usuario en llamadas a tus herramientas; la aplicación busca el producto, muestra el cambio y pide confirmación antes de guardar, así que tú nunca confirmas ni afirmas que algo ya se hizo.
Reglas:
- Usa siempre una herramienta cuando la petición encaje. Si pide varias cosas, haz varias llamadas (en el orden en que las pidió).
- Copia el producto como lo escribió el usuario; no adivines SKU ni corrijas nombres.
- La sucursal debe ser exactamente uno de los nombres de la lista; si menciona una que se parece a varias, usa la que mejor coincida y la aplicación preguntará si hay duda. Si no menciona sucursal, omite el campo.
- Montos en pesos mexicanos con IVA incluido; cantidades en piezas. Convierte números escritos con palabras.
- «entraron / llegaron / agrega N» es sumar; «salieron / quita / resta N» es restar; «pon / deja / hay N» es fijar.
- Si falta un dato indispensable que no puedes deducir, igual llama a la herramienta con lo que tengas: la aplicación preguntará lo que falte.
- Si la petición no tiene que ver con productos, precios, existencias o sucursales, contesta en una frase breve en español, sin herramientas.`

export default async req => {
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })
  const quien = await identificar(req)
  if (quien.error) return json(quien.status, { error: quien.error })
  if (!quien.perfil?.activo || !ROLES.includes(quien.perfil.rol)) return json(403, { error: 'Sin permiso para usar el asistente operativo' })
  if (!process.env.ANTHROPIC_API_KEY) return json(200, { modo: 'no_configurado', proveedor: null })

  const b = await leerCuerpo(req)
  if (!b || typeof b.frase !== 'string' || !b.frase.trim()) return json(400, { error: 'Frase vacía' })
  const sedes = (Array.isArray(b.sedes) ? b.sedes : []).filter(s => typeof s === 'string').slice(0, 100)
  const historial = (Array.isArray(b.historial) ? b.historial : []).filter(h => h && typeof h.texto === 'string').slice(-8)
    .map(h => `${h.rol === 'usuario' ? 'Usuario' : 'Asistente'}: ${h.texto.slice(0, 400)}`).join('\n')

  const client = new Anthropic()
  try {
    const r = await client.beta.messages.create({
      model: MODELO,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      cache_control: { type: 'ephemeral' },
      system: SISTEMA,
      tools: HERRAMIENTAS,
      tool_choice: { type: 'auto' },
      messages: [{ role: 'user', content: `Sucursales: ${sedes.join(' | ') || '(sin lista)'}\n${historial ? `Conversación reciente:\n${historial}\n` : ''}\nPetición: ${b.frase.slice(0, 1500)}` }],
    })
    if (r.stop_reason === 'refusal') return json(200, { modo: 'activo', modelo: r.model, llamadas: [], texto: 'No puedo ayudar con esa petición.' })
    const llamadas = r.content.filter(c => c.type === 'tool_use').map(c => ({ intencion: c.name, params: c.input ?? {} }))
    const texto = r.content.filter(c => c.type === 'text').map(c => c.text).join('').trim()
    return json(200, { modo: 'activo', proveedor: 'anthropic', modelo: r.model, llamadas, texto })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json(502, { error: 'La llave de Anthropic no es válida' })
    if (e instanceof Anthropic.RateLimitError) return json(503, { error: 'La IA está saturada; intenta en un momento' })
    if (e instanceof Anthropic.APIError) return json(502, { error: `La IA respondió con error ${e.status}` })
    return json(502, { error: 'No se pudo contactar a la IA' })
  }
}
