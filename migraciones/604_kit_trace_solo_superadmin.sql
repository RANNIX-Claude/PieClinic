-- 604 · KIT TRACE · acceso SOLO del Superadministrador por ahora (decisión del dueño, 2026-12-24).
-- Kit Trace es parte del sistema de Podólogos (mismo repositorio y misma base). En esta etapa únicamente el Superadministrador
-- (es_rannix()) accede a todo el proceso. La matriz por rol de 601 se conserva y se activa poniendo solo_superadmin = false.
-- Depende de: 600, 601 y es_rannix() (001/480).
set search_path = piefirme, piefirme_app, extensions;

create table if not exists piefirme.kit_config (
  organizacion_id  uuid primary key references piefirme.organizaciones(id) on delete cascade,
  solo_superadmin  boolean not null default true,
  updated_at       timestamptz not null default now()
);
alter table piefirme.kit_config enable row level security;
drop policy if exists kit_config_ver on piefirme.kit_config;
create policy kit_config_ver on piefirme.kit_config for select to authenticated using (organizacion_id = (select piefirme_app.org_id()));
revoke all on piefirme.kit_config from anon;
grant select on piefirme.kit_config to authenticated;

create or replace function piefirme_app.kit_exigir(p_accion text, p_sede uuid default null) returns uuid
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_ok boolean;
begin
  if auth.uid() is null or v_org is null or not piefirme_app.org_activa() then raise exception 'sin sesión válida' using errcode = 'PF401'; end if;
  v_ok := case p_accion
    when 'configurar' then v_rol = 'administrador'
    when 'armar'      then v_rol in ('administrador', 'supervisor', 'encargado', 'operario')
    when 'recibir'    then v_rol in ('administrador', 'supervisor', 'encargado', 'operario', 'podologo')
    when 'usar'       then v_rol in ('administrador', 'encargado', 'podologo')
    when 'cobrar'     then v_rol in ('administrador', 'encargado', 'operario')
    when 'arqueo'     then v_rol in ('administrador', 'supervisor')
    when 'revisar'    then v_rol in ('administrador', 'supervisor')
    when 'ver'        then v_rol in ('administrador', 'supervisor', 'encargado', 'operario', 'podologo')
    else false end;
  -- Por ahora todo Kit Trace es solo del Superadministrador (es_rannix). Para abrirlo a los demás roles: update piefirme.kit_config set solo_superadmin = false.
  if coalesce((select c.solo_superadmin from piefirme.kit_config c where c.organizacion_id = v_org), true) then v_ok := coalesce(piefirme_app.es_rannix(), false); end if;
  if not coalesce(v_ok, false) then raise exception 'su rol no puede realizar esta operación de Kit Trace (%)', p_accion using errcode = 'PF403'; end if;
  if p_sede is not null then
    if not exists (select 1 from piefirme.sedes s where s.id = p_sede and s.organizacion_id = v_org) or not piefirme_app.puede_sede(p_sede) then
      raise exception 'sucursal no permitida' using errcode = 'PF403';
    end if;
  end if;
  return v_org;
end $$;
