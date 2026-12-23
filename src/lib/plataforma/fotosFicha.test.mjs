import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fotosInventarioFicha } from './fotosFicha.js'

test('primero la de referencia, luego las demás por fecha, sin repetir archivo', () => {
  const r = fotosInventarioFicha({ foto_inventario_path: 'a', foto_inventario_sede_id: 1 }, [
    { foto_path: 'c', sede_id: 3, actualizado_en: '2026-12-01' }, { foto_path: 'a', foto_atras_path: 'a2', sede_id: 1, actualizado_en: '2026-12-02' }, { foto_path: 'b', sede_id: 2, actualizado_en: '2026-12-03' }])
  assert.deepEqual(r.map(x => [x.path, x.lado, x.sede_id]), [['a', 'Frente', 1], ['b', 'Frente', 2], ['a2', 'Reverso', 1], ['c', 'Frente', 3]])
})
test('sin fotos o sin datos no truena', () => {
  assert.deepEqual(fotosInventarioFicha(null, null), [])
  assert.deepEqual(fotosInventarioFicha({}, [{ foto_path: '', sede_id: 1 }]), [])
})
