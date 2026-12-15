-- 438 · Corregir el precio el MISMO día (reporte del dueño, 2026-12-15, Mentonera abierta I85-UNI): el editor del catálogo guardó $800
-- con vigencia de hoy, pero un segundo «Guardar cambio de precio» ese mismo día fallaba con «vigencia de precio traslapada» (la regla
-- P-068 solo permite una versión por día). Y la tabla de Inventario inicial seguía ofreciendo el $465 que vio el inventarista ANTES
-- del cambio, de modo que al «Validar» se habría regresado el precio a $465.
--   1. precio_corregir_mismo_dia(p_precio_id, p_precio, p_motivo): solo administrador; corrige el monto de una versión que empieza HOY
--      o en el futuro (programada). Las versiones pasadas no se tocan (lo cobrado conserva su precio). Usa el permiso de corrección del
--      trigger (app.precio_correccion, migración 440) y deja antes/después en la bitácora.
--   2. prp_inventario_inicial: el precio que vio el inventarista solo se propone si es POSTERIOR al precio vigente del catálogo; si
--      Administración fijó el precio después de la captura, se ofrece el del catálogo. Mismas columnas y orden que la 425.
create or replace function piefirme_app.precios_antes_actualizar() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.precio_correccion', true), '') = 'on' and new.precio is distinct from old.precio
     and new.vigente_desde is not distinct from old.vigente_desde and new.sede_id is not distinct from old.sede_id
     and new.servicio_id is not distinct from old.servicio_id and new.producto_id is not distinct from old.producto_id
     and new.oferta_id is not distinct from old.oferta_id then
    return new;
  end if;
  if new.precio is distinct from old.precio or new.vigente_desde is distinct from old.vigente_desde
     or new.sede_id is distinct from old.sede_id or new.servicio_id is distinct from old.servicio_id
     or new.producto_id is distinct from old.producto_id or new.oferta_id is distinct from old.oferta_id then
    raise exception 'el precio no se sobrescribe: crea una versión nueva (P-068)' using errcode = 'PF409';
  end if;
  return new;
end $$;

create or replace function piefirme.precio_corregir_mismo_dia(p_precio_id uuid, p_precio numeric, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); r piefirme.precios%rowtype; v_hoy date;
begin
  if not piefirme_app.es_admin() or not piefirme_app.org_activa() then
    raise exception 'solo Administración cambia precios' using errcode = '42501';
  end if;
  if p_precio is null or p_precio < 0 then raise exception 'el precio debe ser cero o mayor' using errcode = '22023'; end if;
  select * into r from piefirme.precios where id = p_precio_id and organizacion_id = v_org for update;
  if not found then raise exception 'esa versión de precio ya no existe' using errcode = 'PF404'; end if;
  v_hoy := piefirme_app.hoy_org(v_org);
  if r.vigente_desde < v_hoy then
    raise exception 'esa versión empezó antes de hoy: crea una versión nueva (lo ya cobrado conserva su precio)' using errcode = 'PF409';
  end if;
  if r.precio = p_precio then return jsonb_build_object('ok', true, 'sin_cambio', true, 'precio', p_precio); end if;
  perform set_config('app.precio_correccion', 'on', true);
  update piefirme.precios set precio = p_precio, motivo = left(coalesce(nullif(btrim(p_motivo), ''), 'Corrección del mismo día'), 200) where id = r.id;
  perform set_config('app.precio_correccion', '', true);
  insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), r.sede_id, 'actualizar', 'precios', r.id::text,
          jsonb_build_object('origen', 'corrección del mismo día', 'antes', r.precio, 'despues', p_precio, 'vigente_desde', r.vigente_desde,
                             'producto_id', r.producto_id, 'servicio_id', r.servicio_id, 'motivo', p_motivo));
  return jsonb_build_object('ok', true, 'antes', r.precio, 'precio', p_precio, 'vigente_desde', r.vigente_desde);
end $$;
revoke all on function piefirme.precio_corregir_mismo_dia(uuid, numeric, text) from public, anon;
grant execute on function piefirme.precio_corregir_mismo_dia(uuid, numeric, text) to authenticated;

create or replace view piefirme.prp_inventario_inicial with (security_invoker = true) as
  select c.organizacion_id, c.sede_id, s.nombre as sede_nombre, c.id as conteo_id, c.folio, c.estado as conteo_estado,
         k.producto_id, p.sku, p.codigo_barras, p.nombre, p.categoria, p.marca, p.estado as producto_estado,
         k.piezas, k.ultima_captura,
         pv.precio as precio_vigente, kp.precio_propuesto,
         coalesce(kp.precio_propuesto, pv.precio) as precio_aplicar,
         round(k.piezas * coalesce(kp.precio_propuesto, pv.precio, 0), 2) as importe,
         coalesce((select sum(i.existencia) from piefirme.inventario_sede i where i.sede_id = c.sede_id and i.producto_id = k.producto_id), 0) as existencia_sistema,
         p.costo_promedio as costo_unitario,
         round(k.piezas * p.costo_promedio, 2) as importe_costo,
         cl.aplicado_en, cl.aplicado_cantidad,
         (cl.aplicado_en is not null and cl.aplicado_cantidad = k.piezas) as aplicado,
         k.capturado_en, k.capturado_por, k.capturas
    from piefirme.conteos_fisicos c
    join piefirme.sedes s on s.id = c.sede_id
    join lateral (
      select x.producto_id, sum(x.cantidad) as piezas, max(x.actualizado_en) as ultima_captura,
             (array_agg(x.precio_observado order by x.actualizado_en desc) filter (where x.precio_observado is not null))[1] as precio_visto,
             max(x.actualizado_en) filter (where x.precio_observado is not null) as precio_visto_en,
             min(x.creado_en) as capturado_en,
             string_agg(distinct coalesce(pf.nombre, '—'), ', ') as capturado_por,
             count(*)::int as capturas
        from piefirme.conteo_capturas x
        left join piefirme.perfiles pf on pf.id = x.creado_por
       where x.conteo_id = c.id group by x.producto_id) k on true
    join piefirme.productos p on p.id = k.producto_id
    left join piefirme.conteo_lineas cl on cl.conteo_id = c.id and cl.producto_id = k.producto_id and cl.lote_id is null
    left join lateral (
      select pr.precio, pr.created_at from piefirme.precios pr
       where pr.producto_id = k.producto_id and pr.item_tipo = 'producto' and pr.sede_id is null
         and pr.vigente_desde <= piefirme_app.hoy_org(c.organizacion_id) and (pr.vigente_hasta is null or pr.vigente_hasta >= piefirme_app.hoy_org(c.organizacion_id))
       order by pr.vigente_desde desc limit 1) pv on true
    cross join lateral (
      select case when pv.created_at is not null and k.precio_visto_en is not null and pv.created_at > k.precio_visto_en then null
                  else k.precio_visto end as precio_propuesto) kp
   where c.tipo = 'inicial' and c.estado in ('borrador', 'capturado', 'autorizado')
     and piefirme_app.ve_costos();

notify pgrst, 'reload schema';
