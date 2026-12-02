import test from 'node:test'
import assert from 'node:assert/strict'
import { leerCfdi } from './compraCfdi.js'
import { cruzarConcepto } from './compraCruce.js'

const CFDI = (extra = {}, conceptos) => `<?xml version="1.0" encoding="utf-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Serie="${extra.Serie ?? 'A'}" Folio="${extra.Folio ?? '1234'}" Fecha="${extra.Fecha ?? '2026-11-20T10:15:00'}"
  SubTotal="${extra.SubTotal ?? '640.00'}" Moneda="${extra.Moneda ?? 'MXN'}" Total="${extra.Total ?? '742.40'}" TipoDeComprobante="${extra.Tipo ?? 'I'}">
  <cfdi:Emisor Rfc="HCL010101AB1" Nombre="HERLEY CLEAN &amp; CIA SA DE CV" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="PCL010101XX0" Nombre="PIE CLINIC" UsoCFDI="G01"/>
  <cfdi:Conceptos>
${conceptos ?? `    <cfdi:Concepto ClaveProdServ="42142900" NoIdentificacion="SCN1" Cantidad="2" ClaveUnidad="H87" Unidad="Pieza" Descripcion="SOPORTE PARA CODO EN NEOPRENO" ValorUnitario="172.00" Importe="344.00" ObjetoImp="02">
      <cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Base="344.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="55.04"/></cfdi:Traslados></cfdi:Impuestos>
    </cfdi:Concepto>
    <cfdi:Concepto ClaveProdServ="42142900" NoIdentificacion="CEI" Cantidad="4" ClaveUnidad="H87" Unidad="Pieza" Descripcion="CODERA ELÁSTICA CON INFRARROJO" ValorUnitario="97.00" Importe="388.00" Descuento="92.00" ObjetoImp="02"/>`}
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="${extra.Iva ?? '102.40'}"><cfdi:Traslados><cfdi:Traslado Base="640.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="102.40"/></cfdi:Traslados></cfdi:Impuestos>
  <cfdi:Complemento><tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1" UUID="6c1f0f6e-7a55-4b0e-9d1a-2f3c4d5e6f70"/></cfdi:Complemento>
</cfdi:Comprobante>`

test('lee encabezado, emisor, UUID e IVA de un CFDI 4.0', () => {
  const r = leerCfdi(CFDI())
  assert.equal(r.ok, true)
  assert.equal(r.uuid, '6C1F0F6E-7A55-4B0E-9D1A-2F3C4D5E6F70')
  assert.equal(r.fecha, '2026-11-20'); assert.equal(r.serie, 'A'); assert.equal(r.folio, '1234')
  assert.equal(r.emisor.rfc, 'HCL010101AB1'); assert.equal(r.emisor.nombre, 'HERLEY CLEAN & CIA SA DE CV')
  assert.equal(r.subtotal, 640); assert.equal(r.iva, 102.4); assert.equal(r.total, 742.4)
})

test('el costo unitario es sin IVA y descuenta el descuento del renglón', () => {
  const r = leerCfdi(CFDI())
  assert.equal(r.conceptos.length, 2)
  assert.equal(r.conceptos[0].costoUnitario, 172)           // 344 / 2
  assert.equal(r.conceptos[1].costoUnitario, 74)            // (388 − 92) / 4
  assert.equal(r.conceptos[1].clave, 'CEI')
  assert.equal(r.conceptos[1].descripcion, 'CODERA ELÁSTICA CON INFRARROJO')
})

test('rechaza notas de crédito, moneda extranjera y archivos que no son CFDI', () => {
  assert.equal(leerCfdi(CFDI({ Tipo: 'E' })).ok, false)
  assert.match(leerCfdi(CFDI({ Moneda: 'USD' })).errores.join(' '), /USD/)
  assert.equal(leerCfdi('<html></html>').ok, false)
  assert.equal(leerCfdi('').ok, false)
})

test('avisa cuando la suma de renglones no cuadra con el subtotal', () => {
  const r = leerCfdi(CFDI({ SubTotal: '700.00' }))
  assert.equal(r.ok, true)
  assert.match(r.advertencias.join(' '), /no coincide con el subtotal/)
})

test('avisa de unidades en caja y de factura sin timbre', () => {
  const x = CFDI({}, '<cfdi:Concepto NoIdentificacion="X1" Cantidad="1" Unidad="Caja" Descripcion="GUANTES" ValorUnitario="100" Importe="100"/>').replace(/<cfdi:Complemento>.*<\/cfdi:Complemento>/s, '')
  const r = leerCfdi(x)
  assert.equal(r.uuid, null)
  assert.match(r.advertencias.join(' '), /sin timbre|timbre fiscal/)
  assert.match(r.advertencias.join(' '), /cajas o paquetes/)
})

test('cruce: por clave (SKU), por vínculo del proveedor, por nombre exacto y sugerido; lo demás queda sin ligar', () => {
  const prods = [
    { id: 'p1', sku: 'SCN1', nombre: 'SOPORTE FISIOLÓGICO PARA CODO EN NEOPRENO' },
    { id: 'p2', sku: 'CEI-X', nombre: 'Codera elástica con infrarrojo', clave_alterna: 'CEI' },
    { id: 'p3', sku: 'ZZ9', nombre: 'Collar cervical blando de algodón negro' },
    { id: 'p4', sku: 'RODI', nombre: 'Rodillera abierta de neopreno con bisagras' },
  ]
  assert.deepEqual(cruzarConcepto({ clave: 'scn-1', descripcion: '' }, prods), { producto_id: 'p1', via: 'clave' })
  assert.deepEqual(cruzarConcepto({ clave: 'CEI', descripcion: '' }, prods), { producto_id: 'p2', via: 'clave' })
  assert.deepEqual(cruzarConcepto({ clave: 'PROV-77', descripcion: '' }, prods, [{ producto_id: 'p4', sku_proveedor: 'prov77' }]), { producto_id: 'p4', via: 'clave' })
  assert.equal(cruzarConcepto({ clave: '', descripcion: 'COLLAR CERVICAL BLANDO DE ALGODON NEGRO' }, prods).via, 'nombre')
  assert.equal(cruzarConcepto({ clave: '', descripcion: 'Rodillera abierta neopreno con bisagras libres' }, prods).via, 'sugerido')
  assert.equal(cruzarConcepto({ clave: 'NADA', descripcion: 'Silla de ruedas todo terreno' }, prods).producto_id, null)
})
