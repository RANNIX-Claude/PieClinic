-- 406 · Inventario inicial móvil: RESUMEN de lo capturado (pedido del dueño, 2026-12-12).
--   · Inventarista: su propio resumen (productos, piezas, con foto, nuevos, importe, por fabricante y por línea) de lo que ha contado.
--   · Administración / supervisión: el mismo resumen de la sucursal que elijan (o de todas), más el avance POR PERSONA
--     (cuántos productos y piezas lleva cada quien, cuándo capturó por última vez). El supervisor solo ve las sucursales de su perfil.
--   · Sin costos. Solo lectura: autorizar sigue siendo inventario_inicial_aplicar / inventario_inicial_aplicar_producto (solo Administración).
create or replace function piefirme.invm_resumen(p_sede uuid default null) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_rol text := piefirme_app.rol()::text; v_org uuid := piefirme_app.org_id(); v_sedes uuid[]; v_zona uuid; c jsonb; res jsonb;
begin
  if v_rol = 'inventarista' then
    c := piefirme_app.invm_ctx(false); v_zona := (c->>'zona')::uuid; v_org := (c->>'org')::uuid;
    if v_zona is null then return jsonb_build_object('productos', 0, 'piezas', 0, 'con_foto', 0, 'nuevos', 0, 'importe', 0, 'aplicados', 0,
      'por_marca', '[]'::jsonb, 'por_linea', '[]'::jsonb, 'por_persona', '[]'::jsonb); end if;
  elsif v_rol in ('administrador', 'supervisor') then
    if v_rol = 'supervisor' then select coalesce(sedes, '{}') into v_sedes from piefirme.perfiles where id = auth.uid(); end if;
  else
    raise exception 'sin permiso para ver el resumen del inventario inicial' using errcode = '42501';
  end if;

  with base as (
    select k.producto_id, k.cantidad, k.foto_path, k.precio_observado, k.creado_por, k.actualizado_en,
           coalesce(nullif(btrim(pr.marca), ''), 'Sin fabricante') as marca,
           case when pr.categoria is null or btrim(pr.categoria) = '' or pr.categoria = 'Por clasificar' then 'Sin clasificar' else pr.categoria end as linea,
           pr.estado = 'provisional' as nuevo, cf.estado not in ('borrador', 'capturado') as aplicado
      from piefirme.conteo_capturas k
      join piefirme.productos pr on pr.id = k.producto_id
      join piefirme.conteos_fisicos cf on cf.id = k.conteo_id and cf.tipo = 'inicial'
     where k.organizacion_id = v_org
       and ((v_rol = 'inventarista' and k.zona_id = v_zona)
         or (v_rol <> 'inventarista' and (p_sede is null or k.sede_id = p_sede) and (v_sedes is null or k.sede_id = any (v_sedes))))
  )
  select jsonb_build_object(
    'productos', (select count(distinct producto_id) from base),
    'piezas', coalesce((select sum(cantidad) from base), 0),
    'con_foto', (select count(distinct producto_id) from base where foto_path is not null),
    'nuevos', (select count(distinct producto_id) from base where nuevo),
    'aplicados', (select count(distinct producto_id) from base where aplicado),
    'importe', coalesce((select sum(cantidad * precio_observado) from base where precio_observado is not null), 0),
    'por_marca', coalesce((select jsonb_agg(jsonb_build_object('nombre', marca, 'productos', n, 'piezas', pz) order by n desc, marca)
                             from (select marca, count(distinct producto_id) n, sum(cantidad) pz from base group by marca) t), '[]'::jsonb),
    'por_linea', coalesce((select jsonb_agg(jsonb_build_object('nombre', linea, 'productos', n, 'piezas', pz) order by n desc, linea)
                             from (select linea, count(distinct producto_id) n, sum(cantidad) pz from base group by linea) t), '[]'::jsonb),
    'por_persona', case when v_rol = 'inventarista' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('persona', coalesce(pf.nombre, '—'), 'persona_id', t.creado_por,
                              'productos', t.n, 'piezas', t.pz, 'con_foto', t.fotos, 'nuevos', t.nuevos, 'ultima', t.ultima) order by t.ultima desc)
                             from (select creado_por, count(distinct producto_id) n, sum(cantidad) pz, count(distinct producto_id) filter (where foto_path is not null) fotos,
                                          count(distinct producto_id) filter (where nuevo) nuevos, max(actualizado_en) ultima from base group by creado_por) t
                             left join piefirme.perfiles pf on pf.id = t.creado_por), '[]'::jsonb) end
  ) into res;
  return res;
end $$;
revoke all on function piefirme.invm_resumen(uuid) from public, anon;
grant execute on function piefirme.invm_resumen(uuid) to authenticated;
notify pgrst, 'reload schema';
