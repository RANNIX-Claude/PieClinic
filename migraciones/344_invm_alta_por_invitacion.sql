-- 344: el rol «inventarista» se da de alta desde Usuarios › Invitar, con su sucursal (una sola).
-- Un disparador fija perfiles.inv_sede_id = la única sede del perfil, así sirve igual al aceptar la invitación que al editar sedes/rol.
create or replace function piefirme.invitacion_crear(p_email text, p_rol piefirme.rol_usuario, p_sedes uuid[] default '{}', p_nombre text default null)
returns jsonb language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_email text := lower(trim(p_email)); v_tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id uuid;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then raise exception 'Solo Administración de una clínica activa'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Correo inválido'; end if;
  if exists (select 1 from piefirme.perfiles where lower(email) = v_email) then raise exception 'Ese correo ya tiene una cuenta (una cuenta pertenece a una sola clínica)'; end if;
  if p_rol::text = 'inventarista' and coalesce(cardinality(p_sedes), 0) <> 1 then raise exception 'El inventarista cuenta en UNA sola sucursal: elige exactamente una'; end if;
  if exists (select 1 from unnest(p_sedes) s where not exists (select 1 from piefirme.sedes x where x.id = s and x.organizacion_id = v_org)) then raise exception 'Sede de otra clínica'; end if;
  update piefirme.invitaciones set estado = 'expirada' where organizacion_id = v_org and email = v_email and estado = 'pendiente' and expira_en < now();
  insert into piefirme.invitaciones (organizacion_id, email, nombre, rol, sedes, token_hash, invitado_por)
  values (v_org, v_email, p_nombre, p_rol, coalesce(p_sedes, '{}'), encode(sha256(convert_to(v_tok, 'UTF8')), 'hex'), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_tok, 'expira_en', (select expira_en from piefirme.invitaciones where id = v_id));
end $$;

create or replace function piefirme_app.inv_sede_desde_sedes() returns trigger language plpgsql security definer set search_path = piefirme, piefirme_app, pg_temp as $$
begin
  if new.rol::text = 'inventarista' and cardinality(coalesce(new.sedes, '{}')) = 1 then new.inv_sede_id := new.sedes[1]; end if;
  return new;
end $$;
drop trigger if exists t_inv_sede on piefirme.perfiles;
create trigger t_inv_sede before insert or update of rol, sedes on piefirme.perfiles for each row execute function piefirme_app.inv_sede_desde_sedes();

notify pgrst, 'reload schema';
