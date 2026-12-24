-- 614 · Catálogo y Consulta completa lentos (se cortaban a los 8 s con varias consultas a la vez; pedido del dueño, 2026-12-24).
-- Las MISMAS reglas de acceso, evaluadas una vez por consulta y no renglón por renglón (misma idea que la 392):
--   · org_id(), rol(), es_supervisor(), es_admin() van envueltas en (select …).
--   · puede_sede(sede_id) → sede_id contra sedes_visibles(), que se arma llamando a puede_sede() una vez por sucursal: vale la regla que tenga cada base.
--   · ve_costos() en prp_productos y prp_inventario, también una sola vez.
-- Solo políticas SELECT; no cambia ninguna de escritura. Se reescribe lo que haya en la base (repo y desarrollo no son idénticos). Repetible.
set search_path = piefirme, piefirme_app, extensions;

create or replace function piefirme_app.sedes_visibles() returns uuid[]
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select coalesce(array_agg(s.id), '{}'::uuid[]) from piefirme.sedes s where s.organizacion_id = piefirme_app.org_id() and piefirme_app.puede_sede(s.id)
$$;
revoke all on function piefirme_app.sedes_visibles() from public, anon;
grant execute on function piefirme_app.sedes_visibles() to authenticated, service_role;

do $do$
declare r record; v_q text; v_antes text := current_setting('search_path');
begin
  perform set_config('search_path', 'pg_catalog', true);   -- para que las definiciones salgan con el esquema escrito
  for r in select tablename, policyname, qual from pg_catalog.pg_policies
            where schemaname = 'piefirme' and cmd = 'SELECT' and qual is not null
              and tablename in ('productos', 'inventario_sede', 'proveedor_productos', 'proveedores', 'precios', 'compras_documentos', 'compras_renglones', 'movimientos_inventario') loop
    v_q := regexp_replace(r.qual, '(?<!SELECT )piefirme_app\.(org_id|rol|es_supervisor|es_admin)\(\)', '(select piefirme_app.\1())', 'g');
    v_q := regexp_replace(v_q, 'piefirme_app\.puede_sede\(sede_id\)', '(sede_id = any ((select piefirme_app.sedes_visibles())::uuid[]))', 'g');
    if v_q <> r.qual then execute format('alter policy %I on piefirme.%I using (%s)', r.policyname, r.tablename, v_q); end if;
  end loop;
  for r in select c.relname, pg_catalog.pg_get_viewdef(c.oid) as def from pg_catalog.pg_class c
            where c.relnamespace = 'piefirme'::regnamespace and c.relkind = 'v' and c.relname in ('prp_productos', 'prp_inventario') loop
    v_q := regexp_replace(r.def, '(?<!SELECT )piefirme_app\.ve_costos\(\)', '(select piefirme_app.ve_costos())', 'g');
    if v_q <> r.def then execute format('create or replace view piefirme.%I with (security_invoker = true) as %s', r.relname, v_q); end if;
  end loop;
  perform set_config('search_path', v_antes, true);
end $do$;

notify pgrst, 'reload schema';
