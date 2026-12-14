-- 436 · «Precio propuesto» del inventario móvil decía de quién NO era (reporte del dueño, 2026-12-14, Muslera neopreno PRD-005274):
-- el móvil mostraba «$240.00 (por aprobar)» junto a «Dado de alta por Irma», pero Irma (Pabellón del Valle) capturó $340; los $240 eran de
-- María (Centenario), que lo contó un día después. invm_buscar tomaba solo el precio pendiente MÁS RECIENTE de cualquier sucursal, sin decir
-- de quién ni de dónde. Ahora muestra el último precio propuesto de CADA sucursal con quién lo puso, p. ej.
-- «$340.00 · Irma, Pie Clinic Pabellón del Valle | $240.00 · María, Centenario (matriz) (por aprobar)». Misma definición que la 410 en lo demás.
-- No cambia ningún dato.

create or replace function piefirme.invm_buscar(p_codigo text) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare c jsonb := piefirme_app.invm_ctx(true); v text := btrim(coalesce(p_codigo, '')); pr piefirme.productos%rowtype; v_prod uuid; v_precio numeric; v_cap record; v_exist numeric; v_hoy date;
begin
  if v = '' then return null; end if;
  select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and (p.codigo_barras = v or p.sku = v or p.clave_alterna = v)
   order by (p.codigo_barras = v) desc, (p.estado = 'activo') desc, p.created_at limit 1;
  if not found then
    select * into pr from piefirme.productos p where p.organizacion_id = (c->>'org')::uuid and p.estado <> 'pausado' and p.codigo_barras is not null
       and ltrim(p.codigo_barras, '0') = ltrim(v, '0') and ltrim(v, '0') <> '' order by (p.estado = 'activo') desc, p.created_at limit 1;
    if not found then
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
  select cantidad, foto_path, foto_atras_path, precio_observado, inconsistencias into v_cap from piefirme.conteo_capturas where zona_id = (c->>'zona')::uuid and producto_id = v_prod;
  if not (c->>'ciego')::boolean then
    select coalesce(sum(existencia), 0) into v_exist from piefirme.inventario_sede where producto_id = v_prod and sede_id = (c->>'sede')::uuid;
  end if;
  return jsonb_build_object('id', v_prod, 'nombre', pr.nombre, 'precio_lista', v_precio,
    'existencia_sistema', case when (c->>'ciego')::boolean then null else v_exist end,
    'ya_contado', v_cap.cantidad, 'foto_path', v_cap.foto_path, 'foto_atras_path', v_cap.foto_atras_path, 'precio_observado', v_cap.precio_observado, 'ciego', (c->>'ciego')::boolean,
    'inconsistencias', coalesce(v_cap.inconsistencias, '[]'::jsonb),
    -- las dos fotos con que se dio de alta (frente y vuelta); si no hay, la última foto que alguien tomó al contarlo
    'fotos', jsonb_strip_nulls(jsonb_build_object(
      'frente', coalesce(pr.provisional_foto_path, (select k.foto_path from piefirme.conteo_capturas k where k.producto_id = v_prod and k.foto_path is not null order by k.actualizado_en desc limit 1)),
      -- fotografías del catálogo (Fotografías de productos): la principal primero; bucket del catálogo, no el del inventario móvil
      'catalogo', (select jsonb_agg(i.path order by i.principal desc, i.orden, i.created_at) from (select * from piefirme.producto_imagenes pi
                    where pi.producto_id = v_prod order by pi.principal desc, pi.orden, pi.created_at limit 6) i),
      'catalogo_principal', pr.imagen_path,
      'atras', coalesce(pr.provisional_foto_atras_path, (select k.foto_atras_path from piefirme.conteo_capturas k where k.producto_id = v_prod and k.foto_atras_path is not null order by k.actualizado_en desc limit 1)))),
    'atributos', jsonb_strip_nulls(jsonb_build_object(
      'sku', pr.sku, 'codigo_barras', pr.codigo_barras, 'linea', pr.categoria,
      'tipo', (select t.nombre from piefirme.tipos_producto t where t.id = pr.tipo_producto_id),
      'fabricante', pr.marca, 'modelo', pr.modelo, 'talla', pr.talla, 'color', pr.color,
      'medida', case when pr.medida_ancho is not null or pr.medida_alto is not null then concat_ws(' × ', pr.medida_ancho::text, pr.medida_alto::text) || ' cm' end,
      'proveedor', coalesce((select v2.nombre from piefirme.proveedor_productos pp join piefirme.proveedores v2 on v2.id = pp.proveedor_id
                              where pp.producto_id = pr.id order by pp.ultima_compra desc nulls last, pp.updated_at desc nulls last limit 1), pr.provisional_proveedor),
      'estado', pr.estado,
      'descripcion', nullif(btrim(coalesce(pr.descripcion_web, '')), ''),
      'precio_propuesto', (select string_agg('$' || to_char(x.precio, 'FM999,999,990.00') || ' · ' || coalesce(x.persona, '¿?') || ', ' || coalesce(x.sede, '¿?'), ' | ' order by x.propuesto_en)
                                  || ' (por aprobar)'
                             from (select distinct on (o.sede_id) o.precio, o.propuesto_en, pf.nombre as persona, s.nombre as sede
                                     from piefirme.inv_precios_observados o
                                     left join piefirme.perfiles pf on pf.id = o.propuesto_por
                                     left join piefirme.sedes s on s.id = o.sede_id
                                    where o.producto_id = v_prod and o.estado = 'pendiente'
                                    order by o.sede_id, o.propuesto_en desc) x),
      'contado_sucursal', case when (c->>'ciego')::boolean then null else
                            (select sum(k.cantidad)::numeric(14,0)::text || ' pzas · ' || string_agg(distinct coalesce(pf.nombre, '¿?'), ', ')
                               from piefirme.conteo_capturas k left join piefirme.perfiles pf on pf.id = k.actualizado_por
                              where k.conteo_id = (c->>'conteo')::uuid and k.producto_id = v_prod) end,
      'alta', case when pr.provisional_en is not null then
                coalesce((select pf.nombre from piefirme.perfiles pf where pf.id = pr.provisional_por), '¿?') || ' · ' || to_char(pr.provisional_en at time zone 'America/Mexico_City', 'DD/MM/YYYY HH24:MI') end)));
end $$;
revoke all on function piefirme.invm_buscar(text) from public, anon;
grant execute on function piefirme.invm_buscar(text) to authenticated;

notify pgrst, 'reload schema';
