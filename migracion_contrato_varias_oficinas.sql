-- =====================================================================
-- Un contrato con varias oficinas.
--
-- contratos.oficina_id sigue siendo la oficina principal. Las demás
-- oficinas del MISMO contrato se guardan aquí, desde el Mapa de oficinas.
-- No cambia rentas, cobros ni contratos existentes. Es seguro volver a
-- correrlo. Correrlo ANTES de publicar el código que lo usa.
-- =====================================================================
create table if not exists public.contrato_oficinas (
  contrato_id uuid not null references public.contratos(id) on delete cascade,
  oficina_id  uuid not null references public.oficinas(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (contrato_id, oficina_id)
);
create index if not exists contrato_oficinas_oficina on public.contrato_oficinas (oficina_id);

-- Lo ve quien puede ver el contrato (se aplican las reglas de contratos).
-- No hay permiso de escritura: solo escribe el servidor, que revisa rol y centro.
alter table public.contrato_oficinas enable row level security;
drop policy if exists "contrato_oficinas_select" on public.contrato_oficinas;
create policy "contrato_oficinas_select" on public.contrato_oficinas
  for select to authenticated
  using (exists (select 1 from public.contratos c where c.id = contrato_oficinas.contrato_id));

notify pgrst, 'reload schema';

-- Comprobación: debe salir 1 fila, con reglas_activas = true y registros = 0.
select c.relrowsecurity as reglas_activas,
       (select count(*) from public.contrato_oficinas) as registros
from pg_class c where c.oid = 'public.contrato_oficinas'::regclass;
