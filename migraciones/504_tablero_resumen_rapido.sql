-- 504 · tablero_resumen más rápido. La 502 recorría cada tabla varias veces y buscaba el precio vigente renglón por renglón bajo RLS: ~7 s en desarrollo,
-- más que el tiempo máximo de una consulta del rol authenticated. Ahora cada tabla se lee UNA vez (CTE materializados) y los precios vigentes se
-- resuelven en una sola pasada. Misma firma, mismas llaves y mismos permisos que la 502 (solo Administración y supervisión; costos solo con ve_costos()).

create or replace function piefirme.tablero_resumen(p_desde date default null, p_hasta date default null) returns jsonb
language plpgsql stable security invoker set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_tz constant text := 'America/Mexico_City';
  v_d date := coalesce(p_desde, date '1900-01-01');
  v_h date := coalesce(p_hasta, date '2999-12-31');
  v_hoy date := piefirme_app.hoy_org(piefirme_app.org_id());
  v_costos boolean := piefirme_app.ve_costos();
  r jsonb;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  if v_d > v_h then raise exception 'la fecha inicial es posterior a la final' using errcode = '22023'; end if;

  with
  cap as materialized (
    select (k.creado_en at time zone v_tz)::date d, extract(hour from k.creado_en at time zone v_tz)::int h, k.producto_id, k.cantidad, k.metodo, s.nombre sede, pf.id pid,
           coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), 'Sin nombre') persona
      from conteo_capturas k join sedes s on s.id = k.sede_id left join perfiles pf on pf.id = k.creado_por
     where (k.creado_en at time zone v_tz)::date between v_d and v_h),
  cont as materialized (
    select k.conteo_id, count(distinct k.producto_id) productos, coalesce(round(sum(k.cantidad)), 0)::int piezas
      from conteo_capturas k where k.conteo_id in (select c.id from conteos_fisicos c where c.tipo = 'inicial' and c.estado <> 'cancelado') group by k.conteo_id),
  pv as materialized (
    select distinct on (pr.producto_id, pr.sede_id) pr.producto_id, pr.sede_id, pr.precio
      from precios pr where pr.item_tipo = 'producto' and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy)
     order by pr.producto_id, pr.sede_id, pr.vigente_desde desc),
  inv as materialized (
    select s.nombre sede, p.categoria, i.existencia, p.costo_promedio, coalesce(ps.precio, pl.precio, 0) precio
      from inventario_sede i join sedes s on s.id = i.sede_id join productos p on p.id = i.producto_id
      left join pv ps on ps.producto_id = p.id and ps.sede_id = i.sede_id
      left join pv pl on pl.producto_id = p.id and pl.sede_id is null
     where p.estado <> 'pausado'),
  mov as materialized (
    select (m.created_at at time zone v_tz)::date d, m.tipo, abs(m.cantidad) cant from movimientos_inventario m where (m.created_at at time zone v_tz)::date between v_d and v_h),
  vv as materialized (
    select v.id, v.estado, v.total, s.nombre sede, (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date d, extract(hour from coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::int h
      from ventas v join sedes s on s.id = v.sede_id where (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h),
  vl as materialized (
    select l.tipo, l.descripcion, l.cantidad, l.importe from venta_lineas l where l.venta_id in (select id from vv where estado = 'cobrada')),
  pg as materialized (
    select p.metodo, p.monto from pagos p where (p.created_at at time zone v_tz)::date between v_d and v_h),
  cd as materialized (
    select c.id, c.fecha, c.subtotal, c.iva, c.total, s.nombre sede, coalesce(p.nombre, c.proveedor_texto, 'Sin proveedor') prov
      from compras_documentos c join sedes s on s.id = c.sede_id left join proveedores p on p.id = c.proveedor_id where c.fecha between v_d and v_h),
  cr as materialized (
    select rr.descripcion, rr.cantidad, rr.importe from compras_renglones rr where rr.documento_id in (select id from cd))
  select jsonb_build_object(
    'cap_dia', coalesce((select jsonb_agg(x order by x->>'d') from (select jsonb_build_object('d', d, 'capturas', count(*), 'piezas', round(sum(cantidad))::int, 'productos', count(distinct producto_id), 'personas', count(distinct pid)) x from cap group by d) t), '[]'::jsonb),
    'cap_dia_sede', coalesce((select jsonb_agg(x order by x->>'d', x->>'sede') from (select jsonb_build_object('d', d, 'sede', sede, 'capturas', count(*), 'piezas', round(sum(cantidad))::int) x from cap group by d, sede) t), '[]'::jsonb),
    'cap_persona', coalesce((select jsonb_agg(x order by (x->>'capturas')::int desc) from (select jsonb_build_object('persona', persona, 'capturas', count(*), 'piezas', round(sum(cantidad))::int, 'dias', count(distinct d)) x from cap group by pid, persona order by count(*) desc limit 12) t), '[]'::jsonb),
    'cap_heat', coalesce((select jsonb_agg(x order by x->>'d', (x->>'h')::int) from (select jsonb_build_object('d', d, 'h', h, 'n', count(*)) x from cap group by d, h) t), '[]'::jsonb),
    'cap_metodo', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (select jsonb_build_object('metodo', metodo, 'n', count(*)) x from cap group by metodo) t), '[]'::jsonb),
    'conteos', coalesce((select jsonb_agg(x order by x->>'sede') from (
        select jsonb_build_object('sede', s.nombre, 'folio', c.folio, 'estado', c.estado, 'productos', coalesce(ct.productos, 0), 'piezas', coalesce(ct.piezas, 0)) x
          from conteos_fisicos c join sedes s on s.id = c.sede_id left join cont ct on ct.conteo_id = c.id where c.tipo = 'inicial' and c.estado <> 'cancelado') t), '[]'::jsonb),

    'inv_sede', coalesce((select jsonb_agg(x order by (x->>'articulos')::int desc) from (
        select jsonb_build_object('sede', sede, 'articulos', count(*) filter (where existencia > 0), 'unidades', coalesce(round(sum(existencia) filter (where existencia > 0)), 0)::int,
               'valor_venta', coalesce(sum(existencia * precio) filter (where existencia > 0), 0)::numeric(14,2),
               'valor_compra', case when v_costos then coalesce(sum(existencia * costo_promedio) filter (where existencia > 0), 0)::numeric(14,2) end) x from inv group by sede) t), '[]'::jsonb),
    'inv_categoria', coalesce((select jsonb_agg(x order by (x->>'unidades')::int desc) from (
        select jsonb_build_object('categoria', categoria, 'articulos', count(*) filter (where existencia > 0), 'unidades', round(sum(existencia) filter (where existencia > 0))::int) x
          from inv group by categoria having sum(existencia) filter (where existencia > 0) > 0 order by sum(existencia) filter (where existencia > 0) desc limit 10) t), '[]'::jsonb),
    'mov_dia', coalesce((select jsonb_agg(x order by x->>'d', x->>'tipo') from (select jsonb_build_object('d', d, 'tipo', tipo, 'n', count(*), 'pzas', round(sum(cant))::int) x from mov group by d, tipo) t), '[]'::jsonb),
    'mov_tipo', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (select jsonb_build_object('tipo', tipo, 'n', count(*), 'pzas', round(sum(cant))::int) x from mov group by tipo) t), '[]'::jsonb),
    'traspasos', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('estado', t.estado, 'n', count(*), 'unidades', coalesce(sum(t.unidades), 0)::int, 'valor', case when v_costos then coalesce(sum(t.valor_total), 0)::numeric(14,2) end) x
          from traspasos t where (t.created_at at time zone v_tz)::date between v_d and v_h group by t.estado) t), '[]'::jsonb),

    'ventas_dia', coalesce((select jsonb_agg(x order by x->>'d') from (select jsonb_build_object('d', d, 'tickets', count(*), 'cobrados', count(*) filter (where estado = 'cobrada'), 'ingresos', coalesce(sum(total) filter (where estado = 'cobrada'), 0)::numeric(14,2)) x from vv group by d) t), '[]'::jsonb),
    'ventas_sede', coalesce((select jsonb_agg(x order by (x->>'ingresos')::numeric desc) from (select jsonb_build_object('sede', sede, 'tickets', count(*), 'ingresos', coalesce(sum(total) filter (where estado = 'cobrada'), 0)::numeric(14,2)) x from vv group by sede) t), '[]'::jsonb),
    'ventas_estado', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (select jsonb_build_object('estado', estado, 'n', count(*), 'monto', coalesce(sum(total), 0)::numeric(14,2)) x from vv group by estado) t), '[]'::jsonb),
    'pagos_metodo', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (select jsonb_build_object('metodo', metodo, 'n', count(*), 'monto', coalesce(sum(monto), 0)::numeric(14,2)) x from pg group by metodo) t), '[]'::jsonb),
    'ventas_hora', coalesce((select jsonb_agg(x order by (x->>'h')::int) from (select jsonb_build_object('h', h, 'n', count(*), 'monto', coalesce(sum(total) filter (where estado = 'cobrada'), 0)::numeric(14,2)) x from vv group by h) t), '[]'::jsonb),
    'ventas_tipo', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (select jsonb_build_object('tipo', tipo, 'n', count(*), 'monto', coalesce(sum(importe), 0)::numeric(14,2)) x from vl group by tipo) t), '[]'::jsonb),
    'ventas_top', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('item', left(coalesce(descripcion, '—'), 42), 'cant', round(sum(cantidad))::int, 'monto', coalesce(sum(importe), 0)::numeric(14,2)) x
          from vl group by left(coalesce(descripcion, '—'), 42) order by sum(importe) desc nulls last limit 8) t), '[]'::jsonb),

    'compras_dia', coalesce((select jsonb_agg(x order by x->>'d') from (select jsonb_build_object('d', fecha, 'docs', count(*), 'total', coalesce(sum(total), 0)::numeric(14,2)) x from cd group by fecha) t), '[]'::jsonb),
    'compras_prov', coalesce((select jsonb_agg(x order by (x->>'total')::numeric desc) from (
        select jsonb_build_object('proveedor', prov, 'docs', count(*), 'total', coalesce(sum(total), 0)::numeric(14,2)) x from cd group by prov order by sum(total) desc nulls last limit 10) t), '[]'::jsonb),
    'compras_sede', coalesce((select jsonb_agg(x order by (x->>'total')::numeric desc) from (select jsonb_build_object('sede', sede, 'docs', count(*), 'total', coalesce(sum(total), 0)::numeric(14,2)) x from cd group by sede) t), '[]'::jsonb),
    'compras_top', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('item', left(coalesce(descripcion, '—'), 42), 'cant', round(sum(cantidad))::int, 'monto', coalesce(sum(importe), 0)::numeric(14,2)) x
          from cr group by left(coalesce(descripcion, '—'), 42) order by sum(importe) desc nulls last limit 8) t), '[]'::jsonb),
    'compras_tot', jsonb_build_array(jsonb_build_object('docs', (select count(*) from cd), 'subtotal', (select coalesce(sum(subtotal), 0)::numeric(14,2) from cd), 'iva', (select coalesce(sum(iva), 0)::numeric(14,2) from cd),
               'total', (select coalesce(sum(total), 0)::numeric(14,2) from cd), 'renglones', (select count(*) from cr))),
    'generado', now(), 'desde', p_desde, 'hasta', p_hasta, 've_costos', v_costos)
  into r;
  return r;
end $$;

notify pgrst, 'reload schema';
