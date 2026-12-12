// Demo en QA (NO en desarrollo ni producción): recorre un traspaso de punta a punta con las funciones del sistema y lo deja EN CONFLICTO.
//   node --env-file=.env.local scripts/demo-traspaso-conflicto-qa.mjs [--aclarar]
// Solicita (como administrador nace autorizado) → surte/empaca → envía → recibe con faltante → aparece en Traspasos › En conflicto.
// Con --aclarar resuelve la diferencia abierta del último traspaso de demo como «llegó después» (entra al destino).
const url = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_ANON_KEY
if (!/cruvkwgziksavetxtrvk/.test(url ?? '')) { console.error('Solo QA: .env.local no apunta a cruvkwgziksavetxtrvk'); process.exit(2) }
const login = await (await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'm@g.com', password: '123456' }) })).json()   // cuenta de prueba de QA (docs/ACCESOS.md)
if (!login.access_token) { console.error('no se pudo entrar a QA', login); process.exit(1) }
const H = { apikey: key, Authorization: `Bearer ${login.access_token}`, 'Accept-Profile': 'piefirme', 'Content-Profile': 'piefirme', 'Content-Type': 'application/json' }
const resp = async r => { const t = await r.text(); const d = t ? JSON.parse(t) : null; return r.ok ? { data: d } : { error: { message: d?.message ?? t } } }
const sb = {
  rpc: async (fn, args) => resp(await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(args) })),
  get: async q => resp(await fetch(`${url}/rest/v1/${q}`, { headers: H })),
}
const ok = (r, paso) => { if (r.error) { console.error(`✗ ${paso}:`, r.error.message); process.exit(1) } console.log(`✓ ${paso}`); return r.data }

const sedes = ok(await sb.get('sedes?select=id,nombre&nombre=in.(Centenario,Chalco)'), 'sucursales')
const ori = sedes.find(s => s.nombre === 'Centenario'), des = sedes.find(s => s.nombre === 'Chalco')
if (!ori || !des) { console.error('faltan las sucursales Centenario y Chalco en QA'); process.exit(1) }

if (process.argv.includes('--aclarar')) {
  const t = ok(await sb.get(`prp_traspasos?select=id,folio&estado=eq.recibido_con_diferencias&nota_solicitud=ilike.${encodeURIComponent('DEMO conflicto*')}&diferencias_abiertas=gt.0&order=created_at.desc&limit=1`), 'traspaso de demo en conflicto')[0]
  if (!t) { console.log('no hay traspaso de demo en conflicto'); process.exit(0) }
  const ls = ok(await sb.get(`prp_traspaso_lineas?select=id,pendiente_diferencia&traspaso_id=eq.${t.id}&pendiente_diferencia=gt.0`), 'partidas abiertas')
  for (const l of ls) ok(await sb.rpc('traspaso_resolver_diferencia', { p_linea: l.id, p_resolucion: 'llego_despues', p_cantidad: Number(l.pendiente_diferencia), p_nota: 'DEMO: llegó en el siguiente viaje' }), `aclarada partida (${l.pendiente_diferencia} pza) de ${t.folio}`)
  process.exit(0)
}

const inv = ok(await sb.get(`inventario_sede?select=producto_id,existencia&sede_id=eq.${ori.id}&existencia=gte.4&order=existencia.desc&limit=3`), 'productos con existencia en Centenario')
if (inv.length < 2) { console.error('Centenario no tiene al menos 2 productos con 4 piezas'); process.exit(1) }
const manana = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
const id = ok(await sb.rpc('traspaso_solicitar', { p_origen: ori.id, p_destino: des.id, p_fecha_requerida: manana, p_lineas: inv.map(i => ({ producto_id: i.producto_id, cantidad: 3 })), p_nota: 'DEMO conflicto: Chalco pide a Centenario' }), 'solicitud (Chalco pide a Centenario; la pide un propietario y nace autorizada)')
ok(await sb.rpc('traspaso_atender', { p_traspaso: id, p_cantidades: null }), 'Centenario surte y empaca (imprime vale)')
ok(await sb.rpc('traspaso_enviar_con', { p_traspaso: id, p_lleva: null, p_transporte: 'DEMO: chofer' }), 'enviado (sale del inventario de Centenario)')
const ls = ok(await sb.get(`prp_traspaso_lineas?select=id&traspaso_id=eq.${id}&order=id`), 'partidas')
ok(await sb.rpc('traspaso_recibir', { p_traspaso: id, p_lineas: ls.map((l, i) => ({ linea_id: l.id, cantidad_recibida: i === 0 ? 1 : 3, motivo: i === 0 ? 'Faltante: llegaron 1 de 3' : null })) }), 'Chalco recibe: a la primera partida le faltan 2 piezas')
const t = ok(await sb.get(`prp_traspasos?select=folio,estado,diferencias_abiertas&id=eq.${id}`), 'estado final')[0]
console.log(`→ ${t.folio}: ${t.estado}, ${t.diferencias_abiertas} partida(s) en conflicto`)
