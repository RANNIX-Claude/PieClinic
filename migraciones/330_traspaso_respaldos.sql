-- 330 · Respaldo firmado del traspaso.
-- El vale se imprime en dos copias (la que se queda en la sucursal que envía y la que acompaña el paquete). Lo firman quien entrega y quien recibe; la foto o el PDF
-- del vale firmado se sube aquí, ligado al traspaso, como respaldo del encargado. Solo se agrega: un respaldo no se edita ni se borra.
-- Archivo en el bucket de documentos: <organizacion_id>/traspasos/<traspaso_id>/<archivo>.
create table piefirme.traspaso_respaldos (
  id              uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null default piefirme_app.org_id() references piefirme.organizaciones(id) on delete cascade,
  traspaso_id     uuid not null references piefirme.traspasos(id) on delete cascade,
  momento         text not null check (momento in ('envio', 'recepcion')),     -- vale firmado al entregar / al recibir
  archivo_path    text not null,
  nota            text,
  subido_por      uuid references piefirme.perfiles(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
create index on piefirme.traspaso_respaldos (organizacion_id, traspaso_id);

-- Los ve y los sube quien puede ver el traspaso (el RLS de traspasos filtra el exists: origen o destino).
select piefirme_app.c_politicas('traspaso_respaldos',
  p_ver => array['administrador', 'recepcion'], p_ins => array['administrador', 'recepcion'], p_upd => array[]::text[], p_del => array[]::text[], p_sede => 'no',
  p_cond_ver => 'exists (select 1 from piefirme.traspasos t where t.id = traspaso_id)',
  p_cond_ins => 'exists (select 1 from piefirme.traspasos t where t.id = traspaso_id and t.estado in (''enviado'', ''recibido_completo'', ''recibido_con_diferencias''))');
select piefirme_app.c_triggers('traspaso_respaldos');
