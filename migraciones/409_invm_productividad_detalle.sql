-- 409 · «Mi ritmo» / Productividad: al tocar un indicador, una hora o una persona se ve QUÉ productos se capturaron
-- (nombre, código, piezas, precio, hora, quién, fotos e inconsistencias). Pedido del dueño, 2026-12-12.
-- Misma visibilidad que invm_productividad (395): quien captura ve lo suyo y lo de su sucursal; Administración y supervisión, todo.
-- No devuelve la existencia del sistema (respeta el conteo a ciegas).

create or replace function piefirme.invm_productividad_detalle(p_dia date default null, p_sede uuid default null, p_alcance text default 'yo',
                                                                p_hora int default null, p_perfil uuid default null, p_solo_inconsistencia boolean default false,
                                                                p_solo_nuevos boolean default false) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid; v_tz text; v_dia date; v_yo uuid := auth.uid(); v_admin boolean; v_sede uuid := p_sede; v_rol text; v_hoy date;
begin
  select organizacion_id, rol::text into v_org, v_rol from piefirme.perfiles where id = v_yo and activo;
  if v_org is null then raise exception 'sin perfil activo' using errcode = '42501'; end if;
  v_admin := v_rol in ('administrador', 'supervisor');
  if not v_admin then
    select inv_sede_id into v_sede from piefirme.perfiles where id = v_yo;
    if v_sede is null then raise exception 'Administración todavía no te asigna la sucursal del inventario inicial' using errcode = 'PF409'; end if;
  end if;
  v_tz := piefirme_app.zona_org(v_org);
  v_dia := coalesce(p_dia, piefirme_app.hoy_org(v_org));
  v_hoy := piefirme_app.hoy_org(v_org);
  return coalesce((select jsonb_agg(x order by x->>'hora_exacta' desc) from (
    select jsonb_build_object(
             'id', k.id, 'producto_id', k.producto_id, 'producto', pr.nombre, 'codigo', coalesce(pr.codigo_barras, pr.sku), 'sku', pr.sku,
             'talla', pr.talla, 'color', pr.color, 'marca', pr.marca, 'nuevo', pr.estado = 'provisional',
             'cantidad', k.cantidad, 'precio_capturado', k.precio_observado,
             'precio_lista', (select pc.precio from piefirme.precios pc where pc.producto_id = pr.id and pc.item_tipo = 'producto' and pc.sede_id is null
                               and pc.vigente_desde <= v_hoy and (pc.vigente_hasta is null or pc.vigente_hasta >= v_hoy) order by pc.vigente_desde desc limit 1),
             'hora_exacta', k.creado_en, 'actualizado_en', k.actualizado_en,
             'persona', coalesce(pf.nombre, '—'), 'sede', s.nombre,
             'foto_path', coalesce(k.foto_path, pr.provisional_foto_path), 'foto_atras_path', coalesce(k.foto_atras_path, pr.provisional_foto_atras_path),
             'con_inconsistencia', k.con_inconsistencia, 'inconsistencias', k.inconsistencias) x
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.sedes s on s.id = k.sede_id
      left join piefirme.perfiles pf on pf.id = k.creado_por
     where k.organizacion_id = v_org and (k.creado_en at time zone v_tz)::date = v_dia
       and (v_sede is null or k.sede_id = v_sede)
       and k.zona_id in (select z.id from piefirme.conteo_zonas z where z.organizacion_id = v_org and z.nombre like 'Móvil · %')
       and (case when p_alcance = 'yo' or (not v_admin and p_alcance <> 'sucursal') then k.creado_por = v_yo else true end)
       and (p_perfil is null or k.creado_por = p_perfil)
       and (p_hora is null or extract(hour from k.creado_en at time zone v_tz)::int = p_hora)
       and (not p_solo_inconsistencia or k.con_inconsistencia)
       and (not p_solo_nuevos or pr.estado = 'provisional')
     order by k.creado_en desc
     limit 1000) t), '[]'::jsonb);
end $$;
revoke all on function piefirme.invm_productividad_detalle(date, uuid, text, int, uuid, boolean, boolean) from public, anon;
grant execute on function piefirme.invm_productividad_detalle(date, uuid, text, int, uuid, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';
