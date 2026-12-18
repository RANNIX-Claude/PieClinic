-- Ticket: ancho del papel por sucursal (80 mm por omisión; 58 mm para impresoras térmicas POS-58).
-- Se elige en Parámetros → Ticket (sedes.ticket_ancho_mm).
alter table piefirme.sedes add column if not exists ticket_ancho_mm integer not null default 80;
do $$ begin
  alter table piefirme.sedes add constraint sedes_ticket_ancho_mm_chk check (ticket_ancho_mm in (58, 80));
exception when duplicate_object then null; end $$;
