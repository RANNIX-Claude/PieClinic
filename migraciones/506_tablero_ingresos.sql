-- 506 · Tablero de INGRESOS (aclaración del dueño, 2026-12-21): el dinero que entró, cortado por concepto (servicio / producto / plan…), por forma de pago
-- (efectivo, tarjeta, transferencia…), por sucursal, por podólogo que atendió y por quien vendió. Los pagos son de TICKET y los conceptos de RENGLÓN, así que
-- cada pago se reparte entre los renglones del ticket en proporción a su importe: la suma de los cortes siempre cuadra con lo recibido.
-- Amplía tablero_resumen (llaves ing_*) y tablero_detalle (tipo 'ingresos': un registro por renglón × forma de pago). Mismas firmas y permisos que la 505.

create or replace function piefirme.tablero_resumen(p_desde date default null, p_hasta date default null, p_sede uuid default null) returns jsonb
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
     where (k.creado_en at time zone v_tz)::date between v_d and v_h and (p_sede is null or k.sede_id = p_sede)),
  cont as materialized (
    select k.conteo_id, count(distinct k.producto_id) productos, coalesce(round(sum(k.cantidad)), 0)::int piezas
      from conteo_capturas k where k.conteo_id in (select c.id from conteos_fisicos c where c.tipo = 'inicial' and c.estado <> 'cancelado') group by k.conteo_id),
  pv as materialized (
    select distinct on (pr.producto_id, pr.sede_id) pr.producto_id, pr.sede_id, pr.precio
      from precios pr where pr.item_tipo = 'producto' and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy)
     order by pr.producto_id, pr.sede_id, pr.vigente_desde desc),
  pu as materialized (
    select distinct on (rr.producto_id) rr.producto_id, coalesce(pr.nombre, d.proveedor_texto, 'Sin proveedor') prov
      from compras_renglones rr join compras_documentos d on d.id = rr.documento_id left join proveedores pr on pr.id = d.proveedor_id
     where rr.producto_id is not null order by rr.producto_id, d.fecha desc, d.created_at desc),
  inv as materialized (
    select s.nombre sede, p.id producto_id, coalesce(p.categoria, 'Sin línea') linea, coalesce(tp.nombre, 'Sin tipo') tipo, coalesce(u.prov, 'Sin proveedor') prov,
           i.existencia, coalesce(p.costo_promedio, 0) costo, coalesce(ps.precio, pl.precio, 0) precio
      from inventario_sede i join sedes s on s.id = i.sede_id join productos p on p.id = i.producto_id left join tipos_producto tp on tp.id = p.tipo_producto_id
      left join pu u on u.producto_id = p.id
      left join pv ps on ps.producto_id = p.id and ps.sede_id = i.sede_id
      left join pv pl on pl.producto_id = p.id and pl.sede_id is null
     where p.estado <> 'pausado' and i.existencia > 0 and (p_sede is null or i.sede_id = p_sede)),
  vv as materialized (
    select v.id, v.estado, v.total, s.nombre sede, v.cajero_id, v.vendedor_id, v.podologo_id,
           coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) d, extract(hour from coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::int h
      from ventas v join sedes s on s.id = v.sede_id
     where v.estado <> 'cancelada' and v.cancelada_en is null and coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) between v_d and v_h and (p_sede is null or v.sede_id = p_sede)),
  vl as materialized (
    select l.tipo, l.descripcion, l.cantidad, l.importe, l.servicio_id, l.producto_id, l.atendio_id, vv.d, vv.sede, vv.id venta_id
      from venta_lineas l join vv on vv.id = l.venta_id),
  sv as materialized (
    select vl.d, vl.sede, vl.cantidad, vl.importe, vl.venta_id, coalesce(se.nombre, vl.descripcion, '—') servicio, coalesce(se.categoria, 'Sin categoría') categoria,
           coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), 'Sin asignar') atendio
      from vl left join servicios se on se.id = vl.servicio_id left join perfiles pf on pf.id = vl.atendio_id where vl.tipo = 'servicio'),
  lt as materialized (select venta_id, sum(importe) tot from vl group by venta_id),
  ing as materialized (
    select vl.d, vl.sede, vl.venta_id, vl.tipo,
           case vl.tipo when 'servicio' then coalesce(se.categoria, 'Sin categoría') when 'producto' then coalesce(pr.categoria, 'Sin línea') else initcap(vl.tipo) end rubro,
           pg2.metodo, (pg2.monto * vl.importe / lt.tot) monto,
           coalesce(nullif(btrim(coalesce(pa.nombre, '') || ' ' || coalesce(pa.apellidos, '')), ''), 'Sin asignar') atendio,
           coalesce(nullif(btrim(coalesce(pv.nombre, '') || ' ' || coalesce(pv.apellidos, '')), ''), 'Sin vendedor') vendedor
      from vl join lt on lt.venta_id = vl.venta_id and lt.tot > 0 join vv on vv.id = vl.venta_id join pagos pg2 on pg2.venta_id = vl.venta_id
      left join servicios se on se.id = vl.servicio_id left join productos pr on pr.id = vl.producto_id
      left join perfiles pa on pa.id = coalesce(vl.atendio_id, vv.podologo_id) left join perfiles pv on pv.id = coalesce(vv.vendedor_id, vv.cajero_id)),
  pg as materialized (
    select p.metodo, p.monto from pagos p where p.venta_id in (select id from vv)),
  cj as materialized (
    select vv.id, vv.total, vv.d, coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), 'Sin cajero') cajero
      from vv left join perfiles pf on pf.id = vv.cajero_id),
  cd as materialized (
    select c.id, c.fecha, c.subtotal, c.iva, c.total, s.nombre sede, coalesce(p.nombre, c.proveedor_texto, 'Sin proveedor') prov
      from compras_documentos c join sedes s on s.id = c.sede_id left join proveedores p on p.id = c.proveedor_id
     where c.fecha between v_d and v_h and (p_sede is null or c.sede_id = p_sede)),
  cr as materialized (
    select rr.descripcion, rr.cantidad, rr.importe, rr.producto_id, coalesce(pp.categoria, 'Sin línea') linea
      from compras_renglones rr left join productos pp on pp.id = rr.producto_id where rr.documento_id in (select id from cd))
  select jsonb_build_object(
    'cap_dia', coalesce((select jsonb_agg(x order by x->>'d') from (select jsonb_build_object('d', d, 'capturas', count(*), 'piezas', round(sum(cantidad))::int, 'productos', count(distinct producto_id), 'personas', count(distinct pid)) x from cap group by d) t), '[]'::jsonb),
    'cap_dia_sede', coalesce((select jsonb_agg(x order by x->>'d', x->>'sede') from (select jsonb_build_object('d', d, 'sede', sede, 'capturas', count(*), 'piezas', round(sum(cantidad))::int) x from cap group by d, sede) t), '[]'::jsonb),
    'cap_persona', coalesce((select jsonb_agg(x order by (x->>'capturas')::int desc) from (select jsonb_build_object('persona', persona, 'capturas', count(*), 'piezas', round(sum(cantidad))::int, 'dias', count(distinct d)) x from cap group by pid, persona order by count(*) desc limit 12) t), '[]'::jsonb),
    'cap_heat', coalesce((select jsonb_agg(x order by x->>'d', (x->>'h')::int) from (select jsonb_build_object('d', d, 'h', h, 'n', count(*)) x from cap group by d, h) t), '[]'::jsonb),
    'cap_metodo', coalesce((select jsonb_agg(x order by (x->>'n')::int desc) from (select jsonb_build_object('metodo', metodo, 'n', count(*)) x from cap group by metodo) t), '[]'::jsonb),
    'conteos', coalesce((select jsonb_agg(x order by x->>'sede') from (
        select jsonb_build_object('sede', s.nombre, 'folio', c.folio, 'estado', c.estado, 'productos', coalesce(ct.productos, 0), 'piezas', coalesce(ct.piezas, 0)) x
          from conteos_fisicos c join sedes s on s.id = c.sede_id left join cont ct on ct.conteo_id = c.id
         where c.tipo = 'inicial' and c.estado <> 'cancelado' and (p_sede is null or c.sede_id = p_sede)) t), '[]'::jsonb),

    'inv_tot', jsonb_build_array(jsonb_build_object('articulos', (select count(distinct producto_id) from inv), 'piezas', (select coalesce(round(sum(existencia)), 0)::int from inv),
        'valor_venta', (select coalesce(sum(existencia * precio), 0)::numeric(14,2) from inv),
        'valor_compra', case when v_costos then (select coalesce(sum(existencia * costo), 0)::numeric(14,2) from inv) end,
        'sin_costo', case when v_costos then (select count(distinct producto_id) from inv where costo = 0) end)),
    'inv_sede', coalesce((select jsonb_agg(x order by (x->>'piezas')::int desc) from (select jsonb_build_object('nombre', sede, 'articulos', count(distinct producto_id), 'piezas', round(sum(existencia))::int, 'valor_venta', sum(existencia * precio)::numeric(14,2),
        'valor_compra', case when v_costos then sum(existencia * costo)::numeric(14,2) end) x from inv group by sede) t), '[]'::jsonb),
    'inv_linea', coalesce((select jsonb_agg(x order by (x->>'piezas')::int desc) from (select jsonb_build_object('nombre', linea, 'articulos', count(distinct producto_id), 'piezas', round(sum(existencia))::int, 'valor_venta', sum(existencia * precio)::numeric(14,2),
        'valor_compra', case when v_costos then sum(existencia * costo)::numeric(14,2) end) x from inv group by linea) t), '[]'::jsonb),
    'inv_proveedor', coalesce((select jsonb_agg(x order by (x->>'piezas')::int desc) from (select jsonb_build_object('nombre', prov, 'articulos', count(distinct producto_id), 'piezas', round(sum(existencia))::int, 'valor_venta', sum(existencia * precio)::numeric(14,2),
        'valor_compra', case when v_costos then sum(existencia * costo)::numeric(14,2) end) x from inv group by prov order by sum(existencia) desc limit 14) t), '[]'::jsonb),
    'inv_tipo', coalesce((select jsonb_agg(x order by (x->>'piezas')::int desc) from (select jsonb_build_object('nombre', tipo, 'articulos', count(distinct producto_id), 'piezas', round(sum(existencia))::int, 'valor_venta', sum(existencia * precio)::numeric(14,2),
        'valor_compra', case when v_costos then sum(existencia * costo)::numeric(14,2) end) x from inv group by tipo order by sum(existencia) desc limit 14) t), '[]'::jsonb),

    'vt_tot', jsonb_build_array(jsonb_build_object('tickets', (select count(*) from vv), 'importe', (select coalesce(sum(total), 0)::numeric(14,2) from vv),
        'cobrados', (select count(*) from vv where estado = 'cobrada'), 'por_cobrar', (select count(*) from vv where estado = 'por_cobrar'), 'abiertos', (select count(*) from vv where estado = 'cuenta_abierta'))),
    'vt_dia', coalesce((select jsonb_agg(x order by x->>'d') from (select jsonb_build_object('d', d, 'tickets', count(*), 'importe', coalesce(sum(total), 0)::numeric(14,2)) x from vv group by d) t), '[]'::jsonb),
    'vt_sede', coalesce((select jsonb_agg(x order by (x->>'importe')::numeric desc) from (select jsonb_build_object('nombre', sede, 'tickets', count(*), 'importe', coalesce(sum(total), 0)::numeric(14,2)) x from vv group by sede) t), '[]'::jsonb),
    'vt_hora', coalesce((select jsonb_agg(x order by (x->>'h')::int) from (select jsonb_build_object('h', h, 'tickets', count(*), 'importe', coalesce(sum(total), 0)::numeric(14,2)) x from vv group by h) t), '[]'::jsonb),
    'vt_metodo', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (select jsonb_build_object('metodo', metodo, 'n', count(*), 'monto', coalesce(sum(monto), 0)::numeric(14,2)) x from pg group by metodo) t), '[]'::jsonb),
    'vt_cajero', coalesce((select jsonb_agg(x order by (x->>'importe')::numeric desc) from (select jsonb_build_object('nombre', cajero, 'tickets', count(*), 'importe', coalesce(sum(total), 0)::numeric(14,2)) x from cj group by cajero) t), '[]'::jsonb),
    'vt_estado', coalesce((select jsonb_agg(x order by (x->>'tickets')::int desc) from (select jsonb_build_object('estado', estado, 'tickets', count(*), 'importe', coalesce(sum(total), 0)::numeric(14,2)) x from vv group by estado) t), '[]'::jsonb),
    'vt_tipo', coalesce((select jsonb_agg(x order by (x->>'importe')::numeric desc) from (select jsonb_build_object('tipo', tipo, 'lineas', count(*), 'importe', coalesce(sum(importe), 0)::numeric(14,2)) x from vl group by tipo) t), '[]'::jsonb),

    'sv_tot', jsonb_build_array(jsonb_build_object('servicios', (select coalesce(round(sum(cantidad)), 0)::int from sv), 'importe', (select coalesce(sum(importe), 0)::numeric(14,2) from sv),
        'distintos', (select count(distinct servicio) from sv), 'tickets', (select count(distinct venta_id) from sv))),
    'sv_dia', coalesce((select jsonb_agg(x order by x->>'d') from (select jsonb_build_object('d', d, 'servicios', round(sum(cantidad))::int, 'importe', coalesce(sum(importe), 0)::numeric(14,2)) x from sv group by d) t), '[]'::jsonb),
    'sv_servicio', coalesce((select jsonb_agg(x order by (x->>'servicios')::int desc) from (select jsonb_build_object('nombre', servicio, 'servicios', round(sum(cantidad))::int, 'importe', coalesce(sum(importe), 0)::numeric(14,2)) x from sv group by servicio order by sum(cantidad) desc limit 15) t), '[]'::jsonb),
    'sv_categoria', coalesce((select jsonb_agg(x order by (x->>'servicios')::int desc) from (select jsonb_build_object('nombre', categoria, 'servicios', round(sum(cantidad))::int, 'importe', coalesce(sum(importe), 0)::numeric(14,2)) x from sv group by categoria) t), '[]'::jsonb),
    'sv_sede', coalesce((select jsonb_agg(x order by (x->>'servicios')::int desc) from (select jsonb_build_object('nombre', sede, 'servicios', round(sum(cantidad))::int, 'importe', coalesce(sum(importe), 0)::numeric(14,2)) x from sv group by sede) t), '[]'::jsonb),
    'sv_atendio', coalesce((select jsonb_agg(x order by (x->>'servicios')::int desc) from (select jsonb_build_object('nombre', atendio, 'servicios', round(sum(cantidad))::int, 'importe', coalesce(sum(importe), 0)::numeric(14,2)) x from sv group by atendio) t), '[]'::jsonb),

    'cp_tot', jsonb_build_array(jsonb_build_object('docs', (select count(*) from cd), 'subtotal', (select coalesce(sum(subtotal), 0)::numeric(14,2) from cd), 'iva', (select coalesce(sum(iva), 0)::numeric(14,2) from cd),
        'total', (select coalesce(sum(total), 0)::numeric(14,2) from cd), 'renglones', (select count(*) from cr), 'productos', (select count(distinct coalesce(producto_id::text, descripcion)) from cr),
        'piezas', (select coalesce(round(sum(cantidad)), 0)::int from cr), 'proveedores', (select count(distinct prov) from cd))),
    'cp_dia', coalesce((select jsonb_agg(x order by x->>'d') from (select jsonb_build_object('d', fecha, 'docs', count(*), 'total', coalesce(sum(total), 0)::numeric(14,2)) x from cd group by fecha) t), '[]'::jsonb),
    'cp_prov', coalesce((select jsonb_agg(x order by (x->>'total')::numeric desc) from (select jsonb_build_object('nombre', prov, 'docs', count(*), 'total', coalesce(sum(total), 0)::numeric(14,2)) x from cd group by prov order by sum(total) desc nulls last limit 12) t), '[]'::jsonb),
    'cp_sede', coalesce((select jsonb_agg(x order by (x->>'total')::numeric desc) from (select jsonb_build_object('nombre', sede, 'docs', count(*), 'total', coalesce(sum(total), 0)::numeric(14,2)) x from cd group by sede) t), '[]'::jsonb),
    'cp_linea', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (select jsonb_build_object('nombre', linea, 'piezas', round(sum(cantidad))::int, 'monto', coalesce(sum(importe), 0)::numeric(14,2)) x from cr group by linea order by sum(importe) desc nulls last limit 12) t), '[]'::jsonb),
    'cp_top', coalesce((select jsonb_agg(x order by (x->>'monto')::numeric desc) from (
        select jsonb_build_object('nombre', left(coalesce(descripcion, '—'), 42), 'piezas', round(sum(cantidad))::int, 'monto', coalesce(sum(importe), 0)::numeric(14,2)) x
          from cr group by left(coalesce(descripcion, '—'), 42) order by sum(importe) desc nulls last limit 10) t), '[]'::jsonb),
    'ing_tot', (select jsonb_build_array(jsonb_build_object('ingresos', coalesce(sum(monto), 0)::numeric(14,2), 'tickets', count(distinct venta_id),
        'efectivo', coalesce(sum(monto) filter (where metodo = 'efectivo'), 0)::numeric(14,2), 'tarjeta', coalesce(sum(monto) filter (where metodo = 'tarjeta'), 0)::numeric(14,2),
        'transferencia', coalesce(sum(monto) filter (where metodo = 'transferencia'), 0)::numeric(14,2),
        'otros', coalesce(sum(monto) filter (where metodo not in ('efectivo', 'tarjeta', 'transferencia')), 0)::numeric(14,2))) from ing),
    'ing_dia_metodo', coalesce((select jsonb_agg(x order by x->>'d') from (select jsonb_build_object('d', d, 'metodo', metodo, 'monto', sum(monto)::numeric(14,2)) x from ing group by d, metodo) t), '[]'::jsonb),
    'ing_tipo_metodo', coalesce((select jsonb_agg(x) from (select jsonb_build_object('tipo', tipo, 'rubro', rubro, 'metodo', metodo, 'monto', sum(monto)::numeric(14,2)) x from ing group by tipo, rubro, metodo) t), '[]'::jsonb),
    'ing_sede_metodo', coalesce((select jsonb_agg(x) from (select jsonb_build_object('nombre', sede, 'metodo', metodo, 'monto', sum(monto)::numeric(14,2)) x from ing group by sede, metodo) t), '[]'::jsonb),
    'ing_podologo_metodo', coalesce((select jsonb_agg(x) from (select jsonb_build_object('nombre', atendio, 'metodo', metodo, 'monto', sum(monto)::numeric(14,2)) x from ing group by atendio, metodo) t), '[]'::jsonb),
    'ing_vendedor_metodo', coalesce((select jsonb_agg(x) from (select jsonb_build_object('nombre', vendedor, 'metodo', metodo, 'monto', sum(monto)::numeric(14,2)) x from ing group by vendedor, metodo) t), '[]'::jsonb),
    'generado', now(), 'desde', p_desde, 'hasta', p_hasta, 'sede', p_sede, 've_costos', v_costos)
  into r;
  return r;
end $$;
revoke all on function piefirme.tablero_resumen(date, date, uuid) from public, anon;
grant execute on function piefirme.tablero_resumen(date, date, uuid) to authenticated;

-- ───────── Detalle (grid) de cada concepto ─────────
create or replace function piefirme.tablero_detalle(p_tipo text, p_desde date default null, p_hasta date default null, p_sede uuid default null, p_limite integer default 3000) returns jsonb
language plpgsql stable security invoker set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_tz constant text := 'America/Mexico_City';
  v_d date := coalesce(p_desde, date '1900-01-01');
  v_h date := coalesce(p_hasta, date '2999-12-31');
  v_hoy date := piefirme_app.hoy_org(piefirme_app.org_id());
  v_lim int := least(greatest(coalesce(p_limite, 3000), 1), 5000);
  v_costos boolean := piefirme_app.ve_costos();
  v_total int; v_filas jsonb;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  if v_d > v_h then raise exception 'la fecha inicial es posterior a la final' using errcode = '22023'; end if;
  if p_tipo is null or p_tipo not in ('captura', 'inventario', 'ventas', 'servicios', 'ingresos', 'compras') then raise exception 'tipo de detalle inválido' using errcode = '22023'; end if;

  if p_tipo = 'captura' then
    select count(*) into v_total from conteo_capturas k where (k.creado_en at time zone v_tz)::date between v_d and v_h and (p_sede is null or k.sede_id = p_sede);
    select coalesce(jsonb_agg(x order by x->>'ts' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', k.id, 'ts', k.creado_en, 'd', (k.creado_en at time zone v_tz)::date, 'h', extract(hour from k.creado_en at time zone v_tz)::int,
             'hora', to_char(k.creado_en at time zone v_tz, 'HH24:MI'), 'sede', s.nombre, 'folio', c.folio,
             'persona', coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), 'Sin nombre'),
             'producto', p.nombre, 'codigo', coalesce(p.codigo_barras, p.sku), 'categoria', p.categoria, 'cantidad', k.cantidad, 'metodo', k.metodo, 'precio', k.precio_observado) x
        from conteo_capturas k join sedes s on s.id = k.sede_id join conteos_fisicos c on c.id = k.conteo_id join productos p on p.id = k.producto_id left join perfiles pf on pf.id = k.creado_por
       where (k.creado_en at time zone v_tz)::date between v_d and v_h and (p_sede is null or k.sede_id = p_sede) order by k.creado_en desc limit v_lim) t;

  elsif p_tipo = 'inventario' then
    select count(*) into v_total from inventario_sede i join productos p on p.id = i.producto_id where p.estado <> 'pausado' and i.existencia > 0 and (p_sede is null or i.sede_id = p_sede);
    select coalesce(jsonb_agg(x order by (x->>'valor_venta')::numeric desc, x->>'producto'), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', i.sede_id::text || p.id::text, 'sede', s.nombre, 'producto', p.nombre, 'codigo', coalesce(p.codigo_barras, p.sku), 'linea', coalesce(p.categoria, 'Sin línea'),
             'tipo', coalesce(tp.nombre, 'Sin tipo'), 'proveedor', coalesce(u.prov, 'Sin proveedor'), 'piezas', i.existencia,
             'precio', coalesce(ps.precio, pl.precio, 0), 'valor_venta', (i.existencia * coalesce(ps.precio, pl.precio, 0))::numeric(14,2),
             'costo', case when v_costos then coalesce(p.costo_promedio, 0) end, 'valor_costo', case when v_costos then (i.existencia * coalesce(p.costo_promedio, 0))::numeric(14,2) end) x
        from inventario_sede i join sedes s on s.id = i.sede_id join productos p on p.id = i.producto_id left join tipos_producto tp on tp.id = p.tipo_producto_id
        left join lateral (select coalesce(pr.nombre, d.proveedor_texto, 'Sin proveedor') prov from compras_renglones rr join compras_documentos d on d.id = rr.documento_id left join proveedores pr on pr.id = d.proveedor_id
                            where rr.producto_id = p.id order by d.fecha desc, d.created_at desc limit 1) u on true
        left join lateral (select pr.precio from precios pr where pr.producto_id = p.id and pr.item_tipo = 'producto' and pr.sede_id = i.sede_id and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1) ps on true
        left join lateral (select pr.precio from precios pr where pr.producto_id = p.id and pr.item_tipo = 'producto' and pr.sede_id is null and pr.vigente_desde <= v_hoy and (pr.vigente_hasta is null or pr.vigente_hasta >= v_hoy) order by pr.vigente_desde desc limit 1) pl on true
       where p.estado <> 'pausado' and i.existencia > 0 and (p_sede is null or i.sede_id = p_sede)
       order by i.existencia * coalesce(ps.precio, pl.precio, 0) desc limit v_lim) t;

  elsif p_tipo = 'ventas' then
    select count(*) into v_total from ventas v where v.estado <> 'cancelada' and v.cancelada_en is null and coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) between v_d and v_h and (p_sede is null or v.sede_id = p_sede);
    select coalesce(jsonb_agg(x order by x->>'ts' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', v.id, 'ts', coalesce(v.cobrada_en, v.created_at), 'folio', coalesce(v.folio_nota, v.folio),
             'd', coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date), 'h', extract(hour from coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::int,
             'hora', to_char(coalesce(v.cobrada_en, v.created_at) at time zone v_tz, 'HH24:MI'), 'sede', s.nombre,
             'persona', coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), '—'), 'estado', v.estado, 'total', v.total, 'pagado', v.pagado_total, 'saldo', v.saldo,
             'metodos', (select string_agg(distinct pg.metodo, ', ') from pagos pg where pg.venta_id = v.id),
             'tipos', (select string_agg(distinct l.tipo, ', ') from venta_lineas l where l.venta_id = v.id),
             'conceptos', (select string_agg(coalesce(l.descripcion, ''), ' | ' order by l.orden) from venta_lineas l where l.venta_id = v.id),
             'lineas', coalesce((select jsonb_agg(jsonb_build_object('descripcion', l.descripcion, 'tipo', l.tipo, 'cantidad', l.cantidad, 'precio', l.precio_unitario, 'importe', l.importe) order by l.orden)
                                   from venta_lineas l where l.venta_id = v.id), '[]'::jsonb)) x
        from ventas v join sedes s on s.id = v.sede_id left join perfiles pf on pf.id = v.cajero_id
       where v.estado <> 'cancelada' and v.cancelada_en is null and coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) between v_d and v_h and (p_sede is null or v.sede_id = p_sede)
       order by coalesce(v.cobrada_en, v.created_at) desc limit v_lim) t;

  elsif p_tipo = 'servicios' then
    select count(*) into v_total from venta_lineas l join ventas v on v.id = l.venta_id where l.tipo = 'servicio' and v.estado <> 'cancelada' and v.cancelada_en is null
       and coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) between v_d and v_h and (p_sede is null or v.sede_id = p_sede);
    select coalesce(jsonb_agg(x order by x->>'d' desc, x->>'folio' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', l.id, 'd', coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date), 'folio', coalesce(v.folio_nota, v.folio), 'sede', s.nombre,
             'servicio', coalesce(se.nombre, l.descripcion, '—'), 'categoria', coalesce(se.categoria, 'Sin categoría'), 'cantidad', l.cantidad, 'precio', l.precio_unitario, 'importe', l.importe,
             'atendio', coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), 'Sin asignar'), 'estado', v.estado) x
        from venta_lineas l join ventas v on v.id = l.venta_id join sedes s on s.id = v.sede_id left join servicios se on se.id = l.servicio_id left join perfiles pf on pf.id = l.atendio_id
       where l.tipo = 'servicio' and v.estado <> 'cancelada' and v.cancelada_en is null and coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) between v_d and v_h and (p_sede is null or v.sede_id = p_sede)
       order by coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) desc limit v_lim) t;

  elsif p_tipo = 'ingresos' then
    select count(*) into v_total from venta_lineas l join ventas v on v.id = l.venta_id join (select venta_id, sum(importe) tot from venta_lineas group by venta_id) lt on lt.venta_id = l.venta_id and lt.tot > 0 join pagos p on p.venta_id = v.id
     where v.estado <> 'cancelada' and v.cancelada_en is null and coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) between v_d and v_h and (p_sede is null or v.sede_id = p_sede);
    select coalesce(jsonb_agg(x order by x->>'d' desc, x->>'folio' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', l.id::text || p.id::text, 'd', coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date), 'folio', coalesce(v.folio_nota, v.folio), 'sede', s.nombre,
             'tipo', l.tipo, 'rubro', case l.tipo when 'servicio' then coalesce(se.categoria, 'Sin categoría') when 'producto' then coalesce(pr.categoria, 'Sin línea') else initcap(l.tipo) end,
             'concepto', coalesce(l.descripcion, '—'), 'metodo', p.metodo, 'monto', (p.monto * l.importe / lt.tot)::numeric(14,2),
             'atendio', coalesce(nullif(btrim(coalesce(pa.nombre, '') || ' ' || coalesce(pa.apellidos, '')), ''), 'Sin asignar'),
             'vendedor', coalesce(nullif(btrim(coalesce(pv.nombre, '') || ' ' || coalesce(pv.apellidos, '')), ''), 'Sin vendedor')) x
        from venta_lineas l join ventas v on v.id = l.venta_id join sedes s on s.id = v.sede_id
        join (select venta_id, sum(importe) tot from venta_lineas group by venta_id) lt on lt.venta_id = l.venta_id and lt.tot > 0 join pagos p on p.venta_id = v.id
        left join servicios se on se.id = l.servicio_id left join productos pr on pr.id = l.producto_id
        left join perfiles pa on pa.id = coalesce(l.atendio_id, v.podologo_id) left join perfiles pv on pv.id = coalesce(v.vendedor_id, v.cajero_id)
       where v.estado <> 'cancelada' and v.cancelada_en is null and coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) between v_d and v_h and (p_sede is null or v.sede_id = p_sede)
       order by coalesce(v.fecha_nota, (v.created_at at time zone v_tz)::date) desc limit v_lim) t;

  else
    select count(*) into v_total from compras_documentos c where c.fecha between v_d and v_h and (p_sede is null or c.sede_id = p_sede);
    select coalesce(jsonb_agg(x order by x->>'d' desc, x->>'folio' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', c.id, 'd', c.fecha, 'folio', nullif(btrim(coalesce(c.serie, '') || coalesce(c.folio, '')), ''), 'sede', s.nombre,
             'proveedor', coalesce(pv.nombre, c.proveedor_texto, 'Sin proveedor'), 'subtotal', c.subtotal, 'iva', c.iva, 'total', c.total, 'fuente', c.fuente,
             'renglones', (select count(*) from compras_renglones r where r.documento_id = c.id),
             'piezas', (select coalesce(round(sum(r.cantidad)), 0) from compras_renglones r where r.documento_id = c.id),
             'conceptos', (select string_agg(coalesce(r.descripcion, ''), ' | ' order by r.orden) from compras_renglones r where r.documento_id = c.id),
             'lineas', coalesce((select jsonb_agg(jsonb_build_object('descripcion', r.descripcion, 'cantidad', r.cantidad, 'precio', r.costo_unitario, 'importe', r.importe) order by r.orden)
                                   from compras_renglones r where r.documento_id = c.id), '[]'::jsonb)) x
        from compras_documentos c join sedes s on s.id = c.sede_id left join proveedores pv on pv.id = c.proveedor_id
       where c.fecha between v_d and v_h and (p_sede is null or c.sede_id = p_sede) order by c.fecha desc, c.folio desc nulls last limit v_lim) t;
  end if;

  return jsonb_build_object('tipo', p_tipo, 'total', v_total, 'truncado', v_total > v_lim, 'filas', v_filas);
end $$;
revoke all on function piefirme.tablero_detalle(text, date, date, uuid, integer) from public, anon;
grant execute on function piefirme.tablero_detalle(text, date, date, uuid, integer) to authenticated;

notify pgrst, 'reload schema';
