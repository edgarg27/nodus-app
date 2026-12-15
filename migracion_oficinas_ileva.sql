-- =====================================================================
-- ILEVA (San Luis Potosí): planes de oficina y oficinas, igual que Stadium.
--
-- Planes (precio mensual fijo sin IVA, como en Bosques):
--   Nova Jr $6,000 · Nova $8,900 · Star $10,050 · Platino $15,200
--   Premium especial $17,450
--   Horas de sala de juntas como en Bosques: 6 / 6 / 8 / 10 / 15.
--
-- Oficinas (plano de ILEVA + tabla de precios; cada una toma el precio de su plan):
--   Nova Jr: 12
--   Nova: 3, 4, 9, 10, 11, 14, 15, 17, 18, 22, 24, 29, 30, 31
--   Star: 5, 6, 7, 8, 13, 16, 19, 25
--   Platino: 20, 21, 23-26, 27-28 · Premium especial: 1-2
--   Las 1-2, 23-26 y 27-28 son dos oficinas juntas que se rentan como una.
--
-- Todo entra como "disponible": la administradora marca lo rentado al dar de alta
-- a cada cliente. Solo agrega lo que falte: es seguro volver a correrlo.
-- =====================================================================
begin;

-- ----------------------------------------------------------- 1) Planes
insert into public.paquetes (
  centro, nombre, precio, descripcion, incluye_horas_sala_juntas, tipo_espacio,
  precio_hora, precio_dia, precio_semana, precio_mes, horas_bolsa, bloquea_reasignacion
)
select 'ILEVA', p.nombre, p.precio, null, p.horas, 'Oficina Privada',
  null, null, null, p.precio, 0, false
from (values
  ('Nova Jr',          6000,  6),
  ('Nova',             8900,  6),
  ('Star',             10050, 8),
  ('Platino',          15200, 10),
  ('Premium especial', 17450, 15)
) as p(nombre, precio, horas)
where not exists (
  select 1 from public.paquetes ya
  where ya.centro = 'ILEVA' and ya.nombre = p.nombre
);

-- ------------------------------------------------------- 2) Oficinas
insert into public.oficinas (numero, tipo, estado, ciudad, centro, precio, notas, paquete_default_id)
select o.numero, 'Oficina Privada', 'disponible', 'San Luis Potosí', 'ILEVA', null, o.notas,
  (select id from public.paquetes p where p.centro = 'ILEVA' and p.nombre = o.plan)
from (values
  ('1-2',   'Premium especial', 'Oficinas 1 y 2 juntas · 18.14 m²'),
  ('3',     'Nova',    '7.74 m²'),
  ('4',     'Nova',    '7.27 m²'),
  ('5',     'Star',    '10.84 m²'),
  ('6',     'Star',    '9.22 m²'),
  ('7',     'Star',    '9.22 m²'),
  ('8',     'Star',    '9.32 m²'),
  ('9',     'Nova',    '8.57 m²'),
  ('10',    'Nova',    '7.33 m²'),
  ('11',    'Nova',    '6.25 m²'),
  ('12',    'Nova Jr', '4.61 m²'),
  ('13',    'Star',    '8.88 m²'),
  ('14',    'Nova',    '6.38 m²'),
  ('15',    'Nova',    '5.64 m²'),
  ('16',    'Star',    '9.04 m²'),
  ('17',    'Nova',    '7.13 m²'),
  ('18',    'Nova',    '7.87 m²'),
  ('19',    'Star',    '9.80 m²'),
  ('20',    'Platino', '14.41 m²'),
  ('21',    'Platino', '14.41 m²'),
  ('22',    'Nova',    '7.36 m²'),
  ('23-26', 'Platino', 'Oficinas 23 y 26 juntas · 14.04 m²'),
  ('24',    'Nova',    '9.17 m²'),
  ('25',    'Star',    '10.20 m²'),
  ('27-28', 'Platino', 'Oficinas 27 y 28 juntas · 15.26 m²'),
  ('29',    'Nova',    '8.30 m²'),
  ('30',    'Nova',    '8.10 m²'),
  ('31',    'Nova',    '7.04 m²')
) as o(numero, plan, notas)
where not exists (
  select 1 from public.oficinas ya
  where ya.centro = 'ILEVA' and ya.tipo = 'Oficina Privada' and ya.numero = o.numero
);

commit;

-- ------------------------------------------------------------ Revisión: 28 oficinas
select o.numero, p.nombre as plan, p.precio, o.notas, o.estado
from public.oficinas o
left join public.paquetes p on p.id = o.paquete_default_id
where o.centro = 'ILEVA'
order by substring(o.numero from '^\d+')::int, o.numero;
