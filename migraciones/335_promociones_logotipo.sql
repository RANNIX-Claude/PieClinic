-- 335 · Logotipo de la marca que promueve la campaña (se imprime en el ticket, como el logo del local patrocinador en IwolPark).
-- Se guarda ya reducido (el navegador lo ajusta a ~320 px) como data URL; tope de ~400 KB para no inflar la tabla.
set search_path = piefirme, piefirme_app, extensions;
alter table piefirme.promociones add column if not exists logo_data text;
do $$ begin
  alter table piefirme.promociones add constraint promociones_logo_chk
    check (logo_data is null or (logo_data ~ '^data:image/(png|jpeg|webp);base64,' and length(logo_data) <= 400000));
exception when duplicate_object then null; end $$;
notify pgrst, 'reload schema';
