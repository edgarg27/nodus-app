-- =====================================================================
-- Stadium (León): planes de oficina y oficinas, igual que Puerta Bajío.
--
-- Planes (precio mensual fijo sin IVA, como en Bosques):
--   Star $12,500 · Platino $14,800
--   Premium $19,800
--   Horas de sala de juntas como en Puerta Bajío: 8 / 10 / 12.
--   Stadium no tiene oficinas Nova.
--
-- Oficinas (plano de Stadium + tabla de precios; cada una toma el precio de su plan):
--   Star: 3, 4, 5, 10 · Platino: 8, 9, 12, 13, 16, 18, 19 · Premium: 2, 6, 7, 14, 15
--   Con precio propio (Premium Plus / Premium Especial): 11 y 17 $29,300,
--   20 $99,972, 21 $220,500.
--   La 1 es la sala de videoconferencia: no es oficina.
--
-- Todo entra como "disponible": la administradora marca lo rentado al dar de alta
-- a cada cliente. Solo agrega lo que falte: es seguro volver a correrlo.
-- =====================================================================

-- ----------------------------------------------------------- 1) Planes
insert into public.paquetes (
  centro, nombre, precio, descripcion, incluye_horas_sala_juntas, tipo_espacio,
  precio_hora, precio_dia, precio_semana, precio_mes, horas_bolsa, bloquea_reasignacion
)
select 'Stadium', p.nombre, p.precio, p.descripcion, p.horas, 'Oficina Privada',
  null, null, null, p.precio, 0, false
from (values
  ('Star',    12500, null, 8),
  ('Platino', 14800, null, 10),
  ('Premium', 19800, null, 12)
) as p(nombre, precio, descripcion, horas)
where not exists (
  select 1 from public.paquetes ya
  where ya.centro = 'Stadium' and ya.nombre = p.nombre
);

-- ------------------------------------------------------- 2) Oficinas
insert into public.oficinas (numero, tipo, estado, ciudad, centro, precio, notas, paquete_default_id)
select o.numero, 'Oficina Privada', 'disponible', 'León', 'Stadium', o.precio, o.notas,
  (select id from public.paquetes p where p.centro = 'Stadium' and p.nombre = o.plan)
from (values
  ('2',  'Premium', null::text, '15.33 m²'),
  ('3',  'Star',    null, '10.60 m²'),
  ('4',  'Star',    null, '10.65 m²'),
  ('5',  'Star',    null, '10.26 m²'),
  ('6',  'Premium', null, '16.15 m²'),
  ('7',  'Premium', null, '15.60 m²'),
  ('8',  'Platino', null, '13.80 m²'),
  ('9',  'Platino', null, '13.80 m²'),
  ('10', 'Star',    null, '12.10 m²'),
  ('11', null,      '29300', 'Premium Plus · 34.70 m²'),
  ('12', 'Platino', null, '13 m²'),
  ('13', 'Platino', null, '13 m²'),
  ('14', 'Premium', null, '20.19 m²'),
  ('15', 'Premium', null, '15.70 m²'),
  ('16', 'Platino', null, '12.70 m²'),
  ('17', null,      '29300', 'Premium Plus · 30.50 m²'),
  ('18', 'Platino', null, '12.70 m²'),
  ('19', 'Platino', null, '12.70 m²'),
  ('20', null,      '99972', 'Premium Plus · 94 m²'),
  ('21', null,      '220500', 'Premium Especial · 288 m²')
) as o(numero, plan, precio, notas)
where not exists (
  select 1 from public.oficinas ya
  where ya.centro = 'Stadium' and ya.tipo = 'Oficina Privada' and ya.numero = o.numero
);

-- ------------------------------------------------------------ Revisión
select o.numero, p.nombre as plan, coalesce(o.precio, p.precio::text) as precio, o.notas
from public.oficinas o
left join public.paquetes p on p.id = o.paquete_default_id
where o.centro = 'Stadium'
order by o.numero::int;
