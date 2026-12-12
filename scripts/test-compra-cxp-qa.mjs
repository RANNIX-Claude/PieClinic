// Prueba de la migración 400 en QA, SIEMPRE con ROLLBACK: la compra cargada abre su cuenta por pagar y la compra muestra cómo y cuándo se pagó.
//   node scripts/test-compra-cxp-qa.mjs
// Revisa: cuenta abierta al registrar (importe = total, vence = fecha + días de crédito), sin proveedor no abre, abrir_cuenta_pagar=false no abre,
// abrirla después a una compra ya cargada, no abrir dos veces, y que un pago parcial y luego total se vean en prp_compras_documentos.
import { ambiente, conectar } from "./lib/env.mjs";
const ORG = "00000000-0000-0000-0000-00000000c0de";
const c = await conectar(ambiente("qa"));
let fallas = 0; const ok = (cond, msg) => { console.log(`${cond ? "  ✓" : "  ✖"} ${msg}`); if (!cond) fallas++; };
const err = async (sql, params) => { await c.query("savepoint s"); try { await c.query(sql, params); await c.query("release savepoint s"); return null } catch (e) { await c.query("rollback to savepoint s"); return e.message } };
try {
  await c.query("begin");
  const { rows: [sede] } = await c.query(`select id from piefirme.sedes where organizacion_id = $1 order by created_at limit 1`, [ORG]);
  const { rows: [prov] } = await c.query(`select id, nombre from piefirme.proveedores where organizacion_id = $1 and activo order by nombre limit 1`, [ORG]);
  await c.query(`update piefirme.proveedores set dias_credito = 30 where id = $1`, [prov.id]);
  const { rows: prods } = await c.query(`select id from piefirme.productos where organizacion_id = $1 and estado = 'activo' order by sku limit 2`, [ORG]);
  const { rows: [cta] } = await c.query(`select id from piefirme.cuentas_bancarias where organizacion_id = $1 order by created_at limit 1`, [ORG]);
  const { rows: [adm] } = await c.query(`select id from piefirme.perfiles where rol = 'administrador' and activo and organizacion_id = $1 order by created_at limit 1`, [ORG]);
  await c.query(`set local role postgres; select set_config('request.jwt.claims', json_build_object('sub', '${adm.id}', 'role', 'authenticated')::text, true); set local role authenticated;`);
  const lineas = prods.map((p, i) => ({ producto_id: p.id, descripcion: "prueba cxp " + i, cantidad: 2, costo_unitario: 100, importe: 200 }));
  const doc = (extra) => JSON.stringify({ sede_id: sede.id, proveedor_id: prov.id, fecha: "2026-12-01", folio: "CXP-" + Math.random().toString(36).slice(2, 7), subtotal: 400, iva: 64, total: 464, fuente: "manual", nota: "prueba 400 (rollback)", ...extra });
  const reg = async (extra) => (await c.query(`select piefirme.compra_registrar($1::jsonb, $2::jsonb) r`, [doc(extra), JSON.stringify(lineas)])).rows[0].r;

  const r1 = await reg({});
  const { rows: [cx] } = await c.query(`select importe, iva, fecha_emision, fecha_vencimiento, proveedor_id, compra_documento_id from piefirme.cuentas_por_pagar where id = $1`, [r1.cuenta_pagar_id]);
  ok(!!r1.cuenta_pagar_id && Number(cx.importe) === 464 && Number(cx.iva) === 64, `al registrar se abrió la cuenta por pagar por el total de la factura (${cx?.importe})`);
  ok(String(cx.fecha_vencimiento.toISOString?.() ?? cx.fecha_vencimiento).startsWith("2026-12-31"), `vence a 30 días de crédito del proveedor (${r1.vence})`);
  ok(/ya tiene su cuenta/.test(await err(`select piefirme.compra_abrir_cuenta_pagar($1)`, [r1.documento_id]) ?? ""), "no se abre una segunda cuenta para la misma compra");

  const r2 = await reg({ abrir_cuenta_pagar: false });
  ok(r2.cuenta_pagar_id === null, "con abrir_cuenta_pagar=false (ya pagada de contado) no se abre cuenta");
  const id2 = (await c.query(`select piefirme.compra_abrir_cuenta_pagar($1, '2027-01-15') id`, [r2.documento_id])).rows[0].id;
  const { rows: [cx2] } = await c.query(`select fecha_vencimiento::text v from piefirme.cuentas_por_pagar where id = $1`, [id2]);
  ok(cx2.v === "2027-01-15", "a una compra ya cargada se le abre su cuenta después, con la fecha de vencimiento indicada");

  const r3 = await reg({ proveedor_id: null, proveedor_texto: "Proveedor sin registrar" });
  ok(r3.cuenta_pagar_id === null, "sin proveedor registrado no se abre cuenta");
  ok(/no tiene proveedor/.test(await err(`select piefirme.compra_abrir_cuenta_pagar($1)`, [r3.documento_id]) ?? ""), "y abrirla a mano pide asignar el proveedor");

  const r4 = await reg({ subtotal: 0, iva: 0, total: 0 });
  const { rows: [cx4] } = await c.query(`select importe, iva, concepto from piefirme.cuentas_por_pagar where id = $1`, [r4.cuenta_pagar_id]);
  ok(Number(cx4.importe) === 400 && Number(cx4.iva) === 0 && /sin IVA/.test(cx4.concepto), "sin totales legibles, el importe es la suma de los renglones sin IVA y el concepto lo dice");

  const est = async (id) => (await c.query(`select estado_pago, cxp_pagado, cxp_saldo, ultimo_pago_forma, ultimo_pago_fecha::text f, pagos from piefirme.prp_compras_documentos where id = $1`, [id])).rows[0];
  const e0 = await est(r1.documento_id);
  ok(e0.estado_pago === "programada" && Number(e0.cxp_saldo) === 464, `la compra muestra su estado de pago: ${e0.estado_pago}, saldo ${e0.cxp_saldo}`);
  await c.query(`insert into piefirme.pagos_proveedor (organizacion_id, sede_id, cuenta_pagar_id, fecha, monto, forma_pago, referencia, cuenta_bancaria_id) values ($1, $2, $3, '2026-12-10', 200, 'transferencia', 'SPEI 123', $4)`, [ORG, sede.id, r1.cuenta_pagar_id, cta.id]);
  const e1 = await est(r1.documento_id);
  ok(e1.estado_pago === "parcial" && Number(e1.cxp_saldo) === 264 && e1.ultimo_pago_forma === "transferencia" && e1.f === "2026-12-10", `pago parcial: ${e1.estado_pago}, saldo ${e1.cxp_saldo}, último pago ${e1.ultimo_pago_forma} del ${e1.f}`);
  await c.query(`insert into piefirme.pagos_proveedor (organizacion_id, sede_id, cuenta_pagar_id, fecha, monto, forma_pago, cuenta_bancaria_id) values ($1, $2, $3, '2026-12-11', 264, 'cheque', $4)`, [ORG, sede.id, r1.cuenta_pagar_id, cta.id]);
  const e2 = await est(r1.documento_id);
  ok(e2.estado_pago === "pagada" && Number(e2.cxp_saldo) === 0 && e2.pagos === 2 && e2.ultimo_pago_forma === "cheque", `liquidada: ${e2.estado_pago} en ${e2.pagos} pagos, el último con ${e2.ultimo_pago_forma}`);
  await c.query("reset role");
} catch (e) { console.error("ERROR:", e.message); fallas++; }
finally { await c.query("rollback").catch(() => {}); await c.end(); }
console.log(fallas ? `${fallas} prueba(s) fallaron · ROLLBACK` : "todo bien · ROLLBACK (no quedó nada en QA)");
process.exit(fallas ? 1 : 0);
