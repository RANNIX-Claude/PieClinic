-- 424 · Inventario inicial móvil: «Lo que llevo, producto por producto» (pedido del dueño, 2026-12-12).
-- Quien captura (operario, encargado, inventarista…) ve CADA producto que ha alimentado en su sucursal con cuántas piezas puso,
-- para cotejarlo contra su inventario físico; con búsqueda por nombre, SKU, código, talla o color. Sin costos ni existencia del sistema
-- (respeta la cuenta a ciegas). Funciona aunque su captura ya esté cerrada (solo lectura). Marca lo que Administración ya validó.
create or replace function piefirme.invm_mis_productos(p_buscar text default null) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles; v_conteo uuid; v_estado text; v_zona uuid; v_b text := nullif(btrim(coalesce(p_buscar, '')), ''); v_sede text;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found then raise exception 'sin perfil activo' using errcode = '42501'; end if;
  if p.inv_sede_id is null then return jsonb_build_object('productos', 0, 'piezas', 0, 'lista', '[]'::jsonb, 'aviso', 'Todavía no tienes sucursal asignada para el inventario inicial'); end if;
  select nombre into v_sede from piefirme.sedes where id = p.inv_sede_id;
  select id, estado into v_conteo, v_estado from piefirme.conteos_fisicos where sede_id = p.inv_sede_id and tipo = 'inicial'
   order by (estado in ('borrador', 'capturado')) desc, created_at desc limit 1;
  select id into v_zona from piefirme.conteo_zonas where conteo_id = v_conteo and lower(btrim(nombre)) = lower(btrim('Móvil · ' || p.nombre));
  if v_zona is null then return jsonb_build_object('sede', v_sede, 'productos', 0, 'piezas', 0, 'lista', '[]'::jsonb); end if;

  return (with k as (
      select k.producto_id, sum(k.cantidad) piezas, max(k.actualizado_en) ultima, max(k.foto_path) foto_path
        from piefirme.conteo_capturas k where k.zona_id = v_zona group by k.producto_id),
    f as (
      select k.*, pr.nombre, pr.sku, pr.codigo_barras, pr.talla, pr.color, pr.modelo, pr.estado = 'provisional' nuevo,
             (v_estado not in ('borrador', 'capturado') or exists (select 1 from piefirme.conteo_lineas cl where cl.conteo_id = v_conteo and cl.producto_id = k.producto_id and cl.aplicado_en is not null)) validado
        from k join piefirme.productos pr on pr.id = k.producto_id)
    select jsonb_build_object('sede', v_sede, 'conteo_estado', v_estado,
      'productos', (select count(*) from f), 'piezas', (select coalesce(sum(piezas), 0) from f),
      'validados', (select count(*) from f where validado),
      'lista', coalesce((select jsonb_agg(jsonb_build_object('producto_id', producto_id, 'nombre', nombre, 'sku', sku, 'codigo', codigo_barras, 'talla', talla, 'color', color,
                     'modelo', modelo, 'piezas', piezas, 'ultima', ultima, 'nuevo', nuevo, 'validado', validado) order by nombre)
                  from f where v_b is null or concat_ws(' ', nombre, sku, codigo_barras, talla, color, modelo) ilike '%' || v_b || '%'), '[]'::jsonb)));
end $$;
revoke all on function piefirme.invm_mis_productos(text) from public, anon;
grant execute on function piefirme.invm_mis_productos(text) to authenticated;
notify pgrst, 'reload schema';
