-- =====================================================================
-- profiles.facturacion_anual: marca de clientes a los que se les factura
-- una vez al año (no mes a mes). En Cobranza, sus cargos NO se marcan como
-- "falta factura" (se tratan como cubiertos por su factura anual), pero
-- siguen apareciendo para cobrarles (al corriente / vencido, con su saldo).
-- La activan/desactivan desde Cobranza > ⋯ del cliente.
--
-- Es seguro volver a correrlo.
-- =====================================================================

alter table public.profiles add column if not exists facturacion_anual boolean not null default false;

-- Comprobación: debe salir 1.
select count(*) as columna_facturacion_anual
from information_schema.columns
where table_schema = 'public' and table_name = 'profiles' and column_name = 'facturacion_anual';
