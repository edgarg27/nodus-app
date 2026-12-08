-- =====================================================================
-- Admin que lleva más de un centro (p. ej. Puerta Bajío Piso 2 y Piso 8)
--
-- El centro en el que está trabajando sigue siendo profiles.centro (lo usan
-- todos los módulos y las políticas). Esta tabla dice entre cuáles puede
-- cambiarse. Quien no tiene renglones aquí queda igual que siempre.
-- La tabla solo se escribe con la llave de servicio o desde el SQL Editor.
--
-- Es seguro volver a correrlo.
-- Rollback:
--   drop policy "notificaciones_select_centros_permitidos" on public.notificaciones;
--   drop trigger profiles_centro_permitido on public.profiles;
--   drop function public.profiles_candado_centro();
--   drop function public.mis_centros_permitidos();
--   drop table public.centros_permitidos;
-- =====================================================================
begin;

create table if not exists public.centros_permitidos (
  user_id uuid not null references public.profiles(id) on delete cascade,
  centro text not null,
  primary key (user_id, centro)
);

alter table public.centros_permitidos enable row level security;
revoke all on public.centros_permitidos from anon, authenticated;
grant select on public.centros_permitidos to authenticated;
grant all on public.centros_permitidos to service_role;

drop policy if exists "centros_permitidos_select_propios" on public.centros_permitidos;
create policy "centros_permitidos_select_propios" on public.centros_permitidos
  for select to authenticated
  using (user_id = auth.uid());

create or replace function public.mis_centros_permitidos()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(centro), '{}'::text[]) from public.centros_permitidos where user_id = auth.uid();
$$;
revoke all on function public.mis_centros_permitidos() from public;
grant execute on function public.mis_centros_permitidos() to authenticated;

-- Candado: quien tiene centros permitidos no puede quedar en otro que no sea de los suyos.
create or replace function public.profiles_candado_centro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.centro is distinct from old.centro
     and exists (select 1 from public.centros_permitidos where user_id = new.id)
     and not exists (select 1 from public.centros_permitidos where user_id = new.id and centro = new.centro) then
    raise exception 'Ese centro no está entre los permitidos de esta cuenta';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_centro_permitido on public.profiles;
create trigger profiles_centro_permitido
  before update of centro on public.profiles
  for each row execute function public.profiles_candado_centro();

-- La campana le muestra los avisos de todos sus centros, no solo del activo.
drop policy if exists "notificaciones_select_centros_permitidos" on public.notificaciones;
create policy "notificaciones_select_centros_permitidos" on public.notificaciones
  for select to authenticated
  using (public.mi_rol()::text = 'admin' and centro = any (public.mis_centros_permitidos()));

commit;

-- Comprobación: debe salir la política nueva.
select tablename, policyname, cmd from pg_policies where policyname like '%centros_permitidos%';
