-- 460 · Inventario móvil: la SUPERVISORA (y Administración) elige la sucursal en la que trabaja hoy (pedido del dueño, 2026-12-16).
--   Quien visita varias sucursales no necesita un usuario por sucursal: elige en el combo cuál es la de hoy y todo lo demás de la captura móvil
--   (buscar por código, contar, dar de alta un producto nuevo, ver su resumen) se hace en ESA sucursal. Cada sucursal lleva su propia zona
--   «Móvil · <nombre>» dentro de su conteo inicial. El inventarista sigue con la sucursal que Administración le asignó (no puede cambiarla).
--   · invm_sedes_trabajo(): sucursales entre las que puede elegir (administrador: todas; supervisor: las de su perfil o todas si no tiene restricción) y la actual.
--   · invm_elegir_sede(p_sede): fija la sucursal de trabajo (perfiles.inv_sede_id, lo que ya lee invm_ctx).
create or replace function piefirme.invm_sedes_trabajo() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('administrador', 'supervisor') then return jsonb_build_object('puede_elegir', false, 'sedes', '[]'::jsonb, 'actual', null); end if;
  return jsonb_build_object('puede_elegir', true, 'actual', p.inv_sede_id,
    'sedes', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre,
          'conteo_abierto', exists (select 1 from piefirme.conteos_fisicos c where c.sede_id = s.id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado'))) order by s.nombre)
        from piefirme.sedes s where s.organizacion_id = p.organizacion_id and (p.rol::text = 'administrador' or coalesce(cardinality(p.sedes), 0) = 0 or s.id = any (p.sedes))), '[]'::jsonb));
end $$;

create or replace function piefirme.invm_elegir_sede(p_sede uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('administrador', 'supervisor') then raise exception 'tu cuenta usa la sucursal que Administración te asignó' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.sedes s where s.id = p_sede and s.organizacion_id = p.organizacion_id
                   and (p.rol::text = 'administrador' or coalesce(cardinality(p.sedes), 0) = 0 or s.id = any (p.sedes))) then
    raise exception 'esa sucursal no está entre las tuyas' using errcode = '42501';
  end if;
  update piefirme.perfiles set inv_sede_id = p_sede where id = p.id;
  return jsonb_build_object('ok', true, 'sede', p_sede, 'sede_nombre', (select nombre from piefirme.sedes where id = p_sede));
end $$;

revoke all on function piefirme.invm_sedes_trabajo() from public, anon;
revoke all on function piefirme.invm_elegir_sede(uuid) from public, anon;
grant execute on function piefirme.invm_sedes_trabajo(), piefirme.invm_elegir_sede(uuid) to authenticated;
notify pgrst, 'reload schema';
