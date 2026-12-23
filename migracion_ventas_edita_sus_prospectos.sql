-- =====================================================================
-- Ventas (rol "ventas") corrige los datos de un prospecto SOLO si ella lo
-- registró. La pantalla ya muestra el botón "Editar" solo en los suyos; esto
-- hace que la base también lo exija.
--
-- No cambia nada más: ventas sigue pudiendo cambiar el estado y dar
-- seguimiento a los demás prospectos de sus centros, y los otros roles quedan
-- igual que antes.
--
-- Es seguro volver a correrlo. Para revertir, ver el bloque al final.
-- =====================================================================

begin;

create or replace function public.prospectos_ventas_solo_los_suyos()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(public.mi_rol()::text, '') <> 'ventas' then
    return new;
  end if;

  -- Quién lo registró no se cambia (si no, podría volver suyo el de otra persona).
  if new.registrado_por is distinct from old.registrado_por then
    raise exception 'No se puede cambiar quién registró el prospecto.' using errcode = '42501';
  end if;

  if old.registrado_por is distinct from auth.uid()
     and (new.nombre, new.telefono, new.email, new.interes, new.notas,
          new.medio, new.empresa, new.rfc, new.dia_pago, new.centro, new.created_at)
         is distinct from
         (old.nombre, old.telefono, old.email, old.interes, old.notas,
          old.medio, old.empresa, old.rfc, old.dia_pago, old.centro, old.created_at)
  then
    raise exception 'Solo puedes editar los datos de los prospectos que tú registraste.' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists prospectos_ventas_solo_los_suyos on public.prospectos;
create trigger prospectos_ventas_solo_los_suyos
  before update on public.prospectos
  for each row execute function public.prospectos_ventas_solo_los_suyos();

commit;

-- Revisión (debe salir 1 fila):
select tgname as candado, tgenabled as activo
from pg_trigger
where tgrelid = 'public.prospectos'::regclass
  and tgname = 'prospectos_ventas_solo_los_suyos';

-- Revertir:
-- drop trigger if exists prospectos_ventas_solo_los_suyos on public.prospectos;
-- drop function if exists public.prospectos_ventas_solo_los_suyos();
