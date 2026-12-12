// Semilla de QA para el expediente completo del proveedor y la hoja de egresos (migración 397).
// Llena, para los proveedores de la organización de prueba:
//   · documentación fiscal y legal (constancia, opinión de cumplimiento, domicilio, estado de cuenta), con algunos faltantes y vencidos a propósito;
//   · n contratos y convenios por proveedor (vencidos, vigentes y por vencer), con folio, objeto, monto y PDF;
//   · compras capturadas desde documento (compras_documentos + renglones) con su nota de compra en PDF y documentos extra ligados;
//   · comprobantes de pago (PDF) ligados a los pagos ya registrados (pagos_proveedor), dejando algunos sin comprobante.
// Todo es FICTICIO y los PDF lo dicen en marca de agua. Las compras se marcan `sintetico` y NO mueven el kardex (movimiento_id nulo).
//
//   node scripts/semilla-proveedores-expediente-qa.mjs qa            (requiere migración 397 y QA_SUPABASE_SERVICE_ROLE_KEY)
//
// Idempotente: borra y vuelve a crear solo lo que siembra (documentos bajo <org>/proveedores/semilla/ y compras con nota «SEMILLA-PROV»).
import { chromium } from "@playwright/test";
import { ambiente, conectar, posicionales } from "./lib/env.mjs";

const [amb] = posicionales();
if (amb !== "qa") { console.error("Solo QA: node scripts/semilla-proveedores-expediente-qa.mjs qa"); process.exit(2); }
const cfg = ambiente(amb);
if (!cfg.service) { console.error("Falta QA_SUPABASE_SERVICE_ROLE_KEY en .env.local"); process.exit(2); }
const ORG = "00000000-0000-0000-0000-00000000c0de";
const HOY = "2026-12-12";
const MARCA_COMPRA = "SEMILLA-PROV";

async function subir(bucket, ruta, cuerpo, tipo) {
  const r = await fetch(`${cfg.url}/storage/v1/object/${bucket}/${ruta.split("/").map(encodeURIComponent).join("/")}`,
    { method: "POST", headers: { Authorization: `Bearer ${cfg.service}`, apikey: cfg.service, "Content-Type": tipo, "x-upsert": "true" }, body: cuerpo });
  if (!r.ok) throw new Error(`Storage ${bucket}/${ruta}: ${r.status} ${await r.text()}`);
}
async function borrarCarpeta(bucket, prefijo) {
  const r = await fetch(`${cfg.url}/storage/v1/object/list/${bucket}`, { method: "POST", headers: { Authorization: `Bearer ${cfg.service}`, apikey: cfg.service, "Content-Type": "application/json" }, body: JSON.stringify({ prefix: prefijo, limit: 1000 }) });
  const lista = r.ok ? await r.json() : [];
  if (lista.length) await fetch(`${cfg.url}/storage/v1/object/${bucket}`, { method: "DELETE", headers: { Authorization: `Bearer ${cfg.service}`, apikey: cfg.service, "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: lista.map(x => `${prefijo}/${x.name}`) }) });
  return lista.length;
}

// ───────────── generador determinista ─────────────
let semilla = 39720261212;
const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648);
const entre = (a, b) => Math.round(a + azar() * (b - a));
const elige = (xs) => xs[Math.floor(azar() * xs.length)];
const iso = (x) => x.toISOString().slice(0, 10);
const d = (s) => new Date(s + "T12:00:00Z");
const masDias = (s, n) => iso(new Date(d(s).getTime() + n * 864e5));
const masMeses = (s, n) => { const x = d(s); x.setUTCMonth(x.getUTCMonth() + n); return iso(x); };
const r2 = (n) => Math.round(n * 100) / 100;
const mxn = (n) => Number(n).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
const fechaLarga = (s) => d(s).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

// ───────────── PDF con Playwright ─────────────
const navegador = await chromium.launch();
const pagina = await navegador.newPage();
const MARCA = `<div style="position:fixed;top:40%;left:-10%;width:120%;text-align:center;transform:rotate(-28deg);font:800 54px Arial;color:rgba(200,0,0,.11);letter-spacing:4px">DOCUMENTO FICTICIO · DATOS DE PRUEBA</div>`;
async function pdf(html) {
  await pagina.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{font:12.5px/1.55 Georgia,serif;color:#222;margin:0;padding:46px 56px}h1{font:700 17px Arial;text-align:center;margin:0 0 4px}
    h2{font:700 12.5px Arial;margin:16px 0 4px;text-transform:uppercase}.c{text-align:center}.f{display:flex;justify-content:space-between;margin-top:70px}
    .f div{width:42%;border-top:1px solid #333;text-align:center;padding-top:6px;font:11px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:5px 7px;font:11.5px Arial;text-align:left}
    th{background:#f1f1f1}.r{text-align:right}
  </style></head><body>${MARCA}${html}</body></html>`);
  return pagina.pdf({ format: "Letter", printBackground: true });
}
const tabla = (filas) => `<table>${filas.map(([k, v]) => `<tr><th style="width:34%">${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>`;
const simple = (titulo, filas, extra = "") => `<h1>${esc(titulo)}</h1><p class="c" style="font:11px Arial;color:#666">Emitido para fines de prueba del sistema Pie Firme</p>${tabla(filas)}${extra}`;

const db = await conectar(cfg);
const q = (sql, params) => db.query(sql, params);

// ───────────── limpieza (solo lo sembrado) ─────────────
const borrados = await q(`delete from piefirme.proveedor_documentos where organizacion_id = $1 and archivo_path like $2 returning id`, [ORG, `${ORG}/proveedores/semilla/%`]);
const comprasBorradas = await q(`delete from piefirme.compras_documentos where organizacion_id = $1 and sintetico and nota = $2 returning id`, [ORG, MARCA_COMPRA]);
const archivosBorrados = (await borrarCarpeta("pf-documentos", `${ORG}/proveedores/semilla`)) + (await borrarCarpeta("pf-comprobantes", `${ORG}/compras/semilla`));
console.log(`Limpieza: ${borrados.rowCount} documentos, ${comprasBorradas.rowCount} compras, ${archivosBorrados} archivos.`);

const admin = (await q(`select id from piefirme.perfiles where organizacion_id = $1 and rol = 'administrador' and email = 'm@g.com' limit 1`, [ORG])).rows[0]?.id
  ?? (await q(`select id from piefirme.perfiles where organizacion_id = $1 and rol = 'administrador' limit 1`, [ORG])).rows[0]?.id;
const provs = (await q(`select id, clave, nombre, razon_social, rfc, categoria, contacto, telefono, email, dias_credito from piefirme.proveedores where organizacion_id = $1 order by clave`, [ORG])).rows;
const sedes = (await q(`select id, nombre from piefirme.sedes where organizacion_id = $1 and nombre like 'Pie Clinic %' order by nombre`, [ORG])).rows;
const centenario = sedes.find((s) => /Centenario/.test(s.nombre)) ?? sedes[0];
const productosCat = (await q(`select id, nombre, coalesce(sku, codigo_barras, '') as clave, coalesce(costo_promedio, 0) as costo, coalesce(precio_web, 0) as precio from piefirme.productos where organizacion_id = $1 and estado = 'activo' order by nombre limit 3000`, [ORG])).rows;

let nDocs = 0;
async function doc(p, { tipo, nombre, html, folio = null, monto = null, desde = null, hasta = null, descripcion = null, compra = null, orden = null, pago = null, creado = null }) {
  const buffer = await pdf(html);
  const ruta = `${ORG}/proveedores/semilla/${p.clave}/${tipo}-${(folio ?? nombre).replace(/[^\w.-]/g, "_")}-${nDocs}.pdf`;
  await subir("pf-documentos", ruta, buffer, "application/pdf");
  await q(`insert into piefirme.proveedor_documentos (organizacion_id, proveedor_id, tipo, nombre, archivo_path, folio, monto, vigente_desde, vigente_hasta, descripcion,
            compra_documento_id, orden_compra_id, pago_id, mime, tamano_kb, subido_por, created_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'application/pdf',$14,$15,coalesce($16::timestamptz, now()))`,
    [ORG, p.id, tipo, nombre, ruta, folio, monto, desde, hasta, descripcion, compra, orden, pago, Math.ceil(buffer.length / 1024), admin, creado]);
  nDocs++;
}
const razon = (p) => p.razon_social ?? `${p.nombre.replace(/ \(sintético\)/, "")}, S.A. de C.V.`;
const rfcDe = (p) => p.rfc ?? `SIN26${String(entre(1000, 9999))}X${p.clave.slice(0, 2).replace(/[^A-Z0-9]/g, "X")}`;

// Objeto y monto de contrato según categoría
const OBJETO = {
  insumos: ["Suministro de insumos de curación y consumibles podológicos", "Contrato marco de compra de calzado y accesorios ortopédicos"],
  material_clinico: ["Suministro de material clínico, dermocosméticos y antisépticos"],
  plantillas_ortesis: ["Elaboración de plantillas ortopédicas a la medida y órtesis", "Convenio de tiempos de entrega y garantía de plantillas"],
  equipo_instrumental: ["Suministro y esterilización de instrumental"],
  mantenimiento_equipo: ["Mantenimiento preventivo y correctivo de sillones y autoclaves"],
  operacion: ["Prestación de servicios"],
};
const CONTRATOS = { // cuántos contratos por clave (los demás: 0 o 1)
  PODO: 3, DERMA: 2, MEDIPAR: 2, "SIC-04": 2, LABORT: 2, PEDL: 1, PEDZ: 1, MEDEQ: 2, RENTAS: 2, ESTERIL: 1, LIMPIA: 1,
};
// Documentación que se deja incompleta o vencida a propósito (para ver el semáforo)
const SIN_OPINION = new Set(["PEDZ", "TELECOM", "PAPEL"]);
const OPINION_VENCIDA = new Set(["LIMPIA", "ESTERIL"]);
const SIN_EDOCTA = new Set(["PEDL", "ENERGIA"]);

for (const p of provs) {
  const rfc = rfcDe(p);
  const alta = masMeses(HOY, -entre(14, 30));
  // ── documentación fiscal y legal ──
  await doc(p, { tipo: "constancia_fiscal", nombre: "Constancia de situación fiscal", folio: `CSF-${p.clave}`, creado: alta,
    html: simple("CONSTANCIA DE SITUACIÓN FISCAL", [["RFC", rfc], ["Denominación o razón social", razon(p)], ["Régimen", "General de Ley Personas Morales"], ["Código postal", String(entre(1000, 99999)).padStart(5, "0")], ["Fecha de emisión", fechaLarga(alta)]]) });
  if (!SIN_OPINION.has(p.clave)) {
    const em = OPINION_VENCIDA.has(p.clave) ? masMeses(HOY, -5) : masDias(HOY, -entre(5, 60));
    await doc(p, { tipo: "opinion_cumplimiento", nombre: "Opinión de cumplimiento 32-D", folio: `32D-${entre(100000, 999999)}`, desde: em, hasta: masMeses(em, 3), creado: em,
      html: simple("OPINIÓN DEL CUMPLIMIENTO DE OBLIGACIONES FISCALES", [["RFC", rfc], ["Contribuyente", razon(p)], ["Sentido", "POSITIVO"], ["Fecha de emisión", fechaLarga(em)], ["Vigencia", "3 meses a partir de su emisión"]]) });
  }
  const dom = masMeses(HOY, -entre(1, 2));
  await doc(p, { tipo: "comprobante_domicilio", nombre: "Comprobante de domicilio fiscal", desde: dom, hasta: masMeses(dom, 3), creado: dom,
    html: simple("COMPROBANTE DE DOMICILIO", [["Titular", razon(p)], ["Domicilio", `Calle ${elige(["Hidalgo", "Juárez", "Reforma", "Insurgentes", "Morelos"])} ${entre(10, 999)}, CDMX`], ["Periodo", `Bimestre al ${fechaLarga(dom)}`]]) });
  if (!SIN_EDOCTA.has(p.clave)) await doc(p, { tipo: "estado_cuenta_bancario", nombre: "Carátula de estado de cuenta (CLABE)", creado: alta,
    html: simple("CARÁTULA DE ESTADO DE CUENTA", [["Titular", razon(p)], ["Banco", elige(["BBVA México", "Banorte", "Santander", "Banamex"])], ["CLABE", `••••••••••••••${entre(1000, 9999)}`], ["Periodo", "Octubre 2026"]]) });
  if (["insumos", "material_clinico", "plantillas_ortesis", "equipo_instrumental"].includes(p.categoria)) {
    await doc(p, { tipo: "acta_constitutiva", nombre: "Acta constitutiva", folio: `ESC-${entre(10000, 99999)}`, creado: alta,
      html: simple("ACTA CONSTITUTIVA (EXTRACTO)", [["Sociedad", razon(p)], ["Escritura", `No. ${entre(10000, 99999)}`], ["Notario", `Notaría ${entre(1, 250)} de la CDMX`], ["Objeto", "Compraventa y distribución de productos para la salud del pie"]]) });
    const lp = masMeses(HOY, -entre(1, 4));
    await doc(p, { tipo: "lista_precios", nombre: `Lista de precios ${lp.slice(0, 7)}`, desde: lp, hasta: masMeses(lp, 6), creado: lp,
      html: simple(`LISTA DE PRECIOS · ${razon(p)}`, [["Vigencia", `${fechaLarga(lp)} al ${fechaLarga(masMeses(lp, 6))}`], ["Condiciones", `${p.dias_credito || 0} días de crédito`], ["Descuento por volumen", `${entre(3, 12)} %`]]) });
  }
  // ── contratos ──
  const n = CONTRATOS[p.clave] ?? 0;
  for (let i = 0; i < n; i++) {
    // el primero, el más antiguo (vencido si hay más de uno); el último, vigente; en PODO/MEDEQ uno por vencer
    const ini = n > 1 && i === 0 ? masMeses(HOY, -entre(20, 26)) : masMeses(HOY, -entre(2, 10));
    let fin = masMeses(ini, 12);
    if (i === n - 1 && ["PODO", "MEDEQ", "RENTAS"].includes(p.clave)) fin = masDias(HOY, entre(8, 25));
    const objeto = (OBJETO[p.categoria] ?? OBJETO.operacion)[i % (OBJETO[p.categoria] ?? OBJETO.operacion).length];
    const tipo = /Convenio/.test(objeto) ? "convenio" : "contrato";
    const folio = `${tipo === "convenio" ? "CONV" : "CTO"}-${p.clave}-${ini.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`;
    const monto = p.categoria === "operacion" ? entre(8, 30) * 1000 : entre(60, 480) * 1000;
    await doc(p, { tipo, nombre: `${tipo === "convenio" ? "Convenio" : "Contrato"} ${ini.slice(0, 4)}${n > 1 ? ` (${i + 1})` : ""}`, folio, monto, desde: ini, hasta: fin, descripcion: objeto, creado: ini,
      html: `<h1>${tipo === "convenio" ? "CONVENIO" : "CONTRATO"} ${esc(folio)}</h1><p class="c">${esc(objeto)}</p>
        <p>Celebran por una parte <b>Pie Clinic (organización de prueba)</b>, «LA CLÍNICA», y por la otra <b>${esc(razon(p))}</b>, RFC ${esc(rfc)}, «EL PROVEEDOR».</p>
        <h2>Cláusulas</h2><p><b>Primera. Objeto.</b> ${esc(objeto)} para las sucursales de LA CLÍNICA.</p>
        <p><b>Segunda. Monto.</b> El monto máximo es de ${mxn(monto)} más IVA durante la vigencia.</p>
        <p><b>Tercera. Pago.</b> ${p.dias_credito ? `A ${p.dias_credito} días de crédito contra factura` : "De contado contra entrega"}, por transferencia a la cuenta registrada.</p>
        <p><b>Cuarta. Vigencia.</b> Del ${fechaLarga(ini)} al ${fechaLarga(fin)}.</p>
        <div class="f"><div>LA CLÍNICA</div><div>EL PROVEEDOR</div></div>` });
  }
  if (["PODO", "DERMA", "MEDIPAR", "SIC-04"].includes(p.clave)) {
    const cot = masDias(HOY, -entre(10, 40));
    await doc(p, { tipo: "cotizacion", nombre: `Cotización ${cot}`, folio: `COT-${entre(1000, 9999)}`, monto: entre(8, 45) * 1000, desde: cot, hasta: masDias(cot, 30), creado: cot,
      html: simple("COTIZACIÓN", [["Proveedor", razon(p)], ["Fecha", fechaLarga(cot)], ["Validez", "30 días"], ["Condiciones", "Precios más IVA, entrega en Centenario"]]) });
  }
}
console.log(`Documentación y contratos: ${nDocs} documentos.`);

// ───────────── compras con detalle y documentos ─────────────
const vinculados = async (provId) => (await q(`select pp.producto_id as id, pr.nombre, coalesce(pp.sku_proveedor, pr.sku, '') as clave, coalesce(pp.ultimo_costo, pr.costo_promedio, 0) as costo, coalesce(pr.precio_web, 0) as precio
   from piefirme.proveedor_productos pp join piefirme.productos pr on pr.id = pp.producto_id where pp.proveedor_id = $1 and pr.estado = 'activo' limit 800`, [provId])).rows;
let nCompras = 0; let nReng = 0; const docsAntes = nDocs;
for (const clave of ["MEDIPAR", "SIC-04", "PODO", "DERMA"]) {
  const p = provs.find((x) => x.clave === clave); if (!p) continue;
  let catalogo = await vinculados(p.id);
  if (catalogo.length < 10) catalogo = productosCat.filter((_, i) => i % 7 === (clave === "PODO" ? 1 : 3)).slice(0, 120);
  const cuantas = entre(7, 11);
  for (let i = 0; i < cuantas; i++) {
    const f = masDias(HOY, -entre(5, 360));
    const sede = azar() < 0.6 ? centenario : elige(sedes);
    const lineas = Array.from({ length: entre(3, 9) }, () => elige(catalogo)).filter((x, k, a) => a.findIndex((y) => y.id === x.id) === k);
    const rengs = lineas.map((x, k) => {
      const costo = r2(Number(x.costo) > 0 ? Number(x.costo) * (0.92 + azar() * 0.16) : Math.max(25, Number(x.precio) * 0.48 || entre(40, 600)));
      const cant = entre(2, 24); const desc = azar() < 0.2 ? r2(cant * costo * 0.05) : 0;
      return { ...x, orden: k + 1, cant, costo, desc, importe: r2(cant * costo - desc) };
    });
    const subtotal = r2(rengs.reduce((a, x) => a + x.importe, 0)); const iva = r2(subtotal * 0.16); const total = r2(subtotal + iva);
    const serie = clave === "MEDIPAR" ? "MP" : clave === "SIC-04" ? "SC" : "F"; const folio = String(entre(10000, 99999));
    const uuid = `${entre(10000000, 99999999).toString(16)}-0397-4${entre(100, 999)}-a${entre(100, 999)}-${Date.now().toString(16).slice(-6)}${String(nCompras).padStart(6, "0")}`.slice(0, 36);
    const notaHtml = `<h1>${clave === "PODO" || clave === "DERMA" ? "FACTURA" : "NOTA DE COMPRA"} ${serie}-${folio}</h1>
      ${tabla([["Proveedor", razon(p)], ["RFC emisor", rfcDe(p)], ["Fecha", fechaLarga(f)], ["Entregar en", sede.nombre], ["UUID", uuid]])}
      <h2>Partidas</h2><table><tr><th>#</th><th>Clave</th><th>Descripción</th><th class="r">Cant.</th><th class="r">P. unitario</th><th class="r">Importe</th></tr>
      ${rengs.map((x) => `<tr><td>${x.orden}</td><td>${esc(x.clave)}</td><td>${esc(x.nombre)}</td><td class="r">${x.cant}</td><td class="r">${mxn(x.costo)}</td><td class="r">${mxn(x.importe)}</td></tr>`).join("")}
      <tr><td colspan="5" class="r">Subtotal</td><td class="r">${mxn(subtotal)}</td></tr><tr><td colspan="5" class="r">IVA 16 %</td><td class="r">${mxn(iva)}</td></tr><tr><td colspan="5" class="r"><b>Total</b></td><td class="r"><b>${mxn(total)}</b></td></tr></table>`;
    const ruta = `${ORG}/compras/semilla/${clave}-${serie}${folio}.pdf`;
    await subir("pf-comprobantes", ruta, await pdf(notaHtml), "application/pdf");
    const doc_ = (await q(`insert into piefirme.compras_documentos (organizacion_id, sede_id, proveedor_id, proveedor_texto, rfc_emisor, fecha, serie, folio, uuid_fiscal, subtotal, iva, total, fuente, archivo_path, nota, capturado_por, sintetico, created_at)
        values ($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12,'pdf',$13,$14,$15,true,$6::date + time '15:00') returning id`,
      [ORG, sede.id, p.id, razon(p), rfcDe(p), f, serie, folio, uuid, subtotal, iva, total, ruta, MARCA_COMPRA, admin])).rows[0].id;
    for (const x of rengs) {
      await q(`insert into piefirme.compras_renglones (organizacion_id, sede_id, documento_id, orden, producto_id, descripcion, clave_proveedor, cantidad, costo_unitario, descuento, importe)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [ORG, sede.id, doc_, x.orden, x.id, x.nombre, x.clave || null, x.cant, x.costo, x.desc, x.importe]);
      nReng++;
    }
    // documentos extra de la compra: la factura timbrada (si fue nota) y/o la foto de la remisión firmada
    if (azar() < 0.7) await doc(p, { tipo: clave === "PODO" || clave === "DERMA" ? "nota_compra" : "factura", nombre: clave === "PODO" || clave === "DERMA" ? `Remisión firmada ${serie}-${folio}` : `Factura ${serie}-${folio}`, folio: `${serie}-${folio}`, monto: total, compra: doc_, creado: masDias(f, 1),
      html: simple(clave === "PODO" || clave === "DERMA" ? "REMISIÓN DE ENTREGA" : "FACTURA (CFDI 4.0)", [["Proveedor", razon(p)], ["Folio", `${serie}-${folio}`], ["Recibió en", sede.nombre], ["Piezas", String(rengs.reduce((a, x) => a + x.cant, 0))], ["Total", mxn(total)]], `<div class="f"><div>Entregó</div><div>Recibió (sucursal)</div></div>`) });
    if (azar() < 0.25) await doc(p, { tipo: "garantia", nombre: `Garantía de la compra ${serie}-${folio}`, compra: doc_, desde: f, hasta: masMeses(f, 6), creado: f,
      html: simple("PÓLIZA DE GARANTÍA", [["Proveedor", razon(p)], ["Compra", `${serie}-${folio}`], ["Cobertura", "Defectos de fabricación, 6 meses"]]) });
    nCompras++;
  }
}
console.log(`Compras: ${nCompras} con ${nReng} renglones y ${nDocs - docsAntes} documentos ligados.`);

// ───────────── comprobantes de los pagos ya registrados ─────────────
const pagos = (await q(`select g.id, to_char(g.fecha, 'YYYY-MM-DD') as fecha, g.monto, g.forma_pago, g.referencia, c.folio_factura, c.proveedor_id
   from piefirme.pagos_proveedor g join piefirme.cuentas_por_pagar c on c.id = g.cuenta_pagar_id where g.organizacion_id = $1 order by g.fecha`, [ORG])).rows;
let nComp = 0;
for (const g of pagos) {
  if (azar() < 0.22) continue;   // algunos pagos se quedan sin comprobante, a propósito
  const p = provs.find((x) => x.id === g.proveedor_id);
  await doc(p, { tipo: "comprobante_pago", nombre: `Comprobante ${g.forma_pago === "cheque" ? "de cheque" : "SPEI"} ${g.fecha}`, folio: g.referencia, monto: Number(g.monto), pago: g.id, creado: g.fecha,
    html: simple(g.forma_pago === "cheque" ? "PÓLIZA DE CHEQUE" : "COMPROBANTE ELECTRÓNICO DE PAGO (SPEI)", [["Ordenante", "Pie Clinic (organización de prueba)"], ["Beneficiario", razon(p)], ["Fecha", fechaLarga(g.fecha)], ["Importe", mxn(g.monto)], ["Referencia", g.referencia ?? "—"], ["Concepto", `Pago factura ${g.folio_factura ?? ""}`], ["Clave de rastreo", `PF${entre(1e8, 9e8)}`]]) });
  nComp++;
}
console.log(`Comprobantes de pago: ${nComp} de ${pagos.length} pagos.`);
console.log(`Total de documentos sembrados: ${nDocs}.`);
await navegador.close();
await db.end();
