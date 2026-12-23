-- 563 · Editar producto › «Piezas por sucursal» (pedido del dueño, 2026-12-23): Administración escribe cuántas piezas hay de un producto en cada sucursal.
-- SOLO administrador. La existencia sigue cambiando únicamente por el kardex: cada cambio es un movimiento «ajuste» por la diferencia, con motivo
-- obligatorio, y queda en la bitácora. Todo o nada: si una sucursal falla no se cambia ninguna. Depende de: 040, 078.
--   · producto_piezas(producto)                    → por sucursal activa: existencia y, si no se puede cambiar ahí, el porqué (bloqueo).
--   · producto_piezas_fijar(producto, cambios, motivo) → cambios = [{ sede_id, antes, piezas }]; «antes» es lo que la persona vio en pantalla:
--     si entretanto hubo una venta o un traspaso se rechaza, para no borrar ese movimiento.
create or replace function piefirme_app.piezas_bloqueo(p_org uuid, p_sede uuid, p_producto uuid) returns text
language sql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
  select case
    -- Al aprobar un conteo inicial lo no contado queda en cero: lo escrito aquí se perdería. La captura complementaria (520) no pone en cero.
    when exists (select 1 from piefirme.conteos_fisicos c where c.organizacion_id = p_org and c.sede_id = p_sede and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado')
                    and coalesce((to_jsonb(c) ->> 'complemento')::boolean, false) = false)
      then 'Tiene abierto su inventario inicial: captúralo en ese conteo'
    when exists (select 1 from piefirme.lotes_producto l where l.organizacion_id = p_org and l.sede_id = p_sede and l.producto_id = p_producto and l.existencia > 0)
      then 'Tiene piezas por lote: ajústalas en Mermas y conteos'
  end
$$;
revoke all on function piefirme_app.piezas_bloqueo(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function piefirme.producto_piezas(p_producto uuid) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id();
begin
  if v_org is null or piefirme_app.es_admin() is not true then raise exception 'solo Administración cambia las piezas por sucursal' using errcode = '42501'; end if;
  if not exists (select 1 from piefirme.productos where id = p_producto and organizacion_id = v_org) then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('sede_id', s.id, 'nombre', s.nombre, 'existencia', coalesce(i.existencia, 0)::float8,
                                    'bloqueo', piefirme_app.piezas_bloqueo(v_org, s.id, p_producto)) order by s.nombre)
                     from piefirme.sedes s left join piefirme.inventario_sede i on i.sede_id = s.id and i.producto_id = p_producto
                    where s.organizacion_id = v_org and s.activa), '[]'::jsonb);
end $$;

create or replace function piefirme.producto_piezas_fijar(p_producto uuid, p_cambios jsonb, p_motivo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); v_motivo text := btrim(coalesce(p_motivo, '')); p piefirme.productos%rowtype; c record; v_sede text; v_ahora numeric; v_bloqueo text; v_n int := 0;
begin
  if v_org is null or piefirme_app.org_activa() is not true or piefirme_app.es_admin() is not true then
    raise exception 'solo Administración cambia las piezas por sucursal' using errcode = '42501';
  end if;
  select * into p from piefirme.productos where id = p_producto and organizacion_id = v_org;
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if p.estado not in ('activo', 'sin_existencia') then
    raise exception 'el producto está % en el catálogo: actívalo o complétalo antes de cambiar sus piezas', p.estado using errcode = 'PF409';
  end if;
  if length(v_motivo) < 5 then raise exception 'indica el motivo del cambio' using errcode = '22023'; end if;
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'array' or jsonb_array_length(p_cambios) = 0 then raise exception 'no hay cambios que guardar' using errcode = '22023'; end if;
  if (select count(*) <> count(distinct x ->> 'sede_id') from jsonb_array_elements(p_cambios) x) then raise exception 'una sucursal viene repetida' using errcode = '22023'; end if;

  for c in select (x ->> 'sede_id')::uuid as sede_id, (x ->> 'antes')::numeric as antes, (x ->> 'piezas')::numeric as piezas from jsonb_array_elements(p_cambios) x order by 1 loop
    select nombre into v_sede from piefirme.sedes where id = c.sede_id and organizacion_id = v_org and activa;
    if not found or piefirme_app.puede_sede(c.sede_id) is not true then raise exception 'sucursal no permitida' using errcode = '42501'; end if;
    if c.piezas is null or c.antes is null or c.piezas < 0 or c.piezas > 99999 or c.piezas <> trunc(c.piezas) then
      raise exception '%: las piezas deben ser un número entero, cero o más', v_sede using errcode = '22023';
    end if;
    v_bloqueo := piefirme_app.piezas_bloqueo(v_org, c.sede_id, p_producto);
    if v_bloqueo is not null then raise exception '%: %', v_sede, v_bloqueo using errcode = 'PF409'; end if;
    insert into piefirme.inventario_sede (organizacion_id, sede_id, producto_id, existencia) values (v_org, c.sede_id, p_producto, 0) on conflict (sede_id, producto_id) do nothing;
    select existencia into v_ahora from piefirme.inventario_sede where sede_id = c.sede_id and producto_id = p_producto for update;
    if v_ahora <> c.antes then
      raise exception '%: ahora hay % pieza(s), no %. Revisa y vuelve a guardar', v_sede, trim_scale(v_ahora), trim_scale(c.antes) using errcode = 'PF409';
    end if;
    continue when c.piezas = v_ahora;
    insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, referencia_id, nota, usuario_id, fecha)
    values (v_org, c.sede_id, p_producto, 'ajuste', c.piezas - v_ahora, 'edicion_producto', p_producto, left('Piezas corregidas en Editar producto: ' || v_motivo, 500), auth.uid(), now());
    insert into piefirme.bitacora (organizacion_id, usuario_id, sede_id, accion, entidad, entidad_id, detalle)
    values (v_org, auth.uid(), c.sede_id, 'actualizar', 'inventario_sede', p_producto::text,
            jsonb_build_object('origen', 'edicion_producto', 'producto', p.nombre, 'antes', v_ahora, 'despues', c.piezas, 'motivo', v_motivo));
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('cambiadas', v_n, 'filas', piefirme.producto_piezas(p_producto));
end $$;
revoke all on function piefirme.producto_piezas(uuid) from public, anon;
revoke all on function piefirme.producto_piezas_fijar(uuid, jsonb, text) from public, anon;
grant execute on function piefirme.producto_piezas(uuid) to authenticated;
grant execute on function piefirme.producto_piezas_fijar(uuid, jsonb, text) to authenticated;
notify pgrst, 'reload schema';
