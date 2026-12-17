-- 461 · Inventario móvil: Administración y supervisión VEN la existencia registrada aunque el conteo sea «a ciegas».
--   El conteo a ciegas es para quien cuenta (inventarista, operario, encargado): evita que copie lo que dice el sistema. La supervisora que visita
--   una sucursal y consulta «cuántos hay de este código» necesita ver la existencia; por eso el parámetro invm_ciego ya no le aplica.
create or replace function piefirme_app.invm_ctx(p_crear_zona boolean default true) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles; v_sede uuid; v_conteo uuid; v_cerrada timestamptz; v_zona uuid; v_nom text;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('inventarista', 'administrador', 'supervisor', 'operario', 'encargado') then raise exception 'tu cuenta no puede capturar inventario' using errcode = '42501'; end if;
  v_sede := p.inv_sede_id;
  if v_sede is null then raise exception 'Administración todavía no te asigna la sucursal del inventario inicial' using errcode = 'PF409'; end if;
  select id, captura_cerrada_en into v_conteo, v_cerrada from piefirme.conteos_fisicos where sede_id = v_sede and tipo = 'inicial' and estado in ('borrador', 'capturado') order by created_at limit 1;
  if v_conteo is null then raise exception 'Administración todavía no abre el conteo de tu sucursal' using errcode = 'PF409'; end if;
  if v_cerrada is not null then raise exception 'La captura del inventario inicial de tu sucursal ya está cerrada. Si falta algo, habla con Administración.' using errcode = 'PF423'; end if;
  if p.inv_captura_cerrada then raise exception 'Administración cerró tu captura del inventario inicial. Si falta algo, habla con Administración.' using errcode = 'PF423'; end if;
  v_nom := 'Móvil · ' || p.nombre;
  select id into v_zona from piefirme.conteo_zonas where conteo_id = v_conteo and lower(btrim(nombre)) = lower(btrim(v_nom));
  if v_zona is null and p_crear_zona then
    insert into piefirme.conteo_zonas (organizacion_id, sede_id, conteo_id, nombre) values (p.organizacion_id, v_sede, v_conteo, v_nom) returning id into v_zona;
  end if;
  return jsonb_build_object('org', p.organizacion_id, 'sede', v_sede, 'conteo', v_conteo, 'zona', v_zona, 'persona', p.nombre,
    'ciego', p.rol::text not in ('administrador', 'supervisor') and coalesce((select (parametros->>'invm_ciego')::boolean from piefirme.organizaciones where id = p.organizacion_id), false));
end $$;
