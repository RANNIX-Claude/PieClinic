-- 472 · Diferencia de capturas de precio (inventario inicial, pedido del dueño 2026-12-17).
--  · Pantalla en cuadrícula: foto de la captura, precio capturado, precio que leyó la etiqueta (OCR) o el del sistema, piezas y un cuadro para
--    corregir el precio y guardar, sin abrir otra ventana.
--  · invm_captura_precio_corregir(captura, precio): Administración fija el precio correcto del producto con invm_precio_decidir (catálogo con
--    histórico y la hoja de todas las sucursales) y quita la diferencia de PRECIO de las capturas de ese producto en conteos iniciales abiertos
--    (las demás diferencias —talla, color, código— se conservan). Lo quitado queda en la bitácora.
--  · con_inconsistencia es columna generada sobre inconsistencias: al quitar la de precio la captura deja de salir «por revisar» si no le queda otra.

create or replace function piefirme.invm_captura_precio_corregir(p_captura uuid, p_precio numeric) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); k piefirme.conteo_capturas%rowtype; r jsonb; v_n int; v_quitadas jsonb;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración corrige el precio' using errcode = '42501'; end if;
  if p_precio is null or p_precio <= 0 then raise exception 'el precio debe ser mayor que cero' using errcode = '22023'; end if;
  select * into k from piefirme.conteo_capturas where id = p_captura and organizacion_id = v_org;
  if not found then raise exception 'captura inexistente' using errcode = 'PF404'; end if;
  if not exists (select 1 from piefirme.conteos_fisicos c where c.id = k.conteo_id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado')) then
    raise exception 'el conteo de esa captura ya está cerrado' using errcode = 'PF409';
  end if;

  r := piefirme.invm_precio_decidir(k.producto_id, p_precio, null);

  select coalesce(jsonb_agg(jsonb_build_object('captura', x.id, 'inc', e)), '[]'::jsonb) into v_quitadas
    from piefirme.conteo_capturas x join piefirme.conteos_fisicos c on c.id = x.conteo_id, jsonb_array_elements(x.inconsistencias) e
   where x.producto_id = k.producto_id and x.organizacion_id = v_org and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado') and e->>'campo' = 'precio';

  update piefirme.conteo_capturas x
     set inconsistencias = coalesce((select jsonb_agg(e) from jsonb_array_elements(x.inconsistencias) e where e->>'campo' is distinct from 'precio'), '[]'::jsonb)
    from piefirme.conteos_fisicos c
   where c.id = x.conteo_id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado') and x.producto_id = k.producto_id and x.organizacion_id = v_org
     and exists (select 1 from jsonb_array_elements(x.inconsistencias) e where e->>'campo' = 'precio');
  get diagnostics v_n = row_count;

  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'captura_precio', p_captura::text,
          jsonb_build_object('producto', k.producto_id, 'precio', p_precio, 'capturado', k.precio_observado, 'diferencias_quitadas', v_quitadas));
  return r || jsonb_build_object('diferencias_resueltas', v_n);
end $$;
revoke all on function piefirme.invm_captura_precio_corregir(uuid, numeric) from public, anon;
grant execute on function piefirme.invm_captura_precio_corregir(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';
