// SOLO QA (usa la cuenta m@g.com y el servidor de desarrollo en :5191). Las notas de cada caso están en scripts/casos-caja/notas.json; las fotos se dibujan con
// python scripts/dibujar-notas-foto.py <carpeta> (copiando antes notas.json a esa carpeta). Guía: docs/CASOS_CAJA_UNO_A_UNO.md
// Recorre en QA, por la pantalla de Caja, los 8 casos uno por uno (cobros, devoluciones al monedero y uso del monedero). Saca una captura por paso.
// Uso: node scripts/casos-caja-qa.mjs <carpeta_fotos_casos> <carpeta_capturas> [--desde N] [--hasta N]
import { chromium } from "playwright";
import { ambiente, conectar } from "./lib/env.mjs";
import fs from "fs"; import path from "path";
const [dir, out] = process.argv.slice(2);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const DESDE = arg("--desde", 1), HASTA = arg("--hasta", 99);
const SOLO = process.argv.includes("--solo") ? process.argv[process.argv.indexOf("--solo") + 1].split(",").map(Number) : null;
const casos = JSON.parse(fs.readFileSync(path.join(dir, "notas.json"), "utf8"));
const BASE = "http://localhost:5191/app", SEDE = "7a029401-73bf-492b-8d76-9bde6723f9bb";
const db = await conectar(ambiente("qa"));
const q1 = async (sql, p) => (await db.query(sql, p)).rows[0];

const b = await chromium.launch({ channel: "chrome" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1.15 });
const p = await ctx.newPage();
ctx.on("page", pg => { if (pg !== p) setTimeout(() => pg.close().catch(() => {}), 1500); });   // ventanas de impresión
const espera = ms => p.waitForTimeout(ms);
p.on("pageerror", e => console.log("ERROR página:", e.message));
const foto = async (nombre, loc) => { await (loc ?? p).screenshot({ path: `${out}/${nombre}.png` }); console.log("   ✓", nombre); };
const dialogo = () => p.locator("[role=dialog]").last();
const toast = async () => (await p.locator("[role=status]").allInnerTexts().catch(() => [])).join(" | ");

await p.goto(`${BASE}/login`); await espera(2500);
await p.fill("#pf-email", "m@g.com"); await p.fill("#pf-pass", "123456"); await p.click("button[type=submit]");
await p.waitForURL(u => !String(u).includes("login"), { timeout: 30000 }); await espera(3500);
await p.selectOption("select[aria-label='Sede activa']", { label: "Pie Clinic Pabellón del Valle" }); await espera(1500);
await p.goto(`${BASE}/caja?tab=cobro`); await espera(4000);
if (await p.locator("text=Abrir turno de caja").count()) {
  await p.getByLabel('Fondo inicial').fill('1000'); await p.click("button:has-text('Abrir turno')"); await espera(3000);
  console.log("turno abierto en Pabellón del Valle");
}

async function elegirCliente(caso) {
  const txt = (caso.cliente || "").trim();
  if (!txt) {
    const btn = p.locator("button:has-text('Cliente general (no quiere dar su nombre)')");
    if (!(await btn.count())) { await p.locator("input[placeholder^='Buscar cliente']").first().click(); await espera(500); }
    await btn.first().click(); await espera(500); return "cliente general";
  }
  const [nombreCompleto, tel] = [txt.replace(/\s+\d[\d ]+$/, "").trim(), (txt.match(/\d[\d ]+$/) ?? [""])[0].replace(/\s/g, "")];
  const inp = p.locator("input[placeholder^='Buscar cliente']").first();
  if (caso.buscar_por_folio_monedero) {   // el cliente da el FOLIO de su monedero (453)
    const m = await q1(`select s.folio, s.saldo from piefirme.monedero_saldos s join piefirme.pacientes pa on pa.id=s.paciente_id where pa.nombre||' '||pa.apellido_paterno=$1`, [nombreCompleto]);
    if (!m) throw new Error(`${nombreCompleto} no tiene monedero`);
    await inp.fill(m.folio); await espera(2200);
    await p.locator("button", { hasText: `Monedero ${m.folio}` }).first().click(); await espera(1500);
    return `${nombreCompleto} encontrada por el folio de su monedero ${m.folio} (saldo ${m.saldo})`;
  }
  await inp.fill(nombreCompleto); await espera(2200);
  const hay = p.locator(`button:has(b:text-is("${nombreCompleto}"))`);
  if (await hay.count()) { await hay.first().click(); await espera(800); return `${nombreCompleto} (ya registrado)`; }
  if (!tel) throw new Error(`no encontré a «${nombreCompleto}» en el buscador (debió existir)`);
  await p.click("button:has-text('+ Nuevo cliente')"); await espera(300);
  const [n, ...r] = nombreCompleto.split(" ");
  await p.fill("[aria-label='Nombre del cliente']", n); await p.fill("[aria-label='Apellido del cliente']", r.join(" "));
  if (tel) await p.fill("[aria-label='Teléfono del cliente']", tel);
  await p.click("button:has-text('Guardar cliente y usarlo')"); await espera(2000);
  return `${nombreCompleto} (alta nueva)`;
}

async function agregarRenglon(r) {
  if (r.abierto) {
    await p.click("[data-testid=btn-concepto-abierto]"); await espera(600);
    await p.fill("[aria-label='Descripción del concepto']", r.descripcion); await p.fill("[aria-label='Monto del concepto']", String(r.precio));
    await p.click("[data-testid=concepto-abierto] button:has-text('Agregar al ticket')"); await espera(600); return;
  }
  const busca = p.locator(".cj-buscar-in");
  for (let i = 0; i < r.cantidad; i++) {
    if (r.codigo) { await busca.fill(r.codigo); await busca.press("Enter"); await espera(900); }
    else { await busca.fill(r.servicio); await espera(900); await p.locator(".cj-res button", { hasText: r.servicio }).first().click(); await espera(600); }
  }
}

const ETIQ = { efectivo: "Efectivo", tarjeta: "Tarjeta", transferencia: "Transferencia", monedero: "Monedero" };
async function pagar(caso) {
  const metodos = Object.entries(caso.pagos);
  for (const [m] of metodos) { await p.locator(".cj-metodo", { hasText: ETIQ[m] }).first().click(); await espera(500); }
  const filas = p.locator(".cj-pago-fila");
  for (let i = 0; i < metodos.length; i++) {
    const [m, monto] = metodos[i]; const f = filas.filter({ has: p.locator(".cj-pago-cab b", { hasText: new RegExp("^" + ETIQ[m]) }) }).first();
    await f.locator("input[aria-label=Monto]").fill(String(monto)); await f.locator("input[aria-label=Monto]").blur(); await espera(300);
    if (m === "tarjeta") { await f.locator("input[placeholder^='Autorización']").fill(`AUT${caso.folio}`); await f.locator("input[placeholder='Últimos 4']").fill("4321"); }
    if (m === "transferencia") await f.locator("input[placeholder^='Clave de rastreo']").fill(`SPEI${caso.folio}`);
  }
  // se vuelven a fijar los montos (el pago automático pudo reacomodarlos al agregar otro método)
  for (const [m, monto] of metodos) { const f = filas.filter({ has: p.locator(".cj-pago-cab b", { hasText: new RegExp("^" + ETIQ[m]) }) }).first(); await f.locator("input[aria-label=Monto]").fill(String(monto)); await f.locator("input[aria-label=Monto]").blur(); await espera(200); }
  const ef = filas.filter({ has: p.locator(".cj-pago-cab b", { hasText: /^Efectivo/ }) });
  if (await ef.count()) { await ef.locator("button:has-text('Exacto')").click().catch(() => {}); await espera(300); }
  return (await p.locator(".cj-saldo").innerText()).replace(/\n/g, " ");
}

async function venta(caso) {
  await p.goto(`${BASE}/caja?tab=cobro`); await p.waitForSelector("[data-testid=nota-papel]", { timeout: 40000 }); await espera(2000);
  const cli = await elegirCliente(caso);
  await p.fill("input[aria-label='Folio de la nota en papel']", caso.folio);
  await p.locator("[data-testid=nota-papel] input[type=file]").setInputFiles(path.join(dir, caso.archivo)); await espera(3500);
  for (const r of caso.renglones) await agregarRenglon(r);
  const saldo = await pagar(caso);
  const total = (await p.locator(".cj-total").innerText()).replace(/\n/g, " ");
  console.log(`   cliente: ${cli} · ${total} · ${saldo}`);
  await foto(`caso${String(caso.caso).padStart(2, "0")}_a_antes_de_cobrar`, p.locator(".cj"));
  await p.click(".cj-cobrar"); await espera(5000);
  console.log("   aviso:", await toast());
  const v = await q1(`select v.folio, v.total, v.estado, coalesce(pa.nombre||' '||coalesce(pa.apellido_paterno,''),'(cliente general)') cliente, v.nota_foto_path is not null foto,
      (select string_agg(pg.metodo||' '||pg.monto, ' + ' order by pg.monto desc) from piefirme.pagos pg where pg.venta_id=v.id) pagos
     from piefirme.ventas v left join piefirme.pacientes pa on pa.id=v.paciente_id where v.sede_id=$1 and v.folio_nota=$2 order by v.created_at desc limit 1`, [SEDE, caso.folio]);
  console.log("   en la base:", JSON.stringify(v));
  await foto(`caso${String(caso.caso).padStart(2, "0")}_b_cobrado`);
  return v;
}

async function devolucion(caso) {
  const v = await q1(`select v.id, v.folio from piefirme.ventas v where v.sede_id=$1 and v.folio_nota=$2 and v.estado in ('cobrada','por_facturar') order by v.created_at desc limit 1`, [SEDE, caso.devuelve_folio]);
  if (!v) throw new Error(`no encontré el ticket de la nota ${caso.devuelve_folio}`);
  await p.goto(`${BASE}/caja?tab=tickets`); await espera(3500);
  const fila = p.locator("tr", { hasText: v.folio }).first();
  await fila.locator("button:has-text('Devolver')").click(); await espera(2500);
  const d = dialogo();
  if (await d.locator("[data-testid=ligar-cliente]").count()) {
    await foto(`caso${String(caso.caso).padStart(2, "0")}_a_sin_cliente`, d);
    await d.locator("button:has-text('Registrar o buscar cliente')").click(); await espera(500);
    const txt = caso.cliente.trim(); const nombre = txt.replace(/\s+\d[\d ]+$/, "").trim(); const tel = (txt.match(/\d[\d ]+$/) ?? [""])[0].replace(/\s/g, "");
    const inp = d.locator("input[placeholder^='Buscar cliente']"); await inp.fill(nombre); await espera(2200);
    const hay = d.locator(`button:has(b:text-is("${nombre}"))`);
    if (await hay.count()) await hay.first().click();
    else {
      await d.locator("button:has-text('+ Nuevo cliente')").click(); const [n, ...r] = nombre.split(" ");
      await d.locator("[aria-label='Nombre del cliente']").fill(n); await d.locator("[aria-label='Apellido del cliente']").fill(r.join(" "));
      if (tel) await d.locator("[aria-label='Teléfono del cliente']").fill(tel);
      await d.locator("button:has-text('Guardar cliente y usarlo')").click();
    }
    await espera(3500); console.log("   aviso:", await toast());
  }
  for (const r of caso.renglones) {   // reparte las piezas entre los renglones del ticket que aún se pueden devolver (uno de N piezas o N de una)
    const filasProd = d.locator("tr", { hasText: r.descripcion.split(" (")[0].split(" ").slice(0, 2).join(" ").toUpperCase() }).filter({ has: p.locator("button[aria-label^='Más']") });
    let falta = r.cantidad;
    for (let k = 0; k < await filasProd.count() && falta > 0; k++) {
      const fl = filasProd.nth(k);
      for (let i = 0; i < falta; i++) {
        const antes = await fl.innerText(); await fl.locator("button[aria-label^='Más']").click(); await espera(200);
        if ((await fl.innerText()) === antes) break; falta--;
      }
      const reing = fl.locator("input[type=checkbox]"); if (await reing.count()) await reing.check();
    }
    if (falta > 0) console.log(`   (solo quedaban ${r.cantidad - falta} pieza(s) por devolver de ${r.descripcion})`);
  }
  await d.locator("input[name=destino-devolucion]").first().check();   // monedero
  await d.locator("[aria-label='Motivo de la devolución']").fill(caso.anotacion.includes("quedó") ? "No le quedó" : `Devolución nota ${caso.folio}: ${caso.renglones[0].descripcion.split("(").pop().replace(")", "") || "cliente lo regresa"}`);
  await foto(`caso${String(caso.caso).padStart(2, "0")}_b_devolucion`, d);
  await d.locator("button:has-text('Registrar devolución'), button:has-text('Confirmar devolución'), button:has-text('Devolver')").last().click(); await espera(4000);
  console.log("   resultado:", (await d.innerText()).split("\n").filter(l => /Devolución|monedero|saldo/i.test(l)).slice(0, 3).join(" · "));
  await foto(`caso${String(caso.caso).padStart(2, "0")}_c_hecha`, d);
  const m = await q1(`select pa.nombre||' '||coalesce(pa.apellido_paterno,'') cliente, s.saldo from piefirme.ventas v join piefirme.pacientes pa on pa.id=v.paciente_id join piefirme.monedero_saldos s on s.paciente_id=pa.id where v.id=$1`, [v.id]);
  console.log("   monedero en la base:", JSON.stringify(m));
  await p.keyboard.press("Escape");
}

for (const caso of casos.filter(c => c.caso >= DESDE && c.caso <= HASTA && (!SOLO || SOLO.includes(c.caso)))) {
  console.log(`\nCaso ${caso.caso}: ${caso.archivo.replace(/^Caso_\d+_|\.png$/g, "").replace(/_/g, " ")}`);
  try { caso.tipo === "devolucion" ? await devolucion(caso) : await venta(caso); }
  catch (e) { console.log("   ✗ FALLÓ:", e.message.split("\n")[0]); await foto(`caso${String(caso.caso).padStart(2, "0")}_error`); }
}
await b.close(); await db.end();
