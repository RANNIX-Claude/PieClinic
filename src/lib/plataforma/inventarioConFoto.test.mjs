import test from 'node:test'
import assert from 'node:assert/strict'
import { precioDifiere, filasConFoto, filtrarConFoto } from './inventarioConFoto.js'

const sedes = [{ id: 's1', nombre: 'Centenario' }, { id: 's2', nombre: 'Pabellón' }]
const productos = [
  { id: 'a', nombre: 'Faja lumbar', sku: 'FL-1', precio_lista: '1400.00', categoria: 'Fajas' },
  { id: 'b', nombre: 'Gel antifaz', sku: 'GA-1', precio_lista: 230, imagen_path: 'org/productos/b.jpg' },
  { id: 'c', nombre: 'Collarín', sku: 'CO-1', precio_lista: null },
  { id: 'd', nombre: 'Sin inventario', sku: 'X' },
]
const inv = [
  { producto_id: 'a', sede_id: 's1', existencia: '3' }, { producto_id: 'a', sede_id: 's2', existencia: 2 },
  { producto_id: 'b', sede_id: 's2', existencia: 5 }, { producto_id: 'c', sede_id: 's1', existencia: 0 },
  { producto_id: 'a', sede_id: 's9', existencia: 100 },
]
const fotos = [{ producto_id: 'a', foto_path: 'org/s1/a.jpg', precio_foto: '1400', sede: 'Centenario', persona: 'María', hora: '2026-12-16' },
  { producto_id: 'b', foto_path: 'org/s2/b.jpg', precio_foto: 300, sede: 'Pabellón', persona: 'Luis' }]

test('precioDifiere compara en centavos y sin dato no marca', () => {
  assert.equal(precioDifiere('1400.00', 1400), false)
  assert.equal(precioDifiere(230, 300), true)
  assert.equal(precioDifiere(null, 300), false)
  assert.equal(precioDifiere(230, ''), false)
})

test('filasConFoto: total de las sucursales a la vista, desglose y foto', () => {
  const r = filasConFoto(productos, inv, sedes, fotos)
  assert.deepEqual(r.map(x => x.id), ['a', 'b', 'c'])
  assert.equal(r[0].existencia, 5)
  assert.deepEqual(r[0].porSede.map(s => [s.sede, s.existencia]), [['Centenario', 3], ['Pabellón', 2]])
  assert.equal(r[0].foto_path, 'org/s1/a.jpg')
  assert.equal(r[0].difiere, false)
  assert.equal(r[1].difiere, true)
  assert.equal(r[2].foto_path, null)
})

test('filasConFoto con una sola sucursal: solo su existencia', () => {
  const r = filasConFoto(productos, inv, [sedes[1]], fotos)
  assert.deepEqual(r.map(x => [x.id, x.existencia]), [['a', 2], ['b', 5]])
})

test('filtrarConFoto', () => {
  const r = filasConFoto(productos, inv, sedes, fotos)
  assert.deepEqual(filtrarConFoto(r).map(x => x.id), ['a', 'b'])
  assert.deepEqual(filtrarConFoto(r, { conExistencia: false }).map(x => x.id), ['c', 'a', 'b'])
  assert.deepEqual(filtrarConFoto(r, { soloDifiere: true }).map(x => x.id), ['b'])
  assert.deepEqual(filtrarConFoto(r, { q: 'fajas' }).map(x => x.id), ['a'])
  assert.deepEqual(filtrarConFoto(r, { conExistencia: false, soloConFoto: true }).map(x => x.id).sort(), ['a', 'b'])
})

test('foto del inventario inicial: una por producto, la más reciente, sin las capturas sin foto', async () => {
  const { fotoInventarioPorProducto } = await import('./inventarioConFoto.js')
  const m = fotoInventarioPorProducto([
    { producto_id: 1, foto_path: 'a', sede_id: 's1', actualizado_en: '2026-12-10T10:00:00Z' },
    { producto_id: 1, foto_path: 'b', sede_id: 's2', actualizado_en: '2026-12-12T10:00:00Z' },
    { producto_id: 1, foto_path: null, sede_id: 's2', actualizado_en: '2026-12-13T10:00:00Z' },
    { producto_id: 2, foto_path: '', sede_id: 's1' },
  ])
  assert.equal(m[1].path, 'b'); assert.equal(m[1].sede_id, 's2'); assert.equal(m[2], undefined)
  assert.deepEqual(fotoInventarioPorProducto(null), {})
})
