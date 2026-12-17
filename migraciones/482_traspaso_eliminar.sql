-- 482 · Traspasos · eliminar un traspaso (pedido del dueño, 2026-12-17).
-- Reglas: solo propietarios (administrador de la clínica, con acceso a la sucursal de origen o destino) y con motivo.
--   · solicitado / autorizado / borrador / cancelado: no hay inventario en movimiento (el cancelado ya lo devolvió) → se borra.
--   · enviado: NO se borra; primero se cancela (el stock regresa al origen) y después se elimina.
--   · recibido_completo / recibido_con_diferencias: el inventario ya entró al destino; solo el Superadministrador (rannix_staff) puede borrar
--     el registro y el inventario queda como está (los movimientos del kardex son de solo inserción y conservan el folio). Sirve para limpiar pruebas.
-- Las partidas, eventos, respaldos y resoluciones se van en cascada. La eliminación queda en bitácora con folio, estado, partidas y motivo.
set search_path = piefirme, piefirme_app, extensions;

create or replace function piefirme.traspaso_eliminar(p_traspaso uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare t piefirme.traspasos%rowtype; v_lineas jsonb;
begin
  select * into t from piefirme.traspasos where id = p_traspaso for update;
  if not found or t.organizacion_id <> piefirme_app.org_id() then raise exception 'traspaso inexistente' using errcode = 'PF404'; end if;
  if not piefirme_app.org_activa() then raise exception 'organización inactiva' using errcode = '42501'; end if;
  if piefirme_app.rol()::text <> 'administrador'
     or not (piefirme_app.puede_sede(t.sede_origen_id) or piefirme_app.puede_sede(t.sede_destino_id)) then
    raise exception 'solo Administración elimina traspasos' using errcode = '42501';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'el motivo es obligatorio' using errcode = '22023'; end if;
  if t.estado = 'enviado' then
    raise exception 'el traspaso está en tránsito: cancélalo primero (el stock regresa al origen) y luego elimínalo' using errcode = 'PF409';
  end if;
  if t.estado in ('recibido_completo', 'recibido_con_diferencias') and not piefirme_app.es_rannix() then
    raise exception 'el traspaso ya movió inventario al destino: solo el Superadministrador puede eliminarlo' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('producto_id', producto_id, 'enviada', cantidad_enviada, 'recibida', cantidad_recibida)), '[]'::jsonb)
    into v_lineas from piefirme.traspaso_lineas where traspaso_id = t.id;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (t.organizacion_id, auth.uid(), 'eliminar', 'traspasos', t.id::text,
          jsonb_build_object('folio', t.folio, 'estado', t.estado, 'origen', t.sede_origen_id, 'destino', t.sede_destino_id,
                             'partidas', v_lineas, 'motivo', p_motivo, 'inventario_revertido', false));
  perform set_config('app.c_rpc', 'on', true);
  delete from piefirme.traspasos where id = t.id;
  return jsonb_build_object('folio', t.folio, 'estado', t.estado);
end $$;
revoke all on function piefirme.traspaso_eliminar(uuid, text) from public, anon;
grant execute on function piefirme.traspaso_eliminar(uuid, text) to authenticated;
notify pgrst, 'reload schema';
