-- 521 · Combo de sucursal de la supervisora: una sucursal ya autorizada también admite captura (complementaria, migración 520),
-- así que deja de mostrarse como «sin conteo abierto».
create or replace function piefirme.invm_sedes_trabajo() returns jsonb
language plpgsql stable security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare p piefirme.perfiles;
begin
  select * into p from piefirme.perfiles where id = auth.uid() and activo;
  if not found or p.rol::text not in ('administrador', 'supervisor') then return jsonb_build_object('puede_elegir', false, 'sedes', '[]'::jsonb, 'actual', null); end if;
  return jsonb_build_object('puede_elegir', true, 'actual', p.inv_sede_id,
    'sedes', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre,
          'conteo_abierto', exists (select 1 from piefirme.conteos_fisicos c where c.sede_id = s.id and c.tipo = 'inicial' and c.estado in ('borrador', 'capturado', 'autorizado'))) order by s.nombre)
        from piefirme.sedes s where s.organizacion_id = p.organizacion_id and (p.rol::text = 'administrador' or coalesce(cardinality(p.sedes), 0) = 0 or s.id = any (p.sedes))), '[]'::jsonb));
end $$;
notify pgrst, 'reload schema';
