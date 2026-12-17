-- 487 · Traspasos · el administrador también elimina traspasos ya RECIBIDOS (pedido del dueño, 2026-12-17: limpiar los traspasos de prueba y arrancar desde cero).
-- Cambia solo la regla de la 482: antes un traspaso recibido (completo o con diferencias) lo borraba únicamente el Superadministrador.
-- Ahora lo borra también el administrador de la clínica (con acceso a la sucursal de origen o destino), siempre con motivo obligatorio.
-- Sin cambios: en tránsito (enviado) NO se borra, primero se cancela; el inventario NO se revierte (los movimientos del kardex son de solo inserción
-- y conservan el folio); partidas, eventos, respaldos y resoluciones se van en cascada; todo queda en bitácora (ahora con la marca «recibido»).
-- Si hace falta que el stock vuelva a un valor, eso es un ajuste de inventario o un conteo inicial, no esta función.
-- Reemplaza traspaso_eliminar de la 482. Depende de: 482.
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
  select coalesce(jsonb_agg(jsonb_build_object('producto_id', producto_id, 'enviada', cantidad_enviada, 'recibida', cantidad_recibida)), '[]'::jsonb)
    into v_lineas from piefirme.traspaso_lineas where traspaso_id = t.id;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (t.organizacion_id, auth.uid(), 'eliminar', 'traspasos', t.id::text,
          jsonb_build_object('folio', t.folio, 'estado', t.estado, 'origen', t.sede_origen_id, 'destino', t.sede_destino_id,
                             'partidas', v_lineas, 'motivo', p_motivo, 'recibido', t.estado in ('recibido_completo', 'recibido_con_diferencias'),
                             'inventario_revertido', false));
  perform set_config('app.c_rpc', 'on', true);
  delete from piefirme.traspasos where id = t.id;
  return jsonb_build_object('folio', t.folio, 'estado', t.estado);
end $$;
revoke all on function piefirme.traspaso_eliminar(uuid, text) from public, anon;
grant execute on function piefirme.traspaso_eliminar(uuid, text) to authenticated;
notify pgrst, 'reload schema';
