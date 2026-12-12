// Semilla de RH para QA: expediente COMPLETO de 12 empleados ficticios (E001–E012, dos por sucursal de Pie Clinic sintético).
// Llena datos generales y de nacimiento, fotografía, contratos (con PDF), documentos (PDF), historial de sueldo, nómina
// quincenal de 12 meses con recibos firmados, comisiones mensuales, vacaciones por año, incidencias, capacitación,
// evaluaciones de desempeño, beneficios e historial laboral. Todo es FICTICIO y los PDF lo dicen en marca de agua.
//
//   node scripts/semilla-rh-expedientes-qa.mjs qa            (requiere migración 390 y QA_SUPABASE_SERVICE_ROLE_KEY)
//
// Idempotente: borra y vuelve a crear lo que siembra para esos 12 (no toca a los demás empleados ni sus periodos).
// Fotos: supabase/semillas/rh_fotos/E0NN.jpg (retratos de prueba de randomuser.me, la misma fuente que IRP).
import fs from "fs";
import path from "path";
import { chromium } from "@playwright/test";
import { ROOT, ambiente, conectar, posicionales } from "./lib/env.mjs";

const [amb] = posicionales();
if (amb !== "qa") { console.error("Solo QA: node scripts/semilla-rh-expedientes-qa.mjs qa"); process.exit(2); }
const cfg = ambiente(amb);
if (!cfg.service) { console.error("Falta QA_SUPABASE_SERVICE_ROLE_KEY en .env.local"); process.exit(2); }
const ORG = "00000000-0000-0000-0000-00000000c0de";
const HOY = "2026-12-12";
async function subir(bucket, ruta, cuerpo, tipo) {
  const r = await fetch(`${cfg.url}/storage/v1/object/${bucket}/${ruta.split("/").map(encodeURIComponent).join("/")}`,
    { method: "POST", headers: { Authorization: `Bearer ${cfg.service}`, apikey: cfg.service, "Content-Type": tipo, "x-upsert": "true" }, body: cuerpo });
  return { error: r.ok ? null : { message: `${r.status} ${await r.text()}` } };
}
const db = await conectar(cfg);

// ───────────── generador determinista ─────────────
let semilla = 20261212;
const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648);
const entre = (a, b) => Math.round(a + azar() * (b - a));
const elige = (xs) => xs[Math.floor(azar() * xs.length)];
const d = (s) => new Date(s + "T12:00:00Z");
const iso = (x) => x.toISOString().slice(0, 10);
const masDias = (s, n) => iso(new Date(d(s).getTime() + n * 864e5));
const masMeses = (s, n) => { const x = d(s); x.setUTCMonth(x.getUTCMonth() + n); return iso(x); };
const masAnios = (s, n) => masMeses(s, 12 * n);
const r2 = (n) => Math.round(n * 100) / 100;
const fechaLarga = (s) => d(s).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const mxn = (n) => Number(n).toLocaleString("es-MX", { style: "currency", currency: "MXN" });

// ───────────── las 12 personas (todo ficticio) ─────────────
const P = {
  E001: { mat: "Gutiérrez", sexo: "M", nac: "1991-05-14", lugar: "Chalco, Estado de México", civil: "Casada", esc: "Licenciatura en Podología (UNAM, FES Zaragoza)", cel: "5523418870", fijo: "5559731204", calle: "Av. Cuauhtémoc", ext: "214", col: "Centro", mun: "Chalco", edo: "Estado de México", cp: "56600", emer: ["Rodrigo Hernández Paz", "Esposo", "5527704419"], banco: "BBVA México", jornada: "Diurna, 48 h (lun–sáb)", ced: "12784531" },
  E002: { mat: "Sandoval", sexo: "H", nac: "1994-11-02", lugar: "Puebla, Puebla", civil: "Soltero", esc: "Técnico Superior en Podología (IPN)", cel: "5534512277", calle: "Calle Morelos", ext: "88", int: "3", col: "San Isidro", mun: "Valle de Chalco", edo: "Estado de México", cp: "56619", emer: ["Patricia Sandoval Ríos", "Madre", "2221437788"], banco: "Banorte", jornada: "Por agenda (honorarios)", ced: "13390245" },
  E003: { mat: "Castañeda", sexo: "M", nac: "1997-02-23", lugar: "Ciudad de México", civil: "Soltera", esc: "Bachillerato y técnico en administración", cel: "5545209831", calle: "Av. Solidaridad", ext: "1530", col: "Jardines de Chalco", mun: "Chalco", edo: "Estado de México", cp: "56604", emer: ["Rosa Castañeda Luna", "Madre", "5512983300"], banco: "Santander", jornada: "Mixta, 45 h (lun–sáb)" },
  E004: { mat: "Villaseñor", sexo: "H", nac: "1986-08-30", lugar: "Monterrey, Nuevo León", civil: "Casado", esc: "Licenciatura en Podología y diplomado en pie diabético", cel: "8119023345", fijo: "8183460021", calle: "Av. Centenario", ext: "455", col: "Las Brisas", mun: "Monterrey", edo: "Nuevo León", cp: "64780", emer: ["Mariana Ochoa Treviño", "Esposa", "8112347765"], banco: "BBVA México", jornada: "Diurna, 48 h (lun–sáb)", ced: "9876120" },
  E005: { mat: "Peña", sexo: "M", nac: "1998-04-09", lugar: "Querétaro, Querétaro", civil: "Soltera", esc: "Licenciatura en Podología (UAQ)", cel: "4421189034", calle: "Calle Hidalgo", ext: "23", col: "Centro", mun: "Monterrey", edo: "Nuevo León", cp: "64000", emer: ["Jorge Lara Mendoza", "Padre", "4423398812"], banco: "HSBC", jornada: "Por agenda (honorarios)", ced: "14402981" },
  E006: { mat: "Barrera", sexo: "M", nac: "1993-12-17", lugar: "Saltillo, Coahuila", civil: "Unión libre", esc: "Licenciatura trunca en Mercadotecnia", cel: "8124476650", calle: "Privada Los Pinos", ext: "7", col: "Contry", mun: "Monterrey", edo: "Nuevo León", cp: "64860", emer: ["Óscar Medina Ruiz", "Pareja", "8110092234"], banco: "Banamex", jornada: "Mixta, 45 h (lun–sáb)" },
  E007: { mat: "Núñez", sexo: "M", nac: "1989-07-21", lugar: "Guadalajara, Jalisco", civil: "Divorciada", esc: "Licenciatura en Podología y maestría en biomecánica", cel: "3318845120", fijo: "3336110987", calle: "Av. Patria", ext: "2085", col: "Jacarandas", mun: "Zapopan", edo: "Jalisco", cp: "45160", emer: ["Laura Núñez Ochoa", "Hermana", "3312094456"], banco: "Santander", jornada: "Diurna, 48 h (lun–sáb)", ced: "10458812" },
  E008: { mat: "Quiroz", sexo: "H", nac: "2000-01-30", lugar: "Zapopan, Jalisco", civil: "Soltero", esc: "Bachillerato", cel: "3320987711", calle: "Calle Pino Suárez", ext: "410", col: "Centro", mun: "Zapopan", edo: "Jalisco", cp: "45100", emer: ["Gloria Quiroz Ramos", "Madre", "3315567781"], banco: "BBVA México", jornada: "Vespertina, 42 h (lun–sáb)" },
  E009: { mat: "Escobedo", sexo: "M", nac: "1996-09-05", lugar: "Toluca, Estado de México", civil: "Casada", esc: "Licenciatura en Podología (UAEMéx)", cel: "5587342210", calle: "Blvd. Patio", ext: "12", int: "B", col: "Residencial del Valle", mun: "Naucalpan", edo: "Estado de México", cp: "53120", emer: ["Héctor Salgado Cruz", "Esposo", "5534901122"], banco: "Banorte", jornada: "Por agenda (honorarios)", ced: "15012377" },
  E010: { mat: "Cervantes", sexo: "H", nac: "1995-03-12", lugar: "Ciudad de México", civil: "Casado", esc: "Licenciatura en Administración", cel: "5561203398", calle: "Calle Aldama", ext: "56", col: "San Bartolo", mun: "Naucalpan", edo: "Estado de México", cp: "53000", emer: ["Diana Robles Pérez", "Esposa", "5598012234"], banco: "Banamex", jornada: "Mixta, 45 h (lun–sáb)" },
  E011: { mat: "Domínguez", sexo: "M", nac: "1992-10-28", lugar: "Mérida, Yucatán", civil: "Soltera", esc: "Licenciatura en Podología y certificación en ortesis", cel: "8180093412", calle: "Av. Sendero Divisorio", ext: "301", col: "Residencial Sendero", mun: "San Nicolás de los Garza", edo: "Nuevo León", cp: "66470", emer: ["Fernanda Ibarra Domínguez", "Hermana", "9991203345"], banco: "HSBC", jornada: "Diurna, 48 h (lun–sáb)", ced: "11298870" },
  E012: { mat: "Fuentes", sexo: "H", nac: "1999-06-11", lugar: "San Nicolás de los Garza, Nuevo León", civil: "Soltero", esc: "Bachillerato técnico en contabilidad", cel: "8126654490", calle: "Calle Juárez", ext: "940", col: "Anáhuac", mun: "San Nicolás de los Garza", edo: "Nuevo León", cp: "66450", emer: ["Rogelio Aguirre Salas", "Padre", "8113340987"], banco: "Santander", jornada: "Vespertina, 42 h (lun–sáb)" },
};
const NUMS = Object.keys(P);

// ───────────── utilerías de identificación (formatos válidos, datos inventados) ─────────────
const sinAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z ]/g, "");
const vocalInterna = (s) => (s.slice(1).match(/[AEIOU]/) || ["X"])[0];
const consInterna = (s) => (s.slice(1).match(/[^AEIOU]/) || ["X"])[0];
const ENT = { "Estado de México": "MC", "Ciudad de México": "DF", "Puebla": "PL", "Nuevo León": "NL", "Querétaro": "QT", "Coahuila": "CL", "Jalisco": "JC", "Yucatán": "YN" };
function rfcCurp(e, p) {
  const ap = sinAcento(e.apellido_pat), am = sinAcento(p.mat), no = sinAcento(e.nombre);
  const base = ap[0] + vocalInterna(ap) + am[0] + no[0];
  const fe = p.nac.slice(2, 4) + p.nac.slice(5, 7) + p.nac.slice(8, 10);
  const ent = ENT[Object.keys(ENT).find((k) => p.lugar.includes(k))] || "DF";
  const rfc = base + fe + elige(["A1", "B3", "K7", "M2", "T9"]) + entre(0, 9);
  const curp = base + fe + p.sexo + ent + consInterna(ap) + consInterna(am) + consInterna(no) + (Number(p.nac.slice(0, 4)) >= 2000 ? "A" : "0") + entre(0, 9);
  return { rfc, curp };
}
const nss = () => Array.from({ length: 11 }, () => entre(0, 9)).join("");
const BANCO_CLAVE = { "BBVA México": "012", "Banorte": "072", "Santander": "014", "HSBC": "021", "Banamex": "002" };
const clabe = (banco) => BANCO_CLAVE[banco] + "180" + Array.from({ length: 12 }, () => entre(0, 9)).join("");

// ───────────── PDF con Playwright ─────────────
const navegador = await chromium.launch();
const pagina = await navegador.newPage();
const MARCA = `<div style="position:fixed;top:40%;left:-10%;width:120%;text-align:center;transform:rotate(-28deg);font:800 54px Arial;color:rgba(200,0,0,.11);letter-spacing:4px">DOCUMENTO FICTICIO · DATOS DE PRUEBA</div>`;
async function pdf(html) {
  await pagina.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{font:12.5px/1.55 Georgia,serif;color:#222;margin:0;padding:46px 56px}h1{font:700 17px Arial;text-align:center;margin:0 0 4px}
    h2{font:700 12.5px Arial;margin:16px 0 4px;text-transform:uppercase}.c{text-align:center}.f{display:flex;justify-content:space-between;margin-top:70px}
    .f div{width:42%;border-top:1px solid #333;text-align:center;padding-top:6px;font:11px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:5px 7px;font:11.5px Arial;text-align:left}
    .tarj{width:520px;height:320px;border-radius:16px;padding:20px 24px;box-sizing:border-box;font:12px Arial;position:relative}.lbl{color:#666;font-size:9.5px;text-transform:uppercase}
  </style></head><body>${MARCA}${html}</body></html>`);
  return pagina.pdf({ format: "Letter", printBackground: true });
}

async function subirDoc(emp, tipo, nombre, buffer, vence = null, creado = null) {
  const ruta = `${ORG}/rh/${emp.id}/${tipo}-${nombre.replace(/[^\w.-]/g, "_")}`;
  const { error } = await subir("pf-documentos", ruta, buffer, "application/pdf");
  if (error) throw new Error(`Storage ${ruta}: ${error.message}`);
  const r = await db.query(
    `insert into piefirme.empleado_documentos (organizacion_id, empleado_id, tipo, nombre, storage_path, mime, tamano_kb, vence_el, created_at)
     values ($1,$2,$3,$4,$5,'application/pdf',$6,$7,coalesce($8::timestamptz, now())) returning id`,
    [ORG, emp.id, tipo, nombre, ruta, Math.ceil(buffer.length / 1024), vence, creado]);
  return r.rows[0].id;
}

// ───────────── plantillas de documentos ─────────────
const PUESTO = { podologo: "Podólogo(a)", recepcion: "Recepcionista / Operario(a) de caja", apoyo: "Auxiliar de apoyo", administrador: "Administrador(a)" };
const RAZON = "Pie Clinic Sintético, S.A. de C.V.";
function htmlContrato(e, p, c) {
  const nombre = `${e.nombre} ${e.apellido_pat} ${p.mat}`;
  if (c.tipo === "honorarios") return `
    <h1>CONTRATO DE PRESTACIÓN DE SERVICIOS PROFESIONALES</h1><div class="c">Folio ${c.folio}</div>
    <p>En ${e.sede_ciudad}, a ${fechaLarga(c.fecha_inicio)}, celebran el presente contrato por una parte <b>${RAZON}</b>, en lo sucesivo «LA CLÍNICA», y por la otra <b>${nombre}</b>, podólogo(a) con cédula profesional <b>${p.ced}</b>, RFC <b>${e.rfc}</b>, en lo sucesivo «EL PRESTADOR», al tenor de las siguientes:</p>
    <h2>Cláusulas</h2>
    <p><b>Primera. Objeto.</b> EL PRESTADOR brindará servicios profesionales de podología a los pacientes de LA CLÍNICA en la sucursal <b>${c.sede}</b>, con su propio criterio técnico y conforme a los protocolos clínicos de LA CLÍNICA.</p>
    <p><b>Segunda. Honorarios.</b> LA CLÍNICA pagará a EL PRESTADOR honorarios fijos de <b>${mxn(c.salario)}</b> por quincena más una <b>comisión del ${c.pct_s}% sobre servicios y ${c.pct_p}% sobre productos</b> vendidos a sus pacientes, liquidada al cierre de cada mes. Sobre los honorarios se aplicarán las retenciones fiscales que correspondan (RESICO).</p>
    <p><b>Tercera. Vigencia.</b> Del ${fechaLarga(c.fecha_inicio)} al ${fechaLarga(c.fecha_fin)}, renovable por acuerdo de las partes.</p>
    <p><b>Cuarta. Independencia.</b> No existe relación de subordinación laboral; EL PRESTADOR cuenta con agenda propia dentro del horario de la sucursal.</p>
    <p><b>Quinta. Confidencialidad.</b> EL PRESTADOR guardará confidencialidad de los expedientes clínicos y datos personales conforme a la NOM-004-SSA3-2012 y la LFPDPPP.</p>
    <div class="f"><div>LA CLÍNICA<br>Representante legal</div><div>EL PRESTADOR<br>${nombre}</div></div>`;
  const tipoTxt = { prueba: "POR PERIODO DE PRUEBA (30 DÍAS)", indeterminado: "POR TIEMPO INDETERMINADO", determinado: "POR TIEMPO DETERMINADO" }[c.tipo];
  return `
    <h1>CONTRATO INDIVIDUAL DE TRABAJO ${tipoTxt}</h1><div class="c">Folio ${c.folio}</div>
    <p>En ${e.sede_ciudad}, a ${fechaLarga(c.fecha_inicio)}, celebran el presente contrato <b>${RAZON}</b>, en lo sucesivo «EL PATRÓN», y <b>${nombre}</b>, de nacionalidad mexicana, nacido(a) el ${fechaLarga(p.nac)} en ${p.lugar}, estado civil ${p.civil.toLowerCase()}, CURP <b>${e.curp}</b>, RFC <b>${e.rfc}</b>, NSS <b>${e.nss}</b>, con domicilio en ${p.calle} ${p.ext}${p.int ? ` int. ${p.int}` : ""}, col. ${p.col}, ${p.mun}, ${p.edo}, C.P. ${p.cp}, en lo sucesivo «EL TRABAJADOR».</p>
    <h2>Cláusulas</h2>
    <p><b>Primera. Puesto.</b> EL TRABAJADOR prestará sus servicios como <b>${PUESTO[e.puesto]}</b> en la sucursal <b>${c.sede}</b>, pudiendo ser asignado temporalmente a otra sucursal de EL PATRÓN.</p>
    <p><b>Segunda. Jornada.</b> ${p.jornada}, con descanso de 60 minutos y un día de descanso semanal.</p>
    <p><b>Tercera. Salario.</b> <b>${mxn(c.salario)}</b> quincenales, pagaderos por transferencia a la cuenta ${p.banco}.${c.pct_p ? ` Adicionalmente, una comisión del <b>${c.pct_s ? `${c.pct_s}% sobre servicios y ` : ""}${c.pct_p}% sobre productos</b>, pagada en la segunda quincena del mes siguiente.` : ""}</p>
    <p><b>Cuarta. Prestaciones.</b> Las de ley: aguinaldo de 15 días, vacaciones conforme al artículo 76 de la LFT con prima vacacional del 25 %, inscripción al IMSS e INFONAVIT, más las que EL PATRÓN otorgue por política interna.</p>
    <p><b>Quinta. Vigencia.</b> ${c.tipo === "prueba" ? `Periodo de prueba del ${fechaLarga(c.fecha_inicio)} al ${fechaLarga(c.fecha_fin)} (art. 39-A LFT).` : "Por tiempo indeterminado a partir de la fecha de firma."}</p>
    <p><b>Sexta. Confidencialidad.</b> EL TRABAJADOR guardará reserva de la información de pacientes y de EL PATRÓN.</p>
    <div class="f"><div>EL PATRÓN<br>Representante legal</div><div>EL TRABAJADOR<br>${nombre}</div></div>`;
}
const htmlIne = (e, p) => `<div class="tarj" style="background:linear-gradient(135deg,#f3e9f7,#dfeef7);border:1px solid #bbb">
  <div style="font:700 13px Arial;color:#7a2a6e">INSTITUTO NACIONAL ELECTORAL · CREDENCIAL PARA VOTAR (SIMULADA)</div>
  <div style="display:flex;gap:18px;margin-top:14px"><img src="data:image/jpeg;base64,${e.fotoB64}" style="width:110px;height:140px;object-fit:cover;border-radius:6px">
  <div><div class="lbl">Nombre</div><b>${sinAcento(e.apellido_pat)}<br>${sinAcento(p.mat)}<br>${sinAcento(e.nombre)}</b>
  <div class="lbl" style="margin-top:6px">Domicilio</div>${p.calle.toUpperCase()} ${p.ext} COL ${p.col.toUpperCase()} ${p.cp}<br>${p.mun.toUpperCase()}, ${p.edo.toUpperCase()}
  <div class="lbl" style="margin-top:6px">CURP</div>${e.curp}<div class="lbl" style="margin-top:6px">Fecha de nacimiento · Sexo</div>${p.nac.split("-").reverse().join("/")} · ${p.sexo}</div></div></div>`;
const htmlSimple = (titulo, filas, pie = "") => `<h1>${titulo}</h1><table style="margin-top:18px">${filas.map(([k, v]) => `<tr><th style="width:34%">${k}</th><td>${v}</td></tr>`).join("")}</table>${pie}`;

// ───────────── principal ─────────────
const tipos = Object.fromEntries((await db.query(`select clave, id, descuenta from piefirme.tipos_incidencia_rh where organizacion_id=$1`, [ORG])).rows.map((r) => [r.clave, r]));
const emps = (await db.query(`select e.*, s.nombre as sede_nombre from piefirme.empleados e join piefirme.sedes s on s.id=e.sede_id where e.organizacion_id=$1 and e.numero_empleado = any($2) order by e.numero_empleado`, [ORG, NUMS])).rows;
if (emps.length !== 12) throw new Error(`Se esperaban 12 empleados E001–E012 y hay ${emps.length}`);
const esquemas = Object.fromEntries((await db.query(`select empleado_id, id, pct_servicio, pct_producto from piefirme.esquemas_comision where organizacion_id=$1`, [ORG])).rows.map((r) => [r.empleado_id, r]));
const CIUDAD = { "Pie Clinic Chalco": "Chalco, Estado de México", "Pie Clinic Centenario": "Monterrey, Nuevo León", "Pie Clinic Galerías": "Zapopan, Jalisco", "Pie Clinic Patio": "Naucalpan, Estado de México", "Pie Clinic Sendero": "San Nicolás de los Garza, Nuevo León" };
const RESP = { "Pie Clinic Chalco": "Elena Ruiz Gutiérrez", "Pie Clinic Centenario": "Julián Cano Villaseñor", "Pie Clinic Galerías": "Paola Herrera Núñez", "Pie Clinic Patio": "Karen Montes Escobedo", "Pie Clinic Sendero": "Renata Ibarra Domínguez" };
const IDS = emps.map((e) => e.id);

await db.query("begin");
try {
  // limpieza de lo sembrado antes (solo estos 12)
  for (const t of ["empleado_contratos", "empleado_capacitaciones", "empleado_evaluaciones", "empleado_beneficios", "empleado_historial", "vacaciones_detalle", "vacaciones_anio"])
    await db.query(`delete from piefirme.${t} where empleado_id = any($1)`, [IDS]);
  await db.query(`delete from piefirme.empleado_documentos where empleado_id = any($1)`, [IDS]);
  await db.query(`delete from piefirme.empleado_sueldo_historial where empleado_id = any($1)`, [IDS]);
  await db.query(`delete from piefirme.incidencias_rh where empleado_id = any($1) and motivo like '[semilla-rh]%'`, [IDS]);

  for (const e of emps) {
    const p = P[e.numero_empleado];
    const esPod = e.puesto === "podologo", hon = e.esquema_contratacion === "honorarios";
    e.apellido_pat = e.apellido_pat || "";
    const { rfc, curp } = rfcCurp(e, p);
    Object.assign(e, { rfc, curp, nss: nss(), sede_ciudad: CIUDAD[e.sede_nombre] ?? e.sede_nombre });
    const foto = fs.readFileSync(path.join(ROOT, "supabase/semillas/rh_fotos", `${e.numero_empleado}.jpg`));
    e.fotoB64 = foto.toString("base64");
    const fotoRuta = `${ORG}/fotos/${e.numero_empleado}.jpg`;
    const up = await subir("pf-equipo", fotoRuta, foto, "image/jpeg");
    if (up.error) throw new Error(`Foto ${e.numero_empleado}: ${up.error.message}`);
    const supervisor = esPod ? (RESP[e.sede_nombre] === `${e.nombre} ${e.apellido_pat} ${p.mat}` ? "Dirección general (propietarios)" : RESP[e.sede_nombre]) : RESP[e.sede_nombre];
    const banco = p.banco;
    await db.query(`update piefirme.empleados set apellido_mat=$2, rfc=$3, curp=$4, nss=$5, fecha_nacimiento=$6, lugar_nacimiento=$7, nacionalidad='Mexicana',
        estado_civil=$8, escolaridad=$9, telefono=$10, telefono_fijo=$11, domicilio=$12, contacto_emergencia=$13, banco=$14, clabe=$15,
        tipo_jornada=$16, supervisor=$17, centro_trabajo=$18, cedula=$19, foto_path=$20,
        email=coalesce(email, $21), notas=$22, bono_periodo=$23 where id=$1`,
      [e.id, p.mat, rfc, curp, e.nss, p.nac, p.lugar, p.civil, p.esc, p.cel, p.fijo ?? null,
        { calle: p.calle, numero_ext: p.ext, numero_int: p.int ?? null, colonia: p.col, municipio: p.mun, estado: p.edo, codigo_postal: p.cp },
        { nombre: p.emer[0], parentesco: p.emer[1], telefono: p.emer[2] }, banco, clabe(banco), p.jornada, supervisor,
        `${e.sede_nombre} · ${e.sede_ciudad}`, p.ced ? `${p.ced}` : null, fotoRuta,
        `${sinAcento(e.nombre).toLowerCase()}.${sinAcento(e.apellido_pat).toLowerCase()}@ejemplo.invalid`,
        "Expediente de demostración: todos los datos y documentos son ficticios.", esPod ? 0 : 400]);

    // ── sueldo: alta + revisiones anuales hasta el sueldo actual ──
    const actual = Number(e.salario_periodo), ingreso = iso(e.fecha_ingreso);
    const aniv = []; for (let a = 1; masAnios(ingreso, a) <= HOY; a++) aniv.push(masAnios(ingreso, a));
    const sueldos = [actual]; for (let i = 0; i < aniv.length; i++) sueldos.unshift(r2(sueldos[0] / (1 + entre(5, 9) / 100)));
    const cortes = [ingreso, ...aniv];
    for (let i = 0; i < cortes.length; i++) {
      await db.query(`insert into piefirme.empleado_sueldo_historial (organizacion_id, empleado_id, fecha_inicio, fecha_fin, sueldo_anterior, sueldo_nuevo, tipo, motivo) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [ORG, e.id, cortes[i], cortes[i + 1] ? masDias(cortes[i + 1], -1) : null, i ? sueldos[i - 1] : null, sueldos[i], i ? "aumento" : "alta",
          i ? (i === 2 && esPod ? "Promoción a podólogo(a) senior" : `Revisión anual ${cortes[i].slice(0, 4)}`) : "Sueldo de contratación"]);
    }

    // ── contratos con PDF ──
    const esq = esquemas[e.id];
    const pct_s = esq ? Number(esq.pct_servicio) : 0, pct_p = esq ? Number(esq.pct_producto) : (esPod ? 10 : 3);
    const contratos = [];
    if (hon) {
      for (let a = 0; masAnios(ingreso, a) <= HOY; a++) {
        const ini = masAnios(ingreso, a), fin = masDias(masAnios(ingreso, a + 1), -1);
        contratos.push({ tipo: "honorarios", fecha_inicio: ini, fecha_fin: fin, salario: sueldos[Math.min(a, sueldos.length - 1)], estado: fin < HOY ? "concluido" : "vigente" });
      }
    } else {
      contratos.push({ tipo: "prueba", fecha_inicio: ingreso, fecha_fin: masDias(ingreso, 29), salario: sueldos[0], estado: "concluido" });
      contratos.push({ tipo: "indeterminado", fecha_inicio: masDias(ingreso, 30), fecha_fin: null, salario: sueldos[0], estado: "vigente" });
    }
    let folio = 0;
    for (const c of contratos) {
      Object.assign(c, { folio: `CT-${e.numero_empleado}-${String(++folio).padStart(2, "0")}`, sede: e.sede_nombre, pct_s, pct_p });
      const buf = await pdf(htmlContrato(e, p, c));
      const docId = await subirDoc(e, "contrato", `Contrato ${c.folio}.pdf`, buf, null, c.fecha_inicio);
      await db.query(`insert into piefirme.empleado_contratos (organizacion_id, empleado_id, folio, tipo, puesto, sede_id, fecha_inicio, fecha_fin, salario_periodo, periodicidad, comisiones, jornada, estado, documento_id)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'quincenal',$10,$11,$12,$13)`,
        [ORG, e.id, c.folio, c.tipo, PUESTO[e.puesto], e.sede_id, c.fecha_inicio, c.fecha_fin, c.salario,
          `${pct_s ? `${pct_s}% servicios · ` : ""}${pct_p}% productos`, p.jornada, c.estado, docId]);
    }

    // ── documentos de identidad y comprobantes ──
    const nombre = `${e.nombre} ${e.apellido_pat} ${p.mat}`;
    const venceIne = e.numero_empleado === "E006" ? "2026-11-30" : `${Number(ingreso.slice(0, 4)) + 8}-12-31`;
    await subirDoc(e, "ine", "INE (anverso y reverso).pdf", await pdf(htmlIne(e, p)), venceIne, ingreso);
    await subirDoc(e, "curp", "Constancia CURP.pdf", await pdf(htmlSimple("CONSTANCIA DE LA CLAVE ÚNICA DE REGISTRO DE POBLACIÓN", [["CURP", curp], ["Nombre", nombre], ["Fecha de nacimiento", fechaLarga(p.nac)], ["Lugar de nacimiento", p.lugar], ["Sexo", p.sexo === "M" ? "Mujer" : "Hombre"]])), null, ingreso);
    await subirDoc(e, "rfc", "Constancia de situación fiscal.pdf", await pdf(htmlSimple("CONSTANCIA DE SITUACIÓN FISCAL", [["RFC", rfc], ["Nombre", nombre], ["Régimen", hon ? "Régimen Simplificado de Confianza" : "Sueldos y Salarios e Ingresos Asimilados a Salarios"], ["Código postal", p.cp], ["Fecha de emisión", fechaLarga(masDias(ingreso, -5))]])), null, ingreso);
    await subirDoc(e, "nss", "Asignación de NSS (IMSS).pdf", await pdf(htmlSimple("CONSTANCIA DE ASIGNACIÓN DE NÚMERO DE SEGURIDAD SOCIAL", [["NSS", e.nss], ["Nombre", nombre], ["CURP", curp]])), null, ingreso);
    await subirDoc(e, "comprobante_domicilio", "Comprobante de domicilio (CFE).pdf", await pdf(htmlSimple("COMPROBANTE DE DOMICILIO · RECIBO DE LUZ", [["Titular", nombre], ["Domicilio", `${p.calle} ${p.ext}${p.int ? ` int. ${p.int}` : ""}, col. ${p.col}, ${p.mun}, ${p.edo}, C.P. ${p.cp}`], ["Periodo", "Bimestre sep–oct 2026"], ["Importe", mxn(entre(280, 900))]])), "2027-01-31", "2026-11-05");
    await subirDoc(e, "acta_nacimiento", "Acta de nacimiento.pdf", await pdf(htmlSimple("ACTA DE NACIMIENTO", [["Nombre", nombre], ["Fecha de nacimiento", fechaLarga(p.nac)], ["Lugar", p.lugar], ["CURP", curp]])), null, ingreso);
    if (esPod) await subirDoc(e, "titulo_cedula", "Título y cédula profesional.pdf", await pdf(htmlSimple("CÉDULA PROFESIONAL", [["Número de cédula", p.ced], ["Nombre", nombre], ["Profesión", p.esc], ["Institución", (p.esc.match(/\(([^)]+)\)/) || [, "Escuela de Podología"])[1]]])), null, ingreso);
    if (["E002", "E004", "E007", "E010"].includes(e.numero_empleado)) await subirDoc(e, "carta_recomendacion", "Carta de recomendación.pdf", await pdf(`<h1>CARTA DE RECOMENDACIÓN</h1><p style="margin-top:24px">A quien corresponda:</p><p>Por medio de la presente hago constar que <b>${nombre}</b> colaboró con nosotros durante tres años, demostrando responsabilidad, puntualidad y un trato excelente con los pacientes. Lo(a) recomiendo ampliamente.</p><p style="margin-top:50px">Atentamente,<br>Clínica del Pie San Rafael (ficticia)</p>`), null, ingreso);

    // ── historial laboral ──
    const hist = [[ingreso, "ingreso", `Ingresa como ${PUESTO[e.puesto]} en ${e.sede_nombre}`, null, PUESTO[e.puesto]]];
    if (!hon) hist.push([masDias(ingreso, 30), "cambio_esquema", "Concluye periodo de prueba; contrato por tiempo indeterminado", "Periodo de prueba", "Indeterminado"]);
    aniv.forEach((f, i) => hist.push([f, i === 1 && esPod ? "promocion" : "otro", i === 1 && esPod ? "Promoción a podólogo(a) senior" : `Revisión anual de sueldo (${f.slice(0, 4)})`, mxn(sueldos[i]), mxn(sueldos[i + 1])]));
    if (["E001", "E004", "E007", "E011"].includes(e.numero_empleado)) hist.push([masMeses(ingreso, 14) < HOY ? masMeses(ingreso, 14) : masMeses(ingreso, 2), "reconocimiento", "Reconocimiento «Mejor calificación de pacientes» del trimestre", null, null]);
    if (e.numero_empleado === "E004") hist.push(["2025-03-03", "cambio_sede", "Se designa responsable de la sucursal Centenario", "Podólogo(a) de piso", "Responsable de sucursal"]);
    if (e.numero_empleado === "E008") hist.push(["2025-08-14", "acta_administrativa", "Acta administrativa por faltante en corte de caja ($350), repuesto el mismo día", null, null]);
    if (e.numero_empleado === "E010") hist.push(["2025-06-02", "cambio_sede", "Cubre temporalmente la sucursal Galerías durante 2 semanas", "Pie Clinic Patio", "Pie Clinic Galerías"]);
    for (const [f, t, desc, a, n] of hist.filter((h) => h[0] <= HOY))
      await db.query(`insert into piefirme.empleado_historial (organizacion_id, empleado_id, fecha, tipo, descripcion, valor_anterior, valor_nuevo) values ($1,$2,$3,$4,$5,$6,$7)`, [ORG, e.id, f, t, desc, a, n]);

    // ── capacitación ──
    const CURSOS = esPod
      ? [["Pie diabético: valoración y curación de úlceras", "Colegio Mexicano de Podología", "externa", 24], ["Onicocriptosis: técnica de espiculotomía", "Academia Pie Clinic", "interna", 8], ["Esterilización y manejo de RPBI (NOM-087)", "Academia Pie Clinic", "interna", 6], ["Ortesis de silicona a la medida", "Instituto de Biomecánica del Pie", "externa", 16], ["Primeros auxilios y RCP básico", "Cruz Roja Mexicana", "externa", 8], ["Uso del expediente clínico digital Pie Firme", "Academia Pie Clinic", "en_linea", 3]]
      : [["Atención al paciente y manejo de agenda", "Academia Pie Clinic", "interna", 6], ["Caja, cobros y corte de turno en Pie Firme", "Academia Pie Clinic", "en_linea", 4], ["Venta consultiva de productos ortopédicos", "Proveedor Medipar", "externa", 8], ["Protección de datos personales (LFPDPPP)", "Academia Pie Clinic", "en_linea", 2], ["Primeros auxilios y RCP básico", "Cruz Roja Mexicana", "externa", 8]];
    let fc = masDias(ingreso, 10);
    for (const [curso, inst, mod, horas] of CURSOS) {
      if (fc > HOY) break;
      const programado = masDias(fc, 0) > "2026-11-30";
      await db.query(`insert into piefirme.empleado_capacitaciones (organizacion_id, empleado_id, curso, institucion, modalidad, fecha_inicio, fecha_fin, horas, calificacion, costo, constancia, estado)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [ORG, e.id, curso, inst, mod, fc, masDias(fc, Math.ceil(horas / 8) - 1), horas, programado ? null : entre(82, 100), mod === "externa" ? entre(9, 35) * 100 : 0, !programado, programado ? "programada" : "concluida"]);
      fc = masDias(fc, entre(60, 160));
    }

    // ── evaluaciones semestrales ──
    for (let f = masMeses(ingreso, 6); f <= HOY; f = masMeses(f, 6)) {
      const comp = esPod
        ? { "Técnica clínica": entre(80, 99), "Trato al paciente": entre(82, 100), "Puntualidad": entre(70, 98), "Llenado del expediente": entre(72, 98), "Venta de productos": entre(60, 95) }
        : { "Atención al paciente": entre(78, 100), "Manejo de caja": entre(75, 99), "Puntualidad": entre(70, 98), "Orden y limpieza": entre(75, 99), "Venta de productos": entre(60, 95) };
      const cal = r2(Object.values(comp).reduce((s, v) => s + v, 0) / 5);
      await db.query(`insert into piefirme.empleado_evaluaciones (organizacion_id, empleado_id, fecha, periodo, evaluador, calificacion, nivel, competencias, fortalezas, areas_mejora, metas)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [ORG, e.id, f, `${f.slice(0, 4)}-S${Number(f.slice(5, 7)) <= 6 ? 1 : 2}`, supervisor, cal, cal >= 92 ? "sobresaliente" : cal >= 82 ? "satisfactorio" : cal >= 70 ? "en_desarrollo" : "insuficiente", comp,
          elige(esPod ? ["Excelente técnica y trato cálido con pacientes mayores", "Expedientes completos y bien documentados", "Muy buena tasa de pacientes que regresan"] : ["Corte de caja siempre cuadrado", "Trato amable en recepción y teléfono", "Buena organización de la agenda"]),
          elige(["Puntualidad en la entrada del turno", "Recomendar productos al terminar la consulta", "Registrar a tiempo las notas en el sistema"]),
          elige(["Subir la venta de productos 10 % el siguiente semestre", "Cero retardos en el semestre", "Concluir el siguiente curso del plan de capacitación"])]);
    }

    // ── beneficios ──
    const BEN = hon
      ? [["Uniformes", "Dos filipinas y un par de zuecos al año", 1800, "anual"], ["Descuento familiar", "30 % en servicios para familiares directos", null, "permanente"]]
      : [["Vales de despensa", "Monedero electrónico mensual", 1200, "mensual"], ["Seguro de vida", "Póliza de grupo, suma asegurada 24 meses de sueldo", null, "anual"], ["Uniformes", esPod ? "Dos filipinas y un par de zuecos al año" : "Dos playeras polo y un saco al año", 1500, "anual"], ["Descuento familiar", "30 % en servicios para familiares directos", null, "permanente"]];
    if (!hon && aniv.length >= 2) BEN.push(["Fondo de ahorro", "Aportación de la empresa igual a la del trabajador (5 % del sueldo)", r2(actual * 0.05), "quincenal"]);
    for (const [tipo, desc, monto, perio] of BEN)
      await db.query(`insert into piefirme.empleado_beneficios (organizacion_id, empleado_id, tipo, descripcion, monto, periodicidad, fecha_inicio, activo) values ($1,$2,$3,$4,$5,$6,$7,true)`,
        [ORG, e.id, tipo, desc, monto, perio, tipo === "Fondo de ahorro" ? aniv[1] : masDias(ingreso, tipo === "Vales de despensa" || tipo === "Seguro de vida" ? 30 : 0)]);

    // ── vacaciones (solo nómina): saldo por año calendario y días tomados ──
    if (!hon) {
      const LFT = (a) => (a <= 1 ? 12 : a === 2 ? 14 : a === 3 ? 16 : a === 4 ? 18 : a === 5 ? 20 : 22);
      for (let y = Number(ingreso.slice(0, 4)) + 1; y <= 2026; y++) {
        const anios = y - Number(ingreso.slice(0, 4));
        await db.query(`insert into piefirme.vacaciones_anio (organizacion_id, empleado_id, anio, dias_derecho, dias_tomados) values ($1,$2,$3,$4,0)
          on conflict (empleado_id, anio) do update set dias_derecho = excluded.dias_derecho`, [ORG, e.id, y, LFT(anios)]);
        const tramos = y === 2026 ? [[`${y}-04-06`, 5], [`${y}-08-10`, 5]] : [[`${y}-07-13`, 6], [`${y}-12-21`, 4]];
        for (const [ini, dias] of tramos) {
          if (ini > HOY || ini < ingreso) continue;
          const sal = actual / 15;
          await db.query(`insert into piefirme.vacaciones_detalle (organizacion_id, sede_id, empleado_id, anio, fecha_inicio, fecha_fin, dias, monto, prima, estado, notas) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'tomada',$10)`,
            [ORG, e.sede_id, e.id, y, ini, masDias(ini, dias + 1), dias, r2(sal * dias), r2(sal * dias * 0.25), y === 2026 && ini > "2026-08" ? "Vacaciones de verano" : "Vacaciones programadas"]);
        }
      }
    }

    // ── incidencias a lo largo de la historia ──
    const inc = [];
    for (let i = 0; i < entre(2, 5); i++) inc.push(["retardo", masDias("2025-12-01", entre(0, 360)), null]);
    if (azar() < 0.6) inc.push(["permiso_con_goce", masDias("2026-01-01", entre(0, 300)), "Trámite personal"]);
    if (["E003", "E008", "E012"].includes(e.numero_empleado)) inc.push(["inasistencia", masDias("2026-02-01", entre(0, 200)), "Falta sin aviso"]);
    if (["E006", "E011"].includes(e.numero_empleado)) inc.push(["incapacidad", "2026-05-18", "Incapacidad IMSS por enfermedad general (3 días)"]);
    for (const [clave, f, motivo] of inc) {
      const t = tipos[clave]; if (!t || f > HOY || f < ingreso) continue;
      await db.query(`insert into piefirme.incidencias_rh (organizacion_id, sede_id, empleado_id, tipo_id, fecha, fecha_fin, descuenta, monto, motivo, estado) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'aplicada')
        on conflict (empleado_id, fecha, tipo_id) do nothing`,
        [ORG, e.sede_id, e.id, t.id, f, clave === "incapacidad" ? masDias(f, 2) : null, t.descuenta, clave === "inasistencia" ? r2(actual / 15) : null, `[semilla-rh] ${motivo ?? "Registro del checador"}`]);
    }
    if (["E006", "E011"].includes(e.numero_empleado)) await subirDoc(e, "incapacidad", "Incapacidad IMSS mayo 2026.pdf", await pdf(htmlSimple("CERTIFICADO DE INCAPACIDAD TEMPORAL PARA EL TRABAJO", [["Asegurado", nombre], ["NSS", e.nss], ["Ramo", "Enfermedad general"], ["Días autorizados", "3"], ["Inicio", fechaLarga("2026-05-18")]])), null, "2026-05-18");
    e.p = p; e.sueldos = sueldos; e.cortes = cortes; e.pct = { s: pct_s, p: pct_p };
    console.log(`  ✓ ${e.numero_empleado} ${e.nombre} ${e.apellido_pat}: ${contratos.length} contrato(s), ${cortes.length} sueldo(s)`);
  }

  // ── comisiones mensuales dic-2025 → jul-2026 (ago–nov ya existen) ──
  const sueldoEn = (e, f) => { let s = e.sueldos[0]; e.cortes.forEach((c, i) => { if (c <= f) s = e.sueldos[i]; }); return s; };
  const comisionDe = {};
  for (let m = "2025-12-01"; m < "2026-08-01"; m = masMeses(m, 1)) {
    const fin = masDias(masMeses(m, 1), -1);
    let per = (await db.query(`select id, estado from piefirme.periodos_comision where organizacion_id=$1 and desde=$2 and hasta=$3`, [ORG, m, fin])).rows[0];
    if (!per) per = (await db.query(`insert into piefirme.periodos_comision (organizacion_id, desde, hasta, estado) values ($1,$2,$3,'por_cerrar') returning id, estado`, [ORG, m, fin])).rows[0];
    if (per.estado === "cerrado") await db.query(`update piefirme.periodos_comision set estado='por_cerrar' where id=$1`, [per.id]);
    for (const e of emps) {
      if (iso(e.fecha_ingreso) > fin) continue;
      const esPod = e.puesto === "podologo";
      const temporada = [1.0, 0.85, 0.9, 1.0, 1.08, 1.1, 1.05, 0.95][Math.round((d(m) - d("2025-12-01")) / (30.4 * 864e5))] ?? 1;
      const citas = esPod ? Math.round(entre(85, 135) * temporada) : 0;
      const serv = esPod ? r2(citas * entre(430, 520)) : 0, prod = r2(entre(esPod ? 9 : 14, esPod ? 22 : 30) * 100 * temporada);
      const cs = r2(serv * e.pct.s / 100), cp = r2(prod * e.pct.p / 100);
      const r = await db.query(`insert into piefirme.comisiones_calculadas (organizacion_id, periodo_id, empleado_id, sede_id, citas, ingreso_servicios, venta_productos, ingreso_planes, base_comisionable, esquema_id, comision_servicios, comision_productos, comision_planes, ajustes, viatico, piso_aplicado, comision_total, quejas_periodo, estado)
        values ($1,$2,$3,$4,$5,$6,$7,0,$8,$9,$10,$11,0,0,0,false,$12,$13,'cerrado')
        on conflict (periodo_id, empleado_id) do update set citas=excluded.citas, ingreso_servicios=excluded.ingreso_servicios, venta_productos=excluded.venta_productos, base_comisionable=excluded.base_comisionable,
          comision_servicios=excluded.comision_servicios, comision_productos=excluded.comision_productos, comision_total=excluded.comision_total, estado='cerrado' returning id, comision_total`,
        [ORG, per.id, e.id, e.sede_id, citas, serv, prod, r2(serv + prod), esquemas[e.id]?.id ?? null, cs, cp, r2(cs + cp), azar() < 0.1 ? 1 : 0]);
      comisionDe[`${e.id}|${m.slice(0, 7)}`] = r.rows[0];
    }
    await db.query(`update piefirme.periodos_comision set estado='cerrado', cerrado_en=($2::date + 3)::timestamptz where id=$1`, [per.id, fin]);
  }

  // ── nómina quincenal dic-2025 → ago-2026 y 1–15 nov 2026, con recibo firmado ──
  const quincenas = [];
  for (let m = "2025-12-01"; m < "2026-09-01"; m = masMeses(m, 1)) quincenas.push([m, masDias(m, 14)], [masDias(m, 15), masDias(masMeses(m, 1), -1)]);
  quincenas.push(["2026-11-01", "2026-11-15"]);
  for (const [desde, hasta] of quincenas) {
    let per = (await db.query(`select id, estado from piefirme.periodos_nomina where organizacion_id=$1 and periodicidad='quincenal' and desde=$2 and hasta=$3`, [ORG, desde, hasta])).rows[0];
    if (!per) per = (await db.query(`insert into piefirme.periodos_nomina (organizacion_id, periodicidad, desde, hasta, fecha_pago, estado) values ($1,'quincenal',$2,$3,$3,'creado') returning id, estado`, [ORG, desde, hasta])).rows[0];
    else if (["autorizada", "pagada"].includes(per.estado)) continue;   // no se tocan nóminas cerradas que ya existían
    const segunda = desde.slice(8, 10) === "16";
    for (const e of emps) {
      if (iso(e.fecha_ingreso) > hasta) continue;
      const hon = e.esquema_contratacion === "honorarios";
      const sal = sueldoEn(e, desde), bono = e.puesto === "podologo" ? 0 : 400;
      const com = segunda ? comisionDe[`${e.id}|${masMeses(desde.slice(0, 8) + "01", -1).slice(0, 7)}`] : null;
      const comision = com ? Number(com.comision_total) : 0;
      const percep = r2(sal + bono + comision);
      const imss = hon ? 0 : r2(sal * 0.0275), isr = hon ? r2(percep * 0.0125) : r2(Math.max(0, (percep - 4000) * 0.11));
      await db.query(`insert into piefirme.prenomina (organizacion_id, periodo_id, empleado_id, sede_id, esquema_contratacion, dias_trabajados, salario_periodo, comision, comisiones_ids, bono, subsidio, desc_incidencias, imss, isr, otras_deducciones, cfdi_estado, recibo_firmado, firmado_en, notas)
        values ($1,$2,$3,$4,$5,15,$6,$7,$8,$9,0,0,$10,$11,0,$12,true,($13::date + 1)::timestamptz,'[semilla-rh]')
        on conflict (periodo_id, empleado_id) do nothing`,
        [ORG, per.id, e.id, e.sede_id, e.esquema_contratacion, sal, comision, com ? [com.id] : [], bono, imss, isr, hon ? "no_aplica" : "timbrado", hasta]);
    }
    await db.query(`update piefirme.periodos_nomina set estado='pagada', autorizado_en=($2::date)::timestamptz, pagado_en=($2::date)::timestamptz where id=$1`, [per.id, hasta]);
  }

  await db.query("commit");
  console.log(`Listo: 12 expedientes completos en QA (${quincenas.length} quincenas, 8 meses de comisiones nuevas).`);
} catch (err) {
  await db.query("rollback");
  console.error("ERROR (se deshizo la transacción; los archivos subidos a Storage se reemplazan en la siguiente corrida):", err.message);
  process.exitCode = 1;
} finally {
  await navegador.close();
  await db.end();
}
