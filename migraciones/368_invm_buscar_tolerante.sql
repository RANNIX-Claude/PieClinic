-- 368 · invm_buscar tolerante: encuentra un producto aunque el código escaneado difiera en dígitos de los extremos del guardado (p. ej. 7502276688744 vs 502276688744),
-- y por el SKU provisional. Corrige que un producto dado de alta desde el celular «ya no se encontraba» al volver a escanearlo.
create or replace function piefirme.invm_buscar(p_codigo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v text := btrim(coalesce(p_codigo, '')); pr piefirme.productos%rowtype; v_prod uuid; v_precio numeric; v_cap record; v_exist numeric; v_hoy date;
begin
  if v = '' then return null; end if;
  -- misma regla de búsqueda que producto_por_codigo (que solo acepta administrador/recepción/supervisor): código de barras, SKU o clave alterna; luego sin ceros a la izquierda
  select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and (p.codigo_barras = v or p.sku = v or p.clave_alterna = v)
   order by (p.codigo_barras = v) desc, (p.estado = 'activo') desc, p.created_at limit 1;
  if not found then
    select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and p.codigo_barras is not null
       and ltrim(p.codigo_barras, '0') = ltrim(v, '0') and ltrim(v, '0') <> '' order by (p.estado = 'activo') desc, p.created_at limit 1;
    if not found then
      -- 368: el código escaneado y el guardado pueden diferir en dígitos de los extremos (lectura parcial de la cámara, 7 inicial, dígito verificador):
      -- se acepta si uno contiene al otro con al menos 10 dígitos, o si coincide con el SKU provisional.
      select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado'
         and ((v ~ '^[0-9]{10,}$' and p.codigo_barras ~ '^[0-9]{10,}$' and (v like '%' || p.codigo_barras or p.codigo_barras like '%' || v or v like p.codigo_barras || '%' or p.codigo_barras like v || '%'))
              or p.sku = 'PROV-' || v)
       order by (p.estado = 'activo') desc, p.created_at limit 1;
      if not found then return null; end if;
    end if;
  end if;
  v_prod := pr.id; v_hoy := piefirme_app.hoy_org((c->>'org')::uuid);
  select precio into v_precio from piefirme.precios where producto_id = v_prod and item_tipo = 'producto' and sede_id is null
     and vigente_desde <= v_hoy and (vigente_hasta is null or vigente_hasta >= v_hoy) order by vigente_desde desc limit 1;
  select cantidad, foto_path, precio_observado into v_cap from piefirme.conteo_capturas where zona_id = (c->>'zona')::uuid and producto_id = v_prod;
  if not (c->>'ciego')::boolean then
    select coalesce(sum(existencia), 0) into v_exist from piefirme.inventario_sede where producto_id = v_prod and sede_id = (c->>'sede')::uuid;
  end if;
  return jsonb_build_object('id', v_prod, 'nombre', pr.nombre, 'precio_lista', v_precio,
    'existencia_sistema', case when (c->>'ciego')::boolean then null else v_exist end,
    'ya_contado', v_cap.cantidad, 'foto_path', v_cap.foto_path, 'precio_observado', v_cap.precio_observado, 'ciego', (c->>'ciego')::boolean);
end $$;
revoke all on function piefirme.invm_buscar(text) from public, anon;
grant execute on function piefirme.invm_buscar(text) to authenticated;
notify pgrst, 'reload schema';
