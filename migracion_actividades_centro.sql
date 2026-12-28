-- =====================================================================
-- Decoraciones y festividades: guía, comprobación con fotos y revisión.
--
--   actividades_centro              la guía que publica Atención al Cliente (qué decoración, qué
--                                   comida, fecha límite, a qué centros les toca).
--   actividades_centro_movimientos  lo que pasa con cada centro: "evidencia" (el centro sube fotos),
--                                   "corregir" o "aprobado" (Atención al Cliente revisa). El estado de
--                                   un centro es su último movimiento; sin movimientos, está pendiente.
--                                   No se editan: así queda el historial.
--   bucket actividades-centro       fotos y manuales, PRIVADO (se abren con link temporal).
--
-- Quién: publica y revisa atencion_cliente, superadmin y gerente (todos los centros). Las cuentas
-- "admin" (administración y recepción) ven y comprueban solo lo de su centro.
--
-- No toca la tabla "decoraciones" anterior. Es seguro volver a correrlo.
-- =====================================================================

begin;

create table if not exists public.actividades_centro (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  fecha_limite date not null,
  decoracion text,
  comida text,
  notas text,
  fotos_urls text[] not null default '{}',
  manual_url text,
  manual_nombre text,
  centros text[] not null check (cardinality(centros) > 0),
  creado_por uuid references public.profiles(id) on delete set null,
  creado_por_nombre text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists actividades_centro_fecha_idx on public.actividades_centro (fecha_limite desc);

create table if not exists public.actividades_centro_movimientos (
  id uuid primary key default gen_random_uuid(),
  actividad_id uuid not null references public.actividades_centro(id) on delete cascade,
  centro text not null,
  tipo text not null check (tipo in ('evidencia', 'corregir', 'aprobado')),
  comentario text,
  fotos_urls text[] not null default '{}',
  creado_por uuid references public.profiles(id) on delete set null,
  creado_por_nombre text,
  created_at timestamptz not null default now(),
  constraint evidencia_con_fotos check (tipo <> 'evidencia' or cardinality(fotos_urls) > 0),
  constraint corregir_con_comentario check (tipo <> 'corregir' or length(trim(coalesce(comentario, ''))) > 0)
);
create index if not exists actividades_centro_mov_idx on public.actividades_centro_movimientos (actividad_id, centro, created_at);

alter table public.actividades_centro enable row level security;
alter table public.actividades_centro_movimientos enable row level security;

-- ------------------------------------------------------- la guía
drop policy if exists "actividades_centro_revisor" on public.actividades_centro;
create policy "actividades_centro_revisor" on public.actividades_centro
  for all to authenticated
  using (public.mi_rol()::text in ('atencion_cliente', 'superadmin', 'gerente'))
  with check (public.mi_rol()::text in ('atencion_cliente', 'superadmin', 'gerente'));

drop policy if exists "actividades_centro_admin_select" on public.actividades_centro;
create policy "actividades_centro_admin_select" on public.actividades_centro
  for select to authenticated
  using (public.mi_rol()::text = 'admin' and public.mi_centro() = any (centros));

-- ------------------------------------- comprobaciones y revisiones
drop policy if exists "actividades_mov_revisor_select" on public.actividades_centro_movimientos;
create policy "actividades_mov_revisor_select" on public.actividades_centro_movimientos
  for select to authenticated
  using (public.mi_rol()::text in ('atencion_cliente', 'superadmin', 'gerente'));

drop policy if exists "actividades_mov_revisor_insert" on public.actividades_centro_movimientos;
create policy "actividades_mov_revisor_insert" on public.actividades_centro_movimientos
  for insert to authenticated
  with check (
    public.mi_rol()::text in ('atencion_cliente', 'superadmin', 'gerente')
    and tipo in ('corregir', 'aprobado')
    and creado_por = auth.uid()
  );

drop policy if exists "actividades_mov_admin_select" on public.actividades_centro_movimientos;
create policy "actividades_mov_admin_select" on public.actividades_centro_movimientos
  for select to authenticated
  using (public.mi_rol()::text = 'admin' and centro = public.mi_centro());

drop policy if exists "actividades_mov_admin_insert" on public.actividades_centro_movimientos;
create policy "actividades_mov_admin_insert" on public.actividades_centro_movimientos
  for insert to authenticated
  with check (
    public.mi_rol()::text = 'admin'
    and tipo = 'evidencia'
    and creado_por = auth.uid()
    and centro = public.mi_centro()
    and exists (
      select 1 from public.actividades_centro a
      where a.id = actividades_centro_movimientos.actividad_id
        and actividades_centro_movimientos.centro = any (a.centros)
    )
  );

-- --------------------------------------------------- almacenamiento
insert into storage.buckets (id, name, public)
values ('actividades-centro', 'actividades-centro', false)
on conflict (id) do update set public = false;

drop policy if exists "actividades_storage_revisor" on storage.objects;
create policy "actividades_storage_revisor" on storage.objects
  for all to authenticated
  using (bucket_id = 'actividades-centro' and public.mi_rol()::text in ('atencion_cliente', 'superadmin', 'gerente'))
  with check (bucket_id = 'actividades-centro' and public.mi_rol()::text in ('atencion_cliente', 'superadmin', 'gerente'));

-- El centro solo sube a la carpeta de comprobaciones. No puede borrar ni reemplazar.
drop policy if exists "actividades_storage_admin_insert" on storage.objects;
create policy "actividades_storage_admin_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'actividades-centro'
    and public.mi_rol()::text = 'admin'
    and (storage.foldername(name))[1] = 'evidencias'
  );

commit;

-- Revisión: deben salir 8 filas.
select tablename, policyname, cmd
  from pg_policies
 where policyname like 'actividades\_%'
 order by tablename, policyname;

-- Revertir (borra las guías y comprobaciones guardadas):
-- drop table if exists public.actividades_centro_movimientos;
-- drop table if exists public.actividades_centro;
-- drop policy if exists "actividades_storage_revisor" on storage.objects;
-- drop policy if exists "actividades_storage_admin_insert" on storage.objects;
