// Cliente mínimo con la forma de pg.Client sobre la API de administración de Supabase (sin contraseña de la base), para el ambiente de desarrollo.
// Cada query corre sola (sin transacción): begin/commit/rollback/savepoint son no-ops, y `piefirme.` se reescribe a `pieclinic.`.
// Úsese solo con scripts idempotentes; la corrida en seco (--aplicar ausente) NO es posible aquí.
import { cargarEnv } from "./env.mjs";
const REF = "esximvxedczymlueyzfb";
const lit = (v) => v === null || v === undefined ? "null" : typeof v === "number" || typeof v === "boolean" ? String(v) : v instanceof Date ? `'${v.toISOString()}'` : `'${String(v).replace(/'/g, "''")}'`;
export async function conectarApi() {
  const tok = cargarEnv().SB_TOKEN;
  if (!tok) throw new Error("falta SB_TOKEN en .env.local");
  return {
    async query(texto, params = []) {
      if (/^\s*(begin|commit|rollback|savepoint|release)\b/i.test(texto)) return { rows: [] };
      const q = texto.replace(/piefirme(_app)?\./g, (m, a) => `pieclinic${a || ""}.`).replace(/\$(\d+)/g, (_, i) => lit(params[Number(i) - 1]));
      const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ query: q }) });
      const t = await r.text();
      if (!r.ok) { const e = new Error(t.slice(0, 600)); e.code = (t.match(/\b(23\d{3}|42\d{3})\b/) || [])[1]; throw e; }
      const rows = JSON.parse(t);
      return { rows: Array.isArray(rows) ? rows : [] };
    },
    async end() {},
  };
}
