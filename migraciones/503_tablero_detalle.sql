-- 503 · Tableros operativos · DETALLE de operaciones (pedido del dueño, 2026-12-21).
-- Complemento de tablero_resumen (502): los registros que están detrás de cada gráfica, para la tabla «Detalle de operaciones» al final de cada pestaña y para
-- el detalle que se abre al hacer clic en una barra, fila, rebanada o celda. Se pide por concepto y se filtra en la pantalla.
--   p_tipo: 'captura' (capturas del inventario inicial) · 'inventario' (movimientos del kardex) · 'ventas' (tickets con sus renglones) · 'compras' (documentos con renglones)
-- SECURITY INVOKER: el RLS decide qué sucursales ve cada quien; solo Administración y supervisión. El costo del kardex solo sale si ve_costos().
-- Devuelve { total, truncado, filas }: lo más reciente primero, tope p_limite (máx. 5000). Fechas y horas en hora de la Ciudad de México.

create or replace function piefirme.tablero_detalle(p_tipo text, p_desde date default null, p_hasta date default null, p_limite integer default 3000) returns jsonb
language plpgsql stable security invoker set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare
  v_tz constant text := 'America/Mexico_City';
  v_d date := coalesce(p_desde, date '1900-01-01');
  v_h date := coalesce(p_hasta, date '2999-12-31');
  v_lim int := least(greatest(coalesce(p_limite, 3000), 1), 5000);
  v_costos boolean := piefirme_app.ve_costos();
  v_total int; v_filas jsonb;
begin
  if piefirme_app.rol()::text not in ('administrador', 'supervisor') then raise exception 'solo Administración o supervisión' using errcode = '42501'; end if;
  if v_d > v_h then raise exception 'la fecha inicial es posterior a la final' using errcode = '22023'; end if;
  if p_tipo is null or p_tipo not in ('captura', 'inventario', 'ventas', 'compras') then raise exception 'tipo de detalle inválido' using errcode = '22023'; end if;

  if p_tipo = 'captura' then
    select count(*) into v_total from conteo_capturas k where (k.creado_en at time zone v_tz)::date between v_d and v_h;
    select coalesce(jsonb_agg(x order by x->>'ts' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', k.id, 'ts', k.creado_en, 'd', (k.creado_en at time zone v_tz)::date, 'h', extract(hour from k.creado_en at time zone v_tz)::int,
             'hora', to_char(k.creado_en at time zone v_tz, 'HH24:MI'), 'sede_id', k.sede_id, 'sede', s.nombre, 'folio', c.folio,
             'persona', coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), 'Sin nombre'),
             'producto', p.nombre, 'codigo', coalesce(p.codigo_barras, p.sku), 'categoria', p.categoria, 'cantidad', k.cantidad, 'metodo', k.metodo,
             'precio', k.precio_observado, 'foto', k.foto_path is not null, 'estado_producto', p.estado, 'estado_conteo', c.estado) x
        from conteo_capturas k join sedes s on s.id = k.sede_id join conteos_fisicos c on c.id = k.conteo_id join productos p on p.id = k.producto_id
        left join perfiles pf on pf.id = k.creado_por
       where (k.creado_en at time zone v_tz)::date between v_d and v_h order by k.creado_en desc limit v_lim) t;

  elsif p_tipo = 'inventario' then
    select count(*) into v_total from movimientos_inventario m where (m.created_at at time zone v_tz)::date between v_d and v_h;
    select coalesce(jsonb_agg(x order by x->>'ts' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', m.id, 'ts', m.created_at, 'd', (m.created_at at time zone v_tz)::date, 'h', extract(hour from m.created_at at time zone v_tz)::int,
             'hora', to_char(m.created_at at time zone v_tz, 'HH24:MI'), 'sede_id', m.sede_id, 'sede', s.nombre, 'tipo', m.tipo,
             'producto', p.nombre, 'codigo', coalesce(p.codigo_barras, p.sku), 'categoria', p.categoria, 'cantidad', m.cantidad,
             'costo', case when v_costos then m.costo_total end, 'ref_tipo', m.referencia_tipo, 'folio', m.referencia_folio, 'nota', m.nota,
             'persona', coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), 'Sistema')) x
        from movimientos_inventario m join sedes s on s.id = m.sede_id join productos p on p.id = m.producto_id left join perfiles pf on pf.id = m.usuario_id
       where (m.created_at at time zone v_tz)::date between v_d and v_h order by m.created_at desc limit v_lim) t;

  elsif p_tipo = 'ventas' then
    select count(*) into v_total from ventas v where (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h;
    select coalesce(jsonb_agg(x order by x->>'ts' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', v.id, 'ts', coalesce(v.cobrada_en, v.created_at), 'folio', v.folio,
             'd', (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date, 'h', extract(hour from coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::int,
             'hora', to_char(coalesce(v.cobrada_en, v.created_at) at time zone v_tz, 'HH24:MI'), 'sede_id', v.sede_id, 'sede', s.nombre,
             'persona', coalesce(nullif(btrim(coalesce(pf.nombre, '') || ' ' || coalesce(pf.apellidos, '')), ''), '—'), 'estado', v.estado,
             'total', v.total, 'pagado', v.pagado_total, 'saldo', v.saldo,
             'metodos', (select string_agg(distinct pg.metodo, ', ') from pagos pg where pg.venta_id = v.id),
             'tipos', (select string_agg(distinct l.tipo, ', ') from venta_lineas l where l.venta_id = v.id),
             'conceptos', (select string_agg(coalesce(l.descripcion, ''), ' | ' order by l.orden) from venta_lineas l where l.venta_id = v.id),
             'lineas', coalesce((select jsonb_agg(jsonb_build_object('descripcion', l.descripcion, 'tipo', l.tipo, 'cantidad', l.cantidad, 'precio', l.precio_unitario, 'importe', l.importe) order by l.orden)
                                   from venta_lineas l where l.venta_id = v.id), '[]'::jsonb)) x
        from ventas v join sedes s on s.id = v.sede_id left join perfiles pf on pf.id = v.cajero_id
       where (coalesce(v.cobrada_en, v.created_at) at time zone v_tz)::date between v_d and v_h order by coalesce(v.cobrada_en, v.created_at) desc limit v_lim) t;

  else
    select count(*) into v_total from compras_documentos c where c.fecha between v_d and v_h;
    select coalesce(jsonb_agg(x order by x->>'d' desc, x->>'folio' desc), '[]'::jsonb) into v_filas from (
      select jsonb_build_object('id', c.id, 'd', c.fecha, 'folio', nullif(btrim(coalesce(c.serie, '') || coalesce(c.folio, '')), ''), 'sede_id', c.sede_id, 'sede', s.nombre,
             'proveedor', coalesce(pv.nombre, c.proveedor_texto, 'Sin proveedor'), 'subtotal', c.subtotal, 'iva', c.iva, 'total', c.total, 'fuente', c.fuente,
             'renglones', (select count(*) from compras_renglones r where r.documento_id = c.id),
             'conceptos', (select string_agg(coalesce(r.descripcion, ''), ' | ' order by r.orden) from compras_renglones r where r.documento_id = c.id),
             'lineas', coalesce((select jsonb_agg(jsonb_build_object('descripcion', r.descripcion, 'cantidad', r.cantidad, 'precio', r.costo_unitario, 'importe', r.importe) order by r.orden)
                                   from compras_renglones r where r.documento_id = c.id), '[]'::jsonb)) x
        from compras_documentos c join sedes s on s.id = c.sede_id left join proveedores pv on pv.id = c.proveedor_id
       where c.fecha between v_d and v_h order by c.fecha desc, c.folio desc nulls last limit v_lim) t;
  end if;

  return jsonb_build_object('tipo', p_tipo, 'total', v_total, 'truncado', v_total > v_lim, 'filas', v_filas);
end $$;
revoke all on function piefirme.tablero_detalle(text, date, date, integer) from public, anon;
grant execute on function piefirme.tablero_detalle(text, date, date, integer) to authenticated;

notify pgrst, 'reload schema';
