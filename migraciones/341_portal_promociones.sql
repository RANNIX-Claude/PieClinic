-- 341 · Página PÚBLICA de promociones (destino del QR del ticket). Sin sesión, solo lectura, mismo patrón que portal_catalogo.
-- Devuelve las campañas activas y vigentes HOY (zona de la clínica) de toda la clínica o de una sucursal. No expone cupos, conteos ni
-- quién las creó. Las restricciones de día y horario son de la IMPRESIÓN en el ticket; aquí se muestran como «Válida: …».
set search_path = piefirme, piefirme_app, extensions;

create or replace function piefirme.portal_promociones(p_slug text, p_sede uuid default null) returns jsonb
language plpgsql security definer set search_path = piefirme, piefirme_app, extensions, pg_temp as $$
declare v_org uuid := piefirme_app.portal_org(p_slug); op piefirme.organizaciones_portal%rowtype; hoy date := piefirme_app.hoy_org(piefirme_app.portal_org(p_slug)); v jsonb;
begin
  perform piefirme_app.limite_tasa(v_org, piefirme_app.ip_cliente(), 'promociones', (piefirme_app.param_num(v_org, 'portal_limite_ip_hora', 60) * 2)::int, interval '1 hour');
  select * into op from piefirme.organizaciones_portal where organizacion_id = v_org;
  select jsonb_build_object(
    'clinica', (select jsonb_build_object('nombre', o.nombre, 'zona_horaria', o.zona_horaria, 'logo_url', o.logo_url, 'titulo', op.titulo, 'whatsapp_url', op.whatsapp_url)
                  from piefirme.organizaciones o where o.id = v_org),
    'sedes', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'nombre', s.nombre) order by s.nombre)
                         from piefirme.sedes s where s.organizacion_id = v_org and s.activa), '[]'::jsonb),
    'promociones', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', p.id, 'titulo', p.titulo, 'subtitulo', p.subtitulo, 'texto', p.texto, 'codigo', p.codigo, 'logo', p.logo_data,
                    'sede_id', p.sede_id, 'fecha_fin', p.fecha_fin, 'dias_semana', to_jsonb(p.dias_semana),
                    'hora_inicio', to_char(p.hora_inicio, 'HH24:MI'), 'hora_fin', to_char(p.hora_fin, 'HH24:MI'))
                    order by p.fecha_fin, p.titulo)
                    from piefirme.promociones p
                   where p.organizacion_id = v_org and p.activa and hoy between p.fecha_inicio and p.fecha_fin
                     and (p.tope_impresiones is null or p.impresiones < p.tope_impresiones or not p.imprimir_en_ticket)
                     and (p_sede is null or p.sede_id is null or p.sede_id = p_sede)), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function piefirme.portal_promociones(text, uuid) from public;
grant execute on function piefirme.portal_promociones(text, uuid) to anon, authenticated;
notify pgrst, 'reload schema';
