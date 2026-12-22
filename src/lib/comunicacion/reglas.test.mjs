import test from 'node:test'
import assert from 'node:assert/strict'
import * as r from './reglas.js'

const Z = 'America/Mexico_City'
test('mezclar: sin repetir, en orden y con lo que va en camino al final', () => {
  const a = [{ id: '1', en: '2026-12-22T10:00:00.000001Z' }, { id: '2', en: '2026-12-22T10:00:00.000002Z', texto: 'viejo' }]
  const n = [{ id: '2', en: '2026-12-22T10:00:00.000002Z', texto: 'editado' }, { id: '3', en: '2026-12-22T10:00:01Z' }]
  const m = r.mezclarMensajes(a, n, [{ id: '3' }, { id: '4' }])
  assert.deepEqual(m.map(x => x.id), ['1', '2', '3', '4']); assert.equal(m[1].texto, 'editado')
})
test('días en la zona de la clínica', () => {
  const ahora = Date.parse('2026-12-22T18:00:00Z')
  assert.equal(r.etiquetaDia('2026-12-22T07:00:00Z', Z, ahora), 'Hoy')
  assert.equal(r.etiquetaDia('2026-12-22T05:00:00Z', Z, ahora), 'Ayer')
  assert.match(r.etiquetaDia('2025-12-01T18:00:00Z', Z, ahora), /2025/)
  const s = r.conSeparadores([{ autor_id: 'a', en: '2026-12-22T07:00:00Z' }, { autor_id: 'a', en: '2026-12-22T07:01:00Z' }, { autor_id: 'b', en: '2026-12-22T07:02:00Z' }], Z, ahora)
  assert.deepEqual(s.map(x => [x.dia, x.seguido]), [['Hoy', false], [null, true], [null, false]])
})
test('enlaces sin la puntuación final', () => {
  assert.deepEqual(r.partirEnlaces('ve https://a.mx/x. ok'), [{ t: 've ' }, { t: 'https://a.mx/x', url: 'https://a.mx/x' }, { t: '. ok' }])
  assert.deepEqual(r.partirEnlaces('javascript:alert(1)'), [{ t: 'javascript:alert(1)' }])
  assert.deepEqual(r.partirEnlaces(''), [])
})
test('archivos admitidos', () => {
  assert.equal(r.errorArchivo({ name: 'a.heic', type: 'image/heic', size: 9e9 }), null)
  assert.ok(r.errorArchivo({ name: 'a.exe', type: 'application/x-msdownload', size: 1 }))
  assert.ok(r.errorArchivo({ name: 'a.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 }))
})
test('responder, responder a todos y reenviar', () => {
  const m = { id: 'm', asunto: 'Re: RV: Cierre', cuerpo: 'x', de: 'Ana', de_id: 'ana', mio: false, destinatarios: [{ id: 'yo', tipo: 'para' }, { id: 'leo', tipo: 'cc' }, { id: 'baja', tipo: 'cc', activo: false }] }
  assert.deepEqual(r.prepararRespuesta(m, 'responder', 'yo'), { para: ['ana'], cc: [], asunto: 'Re: Cierre', cuerpo: '', respuestaA: 'm' })
  assert.deepEqual(r.prepararRespuesta(m, 'todos', 'yo').cc, ['leo'])
  assert.deepEqual(r.prepararRespuesta({ ...m, mio: true, de_id: 'yo', destinatarios: [{ id: 'ana', tipo: 'para' }] }, 'responder', 'yo').para, ['ana'])
  assert.equal(r.prepararRespuesta(m, 'reenviar', 'yo', 'hoy').respuestaA, null)
})
test('grupos por rol', () => {
  const s = [{ id: '1', nombre: 'Centenario' }]
  assert.equal(r.gruposDestino('administrador', s)[0].id, 'todos')
  assert.deepEqual(r.gruposDestino('encargado', s).map(g => g.id), ['sede:1'])
  assert.deepEqual(r.gruposDestino('podologo', s), [])
})
test('pantalla de una ruta: la más específica', () => {
  const o = [{ path: '/' }, { path: '/inventario' }, { path: '/inventario/matriz' }]
  assert.equal(r.pantallaDeRuta('/inventario/matriz/5', o).path, '/inventario/matriz')
  assert.equal(r.pantallaDeRuta('/inventariox', o), null)
})
test('avisos: la primera lectura calla; leer no avisa', () => {
  const a = { chat: 1, ultimo_chat: { id: 'a' }, mensajes: 0, fallas: 0 }
  assert.deepEqual(r.avisosNuevos(null, a), [])
  assert.equal(r.avisosNuevos(a, { ...a, chat: 2, ultimo_chat: { id: 'b' } })[0].tipo, 'chat')
  assert.deepEqual(r.avisosNuevos({ ...a, chat: 5 }, { ...a, chat: 1, ultimo_chat: { id: 'z' } }), [])
})
