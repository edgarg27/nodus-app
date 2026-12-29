-- =====================================================================
-- Origen del contrato: distingue los contratos SUBIDOS A MANO (migración
-- de ZORA, o historial anexado) de los GENERADOS desde la app (Cotizar).
--
-- Por qué: en "Editar cliente" se puede anexar el contrato de ZORA de un
-- cliente que aún no tiene contrato en la app. Esos deben mostrar una
-- etiqueta "subido manualmente / no generado desde la app". Las facturas
-- ya traen esa marca (columna `fuente` con valor 'cfdi_import'); los
-- contratos no tenían ninguna, así que se agrega aquí.
--
-- Valores:
--   'app'          -> generado desde la app (Cotizar / flujo normal). Default.
--   'zora_import'  -> contrato subido a mano (migración ZORA / anexado).
--
-- Los contratos existentes quedan como 'app' por el default. (Los pocos
-- que se hayan anexado antes de esta columna no se pueden distinguir hacia
-- atrás; de aquí en adelante queda bien marcado.)
-- =====================================================================
alter table public.contratos
  add column if not exists fuente text not null default 'app';

comment on column public.contratos.fuente is
  'Origen del contrato: app = generado desde la app (Cotizar); zora_import = subido manualmente (migración ZORA/anexado).';
