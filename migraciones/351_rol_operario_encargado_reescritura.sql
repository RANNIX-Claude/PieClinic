-- 351: tras renombrar recepcion→operario (350), todo lo que comparaba el rol como TEXTO ('recepcion') o listaba el valor del enum debe
-- (a) decir «operario» y (b) incluir también al nuevo rol «encargado» (mismos permisos de base que el operario; la diferencia del encargado
-- está en el menú y en las pantallas de su sucursal). Se reescribe en el catálogo para no dejar a nadie sin acceso por un literal viejo.
-- NO se tocan los usos que NO son el rol de la cuenta: puesto/cargo de RR. HH. ('recepcion' como puesto), origen de sellos y movimientos de recepción.
do $$
declare
  r record; v_def text; v_new text; v_q text; v_w text; v_n int := 0; v_p int := 0;
  -- funciones que usan 'recepcion' con otro sentido (puesto/cargo/origen): se dejan tal cual
  v_excluir text[] := array['ctl_recepcion_registrar', 'equipo_directorio', 'personal_de_mi_sucursal', 'c_recepcion_linea_bi', 'cargo', 'ctl_sello_verificar_interno'];
  v_lista text := '''operario'', ''encargado''';
begin
  -- 1) FUNCIONES con el rol como texto
  for r in
    select p.oid, p.proname, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('piefirme', 'piefirme_app') and p.prosrc like '%''recepcion''%' and p.proname <> all (v_excluir) and p.prokind = 'f'
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;
    v_new := regexp_replace(v_new, 'when ''recepcion'' then ''sucursal''', 'when ''operario'' then ''sucursal'' when ''encargado'' then ''sucursal''', 'g');
    v_new := regexp_replace(v_new, '(rol\(\)(::text)?|p\.rol::text|rol::text)\s*=\s*''recepcion''', '\1 in (' || v_lista || ')', 'g');
    v_new := replace(v_new, '''recepcion''', v_lista);
    if v_new <> v_def then execute v_new; v_n := v_n + 1; end if;
  end loop;

  -- 2) POLÍTICAS (tablas y storage): texto 'recepcion'::text y valores del enum
  for r in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
     where schemaname in ('piefirme', 'storage')
       and (coalesce(qual, '') || coalesce(with_check, '')) ~ '''recepcion''::text|''operario''::(\w+\.)?rol_usuario'
  loop
    v_q := r.qual; v_w := r.with_check;
    foreach v_def in array array['q', 'w'] loop
      v_new := case v_def when 'q' then v_q else v_w end;
      continue when v_new is null;
      v_new := regexp_replace(v_new, '=\s*''recepcion''::text', '= ANY (ARRAY[''operario''::text, ''encargado''::text])', 'g');
      v_new := replace(v_new, '''recepcion''::text', '''operario''::text, ''encargado''::text');
      v_new := regexp_replace(v_new, '=\s*(''operario''::(\w+\.)?rol_usuario)', '= ANY (ARRAY[\1, ''encargado''::piefirme.rol_usuario])', 'g');
      v_new := regexp_replace(v_new, '([,\[]\s*)(''operario''::(\w+\.)?rol_usuario)(?!, ''encargado'')', '\1\2, ''encargado''::piefirme.rol_usuario', 'g');
      if v_def = 'q' then v_q := v_new; else v_w := v_new; end if;
    end loop;
    if v_q is distinct from r.qual or v_w is distinct from r.with_check then
      execute format('alter policy %I on %I.%I %s %s', r.policyname, r.schemaname, r.tablename,
                     case when v_q is not null then 'using (' || v_q || ')' else '' end,
                     case when v_w is not null then 'with check (' || v_w || ')' else '' end);
      v_p := v_p + 1;
    end if;
  end loop;
  raise notice '351: % funciones y % políticas reescritas', v_n, v_p;
end $$;

-- 3) DATOS Y RESTRICCIONES con el rol como texto
alter table piefirme.funciones_liberadas drop constraint if exists funciones_liberadas_rol_check;
update piefirme.funciones_liberadas set rol = 'operario' where rol = 'recepcion';
alter table piefirme.funciones_liberadas add constraint funciones_liberadas_rol_check check (rol = any (array['administrador', 'podologo', 'operario', 'encargado', 'supervisor', 'inventarista']::text[]));
update piefirme.catalogo_funciones set roles = array_remove(roles, 'recepcion') || array['operario', 'encargado']::text[] where 'recepcion' = any (roles);

notify pgrst, 'reload schema';
