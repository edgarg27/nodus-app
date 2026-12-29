-- =====================================================================
-- Coworking de Punto 45 y San Telmo como lugares COMPARTIDOS (igual que
-- Bosques, ILEVA, Puerta Bajío, Stadium).
--
-- Problema: en estos dos centros los lugares de Coworking (A, AA, H, HB…)
-- quedaron con compartida = false, así que al asignarlos se marcan
-- "ocupada" y el selector ya no deja ponerlos a otro cliente. Pero el
-- Coworking es compartido: en un mismo lugar caben varias empresas.
--
-- Arreglo (solo datos): se marcan todos sus Coworking como compartida =
-- true y se liberan (estado 'disponible', sin cliente fijo). La ocupación
-- real del compartido se cuenta por los CONTRATOS vigentes ligados al
-- lugar, no por oficinas.estado ni oficinas.cliente_id, así que los
-- contratos existentes siguen contando y no se tocan.
--
-- No cambia nada en los demás centros. Es seguro volver a correrlo.
-- =====================================================================
begin;

update public.oficinas
set compartida = true,
    estado = 'disponible',
    cliente_id = null
where centro in ('Punto 45', 'San Telmo')
  and tipo = 'Coworking';

commit;

-- Comprobación: ambos centros deben quedar con total = compartida y ocupada = 0.
select centro,
       count(*) as total,
       count(*) filter (where compartida) as compartida,
       count(*) filter (where estado = 'ocupada') as ocupada
from public.oficinas
where tipo = 'Coworking' and centro in ('Punto 45', 'San Telmo')
group by centro
order by centro;
