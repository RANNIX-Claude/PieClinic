-- 352: complemento de 351. Muchas políticas guardan los roles como literal de arreglo de texto ('{administrador,recepcion}'::text[]),
-- no como 'recepcion'::text. Se reescriben igual: recepcion → operario,encargado dentro de las llaves. Idempotente.
do $$
declare r record; v_q text; v_w text; v_n int := 0;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
     where schemaname in ('piefirme', 'storage') and (coalesce(qual, '') || coalesce(with_check, '')) ~ '\{[^}]*\mrecepcion\M[^}]*\}'
  loop
    v_q := regexp_replace(r.qual, '(\{[^}]*)\mrecepcion\M', '\1operario,encargado', 'g');
    v_w := regexp_replace(r.with_check, '(\{[^}]*)\mrecepcion\M', '\1operario,encargado', 'g');
    execute format('alter policy %I on %I.%I %s %s', r.policyname, r.schemaname, r.tablename,
                   case when v_q is not null then 'using (' || v_q || ')' else '' end,
                   case when v_w is not null then 'with check (' || v_w || ')' else '' end);
    v_n := v_n + 1;
  end loop;
  raise notice '352: % políticas reescritas', v_n;
end $$;
notify pgrst, 'reload schema';
