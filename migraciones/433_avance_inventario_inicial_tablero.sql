-- 433 · Tablero de avance del inventario inicial (pedido del dueño, 2026-12-14): lo que el móvil muestra en «Avance», en escritorio y con
-- gráficas, para que dueños, gerente y supervisora vean cómo va la captura que hacen los operarios con el celular.
-- inv_avance_tablero() devuelve el agregado YA SUMADO en el servidor (no baja capturas una por una):
--   sedes : por sucursal → estado del conteo, catálogo, productos contados, piezas, monto a precio de venta, con foto, nuevos, inconsistencias,
--           precios por aprobar, personas, primera y última captura.
--   serie : por sucursal × persona × día × hora (hora local de la clínica) → capturas, productos, piezas, monto, con foto, nuevos.
-- Monto = piezas × precio que capturó la sucursal; si no capturó precio, el del catálogo; si tampoco hay, 0 (se cuenta aparte «sin precio»).
-- Solo administrador y supervisor (el supervisor ve únicamente sus sucursales). Sin costos.

create or replace function piefirme.inv_avance_tablero() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_tz text; v_sedes uuid[];
begin
  if v_rol not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  v_tz := piefirme_app.zona_org(v_org);
  if v_rol = 'supervisor' then select coalesce(sedes, '{}') into v_sedes from piefirme.perfiles where id = auth.uid(); end if;
  return (
    with conteos as (
      select distinct on (c.sede_id) c.* from piefirme.conteos_fisicos c
       where c.organizacion_id = v_org and c.tipo = 'inicial' and c.estado <> 'cancelado'
       order by c.sede_id, (c.estado in ('borrador', 'capturado')) desc, c.created_at desc),
    caps as (
      select k.*, c.estado as conteo_estado, coalesce(k.actualizado_por, k.creado_por) as persona_id,
             (coalesce(k.creado_en, k.actualizado_en) at time zone v_tz) as hora_local,
             coalesce(nullif(k.precio_observado, 0), piefirme_app.producto_precio_catalogo(k.producto_id)) as precio_venta,
             p.estado = 'provisional' or p.provisional_conteo_id = k.conteo_id as nuevo
        from piefirme.conteo_capturas k join conteos c on c.id = k.conteo_id join piefirme.productos p on p.id = k.producto_id
       where k.organizacion_id = v_org and (v_sedes is null or k.sede_id = any (v_sedes))),
    sedes as (
      select s.id, s.nombre, c.id as conteo_id, c.estado, c.captura_cerrada_en
        from piefirme.sedes s left join conteos c on c.sede_id = s.id
       where s.organizacion_id = v_org and s.activa and (v_sedes is null or s.id = any (v_sedes)))
    select jsonb_build_object(
      'generado', now(), 'zona', v_tz,
      'catalogo', (select count(*) from piefirme.productos p where p.organizacion_id = v_org and p.estado not in ('provisional', 'pausado')),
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
          'precios_pendientes', (select count(*) from piefirme.inv_precios_observados o where o.conteo_id = s.conteo_id and o.estado = 'pendiente'),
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
