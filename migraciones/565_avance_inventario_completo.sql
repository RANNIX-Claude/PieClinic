-- 565 · El tablero de avance del inventario inicial muestra TODO lo capturado (falla reportada por el dueño, 2026-12-24).
-- Antes tomaba un solo conteo por sucursal, el abierto más reciente: al abrirse la captura complementaria (520) desaparecía lo ya
-- autorizado (Centenario: las 417 capturas de María). Ahora suma el inventario inicial vigente y sus complementarias.
-- La captura cuenta para quien la HIZO, no para quien la corrigió. Nuevos: productos_distintos (sin repetir entre sucursales) y
-- complemento_pendientes por sucursal. Solo lectura: no cambia capturas ni existencias.

create or replace function piefirme.inv_avance_tablero() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_tz text; v_sedes uuid[];
begin
  if v_rol not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  v_tz := piefirme_app.zona_org(v_org);
  if v_rol = 'supervisor' then select coalesce(sedes, '{}') into v_sedes from piefirme.perfiles where id = auth.uid(); end if;
  return (
    with principal as (
      select distinct on (c.sede_id) c.* from piefirme.conteos_fisicos c
       where c.organizacion_id = v_org and c.tipo = 'inicial' and c.estado <> 'cancelado' and not c.complemento
       order by c.sede_id, c.created_at desc),
    conteos as (
      select c.id, c.sede_id, c.estado, c.complemento from piefirme.conteos_fisicos c left join principal x on x.sede_id = c.sede_id
       where c.organizacion_id = v_org and c.tipo = 'inicial' and c.estado <> 'cancelado'
         and (c.id = x.id or (c.complemento and (x.id is null or c.created_at >= x.created_at)))),
    caps as (
      select k.*, c.estado as conteo_estado, c.complemento as es_complemento, coalesce(k.creado_por, k.actualizado_por) as persona_id,
             (coalesce(k.creado_en, k.actualizado_en) at time zone v_tz) as hora_local,
             coalesce(nullif(k.precio_observado, 0), piefirme_app.producto_precio_catalogo(k.producto_id)) as precio_venta,
             p.estado = 'provisional' or p.provisional_conteo_id = k.conteo_id as nuevo
        from piefirme.conteo_capturas k join conteos c on c.id = k.conteo_id join piefirme.productos p on p.id = k.producto_id
       where k.organizacion_id = v_org and (v_sedes is null or k.sede_id = any (v_sedes))),
    sedes as (
      select s.id, s.nombre, c.id as conteo_id, c.estado, c.captura_cerrada_en
        from piefirme.sedes s left join principal c on c.sede_id = s.id
       where s.organizacion_id = v_org and s.activa and (v_sedes is null or s.id = any (v_sedes)))
    select jsonb_build_object(
      'generado', now(), 'zona', v_tz,
      'catalogo', (select count(*) from piefirme.productos p where p.organizacion_id = v_org and p.estado not in ('provisional', 'pausado')),
      'productos_distintos', (select count(distinct k.producto_id) from caps k),
      'sedes', coalesce((select jsonb_agg(jsonb_build_object(
          'sede_id', s.id, 'sede', s.nombre, 'conteo_id', s.conteo_id, 'estado', s.estado, 'captura_cerrada_en', s.captura_cerrada_en,
          'productos', (select count(distinct k.producto_id) from caps k where k.sede_id = s.id),
          'capturas', (select count(*) from caps k where k.sede_id = s.id),
          'piezas', (select coalesce(sum(k.cantidad), 0) from caps k where k.sede_id = s.id),
          'monto', (select coalesce(sum(k.cantidad * coalesce(k.precio_venta, 0)), 0) from caps k where k.sede_id = s.id),
          'sin_precio', (select count(*) from caps k where k.sede_id = s.id and k.precio_venta is null),
          'con_foto', (select count(*) from caps k where k.sede_id = s.id and k.foto_path is not null),
          'con_foto_atras', (select count(*) from caps k where k.sede_id = s.id and k.foto_atras_path is not null),
          'nuevos', (select count(*) from caps k where k.sede_id = s.id and k.nuevo),
          'con_inconsistencia', (select count(*) from caps k where k.sede_id = s.id and k.con_inconsistencia),
          'precios_pendientes', (select count(*) from piefirme.inv_precios_observados o join conteos c on c.id = o.conteo_id where c.sede_id = s.id and o.estado = 'pendiente'),
          'complemento_pendientes', (select count(*) from caps k where k.sede_id = s.id and k.es_complemento and k.conteo_estado in ('borrador', 'capturado')),
          'personas', (select count(distinct k.persona_id) from caps k where k.sede_id = s.id),
          'primera', (select min(k.hora_local) from caps k where k.sede_id = s.id),
          'ultima', (select max(k.hora_local) from caps k where k.sede_id = s.id)
        ) order by s.nombre) from sedes s), '[]'::jsonb),
      'serie', coalesce((select jsonb_agg(x) from (
          select k.sede_id, k.persona_id, coalesce(pf.nombre, 'Sin nombre') as persona,
                 k.hora_local::date as dia, extract(hour from k.hora_local)::int as hora,
                 count(*) as capturas, count(distinct k.producto_id) as productos, coalesce(sum(k.cantidad), 0) as piezas,
                 coalesce(sum(k.cantidad * coalesce(k.precio_venta, 0)), 0) as monto,
                 count(*) filter (where k.foto_path is not null) as con_foto, count(*) filter (where k.nuevo) as nuevos,
                 count(*) filter (where k.con_inconsistencia) as con_inconsistencia
            from caps k left join piefirme.perfiles pf on pf.id = k.persona_id
           group by 1, 2, 3, 4, 5 order by 4, 5) x), '[]'::jsonb)
    ));
end $$;
revoke all on function piefirme.inv_avance_tablero() from public, anon;
grant execute on function piefirme.inv_avance_tablero() to authenticated;
notify pgrst, 'reload schema';
