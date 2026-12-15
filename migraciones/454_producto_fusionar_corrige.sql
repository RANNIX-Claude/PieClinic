-- 454 · Corrige producto_fusionar (430). Dos fallas halladas al fusionar duplicados del inventario inicial (2026-12-15):
--  (1) La lista de tablas que el barrido genérico debe saltarse comparaba c.conrelid::regclass::text con 'piefirme.<tabla>', pero con el
--      search_path de la función el texto sale SIN esquema ('proveedor_productos'), así que nunca coincidía: el barrido volvía a mover
--      proveedor_productos (choque de llave única si los dos ya tenían el mismo proveedor) y también movía precios del absorbido al que se
--      conserva, contra lo que dice el comentario. Ahora se compara por oid (regclass).
--  (2) El que se conserva heredaba modelo/talla/color del absorbido ANTES de pausar a éste, y el índice productos_variante_unica
--      (organizacion_id, modelo, color, talla) chocaba con el absorbido. Ahora el absorbido se pausa primero y, si hereda su variante,
--      la suelta (la ficha original completa queda en la bitácora); si la variante resultante ya es de un tercer producto, el que se
--      conserva se queda con la suya.
create or replace function piefirme.producto_fusionar(p_conservar uuid, p_absorber uuid) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.org_id(); a piefirme.productos%rowtype; b piefirme.productos%rowtype; k record; d record; v_n int; v_mov jsonb := '{}'::jsonb; v_cap jsonb;
        v_modelo text; v_talla text; v_color text;
begin
  if not piefirme_app.es_admin() then raise exception 'solo Administración fusiona productos' using errcode = '42501'; end if;
  if p_conservar = p_absorber then raise exception 'elige dos productos distintos' using errcode = '22023'; end if;
  select * into a from piefirme.productos where id = p_conservar and organizacion_id = v_org for update;
  select * into b from piefirme.productos where id = p_absorber and organizacion_id = v_org for update;
  if a.id is null or b.id is null then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if b.estado = 'pausado' then raise exception 'ese producto ya está en pausa (¿ya se fusionó?)' using errcode = 'PF409'; end if;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_cap from piefirme.conteo_capturas x where x.producto_id = p_absorber;

  -- capturas: misma zona → se suman piezas y se completan foto y precio; si no, la captura pasa al producto que se conserva
  for k in select * from piefirme.conteo_capturas where producto_id = p_absorber loop
    if exists (select 1 from piefirme.conteo_capturas where producto_id = p_conservar and zona_id is not distinct from k.zona_id) then
      update piefirme.conteo_capturas set cantidad = cantidad + k.cantidad, foto_path = coalesce(foto_path, k.foto_path), foto_atras_path = coalesce(foto_atras_path, k.foto_atras_path),
             precio_observado = coalesce(precio_observado, k.precio_observado),
             inconsistencias = coalesce(inconsistencias, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('campo', 'fusion', 'mensaje', 'Se sumaron ' || k.cantidad || ' pzas de un duplicado fusionado.'))
       where producto_id = p_conservar and zona_id is not distinct from k.zona_id;
      delete from piefirme.conteo_capturas where id = k.id;   -- su copia íntegra queda en la bitácora (capturas_absorbidas)
    else
      update piefirme.conteo_capturas set producto_id = p_conservar where id = k.id;
    end if;
  end loop;
  -- existencia por sucursal: misma sucursal → se suma
  for k in select * from piefirme.inventario_sede where producto_id = p_absorber loop
    if exists (select 1 from piefirme.inventario_sede where producto_id = p_conservar and sede_id = k.sede_id) then
      update piefirme.inventario_sede set existencia = existencia + k.existencia where producto_id = p_conservar and sede_id = k.sede_id;
      update piefirme.inventario_sede set existencia = 0 where id = k.id;
    else
      update piefirme.inventario_sede set producto_id = p_conservar where id = k.id;
    end if;
  end loop;
  insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id)
  select organizacion_id, proveedor_id, p_conservar from piefirme.proveedor_productos where producto_id = p_absorber on conflict (proveedor_id, producto_id) do nothing;
  update piefirme.producto_imagenes set producto_id = p_conservar, principal = false where producto_id = p_absorber;
  -- todo lo demás que haga referencia al producto (menos precios: el absorbido conserva su historial y el precio único se decide aparte)
  for d in select c.conrelid::regclass::text as tabla, a2.attname as col
             from pg_constraint c join pg_attribute a2 on a2.attrelid = c.conrelid and a2.attnum = any(c.conkey)
            where c.contype = 'f' and c.confrelid = 'piefirme.productos'::regclass
              and c.conrelid not in ('piefirme.precios'::regclass, 'piefirme.conteo_capturas'::regclass, 'piefirme.inventario_sede'::regclass,
                                     'piefirme.proveedor_productos'::regclass, 'piefirme.producto_imagenes'::regclass) loop
    begin
      execute format('update %s set %I = $1 where %I = $2', d.tabla, d.col, d.col) using p_conservar, p_absorber;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_mov := v_mov || jsonb_build_object(d.tabla, v_n); end if;
    exception when others then
      raise exception 'No se puede fusionar automáticamente: % (%). No se cambió nada.', d.tabla, sqlerrm using errcode = 'PF409';
    end;
  end loop;
  -- variante (modelo, color, talla) que tendrá el que se conserva; si ya es de un tercer producto, se queda con la suya
  v_modelo := coalesce(a.modelo, b.modelo); v_talla := coalesce(a.talla, b.talla); v_color := coalesce(a.color, b.color);
  if v_modelo is not null and exists (select 1 from piefirme.productos x where x.organizacion_id = v_org and x.id not in (a.id, b.id) and x.modelo = v_modelo
                                         and lower(coalesce(x.color, '')) = lower(coalesce(v_color, '')) and lower(coalesce(x.talla, '')) = lower(coalesce(v_talla, ''))) then
    v_modelo := a.modelo; v_talla := a.talla; v_color := a.color;
  end if;
  -- primero se pausa el absorbido (suelta su código y, si el que se conserva toma su variante, también la variante)
  update piefirme.productos set estado = 'pausado', codigo_barras = null, sku = left(b.sku, 60) || '-FUS-' || left(replace(b.id::text, '-', ''), 6),
         modelo = case when v_modelo is not null and v_modelo = b.modelo then null else b.modelo end,
         provisional_nota = left(concat_ws(' · ', b.provisional_nota, 'Fusionado en ' || coalesce(a.folio, a.sku, a.nombre) || ' (' || p_conservar || ')'), 500)
   where id = p_absorber;
  -- fichas: el que se conserva recibe el código del absorbido si no tenía, o como clave alterna
  update piefirme.productos set
         codigo_barras = coalesce(a.codigo_barras, b.codigo_barras),
         clave_alterna = case when a.codigo_barras is not null and b.codigo_barras is not null and b.codigo_barras <> a.codigo_barras and a.clave_alterna is null then b.codigo_barras else a.clave_alterna end,
         marca = coalesce(a.marca, b.marca), modelo = v_modelo, talla = v_talla, color = v_color,
         nombre_original = coalesce(a.nombre_original, b.nombre_original), provisional_foto_path = coalesce(a.provisional_foto_path, b.provisional_foto_path),
         provisional_foto_atras_path = coalesce(a.provisional_foto_atras_path, b.provisional_foto_atras_path), imagen_path = coalesce(a.imagen_path, b.imagen_path)
   where id = p_conservar;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'fusionar', 'producto', p_conservar::text,
          jsonb_build_object('conservado', to_jsonb(a), 'absorbido', to_jsonb(b), 'capturas_absorbidas', v_cap, 'referencias_movidas', v_mov));
  return jsonb_build_object('ok', true, 'conservado', p_conservar, 'absorbido', p_absorber, 'referencias_movidas', v_mov);
end $$;
revoke all on function piefirme.producto_fusionar(uuid, uuid) from public, anon;
grant execute on function piefirme.producto_fusionar(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
