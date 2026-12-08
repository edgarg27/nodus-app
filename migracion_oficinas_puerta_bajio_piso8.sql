-- =====================================================================
-- Puerta Bajío Piso 8 (León): planes de oficina y oficinas, igual que Piso 2.
--
-- Planes (mismos precios que Piso 2; en la descripción va el precio con
-- descuento autorizado):
--   Nova $8,900 (desc. $8,010) · Star $14,600 (desc. $13,140)
--   Platino $17,800 (desc. $16,020) · Premium $22,000 (desc. $19,800)
--   Horas de sala de juntas: 6 / 8 / 10 / 12.
--
-- Oficinas (plano de Piso 8 + tabla de precios; cada una toma el precio de su plan):
--   Nova: 1, 3, 6, 9, 11, 15, 22, 26 · Star: 2, 4, 5, 10, 12, 14, 20, 21, 27
--   Platino: 7, 16, 17, 24 · Premium: 8, 13, 23, 25, 28
--   2 a 6: un solo espacio gris de 54.59 m²; la tabla les da plan a cada una.
--   23 y 24: un solo espacio gris de 34 m²; la tabla les da plan a cada una.
--   18-19: se rentan juntas, precio propio $46,000 (la 18A es parte de la 18, que se dividió).
--   27: no está disponible por ahora; entra en "mantenimiento" para que no se pueda cotizar.
--
-- Lo demás entra como "disponible": la administradora marca lo rentado al dar de alta
-- a cada cliente. Solo agrega lo que falte: es seguro volver a correrlo.
-- =====================================================================

-- ----------------------------------------------------------- 1) Planes
insert into public.paquetes (
  centro, nombre, precio, descripcion, incluye_horas_sala_juntas, tipo_espacio,
  precio_hora, precio_dia, precio_semana, precio_mes, horas_bolsa, bloquea_reasignacion
)
select 'Puerta Bajío Piso 8', p.nombre, p.precio, p.descripcion, p.horas, 'Oficina Privada',
  null, null, null, p.precio, 0, false
from (values
  ('Nova',    8900,  'Precio con descuento autorizado: $8,010',  6),
  ('Star',    14600, 'Precio con descuento autorizado: $13,140', 8),
  ('Platino', 17800, 'Precio con descuento autorizado: $16,020', 10),
  ('Premium', 22000, 'Precio con descuento autorizado: $19,800', 12)
) as p(nombre, precio, descripcion, horas)
where not exists (
  select 1 from public.paquetes ya
  where ya.centro = 'Puerta Bajío Piso 8' and ya.nombre = p.nombre
);

-- ------------------------------------------------------- 2) Oficinas
insert into public.oficinas (numero, tipo, estado, ciudad, centro, precio, notas, paquete_default_id)
select o.numero, 'Oficina Privada', e.estado, 'León', 'Puerta Bajío Piso 8', o.precio, o.notas,
  (select id from public.paquetes p where p.centro = 'Puerta Bajío Piso 8' and p.nombre = o.plan)
from (values
  ('1',     'Nova',    null::text, '8.21 m²'),
  ('2',     'Star',    null, 'Zona 2-6 · 54.59 m²'),
  ('3',     'Nova',    null, 'Zona 2-6 · 54.59 m²'),
  ('4',     'Star',    null, 'Zona 2-6 · 54.59 m²'),
  ('5',     'Star',    null, 'Zona 2-6 · 54.59 m²'),
  ('6',     'Nova',    null, 'Zona 2-6 · 54.59 m²'),
  ('7',     'Platino', null, '13.54 m²'),
  ('8',     'Premium', null, '19.83 m²'),
  ('9',     'Nova',    null, '8.21 m²'),
  ('10',    'Star',    null, '11.68 m²'),
  ('11',    'Nova',    null, '8.09 m²'),
  ('12',    'Star',    null, '12.13 m²'),
  ('13',    'Premium', null, '15.85 m²'),
  ('14',    'Star',    null, '11.77 m²'),
  ('15',    'Nova',    null, '8.21 m²'),
  ('16',    'Platino', null, '14.10 m²'),
  ('17',    'Platino', null, '14.14 m²'),
  ('18-19', null,      '46000', 'Oficinas 18 (con la 18A) y 19 juntas · cotización especial'),
  ('20',    'Star',    null, '12.00 m²'),
  ('21',    'Star',    null, '12.23 m²'),
  ('22',    'Nova',    null, '8.22 m²'),
  ('23',    'Premium', null, 'Zona 23-24 · 34 m²'),
  ('24',    'Platino', null, 'Zona 23-24 · 34 m²'),
  ('25',    'Premium', null, '18.67 m²'),
  ('26',    'Nova',    null, '11.77 m²'),
  ('27',    'Star',    null, '11.92 m²'),
  ('28',    'Premium', null, '22.01 m²')
) as o(numero, plan, precio, notas)
cross join lateral (select case when o.numero = '27' then 'mantenimiento' else 'disponible' end as estado) e
where not exists (
  select 1 from public.oficinas ya
  where ya.centro = 'Puerta Bajío Piso 8' and ya.tipo = 'Oficina Privada' and ya.numero = o.numero
);

-- ------------------------------------------------------------ Revisión
select o.numero, o.estado, p.nombre as plan, coalesce(o.precio, p.precio::text) as precio, o.notas
from public.oficinas o
left join public.paquetes p on p.id = o.paquete_default_id
where o.centro = 'Puerta Bajío Piso 8'
order by substring(o.numero from '^\d+')::int, o.numero;
