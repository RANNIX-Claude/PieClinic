-- 494 · Quien empacó o envió un traspaso no puede recibirlo (decisión del dueño, 2026-12-17): «el que envía solo envía; el que recibe firma».
-- Hasta ahora solo se pedía rol administrador/encargado con acceso a la sucursal destino; un administrador (acceso a todas las sedes) podía enviar y
-- recibir el mismo paquete. Ahora la función de recepción (y por tanto la recepción firmada, que la llama) lo rechaza si quien recibe es quien lo
-- empacó o envió. Lo demás de la función es idéntico a la 364.

create or replace function piefirme.traspaso_recibir(p_traspaso uuid, p_lineas jsonb default null) returns text
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; x record; l record; v_lote uuid; v_lo piefirme.lotes_producto%rowtype; v_dif boolean := false; v_estado text; v_n int; v_c int; v_env numeric;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso for update;
  if not found then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if t.estado <> 'enviado' then raise exception 'el traspaso está %, no se puede recibir', t.estado using errcode = 'PF409'; end if;
  if piefirme_app.rol()::text not in ('administrador', 'encargado') or not piefirme_app.puede_sede(t.sede_destino_id) then
    raise exception 'solo la encargada de la sucursal que recibe confirma la recepción' using errcode = '42501';
  end if;
  -- 494: quien armó o envió el traspaso no lo recibe (separación de funciones): lo recibe y firma la sucursal destino
  if auth.uid() is not null and auth.uid() in (t.enviado_por, t.empacado_por) then
    raise exception 'quien empacó o envió el traspaso no puede recibirlo: lo recibe y firma la sucursal destino' using errcode = '42501';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' then raise exception 'palomea cada partida: indica lo que llegó de cada una' using errcode = '22023'; end if;
  select count(*) into v_n from piefirme.traspaso_lineas where traspaso_id = t.id;
  select count(distinct r.linea_id) into v_c
    from jsonb_to_recordset(p_lineas) as r(linea_id uuid, cantidad_recibida numeric, motivo text)
    join piefirme.traspaso_lineas tl on tl.id = r.linea_id and tl.traspaso_id = t.id where r.cantidad_recibida is not null;
  if v_c <> v_n then raise exception 'faltan partidas por palomear (% de %)', v_c, v_n using errcode = '22023'; end if;
  for x in select * from jsonb_to_recordset(p_lineas) as r(linea_id uuid, cantidad_recibida numeric, motivo text) loop
    select cantidad_enviada into v_env from piefirme.traspaso_lineas where id = x.linea_id and traspaso_id = t.id;
    if x.cantidad_recibida < 0 or x.cantidad_recibida > v_env then raise exception 'lo recibido debe estar entre 0 y lo enviado (%)', v_env using errcode = '22023'; end if;
    if x.cantidad_recibida < v_env and coalesce(btrim(x.motivo), '') = '' then raise exception 'indica el motivo de lo que no llegó' using errcode = '22023'; end if;
    update piefirme.traspaso_lineas set cantidad_recibida = x.cantidad_recibida, motivo_diferencia = nullif(btrim(coalesce(x.motivo, '')), '') where id = x.linea_id and traspaso_id = t.id;
  end loop;
  for l in select * from piefirme.traspaso_lineas where traspaso_id = t.id loop
    v_lote := null;
    if l.cantidad_recibida > 0 then
      if l.lote_id is not null then
        select * into v_lo from piefirme.lotes_producto where id = l.lote_id;
        select id into v_lote from piefirme.lotes_producto
         where sede_id = t.sede_destino_id and producto_id = l.producto_id
           and coalesce(numero_lote, '') = coalesce(v_lo.numero_lote, '') and coalesce(caducidad, date '1900-01-01') = coalesce(v_lo.caducidad, date '1900-01-01');
        if v_lote is null then
          v_lote := gen_random_uuid();
          insert into piefirme.lotes_producto (id, organizacion_id, sede_id, producto_id, numero_lote, caducidad, proveedor_id, estado)
          values (v_lote, t.organizacion_id, t.sede_destino_id, l.producto_id, v_lo.numero_lote, v_lo.caducidad, v_lo.proveedor_id,
                  case when v_lo.estado = 'bloqueado' then 'bloqueado' else 'vigente' end);
        end if;
      end if;
      insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_id, referencia_folio)
      values (t.organizacion_id, t.sede_destino_id, l.producto_id, v_lote, 'traspaso_entrada', l.cantidad_recibida, l.costo_unitario, 'traspaso', t.id, t.folio);
    end if;
    if l.cantidad_recibida < l.cantidad_enviada then
      v_dif := true;
      insert into piefirme.mermas (organizacion_id, sede_id, producto_id, lote_id, cantidad, motivo, tipo, es_reclamacion, traspaso_id)
      values (t.organizacion_id, t.sede_destino_id, l.producto_id, coalesce(v_lote, l.lote_id), l.cantidad_enviada - l.cantidad_recibida,
              coalesce(l.motivo_diferencia, 'Diferencia en recepción del traspaso ' || t.folio), 'reclamacion_traspaso', true, t.id);
    end if;
  end loop;
  v_estado := case when v_dif then 'recibido_con_diferencias' else 'recibido_completo' end;
  update piefirme.traspasos set estado = v_estado, recibio_por = auth.uid(), recibido_en = now() where id = t.id;
  return v_estado;
end $$;
revoke all on function piefirme.traspaso_recibir(uuid, jsonb) from public, anon;
grant execute on function piefirme.traspaso_recibir(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
