-- =====================================================================
-- Puerta Bajío Piso 2 (León): planes de oficina y oficinas, igual que
-- Bosques, Punto 45 y San Telmo.
--
-- Planes (precio mensual sin IVA; en la descripción va el precio con
-- descuento autorizado):
--   Nova $8,900 (desc. $8,010) · Star $14,600 (desc. $13,140)
--   Platino $17,800 (desc. $16,020) · Premium $22,000 (desc. $19,800)
--   Horas de sala de juntas como en Bosques: 6 / 8 / 10 / 12.
--
-- Oficinas (plano de Piso 2 + tabla de precios; cada una toma el precio de su plan):
--   Nova: 1, 3, 6, 9, 18, 23, 25, 26 · Star: 2, 4, 5, 10, 11, 16, 17, 22
--   Platino: 7, 13, 14, 20, 24 · Premium: 8, 19, 21
--   15: precio propio $55,000 (desc. $49,500).
--   12 (Captive): precio propio $100,000 (desc. $90,000).
--   25 y 26: dentro de la zona gris de arriba (la de la 12); no traen m² en el plano.
--
-- Todo entra como "disponible": la administradora marca lo rentado al dar de alta
-- a cada cliente. Solo agrega lo que falte: es seguro volver a correrlo.
-- =====================================================================

-- ----------------------------------------------------------- 1) Planes
insert into public.paquetes (
  centro, nombre, precio, descripcion, incluye_horas_sala_juntas, tipo_espacio,
  precio_hora, precio_dia, precio_semana, precio_mes, horas_bolsa, bloquea_reasignacion
)
select 'Puerta Bajío Piso 2', p.nombre, p.precio, p.descripcion, p.horas, 'Oficina Privada',
  null, null, null, p.precio, 0, false
from (values
  ('Nova',    8900,  'Precio con descuento autorizado: $8,010',  6),
  ('Star',    14600, 'Precio con descuento autorizado: $13,140', 8),
  ('Platino', 17800, 'Precio con descuento autorizado: $16,020', 10),
  ('Premium', 22000, 'Precio con descuento autorizado: $19,800', 12)
) as p(nombre, precio, descripcion, horas)
where not exists (
  select 1 from public.paquetes ya
  where ya.centro = 'Puerta Bajío Piso 2' and ya.nombre = p.nombre
);

-- ------------------------------------------------------- 2) Oficinas
insert into public.oficinas (numero, tipo, estado, ciudad, centro, precio, notas, paquete_default_id)
select o.numero, 'Oficina Privada', 'disponible', 'León', 'Puerta Bajío Piso 2', o.precio, o.notas,
  (select id from public.paquetes p where p.centro = 'Puerta Bajío Piso 2' and p.nombre = o.plan)
from (values
  ('1',  'Nova',    null::text, '8.05 m²'),
  ('2',  'Star',    null, '12.16 m²'),
  ('3',  'Nova',    null, '7.88 m²'),
  ('4',  'Star',    null, '11.93 m²'),
  ('5',  'Star',    null, '11.96 m²'),
  ('6',  'Nova',    null, '8.05 m²'),
  ('7',  'Platino', null, '13.96 m²'),
  ('8',  'Premium', null, '20.50 m²'),
  ('9',  'Nova',    null, '8.35 m²'),
  ('10', 'Star',    null, '11.84 m²'),
  ('11', 'Star',    null, '11.15 m²'),
  ('12', null,      '100000', 'Captive · 130 m² · Precio con descuento autorizado: $90,000'),
  ('13', 'Platino', null, '12.26 m²'),
  ('14', 'Platino', null, '13.85 m²'),
  ('15', null,      '55000', '54.48 m² · Precio con descuento autorizado: $49,500'),
  ('16', 'Star',    null, '12.03 m²'),
  ('17', 'Star',    null, '11.90 m²'),
  ('18', 'Nova',    null, '7.92 m²'),
  ('19', 'Premium', null, 'Zona 19-20-21 · 57.22 m²'),
  ('20', 'Platino', null, 'Zona 19-20-21 · 57.22 m²'),
  ('21', 'Premium', null, 'Zona 19-20-21 · 57.22 m²'),
  ('22', 'Star',    null, '11.07 m²'),
  ('23', 'Nova',    null, '8.40 m²'),
  ('24', 'Platino', null, '14.35 m²'),
  ('25', 'Nova',    null, 'Dentro de la zona gris de arriba (Captive)'),
  ('26', 'Nova',    null, 'Dentro de la zona gris de arriba (Captive)')
) as o(numero, plan, precio, notas)
where not exists (
  select 1 from public.oficinas ya
  where ya.centro = 'Puerta Bajío Piso 2' and ya.tipo = 'Oficina Privada' and ya.numero = o.numero
);

-- ------------------------------------------------------------ Revisión
select o.numero, p.nombre as plan, coalesce(o.precio, p.precio::text) as precio, o.notas
from public.oficinas o
left join public.paquetes p on p.id = o.paquete_default_id
where o.centro = 'Puerta Bajío Piso 2'
order by o.numero::int;
