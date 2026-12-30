// Qué pantallas puede abrir cada rol de personal. El middleware (middleware.ts) lo
// aplica a cada visita: quien escribe una dirección a mano que no es de su rol regresa
// a su panel. Antes solo se impedía la entrada a los clientes, y cualquier cuenta de
// personal (Ventas, Diseño…) podía abrir cualquier pantalla escribiendo su dirección.
//
// La lista sale de lo que ya ve cada rol en su panel (módulos de AdminPanel.tsx). Si
// una pantalla nueva no aparece aquí, no se restringe (queda abierta a todo el
// personal): al crear una pantalla de personal hay que agregarla a REGLAS.
//
// OJO: esto protege las PANTALLAS. Los datos siguen protegidos por RLS (que hoy
// distingue cliente de personal, no un rol de personal de otro).

import { esSuperadmin } from "./roles";

export const ROLES_PERSONAL = [
  "admin",
  "superadmin",
  "gerente",
  "sistemas",
  "operaciones",
  "cobranza",
  "atencion_cliente",
  "diseno",
  "ventas",
  "gerente_ventas",
  "ejecutiva_ventas",
  "ceo",
  "captive",
  "gastos",
  "mantenimiento",
];

// superadmin (y gerente, que tiene sus mismos privilegios) puede abrir todo, así
// que no se lista en cada regla.
const REGLAS: { prefijo: string; roles: string[] }[] = [
  // ----- Administración del centro -----
  { prefijo: "/contratos", roles: ["admin", "gerente", "ventas", "gerente_ventas"] },
  { prefijo: "/registrar-plan", roles: ["admin", "gerente", "gerente_ventas", "ventas"] },
  { prefijo: "/cotizaciones", roles: ["admin", "gerente", "gerente_ventas", "ventas"] },
  { prefijo: "/prospectos", roles: ["admin", "gerente", "gerente_ventas", "ejecutiva_ventas", "ventas"] },
  { prefijo: "/paquetes", roles: ["admin", "gerente", "gerente_ventas", "ventas"] },
  { prefijo: "/alta-cliente", roles: ["admin", "gerente", "gerente_ventas", "ventas"] },
  { prefijo: "/baja-cliente", roles: ["admin", "gerente", "gerente_ventas"] },
  { prefijo: "/deposito-garantia", roles: ["admin", "gerente", "gerente_ventas", "cobranza"] },
  { prefijo: "/expedientes", roles: ["admin", "gerente", "gerente_ventas", "cobranza"] },
  { prefijo: "/horas-cowork", roles: ["admin", "gerente"] },
  { prefijo: "/adicionales", roles: ["admin", "gerente", "gerente_ventas", "cobranza"] },
  { prefijo: "/fidelidad-admin", roles: ["admin", "gerente"] },
  // Diseño (marketing) solo ve el reporte de prospectos y ventas por medio (app/reportes/page.tsx).
  { prefijo: "/reportes", roles: ["admin", "gerente", "gerente_ventas", "diseno"] },
  { prefijo: "/precios-sala-juntas", roles: ["admin", "gerente", "sistemas"] },
  { prefijo: "/sala-juntas", roles: ["admin", "gerente", "ventas"] },
  { prefijo: "/correos", roles: ["admin", "gerente", "ventas", "gerente_ventas"] },
  { prefijo: "/tours", roles: ["admin", "gerente", "atencion_cliente", "ventas", "gerente_ventas"] },
  { prefijo: "/paqueteria", roles: ["admin", "gerente", "atencion_cliente"] },
  { prefijo: "/mapa-oficinas", roles: ["admin", "gerente", "sistemas", "operaciones", "atencion_cliente", "ventas", "mantenimiento"] },
  { prefijo: "/experiencia-cliente", roles: ["admin", "gerente", "cobranza", "atencion_cliente", "diseno", "ventas", "gerente_ventas"] },
  { prefijo: "/documentacion-centro", roles: ["admin", "atencion_cliente"] },
  { prefijo: "/inventario", roles: ["admin", "gerente", "sistemas", "operaciones", "atencion_cliente"] },
  // Propuesta de layout: la arquitecta (operaciones) sube y edita; la admin solo ve y descarga.
  { prefijo: "/propuestas-layout", roles: ["admin", "gerente", "operaciones"] },
  // Precios de cotización: la arquitecta sube 3 cotizaciones; gerencia elige.
  { prefijo: "/precios-cotizacion", roles: ["gerente", "operaciones"] },
  // Reparaciones: la arquitecta asigna y revisa; Mantenimiento sube avances; gerencia consulta.
  { prefijo: "/reparaciones", roles: ["gerente", "operaciones", "mantenimiento"] },

  // ----- Panel de Centro -----
  { prefijo: "/centro/resumen", roles: ["admin", "gerente", "sistemas", "operaciones", "gerente_ventas"] },
  { prefijo: "/centro/invitados", roles: ["admin", "gerente"] },
  { prefijo: "/centro/solicitudes", roles: ["admin", "gerente"] },
  { prefijo: "/centro/visitas", roles: ["admin", "gerente"] },
  { prefijo: "/centro/vouchers", roles: ["admin", "gerente", "sistemas"] },
  { prefijo: "/centro/proveedores", roles: ["admin", "gerente", "sistemas", "operaciones", "mantenimiento"] },
  { prefijo: "/centro", roles: ["admin", "gerente", "sistemas", "operaciones", "mantenimiento"] },

  // ----- Dinero -----
  { prefijo: "/cobranza", roles: ["admin", "gerente", "cobranza", "gerente_ventas"] },
  { prefijo: "/pagos", roles: ["admin", "gerente", "cobranza", "gerente_ventas"] },
  { prefijo: "/facturas-admin", roles: ["admin", "gerente", "cobranza", "gerente_ventas"] },
  { prefijo: "/bitacora", roles: ["admin", "gerente", "cobranza", "gerente_ventas"] },
  // Servicios y precios: la pantalla además exige ser ventasit@, finanzas@ o superadmin (lib/catalogoServicios.ts).
  { prefijo: "/catalogo-servicios", roles: ["cobranza", "gerente_ventas"] },
  { prefijo: "/ingresos-centro", roles: ["admin", "gerente", "cobranza", "gerente_ventas"] },
  { prefijo: "/gastos", roles: ["admin", "gerente", "cobranza"] },
  { prefijo: "/proveedores", roles: ["admin", "gerente", "cobranza", "sistemas"] },

  // ----- Sistemas y operación -----
  { prefijo: "/tickets", roles: ["admin", "gerente", "sistemas", "operaciones", "mantenimiento"] },
  { prefijo: "/telefonia", roles: ["admin", "gerente", "sistemas"] },
  { prefijo: "/wifi-solicitudes", roles: ["gerente", "sistemas"] },
  { prefijo: "/equipos", roles: ["gerente", "sistemas"] },
  { prefijo: "/mantenimiento", roles: ["admin", "gerente", "sistemas", "operaciones", "mantenimiento"] },

  // ----- Otros roles -----
  { prefijo: "/atencion-cliente", roles: ["gerente", "atencion_cliente"] },
  { prefijo: "/diseno/plantillas", roles: ["diseno"] },
  { prefijo: "/diseno", roles: ["gerente", "diseno"] },
  // Atención al Cliente publica la guía y revisa; administración y recepción suben sus fotos.
  { prefijo: "/decoraciones", roles: ["admin", "gerente", "atencion_cliente"] },
  { prefijo: "/usuarios", roles: ["gerente"] },
];

// Aceptar la llegada de un invitado con Day Pass (el QR lleva a esa pantalla).
const CHECKIN_DAY_PASS = /^\/day-pass\/[^/]+\/checkin\/?$/;
const ROLES_CHECKIN = ["admin", "gerente"];

const REGLAS_ORDENADAS = [...REGLAS].sort((a, b) => b.prefijo.length - a.prefijo.length);

// CEO y Captive (solo consulta) abren únicamente su Panel de Dirección: las demás pantallas son
// de captura y edición. Lista cerrada a propósito (al revés que REGLAS): una
// pantalla nueva no le queda abierta por omisión.
const RUTAS_CEO = ["/dashboard"];

// Gastos (contabilidad): solo la pantalla de Gastos, de todos los centros y de solo
// consulta. /dashboard la manda directo a /gastos (app/dashboard/page.tsx).
const RUTAS_GASTOS = ["/dashboard", "/gastos"];

// Ejecutiva de Ventas: también lista cerrada. Al darle más módulos se agregan aquí (y en
// su bloque de AdminPanel.tsx). En Contratos lleva los suyos y consulta los demás de León.
const RUTAS_EJECUTIVA_VENTAS = [
  "/dashboard",
  "/prospectos",
  "/registrar-plan",
  "/cotizaciones",
  "/contratos",
  "/alta-cliente",
  "/expedientes",
  "/sala-juntas",
  "/mapa-oficinas",
  "/tours",
  // Planes: solo consulta (crear/editar es de gerencia, app/paquetes/page.tsx).
  "/paquetes",
  "/experiencia-cliente",
  // Reporta como un cliente: la misma pantalla de Soporte, no la de Tickets del staff.
  "/soporte",
  "/documentacion-centro",
];

// `rol` es un rol de personal (los clientes se manejan aparte). Regresa false si ese
// rol no debe abrir `ruta`.
export function rutaPermitida(rol: string, ruta: string): boolean {
  if (esSuperadmin(rol)) return true;
  if (rol === "ceo" || rol === "captive") return RUTAS_CEO.some((r) => ruta === r || ruta.startsWith(r + "/"));
  if (rol === "gastos") return RUTAS_GASTOS.some((r) => ruta === r || ruta.startsWith(r + "/"));
  if (rol === "ejecutiva_ventas") return RUTAS_EJECUTIVA_VENTAS.some((r) => ruta === r || ruta.startsWith(r + "/"));
  if (CHECKIN_DAY_PASS.test(ruta)) return ROLES_CHECKIN.includes(rol);
  const regla = REGLAS_ORDENADAS.find((r) => ruta === r.prefijo || ruta.startsWith(r.prefijo + "/"));
  if (!regla) return true;
  return regla.roles.includes(rol);
}
