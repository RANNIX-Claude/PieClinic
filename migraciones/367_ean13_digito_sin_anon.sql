-- 367 · El auxiliar ean13_digito (365) no debe ejecutarlo anon (la suite de seguridad lo marcó: EXECUTE heredado de PUBLIC).
revoke all on function piefirme_app.ean13_digito(text) from public, anon;
grant execute on function piefirme_app.ean13_digito(text) to authenticated, service_role;
