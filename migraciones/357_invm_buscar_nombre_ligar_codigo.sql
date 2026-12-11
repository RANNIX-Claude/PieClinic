-- 357: si el código escaneado no existe, el inventarista busca el producto por NOMBRE en el catálogo y le LIGA ese código (en vez de crear un duplicado «nuevo»).
-- invm_buscar_nombre: coincidencias por nombre, SKU o marca (sin costos). invm_ligar_codigo: guarda el código en codigo_barras (si el producto no tiene) o en clave_alterna.
create or replace function piefirme.invm_buscar_nombre(p_texto text, p_limite int default 15) returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid; v_q text := lower(btrim(coalesce(p_texto, '')));
begin
  if length(v_q) < 3 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', p.id, 'nombre', p.nombre, 'sku', p.sku, 'marca', p.marca, 'talla', p.talla, 'color', p.color, 'codigo', p.codigo_barras, 'tiene_codigo', p.codigo_barras is not null) x
      from piefirme.productos p
     where p.organizacion_id = v_org and p.estado <> 'pausado' and p.tipo = 'venta'
       and (lower(p.nombre) like '%' || v_q || '%' or lower(p.sku) like '%' || v_q || '%' or lower(coalesce(p.marca, '')) like '%' || v_q || '%')
     order by (lower(p.nombre) like v_q || '%') desc, p.nombre limit least(coalesce(p_limite, 15), 30)) t), '[]'::jsonb);
end $$;

create or replace function piefirme.invm_ligar_codigo(p_producto uuid, p_codigo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(false); v_org uuid := (c->>'org')::uuid; v_cod text := btrim(coalesce(p_codigo, '')); pr piefirme.productos%rowtype; v_campo text;
begin
  if v_cod = '' then raise exception 'falta el código' using errcode = '22023'; end if;
  select * into pr from piefirme.productos where id = p_producto and organizacion_id = v_org and estado <> 'pausado';
  if not found then raise exception 'producto inexistente' using errcode = 'PF404'; end if;
  if exists (select 1 from piefirme.productos where organizacion_id = v_org and id <> pr.id and (codigo_barras = v_cod or sku = v_cod or clave_alterna = v_cod)) then
    raise exception 'ese código ya pertenece a otro producto' using errcode = 'PF409';
  end if;
  if pr.codigo_barras = v_cod or pr.sku = v_cod or pr.clave_alterna = v_cod then return jsonb_build_object('id', pr.id, 'ya_ligado', true); end if;
  if pr.codigo_barras is null then update piefirme.productos set codigo_barras = v_cod where id = pr.id; v_campo := 'codigo_barras';
  elsif pr.clave_alterna is null then update piefirme.productos set clave_alterna = v_cod where id = pr.id; v_campo := 'clave_alterna';
  else raise exception 'el producto ya tiene dos códigos; pide a Administración que lo ajuste' using errcode = 'PF409'; end if;
  insert into piefirme.bitacora (organizacion_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (v_org, auth.uid(), 'actualizar', 'productos', pr.id::text, jsonb_build_object('via', 'inventario_movil', 'codigo_ligado', v_cod, 'campo', v_campo));
  return jsonb_build_object('id', pr.id, 'ligado_en', v_campo);
end $$;

revoke all on function piefirme.invm_buscar_nombre(text, int), piefirme.invm_ligar_codigo(uuid, text) from public, anon;
grant execute on function piefirme.invm_buscar_nombre(text, int), piefirme.invm_ligar_codigo(uuid, text) to authenticated;
notify pgrst, 'reload schema';
