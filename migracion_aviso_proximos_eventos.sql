-- =====================================================================
-- Correo a Atención al Cliente con los cumpleaños y eventos próximos
-- (app/api/cron/proximos-eventos).
--
-- avisado_para guarda la fecha que ya se avisó, para no repetir el correo:
-- un cumpleaños se vuelve a avisar el siguiente año, y un evento si le
-- cambian la fecha. Es seguro volver a correrlo.
-- =====================================================================

alter table public.clientes add column if not exists avisado_para date;
alter table public.eventos_centro add column if not exists avisado_para date;

-- Para que la app vea las columnas nuevas de inmediato.
notify pgrst, 'reload schema';

-- Revisión: deben salir 2 filas.
select table_name, column_name
  from information_schema.columns
 where table_schema = 'public' and column_name = 'avisado_para'
 order by table_name;

-- Revertir:
-- alter table public.clientes drop column if exists avisado_para;
-- alter table public.eventos_centro drop column if exists avisado_para;
