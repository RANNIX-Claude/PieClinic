-- 502 · Tableros operativos (pedido del dueño, 2026-12-21): captura del inventario inicial por día, inventario actual, ventas y tickets, compras.
-- Una sola RPC de solo lectura, SECURITY INVOKER: lo que cada persona ve lo decide el RLS de las tablas (organización y sucursales del rol); además solo
-- Administración y supervisión pueden llamarla. Los costos (valor a precio de compra, valor de traspasos) solo salen si piefirme_app.ve_costos().
-- p_desde / p_hasta (fechas inclusive, hora de la Ciudad de México) acotan capturas, movimientos, ventas, pagos y compras; el inventario actual y el
-- avance de conteos iniciales son siempre «a hoy». Sin fechas = todo el historial.

create or replace function piefirme.tablero_resumen(p_desde date default null, p_hasta date default null) returns jsonb
language plpgsql stable security invoker set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_tz constant text := 'America/Mexico_City';
  v_d date := coalesce(p_desde, date '1900-01-01');
  v_h date := coalesce(p_hasta, date '2999-12-31');
  v_hoy date := piefirme_app.hoy_org(piefirme_app.org_id());
  v_costos boolean := piefirme_app.ve_costos();
  r jsonb := '{}'::jsonb;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  if v_d > v_h then raise exception 'la fecha inicial es posterior a la final' using errcode = '22023'; end if;

  -- ───────── captura del inventario inicial ─────────
  r := r || jsonb_build_object(
    'cap_dia', coalesce((select jsonb_agg(x order by x->>'d') from (
        select jsonb_build_object('d', (k.creado_en at time zone v_tz)::date, 'capturas', count(*), 'piezas', round(sum(k.cantidad))::int,
               'productos', count(distinct k.producto_id), 'personas', count(distinct k.creado_por)) x
          from conteo_capturas k where (k.creado_en at time zone v_tz)::date between v_d and v_h group by (k.creado_en at time zone v_tz)::date) t), '[]'::jsonb),
    'cap_dia_sede', coalesce((select jsonb_agg(x order by x->>'d', x->>'sede') from (
        select jsonb_build_object('d', (k.creado_en at time zone v_tz)::date, 'sede', s.nombre, 'capturas', count(*), 'piezas', round(sum(k.cantidad))::int) x
          from conteo_capturas k join sedes s on s.id = k.sede_id where (k.creado_en at time zone v_tz)::date between v_d and v_h group by (k.creado_en at time zone v_tz)::date, s.nombre) t), '[]'::jsonb),
    'cap_persona', coalesce((select jsonb_agg(x order by (x->>'capturas')::int desc) from (
        select jsonb_build_object('persona', coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), 'Sin nombre'),
               'capturas', count(*), 'piezas', round(sum(k.cantidad))::int, 'dias', count(distinct (k.creado_en at time zone v_tz)::date)) x
          from conteo_capturas k left join perfiles pf on pf.id = k.creado_por where (k.creado_en at time zone v_tz)::date between v_d and v_h
         group by pf.id, pf.nombre, pf.apellidos order by count(*) desc limit 12) t), '[]'::jsonb),
    'cap_heat', coalesce((select jsonb_agg(x order by x->>'d', (x->>'h')::int) from (
        select jsonb_build_object('d', (k.creado_en at time zone v_tz)::date, 'h', extract(hour from k.creado_en at time zone v_tz)::int, 'n', count(*)) x
          from conteo_capturas k where (k.creado_en at time zone v_tz)::date between v_d and v_h group by (k.creado_en at time zone v_tz)::date, extract(hour from k.creado_en at time zone v_tz)::int) t), '[]'::jsonb),
    'cap_metodo', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('metodo', k.metodo, 'n', count(*)) x from conteo_capturas k where (k.creado_en at time zone v_tz)::date between v_d and v_h group by k.metodo) t), '[]'::jsonb),
    'conteos', coalesce((select jsonb_agg(x order by x->>'sede') from (
        select jsonb_build_object('sede', s.nombre, 'folio', c.folio, 'estado', c.estado,
               'productos', (select count(distinct k.producto_id) from conteo_capturas k where k.conteo_id = c.id),
               'piezas', (select coalesce(round(sum(k.cantidad)), 0)::int from conteo_capturas k where k.conteo_id = c.id)) x
          from conteos_fisicos c join sedes s on s.id = c.sede_id where c.tipo = 'inicial' and c.estado <> 'cancelado') t), '[]'::jsonb));

  -- ───────── inventario actual y movimientos ─────────
  r := r || jsonb_build_object(
    'inv_sede', coalesce((select jsonb_agg(x order by (x->>'articulos')::int desc) from (
        select jsonb_build_object('sede', s.nombre, 'articulos', count(*) filter (where i.existencia > 0), 'unidades', coalesce(round(sum(i.existencia) filter (where i.existencia > 0)), 0)::int,
               'valor_venta', coalesce(sum(i.existencia * coalesce(ps.precio, pl.precio, 0)) filter (where i.existencia > 0), 0)::numeric(14,2),
               'valor_compra', case when v_costos then coalesce(sum(i.existencia * p.costo_promedio) filter (where i.existencia > 0), 0)::numeric(14,2) end) x
          from inventario_sede i join sedes s on s.id = i.sede_id join productos p on p.id = i.producto_id
          left join lateral (select pr.precio from precios pr where pr.producto_id = p.id and pr.item_tipo = 'producto' and pr.sede_id = i.sede_id
                              and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1) ps on true
          left join lateral (select pr.precio from precios pr where pr.producto_id = p.id and pr.item_tipo = 'producto' and pr.sede_id is null
                              and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1) pl on true
         where p.estado <> 'pausado' group by s.nombre) t), '[]'::jsonb),
    'inv_categoria', coalesce((select jsonb_agg(x order by (x->>'unidades')::int desc) from (
        select jsonb_build_object('categoria', p.categoria, 'articulos', count(*) filter (where i.existencia > 0), 'unidades', round(sum(i.existencia) filter (where i.existencia > 0))::int) x
          from inventario_sede i join productos p on p.id = i.producto_id where p.estado <> 'pausado'
         group by p.categoria having sum(i.existencia) filter (where i.existencia > 0) > 0 order by sum(i.existencia) filter (where i.existencia > 0) desc limit 10) t), '[]'::jsonb),
    'mov_dia', coalesce((select jsonb_agg(x order by x->>'d', x->>'tipo') from (
        select jsonb_build_object('d', (m.created_at at time zone v_tz)::date, 'tipo', m.tipo, 'n', count(*), 'pzas', round(sum(abs(m.cantidad)))::int) x
          from movimientos_inventario m where (m.created_at at time zone v_tz)::date between v_d and v_h group by (m.created_at at time zone v_tz)::date, m.tipo) t), '[]'::jsonb),
    'mov_tipo', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('tipo', m.tipo, 'n', count(*), 'pzas', round(sum(abs(m.cantidad)))::int) x
          from movimientos_inventario m where (m.created_at at time zone v_tz)::date between v_d and v_h group by m.tipo) t), '[]'::jsonb),
    'traspasos', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('estado', t.estado, 'n', count(*), 'unidades', coalesce(sum(t.unidades), 0)::int,
               'valor', case when v_costos then coalesce(sum(t.valor_total), 0)::numeric(14,2) end) x
          from traspasos t where (t.created_at at time zone v_tz)::date between v_d and v_h group by t.estado) t), '[]'::jsonb));

  -- ───────── ventas y tickets ─────────
  r := r || jsonb_build_object(
    'ventas_dia', coalesce((select jsonb_agg(x order by x->>'d') from (
        select jsonb_build_object('d', (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date, 'tickets', count(*), 'cobrados', count(*) filter (where v.estado = 'cobrada'),
               'ingresos', coalesce(sum(v.total) filter (where v.estado = 'cobrada'), 0)::numeric(14,2)) x
          from ventas v where (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h group by (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date) t), '[]'::jsonb),
    'ventas_sede', coalesce((select jsonb_agg(x order by (x->>'ingresos')::numeric desc) from (
        select jsonb_build_object('sede', s.nombre, 'tickets', count(*), 'ingresos', coalesce(sum(v.total) filter (where v.estado = 'cobrada'), 0)::numeric(14,2)) x
          from ventas v join sedes s on s.id = v.sede_id where (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h group by s.nombre) t), '[]'::jsonb),
    'ventas_estado', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (
        select jsonb_build_object('estado', v.estado, 'n', count(*), 'monto', coalesce(sum(v.total), 0)::numeric(14,2)) x
          from ventas v where (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h group by v.estado) t), '[]'::jsonb),
    'pagos_metodo', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('metodo', p.metodo, 'n', count(*), 'monto', coalesce(sum(p.monto), 0)::numeric(14,2)) x
          from pagos p where (p.created_at at time zone v_tz)::date between v_d and v_h group by p.metodo) t), '[]'::jsonb),
    'ventas_hora', coalesce((select jsonb_agg(x order by (x->>'h')::int) from (
        select jsonb_build_object('h', extract(hour from coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::int, 'n', count(*),
               'monto', coalesce(sum(v.total) filter (where v.estado = 'cobrada'), 0)::numeric(14,2)) x
          from ventas v where (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h group by extract(hour from coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::int) t), '[]'::jsonb),
    'ventas_tipo', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('tipo', l.tipo, 'n', count(*), 'monto', coalesce(sum(l.importe), 0)::numeric(14,2)) x
          from venta_lineas l join ventas v on v.id = l.venta_id where v.estado = 'cobrada' and (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h group by l.tipo) t), '[]'::jsonb),
    'ventas_top', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('item', left(coalesce(l.descripcion, '—'), 42), 'cant', round(sum(l.cantidad))::int, 'monto', coalesce(sum(l.importe), 0)::numeric(14,2)) x
          from venta_lineas l join ventas v on v.id = l.venta_id where v.estado = 'cobrada' and (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h
         group by left(coalesce(l.descripcion, '—'), 42) order by sum(l.importe) desc nulls last limit 8) t), '[]'::jsonb));

  -- ───────── compras ─────────
  r := r || jsonb_build_object(
    'compras_dia', coalesce((select jsonb_agg(x order by x->>'d') from (
        select jsonb_build_object('d', c.fecha, 'docs', count(*), 'total', coalesce(sum(c.total), 0)::numeric(14,2)) x
          from compras_documentos c where c.fecha between v_d and v_h group by c.fecha) t), '[]'::jsonb),
    'compras_prov', coalesce((select jsonb_agg(x order by (x->>'total')::numeric desc) from (
        select jsonb_build_object('proveedor', coalesce(p.nombre, c.proveedor_texto, 'Sin proveedor'), 'docs', count(*), 'total', coalesce(sum(c.total), 0)::numeric(14,2)) x
          from compras_documentos c left join proveedores p on p.id = c.proveedor_id where c.fecha between v_d and v_h
         group by coalesce(p.nombre, c.proveedor_texto, 'Sin proveedor') order by sum(c.total) desc nulls last limit 10) t), '[]'::jsonb),
    'compras_sede', coalesce((select jsonb_agg(x order by (x->>'total')::numeric desc) from (
        select jsonb_build_object('sede', s.nombre, 'docs', count(*), 'total', coalesce(sum(c.total), 0)::numeric(14,2)) x
          from compras_documentos c join sedes s on s.id = c.sede_id where c.fecha between v_d and v_h group by s.nombre) t), '[]'::jsonb),
    'compras_top', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('item', left(coalesce(rr.descripcion, '—'), 42), 'cant', round(sum(rr.cantidad))::int, 'monto', coalesce(sum(rr.importe), 0)::numeric(14,2)) x
          from compras_renglones rr join compras_documentos c on c.id = rr.documento_id where c.fecha between v_d and v_h
         group by left(coalesce(rr.descripcion, '—'), 42) order by sum(rr.importe) desc nulls last limit 8) t), '[]'::jsonb),
    'compras_tot', coalesce((select jsonb_build_array(jsonb_build_object('docs', count(*), 'subtotal', coalesce(sum(c.subtotal), 0)::numeric(14,2), 'iva', coalesce(sum(c.iva), 0)::numeric(14,2),
               'total', coalesce(sum(c.total), 0)::numeric(14,2), 'renglones', (select count(*) from compras_renglones rr join compras_documentos c2 on c2.id = rr.documento_id where c2.fecha between v_d and v_h)))
          from compras_documentos c where c.fecha between v_d and v_h), '[]'::jsonb),
    'generado', now(), 'desde', p_desde, 'hasta', p_hasta, 've_costos', v_costos);
  return r;
end $$;
revoke all on function piefirme.tablero_resumen(date, date) from public, anon;
grant execute on function piefirme.tablero_resumen(date, date) to authenticated;

notify pgrst, 'reload schema';
