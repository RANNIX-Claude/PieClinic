-- Ticket: más papel después del QR para que la cuchilla no lo corte por la mitad (P-ticket-qr-cortado).
-- Sube el valor por defecto de 6 a 10 líneas y actualiza las sucursales que seguían con el 6 original.
alter table piefirme.sedes alter column ticket_espacio_corte set default 10;
update piefirme.sedes set ticket_espacio_corte = 10 where ticket_espacio_corte = 6;
