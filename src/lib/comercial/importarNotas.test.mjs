import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  textosPng, lecturaIncrustada, sedeDeTexto, folioNorm, elegirCoincidencia, notaDesdeLectura, ligarRenglon, comoOtro,
  revisarNota, estadoRevision, repetidas, notaParaNv, resumenPaquete, totalRenglones,
} from './importarNotas.js'

// PNG mínimo con un bloque iTXt (sin comprimir) y uno tEXt; el CRC no se valida al leer.
function png(bloques) {
  const partes = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])]
  const bloque = (tipo, datos) => {
    const b = new Uint8Array(12 + datos.length); const dv = new DataView(b.buffer)
    dv.setUint32(0, datos.length); b.set(new TextEncoder().encode(tipo), 4); b.set(datos, 8); return b
  }
  for (const [tipo, clave, texto] of bloques) {
    const k = new TextEncoder().encode(clave), t = new TextEncoder().encode(texto)
    const datos = tipo === 'iTXt' ? Uint8Array.from([...k, 0, 0, 0, 0, 0, ...t]) : Uint8Array.from([...k, 0, ...t])
    partes.push(bloque(tipo, datos))
  }
  partes.push(bloque('IEND', new Uint8Array(0)))
  const total = partes.reduce((a, p) => a + p.length, 0); const out = new Uint8Array(total); let o = 0
  for (const p of partes) { out.set(p, o); o += p.length }
  return out.buffer
}

const SEDES = [
  { id: 'c', nombre: 'Centenario' }, { id: 'pc', nombre: 'Pie Clinic Centenario' },
  { id: 'pv', nombre: 'Pie Clinic Pabellón del Valle' }, { id: 'm', nombre: 'Centenario (matriz)' },
]

test('lee bloques de texto del PNG (iTXt en UTF-8 y tEXt)', () => {
  const lec = { v: 1, sucursal: 'Pabellón del Valle', fecha: '2026-12-03', folio: '012401', renglones: [{ cantidad: 1, descripcion: 'Extracción de uña', precio: 800 }], total: 800, pagos: { efectivo: 800 } }
  const b = png([['tEXt', 'Software', 'prueba'], ['iTXt', 'pf-nota', JSON.stringify(lec)]])
  assert.equal(textosPng(b).Software, 'prueba')
  assert.deepEqual(lecturaIncrustada(b), lec)
  assert.equal(lecturaIncrustada(png([['tEXt', 'otra', 'x']])), null)
  assert.deepEqual(textosPng(new Uint8Array([1, 2, 3]).buffer), {})
})

test('sucursal escrita → sede (exacta primero, luego la única que contiene las palabras)', () => {
  assert.equal(sedeDeTexto('Centenario', SEDES).sede_id, 'c')
  assert.equal(sedeDeTexto('Pabellón del Valle', SEDES).sede_id, 'pv')
  assert.equal(sedeDeTexto('pabellon', SEDES).sede_id, 'pv')
  assert.equal(sedeDeTexto('Centenario', SEDES.filter(s => s.id !== 'c')).sede_id, 'm')   // «Centenario (matriz)» es Centenario
  const empate = sedeDeTexto('Centenario', [{ id: 'pc', nombre: 'Pie Clinic Centenario' }, { id: 'n', nombre: 'Centenario Norte' }])
  assert.equal(empate.sede_id, 'pc')   // sin «pie clinic» queda igual
  const dos = sedeDeTexto('Centenario', [{ id: 'n', nombre: 'Centenario Norte' }, { id: 's', nombre: 'Centenario Sur' }])
  assert.equal(dos.sede_id, null); assert.equal(dos.candidatas.length, 2)
  assert.equal(sedeDeTexto('', SEDES).sede_id, null)
})

test('folio normalizado como en la base', () => {
  assert.equal(folioNorm(' 00-4512 '), '004512')
  assert.equal(folioNorm('a 12'), 'A12')
  assert.equal(folioNorm('  '), null)
})

test('elige la coincidencia del catálogo', () => {
  const faja = (id, precio, nombre = 'FAJA ABDOMINAL') => ({ tipo: 'producto', id, nombre, precio, coincide_todo: true })
  assert.equal(elegirCoincidencia({ descripcion: 'Quiropodia', precio: 400 }, [{ tipo: 'servicio', id: 's1', nombre: 'Quiropodia', precio: 400, coincide_todo: true }]).confianza, 'alta')
  const r = elegirCoincidencia({ descripcion: 'Faja', precio: 230 }, [faja('a', 225), faja('b', 240), faja('c', 225)])
  assert.equal(r.confianza, 'baja'); assert.equal(r.item, null); assert.equal(r.opciones.length, 3)
  assert.equal(elegirCoincidencia({ descripcion: 'Faja', precio: 240 }, [faja('a', 225), faja('b', 240)]).item.id, 'b')
  assert.equal(elegirCoincidencia({ descripcion: 'zzz', precio: 1 }, [{ id: 'x', coincide_todo: false }]).confianza, 'ninguna')
})

test('lectura → nota propuesta → revisión', () => {
  const lec = { sucursal: 'Centenario', fecha: '2026-12-03', folio: '008101', cliente: 'Don Chema',
    renglones: [{ cantidad: 1, descripcion: 'Quiropodia', precio: 400 }, { cantidad: 1, descripcion: null, precio: 300, legible: false }], total: 700, pagos: { efectivo: 700 } }
  let nota = notaDesdeLectura(lec, { sedes: SEDES })
  assert.equal(nota.sede_id, 'c'); assert.equal(nota.renglones[1].legible, false)
  nota = { ...nota, renglones: [ligarRenglon(nota.renglones[0], { item: { tipo: 'servicio', id: 's1', nombre: 'Quiropodia', precio: 400 }, confianza: 'alta', opciones: [] }), nota.renglones[1]] }
  let p = revisarNota(nota, { hoy: '2026-12-14' })
  assert.equal(estadoRevision(p), 'revisar')
  assert.ok(p.some(x => /no se alcanza a leer/.test(x.texto)))
  nota.renglones[1] = comoOtro({ ...nota.renglones[1], texto: 'Arreglo de plantilla' })
  p = revisarNota(nota, { hoy: '2026-12-14' })
  assert.equal(estadoRevision(p), 'lista')
  assert.ok(p.some(x => x.nivel === 'aviso' && /otro concepto/.test(x.texto)))
  assert.equal(totalRenglones(nota), 700)
})

test('avisos y bloqueos: total escrito, pagos, fecha futura, repetida y ya reportada', () => {
  const base = { sede_id: 'c', fecha: '2026-12-03', folio: '1', total_escrito: 900, pago_efectivo: 500, pago_tarjeta: 0, pago_transferencia: 0,
    renglones: [{ tipo: 'servicio', servicio_id: 's', legible: true, texto: 'Q', cantidad: 2, precio_unitario: 400, precio_lista: 400 }] }
  const p = revisarNota(base, { hoy: '2026-12-14' })
  assert.ok(p.some(x => x.nivel === 'aviso' && /total escrito/.test(x.texto)))
  assert.ok(p.some(x => x.nivel === 'bloquea' && /formas de pago/.test(x.texto)))
  assert.ok(revisarNota({ ...base, fecha: '2026-12-20', pago_efectivo: 0 }, { hoy: '2026-12-14' }).some(x => /todavía no llega/.test(x.texto)))
  assert.equal(estadoRevision(revisarNota({ ...base, pago_efectivo: 800 }, { repetidaDe: '1' })), 'repetida')
  assert.equal(estadoRevision(revisarNota({ ...base, pago_efectivo: 800 }, { yaReportada: true })), 'ya_reportada')
})

test('repetidas del paquete, guardado y resumen', () => {
  const nota = (folio, sede, fecha, precio, pago = {}) => ({ sede_id: sede, fecha, folio, pago_efectivo: 0, pago_tarjeta: 0, pago_transferencia: 0, ...pago,
    renglones: [{ tipo: 'producto', producto_id: 'p', texto: 'x', cantidad: 1, precio_unitario: precio }] })
  const items = [{ id: 1, nota: nota('008101', 'c', '2026-12-01', 100) }, { id: 2, nota: nota('00-8101', 'c', '2026-12-01', 100) }, { id: 3, nota: nota('008101', 'pv', '2026-12-02', 50, { pago_tarjeta: 50 }) }]
  assert.deepEqual(repetidas(items), { 2: '00-8101' })
  const g = notaParaNv({ ...items[0].nota, vendedora: 'Ana', total_escrito: 120 }, 'org/x.jpg')
  assert.equal(g.foto_path, 'org/x.jpg'); assert.equal(g.renglones[0].producto_id, 'p'); assert.match(g.nota, /total escrito 120/)
  const r = resumenPaquete([items[0], items[2]], SEDES)
  assert.equal(r.total, 150); assert.equal(r.notas, 2); assert.equal(r.dias.length, 2)
  assert.equal(r.sedes.find(s => s.sede_id === 'c').efectivo, 100)
  assert.equal(r.sedes.find(s => s.sede_id === 'pv').tarjeta, 50)
})
