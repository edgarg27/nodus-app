-- Inventario: campo "categoría" para que el inventario sirva a todo el centro
-- (mobiliario, insumos, limpieza, papelería, cocina, etc.), no solo a equipo
-- de sistemas. Es opcional y no afecta a los registros existentes.
--
-- Idempotente: se puede correr varias veces sin problema. No cambia la RLS
-- (las políticas actuales de "inventario" siguen aplicando a la nueva columna).

alter table inventario add column if not exists categoria text;
