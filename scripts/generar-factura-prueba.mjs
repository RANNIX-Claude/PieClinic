// Genera una FACTURA SIMULADA de compra (sin validez fiscal) de «Super confort» a Pie Clinic para probar la carga de compras:
//   datos/pruebas_compras/<folio>.xml  (CFDI 4.0 con timbre de mentira: UUID fijo por folio)
//   datos/pruebas_compras/<folio>.pdf / .jpg  (representación impresa, para probar la lectura por foto/OCR)
//   datos/pruebas_compras/<folio>.xlsx (los mismos renglones en Excel)
//   node scripts/generar-factura-prueba.mjs [folio=1001] [folio…]
// El folio 1001 lleva 10 productos fijos × 20 piezas. Los demás eligen de 6 a 12 productos de la lista de códigos de barras (datos/tynor/lista_codigos_2026.json)
// con cantidades de 2 a 30, de forma reproducible (el mismo folio genera siempre la misma factura).
// Los productos son variantes reales del catálogo (código de barras = NoIdentificacion). El costo es el 50 % del precio de lista, SIN IVA.
import fs from "fs"; import path from "path"; import { createRequire } from "module";
import { ROOT } from "./lib/env.mjs";
const require = createRequire(import.meta.url);
const X = require("xlsx");

const folios = process.argv.slice(2).length ? process.argv.slice(2) : ["1001"];
for (const folio of folios) await generar(folio);

async function generar(folio) {
const SERIE = "SC";
const UUID = `5C0F0000-0000-4000-8000-${folio.padStart(12, "0")}`;
const EMISOR = { rfc: "SCO010101AB1", nombre: "SUPER CONFORT (SIMULADO)", regimen: "601" };
const RECEPTOR = { rfc: "PCL010101AB2", nombre: "PIE CLINIC (SIMULADO)", cp: "06700", regimen: "601", uso: "G01" };
// sku · código de barras · descripción · precio de lista (con IVA)
const PRODUCTOS = [
  ["101N-M", "7502249115901", "RODILLERA DEPORTIVA AIR PRO CON SOPORTE ROTULIANO NARANJA NEON M", 185],
  ["101V-G", "7502249115956", "RODILLERA DEPORTIVA AIR PRO CON SOPORTE ROTULIANO VERDE NEON G", 185],
  ["1111-BEI-M", "7707670406608", "PANTIMEDIA DAMA TRANSPARENTE BAJA COMPRESION 8-15 mmHg BEIGE M", 250],
  ["1111-NEG-G", "7707670409821", "PANTIMEDIA DAMA TRANSPARENTE BAJA COMPRESION 8-15 mmHg NEGRO G", 250],
  ["5232-SAH-XL", "7707670406172", "MEDIAS AL MUSLO UNISEX OPACAS ALTA COMPRESION 20-30 mmHg SAHARA XL", 455],
  ["901-ELITEANAT", "7502249116557", "ALMOHADA ELITE ANATOMICA MEMORY", 905],
  ["901-ELITEINF", "7502249116564", "ALMOHADA ELITE ORTOPEDICA INFANTIL MEMORY", 400],
  ["901-ORTOFIRME", "7502249116588", "ALMOHADA ELITE MEMORY ORTOPEDICA FIRME", 750],
  ["902-ROYSUAVE", "7502249116861", "ALMOHADA ROYAL MEMORY ORTOPEDICA SUAVE", 1150],
  ["901-CONTSUAVE", "7502249116540", "ALMOHADA ELITE MEMORY CONTORNEADA SUAVE", 800],
];
// Aleatorio reproducible por folio
let semilla = Number(folio) * 7919 % 2147483647 || 1;
const azar = () => (semilla = semilla * 16807 % 2147483647) / 2147483647;
let lista = PRODUCTOS.map((x) => [...x, 20]);
if (folio !== "1001") {
  const fuente = JSON.parse(fs.readFileSync(path.join(ROOT, "datos", "tynor", "lista_codigos_2026.json"), "utf8"))
    .filter((x) => /^\d{13}$/.test(String(x["código"] ?? "")) && Number(x.precio) > 0);
  const vistos = new Set(); lista = [];
  const n = 6 + Math.floor(azar() * 7);
  while (lista.length < n) {
    const x = fuente[Math.floor(azar() * fuente.length)], cb = String(x["código"]);
    if (vistos.has(cb)) continue; vistos.add(cb);
    const desc = String(x["descripción"] ?? "").replace(/\s+/g, " ").trim() + (x.talla && !String(x["descripción"]).includes(String(x.talla)) ? " " + String(x.talla).trim() : "");
    lista.push(["", cb, desc, Number(x.precio), [2, 4, 5, 6, 10, 12, 15, 20, 24, 30][Math.floor(azar() * 10)]]);
  }
}
const r2 = (n) => Math.round(n * 100) / 100;
const m = (n) => n.toFixed(2);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const renglones = lista.map(([sku, cb, desc, precioLista, cant]) => {
  const vu = r2(precioLista * (folio === "1001" ? 0.5 : 0.45 + azar() * 0.1) / 1.16), imp = r2(vu * cant), iva = r2(imp * 0.16);
  return { sku, cb, desc, vu, imp, iva, cant };
});
const FECHA = new Date(Date.now() - (folio === "1001" ? 0 : Math.floor(azar() * 20) * 86400000)).toISOString().slice(0, 10) + "T10:30:00";
const subtotal = r2(renglones.reduce((a, r) => a + r.imp, 0)), iva = r2(renglones.reduce((a, r) => a + r.iva, 0)), total = r2(subtotal + iva);

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- FACTURA SIMULADA PARA PRUEBAS · SIN VALIDEZ FISCAL · el timbre y el sello son ficticios -->
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Serie="${SERIE}" Folio="${folio}" Fecha="${FECHA}"
  FormaPago="03" MetodoPago="PUE" Moneda="MXN" TipoDeComprobante="I" Exportacion="01" LugarExpedicion="06700" SubTotal="${m(subtotal)}" Total="${m(total)}" Sello="SIMULADO" NoCertificado="00000000000000000000" Certificado="SIMULADO">
  <cfdi:Emisor Rfc="${EMISOR.rfc}" Nombre="${EMISOR.nombre}" RegimenFiscal="${EMISOR.regimen}"/>
  <cfdi:Receptor Rfc="${RECEPTOR.rfc}" Nombre="${RECEPTOR.nombre}" DomicilioFiscalReceptor="${RECEPTOR.cp}" RegimenFiscalReceptor="${RECEPTOR.regimen}" UsoCFDI="${RECEPTOR.uso}"/>
  <cfdi:Conceptos>
${renglones.map((r) => `    <cfdi:Concepto ClaveProdServ="42142900" NoIdentificacion="${r.cb}" Cantidad="${r.cant}" ClaveUnidad="H87" Unidad="Pieza" Descripcion="${esc(r.desc)}" ValorUnitario="${m(r.vu)}" Importe="${m(r.imp)}" ObjetoImp="02">
      <cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Base="${m(r.imp)}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="${m(r.iva)}"/></cfdi:Traslados></cfdi:Impuestos>
    </cfdi:Concepto>`).join("\n")}
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="${m(iva)}"><cfdi:Traslados><cfdi:Traslado Base="${m(subtotal)}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="${m(iva)}"/></cfdi:Traslados></cfdi:Impuestos>
  <cfdi:Complemento><tfd:TimbreFiscalDigital Version="1.1" UUID="${UUID}" FechaTimbrado="${FECHA}" RfcProvCertif="SAT970701NN3" SelloCFD="SIMULADO" NoCertificadoSAT="00000000000000000000" SelloSAT="SIMULADO"/></cfdi:Complemento>
</cfdi:Comprobante>
`;

const salida = path.join(ROOT, "datos", "pruebas_compras");
fs.mkdirSync(salida, { recursive: true });
const base = path.join(salida, `FACTURA_SIMULADA_${SERIE}-${folio}`);
fs.writeFileSync(base + ".xml", xml);

// Excel: los mismos renglones
const ws = X.utils.aoa_to_sheet([["Código", "Descripción", "Cantidad", "Precio unitario", "Importe"], ...renglones.map((r) => [r.cb, r.desc, r.cant, r.vu, r.imp])]);
const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "Factura"); X.writeFile(wb, base + ".xlsx");

// Representación impresa (PDF y JPG) con letra grande y tabla simple, para que el OCR la pueda leer
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:Arial,sans-serif;margin:28px;color:#000;width:1000px}h1{font-size:26px;margin:0}table{width:100%;border-collapse:collapse;font-size:15px;margin-top:14px}
th,td{border:1px solid #000;padding:6px}td.n{text-align:right}.sim{border:2px solid #000;padding:6px;font-weight:bold;text-align:center;margin-bottom:12px}
.tot td{font-weight:bold}</style></head><body>
<div class="sim">FACTURA SIMULADA PARA PRUEBAS · SIN VALIDEZ FISCAL</div>
<h1>${EMISOR.nombre}</h1><div>RFC: ${EMISOR.rfc}</div>
<div style="margin-top:8px">Factura: <b>${SERIE}-${folio}</b> · Fecha: <b>${FECHA.slice(0, 10)}</b> · UUID: ${UUID}</div>
<div>Cliente: <b>${RECEPTOR.nombre}</b> · RFC: ${RECEPTOR.rfc}</div>
<table><thead><tr><th>Código</th><th>Descripción</th><th>Cantidad</th><th>Precio unitario</th><th>Importe</th></tr></thead><tbody>
${renglones.map((r) => `<tr><td>${r.cb}</td><td>${esc(r.desc)}</td><td class="n">${r.cant}</td><td class="n">${m(r.vu)}</td><td class="n">${m(r.imp)}</td></tr>`).join("\n")}
<tr class="tot"><td colspan="4" class="n">Subtotal</td><td class="n">${m(subtotal)}</td></tr>
<tr class="tot"><td colspan="4" class="n">IVA 16%</td><td class="n">${m(iva)}</td></tr>
<tr class="tot"><td colspan="4" class="n">Total</td><td class="n">${m(total)}</td></tr></tbody></table></body></html>`;
fs.writeFileSync(base + ".html", html);
try {
  const { chromium } = require("playwright");
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1060, height: 900 } });
  await p.setContent(html); await p.pdf({ path: base + ".pdf", format: "Letter", landscape: true, printBackground: true });
  await p.screenshot({ path: base + ".jpg", fullPage: true, type: "jpeg", quality: 92 }); await b.close();
} catch (e) { console.error("No se generaron PDF/JPG (Playwright):", e.message.split("\n")[0]); }
console.log(`${SERIE}-${folio}: ${renglones.length} productos, ${renglones.reduce((a, r) => a + r.cant, 0)} piezas · subtotal ${m(subtotal)} · IVA ${m(iva)} · total ${m(total)}`);
console.log("  archivos en", salida);
}
