-- =====================================================================
-- CANDADO AL ROL DEL PROPIO PERFIL (cierra escalada de privilegios).
--
-- Problema: la política "Usuarios pueden actualizar su propio perfil" es
--   UPDATE to public using (auth.uid() = id)  -- sin with_check
-- y la columna `rol` tiene GRANT de UPDATE para authenticated. Como nada
-- restringe el VALOR de rol, cualquier usuario con sesion podia hacer, desde
-- fuera de la app (directo a PostgREST con la anon key):
--   PATCH /rest/v1/profiles?id=eq.<su-uid>  { "rol": "superadmin" }
-- y volverse superadmin. El unico trigger de escritura cuidaba `centro`, no
-- `rol`.
--
-- Solucion en dos capas (ninguna rompe la app: las escrituras legitimas a
-- estas columnas van por el admin client = service_role, que NO se ve
-- afectado por los GRANT de anon/authenticated ni por el chequeo de abajo,
-- porque entra sin sesion => auth.uid() es null):
--
--   1) Trigger before insert/update: un usuario final no puede cambiar su
--      rol ni su estado de suspension/actividad; en un alta se le fuerza
--      rol = 'cliente'. Se deja pasar al servidor (service_role) y a
--      superadmin/gerente.
--   2) Revocar a nivel columna el UPDATE de las columnas sensibles para
--      anon y authenticated (defensa en profundidad).
--
-- Es seguro volver a correrlo. Para revertir, ver el bloque al final.
-- =====================================================================

begin;

-- ------------------------------------------------------------- 1) trigger
create or replace function public.profiles_candado_rol()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  yo text;
begin
  -- El servidor (service_role de los endpoints con admin client) entra sin
  -- sesion: auth.uid() es null. Se le deja pasar tal cual.
  if auth.uid() is null then
    return new;
  end if;

  -- superadmin / gerente si pueden administrar roles (hoy lo hacen via admin
  -- client, pero se permite tambien un cambio directo de su parte).
  yo := coalesce(public.mi_rol()::text, '');
  if yo in ('superadmin', 'gerente') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Nadie se da de alta a si mismo con un rol elegido.
    new.rol := 'cliente';
    return new;
  end if;

  -- UPDATE: no puede tocar rol ni su estado de suspension / actividad / alta.
  if new.rol            is distinct from old.rol
     or new.suspendido       is distinct from old.suspendido
     or new.suspendido_desde is distinct from old.suspendido_desde
     or new.activo           is distinct from old.activo
     or new.registrado_por   is distinct from old.registrado_por
     or new.numero_usuario   is distinct from old.numero_usuario then
    raise exception 'No puedes cambiar el rol, la suspension, la actividad ni el identificador de tu perfil.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_candado_rol on public.profiles;
create trigger profiles_candado_rol
  before insert or update on public.profiles
  for each row execute function public.profiles_candado_rol();

-- ------------------------------------------------- 2) revocar GRANT de tabla
-- OJO: un revoke por columna NO basta. profiles tiene un GRANT de UPDATE a
-- nivel TABLA para anon/authenticated que cubre todas las columnas, y un
-- revoke de columnas sueltas no lo recorta (queda como no-op). Por eso se
-- quita el UPDATE de tabla completo. Es seguro: en el codigo TODA escritura a
-- profiles va por el admin client (service_role), nunca por la sesion del
-- usuario (anon/authenticated), asi que no se rompe ninguna pantalla.
revoke update on public.profiles from anon, authenticated;

commit;

-- =====================================================================
-- Revision (debe salir 1 fila con el trigger):
--   select tgname from pg_trigger
--    where tgrelid = 'public.profiles'::regclass and tgname = 'profiles_candado_rol';
--
-- Y que YA NO aparezca 'rol' para authenticated/anon:
--   select grantee, column_name from information_schema.column_privileges
--    where table_schema='public' and table_name='profiles'
--      and privilege_type='UPDATE' and column_name in ('rol','suspendido','activo')
--    order by grantee, column_name;
-- =====================================================================

-- Revertir:
-- begin;
--   drop trigger if exists profiles_candado_rol on public.profiles;
--   drop function if exists public.profiles_candado_rol();
--   grant update on public.profiles to anon, authenticated;
-- commit;
