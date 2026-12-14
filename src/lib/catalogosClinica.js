// Catálogos de la clínica que alimentan combos (migración 422): talla y color de producto, y cualquier otro de catalogos_clinica.
// Se leen con la RPC catalogo_valores (sirve también al inventarista de la app /inv/) y se guardan en memoria y en localStorage
// para que el combo funcione sin señal. Lógica pura aparte (opcionesCombo) para probarla sin red.
import { useEffect, useState } from 'react'
import { rpc } from './api.js'

import { CAT_TALLA, CAT_COLOR, CAT_ZONA, RESPALDO, opcionesCombo, valorDelCatalogo } from './catalogosClinicaPuro.js'
export { CAT_TALLA, CAT_COLOR, CAT_ZONA, RESPALDO, opcionesCombo, valorDelCatalogo }

const memoria = new Map()
const clave = c => `pf-cat-${c}`
function deLocal(c) { try { const v = JSON.parse(localStorage.getItem(clave(c)) ?? 'null'); return Array.isArray(v) && v.length ? v : null } catch { return null } }

export async function cargarCatalogo(catalogo, { forzar = false } = {}) {
  if (!forzar && memoria.has(catalogo)) return memoria.get(catalogo)
  const r = await rpc('catalogo_valores', { p_catalogo: catalogo }).catch(e => ({ error: e }))
  const lista = !r.error && Array.isArray(r.data) && r.data.length ? r.data : (deLocal(catalogo) ?? RESPALDO[catalogo] ?? [])
  if (!r.error && Array.isArray(r.data) && r.data.length) { try { localStorage.setItem(clave(catalogo), JSON.stringify(r.data)) } catch { /* sin espacio */ } }
  memoria.set(catalogo, lista)
  return lista
}
export const olvidarCatalogo = c => memoria.delete(c)

/** Valores de un catálogo de la clínica para un combo. */
export function useCatalogoClinica(catalogo) {
  const [lista, setLista] = useState(() => memoria.get(catalogo) ?? deLocal(catalogo) ?? RESPALDO[catalogo] ?? [])
  useEffect(() => { let vivo = true; cargarCatalogo(catalogo).then(l => vivo && setLista(l)); return () => { vivo = false } }, [catalogo])
  return lista
}
