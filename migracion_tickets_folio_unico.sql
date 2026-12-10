-- Tickets: folio único, para que no se dupliquen.
--
-- Antes, dos reportes creados casi al mismo tiempo podían leer el mismo conteo
-- y generar el MISMO folio (REP-####), creando dos filas iguales. Este índice
-- único lo impide a nivel base; el cliente (lib/crearTicket.ts) reintenta con
-- otro folio cuando choca con un ticket distinto, y no duplica cuando es el
-- mismo reporte reenviado.
--
-- IMPORTANTE: antes de correrla, revisa que no haya folios repetidos:
--   select folio, count(*) from tickets group by folio having count(*) > 1;
-- Si aparece alguno, resuélvelo primero (renumerar o borrar el duplicado), o el
-- índice no se podrá crear.

create unique index if not exists tickets_folio_uniq on tickets (folio);
