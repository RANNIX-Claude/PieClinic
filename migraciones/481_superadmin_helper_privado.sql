-- 481 · El ayudante sa_sin_acentos (480) no debe quedar ejecutable por anon (EXECUTE heredado de PUBLIC). Ya incluido en 480 para ambientes nuevos.
revoke all on function piefirme_app.sa_sin_acentos(text) from public, anon;
grant execute on function piefirme_app.sa_sin_acentos(text) to authenticated;
