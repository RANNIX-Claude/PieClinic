-- 470 · Recepción de traspaso con evidencia digital («como el repartidor de Amazon»). Pedido del dueño, 2026-12-17.
-- Problema: entregaban el producto y después la encargada decía «no venía, la caja venía vacía». El vale en papel se pierde.
-- Al recibir quedan: quién recibe (nombre de la persona de la tienda), foto de evidencia de la entrega, firma en el celular y,
-- por partida, cómo llegó (completo, faltante, vacío, dañado) con foto obligatoria si viene vacío o dañado.
-- Archivos en el bucket de documentos: <organizacion_id>/traspasos/<traspaso_id>/<archivo>. Lo ya existente (364) no se toca:
-- traspaso_recibir sigue igual y esta función la envuelve.

alter table piefirme.traspasos add column if not exists recibio_nombre     text;
alter table piefirme.traspasos add column if not exists recibio_firma_path text;
alter table piefirme.traspasos add column if not exists recibio_foto_path  text;
alter table piefirme.traspasos add column if not exists entrego_nombre     text;
alter table piefirme.traspasos add column if not exists entrego_firma_path text;
alter table piefirme.traspasos add column if not exists recibio_nota       text;   -- observaciones al firmar («falta el documento tal»)

alter table piefirme.traspaso_lineas add column if not exists condicion      text;
alter table piefirme.traspaso_lineas add column if not exists evidencia_path text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'traspaso_lineas_condicion_chk') then
    alter table piefirme.traspaso_lineas add constraint traspaso_lineas_condicion_chk check (condicion is null or condicion in ('completo', 'faltante', 'vacio', 'danado'));
  end if;
end $$;

drop function if exists piefirme.traspaso_recibir_firmado(uuid, jsonb, text, text, text, text, text);
-- p_lineas: [{linea_id, cantidad_recibida, condicion, motivo, evidencia_path}]
create or replace function piefirme.traspaso_recibir_firmado(
  p_traspaso uuid, p_lineas jsonb, p_recibio_nombre text, p_firma_path text, p_foto_path text,
  p_entrego_nombre text default null, p_entrego_firma_path text default null, p_nota text default null) returns text
language plpgsql set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; x record; v_env numeric; v_estado text; v_pref text; v_lin jsonb := '[]'::jsonb; v_mot text;
begin
  perform set_config('app.c_rpc', 'on', true);
  select * into t from piefirme.traspasos where id = p_traspaso;
  if not found then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if coalesce(btrim(p_recibio_nombre), '') = '' then raise exception 'escribe el nombre de quien recibe' using errcode = '22023'; end if;
  if coalesce(btrim(p_firma_path), '') = '' then raise exception 'falta la firma de quien recibe' using errcode = '22023'; end if;
  if coalesce(btrim(p_foto_path), '') = '' then raise exception 'falta la foto de evidencia de la entrega' using errcode = '22023'; end if;
  v_pref := t.organizacion_id::text || '/traspasos/' || t.id::text || '/';
  if left(p_firma_path, length(v_pref)) <> v_pref or left(p_foto_path, length(v_pref)) <> v_pref
     or (p_entrego_firma_path is not null and left(p_entrego_firma_path, length(v_pref)) <> v_pref) then
    raise exception 'los archivos de evidencia no corresponden a este traspaso' using errcode = '22023';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' then raise exception 'revisa cada partida' using errcode = '22023'; end if;

  for x in select * from jsonb_to_recordset(p_lineas) as r(linea_id uuid, cantidad_recibida numeric, condicion text, motivo text, evidencia_path text) loop
    select cantidad_enviada into v_env from piefirme.traspaso_lineas where id = x.linea_id and traspaso_id = t.id;
    if not found then raise exception 'partida ajena al traspaso' using errcode = '22023'; end if;
    if coalesce(x.condicion, '') not in ('completo', 'faltante', 'vacio', 'danado') then raise exception 'indica cómo llegó cada partida' using errcode = '22023'; end if;
    if x.condicion = 'completo' and x.cantidad_recibida <> v_env then raise exception 'una partida «completa» debe recibirse completa' using errcode = '22023'; end if;
    if x.condicion <> 'completo' and x.cantidad_recibida >= v_env then raise exception 'si llegó faltante, vacía o dañada, lo recibido en buen estado debe ser menor a lo enviado' using errcode = '22023'; end if;
    if x.condicion = 'vacio' and x.cantidad_recibida <> 0 then raise exception 'una partida vacía se recibe en cero' using errcode = '22023'; end if;
    if x.condicion in ('vacio', 'danado') and coalesce(btrim(x.evidencia_path), '') = '' then raise exception 'toma foto de la partida vacía o dañada' using errcode = '22023'; end if;
    if x.evidencia_path is not null and left(x.evidencia_path, length(v_pref)) <> v_pref then raise exception 'los archivos de evidencia no corresponden a este traspaso' using errcode = '22023'; end if;
    v_mot := case x.condicion when 'faltante' then 'Faltante' when 'vacio' then 'Caja vacía' when 'danado' then 'Dañado' else null end
             || case when coalesce(btrim(x.motivo), '') <> '' then ': ' || btrim(x.motivo) else '' end;
    v_lin := v_lin || jsonb_build_object('linea_id', x.linea_id, 'cantidad_recibida', x.cantidad_recibida, 'motivo', v_mot);
    update piefirme.traspaso_lineas set condicion = x.condicion, evidencia_path = nullif(btrim(coalesce(x.evidencia_path, '')), '') where id = x.linea_id and traspaso_id = t.id;
  end loop;

  v_estado := piefirme.traspaso_recibir(p_traspaso, v_lin);   -- valida permisos, estado y que estén todas las partidas; mueve inventario y formaliza diferencias
  update piefirme.traspasos
     set recibio_nombre = btrim(p_recibio_nombre), recibio_firma_path = p_firma_path, recibio_foto_path = p_foto_path,
         entrego_nombre = nullif(btrim(coalesce(p_entrego_nombre, '')), ''), entrego_firma_path = p_entrego_firma_path,
         recibio_nota = nullif(btrim(coalesce(p_nota, '')), '')
   where id = t.id;
  return v_estado;
end $$;
revoke all on function piefirme.traspaso_recibir_firmado(uuid, jsonb, text, text, text, text, text, text) from public, anon;
grant execute on function piefirme.traspaso_recibir_firmado(uuid, jsonb, text, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
