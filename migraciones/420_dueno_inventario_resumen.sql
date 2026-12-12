-- 420 · Resumen del dueño: inventario agregado en el servidor (antes la pantalla bajaba prp_inventario_analisis completa,
-- fila por fila, y en desarrollo se cortaba con «statement timeout»).
-- dueno_inventario_resumen(): totales, por sucursal (con el avance del conteo inicial), por línea y por marca, en una sola consulta.
-- dueno_inventario_sede(sede, buscar, limite): detalle de productos de una sucursal (existencia registrada y contada en el conteo).
-- Solo administrador y supervisor (el supervisor solo sus sucursales). El valor a costo solo sale si ve_costos().
-- Precio de venta = precio vigente de la sucursal o, si no hay, el de lista; se resuelve UNA vez por producto (distinct on), sin laterales por fila.

create or replace function piefirme.dueno_inventario_resumen() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_sedes uuid[];
        v_costos boolean := piefirme_app.ve_costos(); v_hoy date := piefirme_app.hoy_org(piefirme_app.org_id()); v_res jsonb;
begin
  if v_rol not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  if v_rol = 'supervisor' then select coalesce(sedes, '{}') into v_sedes from piefirme.perfiles where id = auth.uid(); end if;

  with pr as (   -- precio vigente por producto y sede (sede_id null = lista)
    select distinct on (x.producto_id, x.sede_id) x.producto_id, x.sede_id, x.precio::numeric precio
      from piefirme.precios x
     where x.organizacion_id = v_org and x.item_tipo = 'producto'
       and x.vigente_desde <= v_hoy and (x.vigente_hasta is null or x.vigente_hasta >= v_hoy)
     order by x.producto_id, x.sede_id, x.vigente_desde desc),
  i as (
    select i.sede_id, i.producto_id, i.existencia, coalesce(i.minimo, 0) minimo,
           coalesce(nullif(trim(p.categoria), ''), 'Sin línea') linea, coalesce(nullif(trim(p.marca), ''), 'Sin marca') marca,
           round(i.existencia * coalesce(p.costo_promedio, 0), 2) valor_costo,
           round(i.existencia * coalesce(ps.precio, pl.precio, 0), 2) valor_venta
      from piefirme.inventario_sede i
      join piefirme.productos p on p.id = i.producto_id
      left join pr pl on pl.producto_id = i.producto_id and pl.sede_id is null
      left join pr ps on ps.producto_id = i.producto_id and ps.sede_id = i.sede_id
     where i.organizacion_id = v_org and (v_sedes is null or i.sede_id = any (v_sedes))),
  cf as (        -- conteo inicial vigente por sucursal (el abierto o, si no hay, el más reciente)
    select distinct on (c.sede_id) c.sede_id, c.id conteo_id, c.estado
      from piefirme.conteos_fisicos c
     where c.organizacion_id = v_org and c.tipo = 'inicial'
     order by c.sede_id, (c.estado in ('borrador', 'capturado')) desc, c.created_at desc),
  cc as (
    select cf.sede_id, cf.conteo_id, cf.estado, count(distinct k.producto_id) contados, coalesce(sum(k.cantidad), 0) piezas_contadas,
           max(k.actualizado_en) ultima_captura
      from cf left join piefirme.conteo_capturas k on k.conteo_id = cf.conteo_id
     group by cf.sede_id, cf.conteo_id, cf.estado)
  select jsonb_build_object(
    've_costos', v_costos,
    'totales', (select jsonb_build_object(
        'productos', count(distinct producto_id),
        'con_existencia', count(distinct producto_id) filter (where existencia > 0),
        'piezas', coalesce(sum(existencia), 0),
        'valor_costo', case when v_costos then coalesce(sum(valor_costo), 0) end,
        'valor_venta', coalesce(sum(valor_venta), 0)) from i),
    'por_sede', coalesce((select jsonb_agg(x order by (x->>'piezas')::numeric desc, x->>'sede') from (
        select jsonb_build_object('sede_id', s.id, 'sede', s.nombre,
               'productos', count(i.producto_id) filter (where i.existencia > 0),
               'piezas', coalesce(sum(i.existencia), 0),
               'valor_costo', case when v_costos then coalesce(sum(i.valor_costo), 0) end,
               'valor_venta', coalesce(sum(i.valor_venta), 0),
               'bajo_minimo', count(i.producto_id) filter (where i.minimo > 0 and i.existencia < i.minimo),
               'conteo', (select jsonb_build_object('id', cc.conteo_id, 'estado', cc.estado, 'contados', cc.contados,
                                  'piezas', cc.piezas_contadas, 'ultima_captura', cc.ultima_captura)
                            from cc where cc.sede_id = s.id)) x
          from piefirme.sedes s left join i on i.sede_id = s.id
         where s.organizacion_id = v_org and coalesce(s.activa, true) and (v_sedes is null or s.id = any (v_sedes))
         group by s.id, s.nombre) t), '[]'::jsonb),
    'por_linea', coalesce((select jsonb_agg(x order by (x->>'valor_venta')::numeric desc) from (
        select jsonb_build_object('clave', linea, 'productos', count(distinct producto_id) filter (where existencia > 0), 'piezas', sum(existencia),
               'valor_costo', case when v_costos then sum(valor_costo) end, 'valor_venta', sum(valor_venta),
               'bajo_minimo', count(*) filter (where minimo > 0 and existencia < minimo)) x
          from i group by linea) t), '[]'::jsonb),
    'por_marca', coalesce((select jsonb_agg(x order by (x->>'valor_venta')::numeric desc) from (
        select jsonb_build_object('clave', marca, 'productos', count(distinct producto_id) filter (where existencia > 0), 'piezas', sum(existencia),
               'valor_costo', case when v_costos then sum(valor_costo) end, 'valor_venta', sum(valor_venta)) x
          from i group by marca) t), '[]'::jsonb))
  into v_res;
  return v_res;
end $$;
revoke all on function piefirme.dueno_inventario_resumen() from public, anon;
grant execute on function piefirme.dueno_inventario_resumen() to authenticated;

-- Detalle de una sucursal: productos con existencia registrada o contados en su conteo inicial vigente.
create or replace function piefirme.dueno_inventario_sede(p_sede uuid, p_buscar text default null, p_limite int default 300) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_rol text := piefirme_app.rol()::text; v_sedes uuid[];
        v_hoy date := piefirme_app.hoy_org(piefirme_app.org_id()); v_conteo uuid; v_b text := nullif(trim(coalesce(p_buscar, '')), '');
        v_lim int := least(greatest(coalesce(p_limite, 300), 1), 2000); v_res jsonb;
begin
  if v_rol not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  if v_rol = 'supervisor' then
    select coalesce(sedes, '{}') into v_sedes from piefirme.perfiles where id = auth.uid();
    if not (p_sede = any (v_sedes)) then raise exception 'sucursal fuera de tu alcance' using errcode = '42501'; end if;
  end if;
  if not exists (select 1 from piefirme.sedes where id = p_sede and organizacion_id = v_org) then raise exception 'sucursal inexistente' using errcode = 'PF404'; end if;
  select c.id into v_conteo from piefirme.conteos_fisicos c
   where c.sede_id = p_sede and c.tipo = 'inicial' order by (c.estado in ('borrador', 'capturado')) desc, c.created_at desc limit 1;

  with k as (select producto_id, sum(cantidad) contado from piefirme.conteo_capturas where conteo_id = v_conteo group by producto_id),
  base as (
    select coalesce(i.producto_id, k.producto_id) producto_id, coalesce(i.existencia, 0) existencia, coalesce(i.minimo, 0) minimo, k.contado
      from (select * from piefirme.inventario_sede where sede_id = p_sede and existencia <> 0) i
      full join k on k.producto_id = i.producto_id),
  f as (
    select b.*, p.nombre, p.sku, p.codigo_barras, coalesce(nullif(trim(p.categoria), ''), 'Sin línea') linea, p.marca, p.estado,
           (select x.precio::numeric from piefirme.precios x where x.item_tipo = 'producto' and x.producto_id = p.id
              and (x.sede_id = p_sede or x.sede_id is null) and x.vigente_desde <= v_hoy and (x.vigente_hasta is null or x.vigente_hasta >= v_hoy)
             order by (x.sede_id is null), x.vigente_desde desc limit 1) precio
      from base b join piefirme.productos p on p.id = b.producto_id
     where v_b is null or p.nombre ilike '%' || v_b || '%' or p.sku ilike '%' || v_b || '%' or p.codigo_barras ilike '%' || v_b || '%')
  select jsonb_build_object(
    'sede_id', p_sede, 'conteo_id', v_conteo,
    'total', (select count(*) from f),
    'productos', coalesce((select jsonb_agg(to_jsonb(t) order by t.existencia desc, t.nombre) from (
        select producto_id, nombre, sku, codigo_barras, linea, marca, estado, existencia, minimo, contado, precio,
               round(existencia * coalesce(precio, 0), 2) valor_venta
          from f order by existencia desc, nombre limit v_lim) t), '[]'::jsonb))
  into v_res;
  return v_res;
end $$;
revoke all on function piefirme.dueno_inventario_sede(uuid, text, int) from public, anon;
grant execute on function piefirme.dueno_inventario_sede(uuid, text, int) to authenticated;
notify pgrst, 'reload schema';
