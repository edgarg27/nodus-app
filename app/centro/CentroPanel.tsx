"use client";

import { MEDIOS_CONTACTO } from "@/lib/mediosContacto";
import { soltarDispositivoNativo } from "@/lib/appNativa";
import { Fragment, useEffect, useMemo, useState, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { descargarDayPassPdf, linkWhatsApp } from "@/lib/dayPassPdf";
import { pedirLinkFirmado } from "@/lib/storage";
import { exportarExcel, exportarExcelPorCentro } from "@/lib/exportExcel";
import FileDropzone from "../soporte/FileDropzone";
import BannerAnioNuevo from "@/app/components/BannerAnioNuevo";
import QRCode from "qrcode";
import { CENTROS_POR_ROL, esRolOperaciones, esVendedora, labelRol } from "@/lib/roles";
import { hoyMexicoISO, fechaLocal } from "@/lib/fechaMexico";
import { HORAS_CALENDARIO, SALAS_POR_CENTRO, esFueraDeHorario } from "@/lib/horarioSala";
import { esEspacioCowork, fmtHoras, horasPlaneadas, saldoHoras, ventanaHoras, type SaldoHoras } from "@/lib/horasCowork";
import { espaciosDeClientes, type EspaciosClientes } from "@/lib/coworking";
import SolicitudesWifi from "./SolicitudesWifi";
import PagosProveedores from "./PagosProveedores";
import { BotonDatosPago, CamposDatosPago, DATOS_PAGO_VACIOS, ERROR_FALTA_MIGRACION_PAGO, LineaDatosPago, esErrorColumnasPago, limpiarDatosPago, tieneDatosPago, type DatosPago } from "./DatosPagoProveedor";
import Link from "next/link";

type Cliente = { id: string; nombre: string; email: string; numero_oficina: string | null; empresa: string | null; centro?: string; telefono?: string | null };
// user_id null + "para" = voucher manual (visita, proveedor…), ver
// /api/voucher-manual y migracion_vouchers_manuales.sql.
type VoucherCentro = {
  id: string;
  codigo: string;
  folio: string;
  user_id: string | null;
  para?: string | null;
  created_at: string;
  expira_en: string | null;
};
type Oficina = { numero: string; tipo: string; estado: string };
type Extension = { id: string; extension: string; did: string | null; tipo: string; departamento: string | null; asignado_a: string | null; activo: boolean };
type Internet = { proveedor_principal: string | null; velocidad_principal: string | null; proveedor_respaldo: string | null; velocidad_respaldo: string | null; notas: string | null };
type Proveedor = DatosPago & { id: string; nombre: string; categoria: string | null; contacto: string | null; telefono: string | null; email: string | null; notas: string | null; centro?: string; tipo?: string | null };
type Gasto = {
  id: string;
  concepto: string;
  categoria: string | null;
  monto: number;
  fecha: string;
  notas: string | null;
  tipo?: string;
  centro?: string;
  proveedor_id?: string | null;
  factura_url?: string | null;
  comprobante_pago_url?: string | null;
};
type Prospecto = {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  interes: string | null;
  estado: string;
  notas: string | null;
  created_at: string;
  centro?: string | null;
  medio?: string | null;
  // Mismos datos que se piden al dar de alta un cliente (ver
  // app/alta-cliente/page.tsx) — capturarlos aquí desde el inicio evita
  // volver a preguntarlos cuando el prospecto se convierte en cliente.
  empresa?: string | null;
  rfc?: string | null;
  dia_pago?: number | null;
  // Motivo que se captura al marcar un prospecto como "Perdido" (ver
  // confirmarProspectoPerdido más abajo).
  comentario_perdido?: string | null;
};
type Reservacion = { id: string; espacio: string; fecha: string; hora: string; estado: string; user_id: string; cliente_nombre?: string; fuera_horario?: boolean; horas_extra?: number; costo_extra?: number; cotizacion_id?: string | null; para_nombre?: string | null; paquete_label?: string | null; hora_inicio?: string | null; hora_fin?: string | null; contrato_id?: string | null; asistencia?: string | null; horas_cobradas?: number | null; para_cliente_id?: string | null; fecha_fin?: string | null };
type Notificacion = { id: string; tipo: string; categoria: string | null; mensaje: string; leida: boolean; created_at: string; reservacion_id: string | null };
type TipoSolicitudInvitado =
  | "sala_juntas"
  | "coworking"
  | "oficina_privada"
  | "working_desk"
  | "day_pass_coworking"
  | "day_pass_oficina_privada"
  | "day_pass_working_desk";
type SolicitudInvitado = {
  id: string;
  created_at: string;
  tipo: TipoSolicitudInvitado;
  centro: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  empresa: string | null;
  fecha_deseada: string | null;
  hora_inicio_deseada: string | null;
  hora_fin_deseada: string | null;
  duracion_tipo: string;
  fecha_fin_deseada: string | null;
  notas: string | null;
  estado: string;
  reservacion_id: string | null;
  day_pass_id: string | null;
};
type DayPass = {
  id: string;
  folio: number;
  tipo: "coworking" | "oficina_privada" | "working_desk";
  centro: string;
  nombre: string;
  fecha: string;
  emitido_por_nombre: string | null;
  telefono?: string | null;
  email?: string | null;
  usado?: boolean | null;
  usado_en?: string | null;
  aceptado_por_nombre?: string | null;
  created_at: string;
};
type SolicitudCliente = {
  id: string;
  created_at: string;
  user_id: string;
  contrato_id: string | null;
  centro: string | null;
  tipo: "renovar" | "mas_horas" | "cambiar_espacio" | "otro";
  mensaje: string | null;
  cliente_nombre: string | null;
  cliente_email: string | null;
  cliente_telefono: string | null;
  estado: "pendiente" | "atendida";
};

type VisitaCliente = {
  id: string;
  created_at: string;
  user_id: string;
  visitante_nombre: string;
  visitante_empresa: string | null;
  visitante_telefono: string | null;
  fecha: string;
  hora: string;
  motivo: string | null;
  cliente_nombre: string | null;
  cliente_empresa: string | null;
  numero_oficina: string | null;
  estado: "esperada" | "llego" | "cancelada";
};

const LABEL_SOLICITUD_CLIENTE: Record<SolicitudCliente["tipo"], string> = {
  renovar: "Renovar contrato",
  mas_horas: "Más horas de sala de juntas",
  cambiar_espacio: "Cambiar o ampliar espacio",
  otro: "Otra solicitud",
};

const LABEL_TIPO_SOLICITUD: Record<TipoSolicitudInvitado, string> = {
  sala_juntas: "🤝 Sala de juntas",
  coworking: "💻 Coworking",
  oficina_privada: "🏢 Oficina privada",
  working_desk: "🪑 Working desk",
  day_pass_coworking: "🎫 Day Pass · Coworking",
  day_pass_oficina_privada: "🎫 Day Pass · Oficina privada",
  day_pass_working_desk: "🎫 Day Pass · Working desk",
};

const LABEL_TIPO_DAYPASS: Record<"coworking" | "oficina_privada" | "working_desk", string> = {
  coworking: "Coworking",
  oficina_privada: "Oficina privada",
  working_desk: "Working desk",
};

// ---------- Calendario de reservaciones (vista admin) ----------
const CAL_DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const CAL_HORAS = HORAS_CALENDARIO; // de 7am a 11pm; lo fuera de horario se marca aparte
const CAL_ESPACIOS_DEFAULT = [
  { id: "Sala de Juntas A", icono: "🤝" },
  { id: "Sala de Juntas B", icono: "🤝" },
  { id: "Coworking", icono: "💻" },
  { id: "Working Desk", icono: "🪑" },
  { id: "Sala de Capacitación", icono: "📚" },
];
// Centros con sus salas reales (lib/horarioSala.ts): el calendario muestra solo esas.
const CAL_ESPACIOS_POR_CENTRO: Record<string, { id: string; icono: string }[]> = Object.fromEntries(
  Object.entries(SALAS_POR_CENTRO).map(([c, salas]) => [c, salas.map((id) => ({ id, icono: "🤝" }))])
);

function calLunesDeLaSemana(fecha: Date) {
  const d = new Date(fecha);
  const dia = d.getDay();
  const diff = dia === 0 ? -6 : 1 - dia;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function calFormatFechaISO(d: Date) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// Acepta horas decimales (ej. 10.25 = 10:15) para las reservas en cuartos de hora.
function calFormatHora(dec: number) {
  const h24 = Math.floor(dec + 1e-9);
  const min = Math.round((dec - h24) * 60);
  const mm = String(min).padStart(2, "0");
  const ampm = h24 < 12 ? "AM" : "PM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${ampm}`;
}

// Hora decimal → "HH:MM" (24h) para guardar en reservaciones.hora_inicio/hora_fin.
function calAHHMM(dec: number) {
  const h24 = Math.floor(dec + 1e-9);
  const min = Math.round((dec - h24) * 60);
  return `${String(h24).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

// "HH:MM[:SS]" → hora decimal (ej. "10:15" = 10.25).
function calHhmmADecimal(s: string | null | undefined) {
  if (!s) return 0;
  const [h, m] = s.split(":").map(Number);
  return (h || 0) + (m || 0) / 60;
}

const CAL_PASO = 0.25; // 15 minutos

// "Prospectos" ya NO se incluye aquí a propósito — se quitó de esta barra
// de pestañas porque ahora vive como su propio módulo independiente en
// /prospectos (tarjeta "🎯 Prospectos" en AdminPanel.tsx, que enlaza directo
// ahí). El contenido y la lógica del tab "prospectos" siguen intactos más
// abajo — solo ya no aparece mezclado en esta barra.
//
// "Gastos" tampoco se incluye aquí a propósito, por el mismo motivo: ya
// existe la página independiente /gastos (app/gastos/page.tsx), y el módulo
// "Ingresos por Centro" (app/ingresos-centro/page.tsx) ya trae su propia
// pestaña de gastos. El contenido y la lógica del tab "gastos" siguen
// intactos más abajo por si se necesitan de nuevo, solo ya no aparece
// mezclado en esta barra de Reservaciones/Panel de Centro.
// Resumen, Reservaciones, Telefonía e Internet ya no son pestañas de aquí:
// Reservaciones es la primera pestaña de Sala de Juntas (/sala-juntas), Telefonía
// (con el Internet de cada centro) vive en /telefonia, y la ocupación está
// en el dashboard y en Reportes. El contenido de "reservaciones" se sigue
// dibujando aquí solo para el botón "📅 Agendar" de Invitados.
const TABS_TODAS = [
  { id: "invitados", label: "🙋 Invitados" },
  { id: "solicitudes", label: "📨 Solicitudes" },
  { id: "visitas", label: "🚪 Visitas" },
  // Vouchers oculto mientras se define cómo quedará (la vista sigue en /centro/vouchers).
  // { id: "vouchers", label: "🎟️ Vouchers" },
  { id: "proveedores", label: "🧾 Proveedores" },
];

const ESTADOS_PROSPECTO: Record<string, { label: string; bg: string; color: string }> = {
  nuevo: { label: "Nuevo", bg: "#E6F1FB", color: "#185FA5" },
  contactado: { label: "Contactado", bg: "#FAEEDA", color: "#854F0B" },
  en_seguimiento: { label: "En seguimiento", bg: "#FFF3E8", color: "#F07E3A" },
  convertido: { label: "Convertido", bg: "#E1F5EE", color: "#0F6E56" },
  perdido: { label: "Perdido", bg: "#FCEBEB", color: "#A32D2D" },
};

// Medio por el que llegó el prospecto — mismas opciones que ya usa
// CotizarForm.tsx para "Medio de contacto" al cotizar.
const MEDIOS_PROSPECTO = MEDIOS_CONTACTO;

// Cada módulo que antes era pestaña del Panel de Centro ahora es su propia
// pantalla (/centro/<vista>) con su encabezado azul; comparten este mismo
// componente para no duplicar toda la lógica.
export type VistaCentro = "resumen" | "reservaciones" | "invitados" | "solicitudes" | "visitas" | "vouchers" | "proveedores";

const TITULO_POR_TAB: Record<string, string> = {
  resumen: "Resumen",
  reservaciones: "Reservaciones",
  invitados: "Invitados",
  solicitudes: "Solicitudes",
  visitas: "Visitas",
  vouchers: "Vouchers",
  proveedores: "Proveedores",
  prospectos: "Prospectos",
};

export default function CentroPanel({
  nombre,
  rol,
  centroPerfil,
  centrosDisponibles,
  vista,
  embebido = false,
  onFirmarResponsiva,
}: {
  nombre: string;
  rol: string;
  centroPerfil: string | null;
  centrosDisponibles: string[];
  // Pantalla propia de un módulo (ver VistaCentro): mismo contenido que tenía
  // la pestaña, con su propio encabezado y sin la barra de pestañas.
  vista?: VistaCentro;
  // Se dibuja dentro de otra pantalla (hoy: pestaña Reservaciones de Sala de
  // Juntas): sin el encabezado azul ni el contenedor "panel" propios.
  embebido?: boolean;
  // Abre la carta responsiva de una reservación de sala (lo implementa Sala de Juntas).
  onFirmarResponsiva?: (reservacionId: string) => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();
  const [abriendoArchivoUrl, setAbriendoArchivoUrl] = useState<string | null>(null);

  async function abrirComprobante(archivoUrl: string) {
    setAbriendoArchivoUrl(archivoUrl);
    const { url, error: signErr } = await pedirLinkFirmado(archivoUrl);
    setAbriendoArchivoUrl(null);
    if (!url) {
      alert("No se pudo abrir el archivo: " + (signErr || "intenta de nuevo"));
      return;
    }
    window.open(url, "_blank");
  }

  const puedeEditarInternet = rol === "sistemas" || (rol === "superadmin" || rol === "gerente");
  const puedeEditarTelefonia = rol === "admin" || (rol === "superadmin" || rol === "gerente");
  // Ejecutiva de Ventas también elige centro, pero solo entre los de León (los que le pasa Sala de Juntas).
  // Mantenimiento (León) trabaja igual que Operaciones, pero solo con sus centros.
  const esOps = esRolOperaciones(rol);
  const esGlobal = rol === "sistemas" || (rol === "superadmin" || rol === "gerente") || esOps || rol === "gerente_ventas" || rol === "ejecutiva_ventas";
  const TABS_POR_ROL =
    rol === "sistemas"
      ? TABS_TODAS.filter(
          (t) => t.id !== "invitados" && t.id !== "solicitudes" && t.id !== "visitas"
        )
      : esOps
      ? TABS_TODAS.filter((t) => t.id === "proveedores")
      : TABS_TODAS;
  const TABS = TABS_POR_ROL;
  const [menuAbierto, setMenuAbierto] = useState(false);

  const [centro, setCentro] = useState(
    centroPerfil || (esGlobal ? centrosDisponibles[0] || "" : "")
  );
  const TABS_RESTRINGIDAS_OPERACIONES = ["reservaciones", "prospectos", "telefonia", "vouchers", "internet"];
  const [tab, setTab] = useState<string>(vista || "proveedores");
  // Operaciones (la arquitecta): dentro de Proveedores también lleva sus pagos y su desglose.
  const [subProv, setSubProv] = useState<"pagos" | "desglose" | "proveedores">("pagos");
  // Su centro se elige arriba, en el encabezado (como en Mapa de Oficinas); "" = todos los centros.
  const [centroOps, setCentroOps] = useState("");
  const conSelectorCentroOps = esOps && tab === "proveedores";

  // Ir a un módulo: si ya estamos en su pantalla solo cambia el contenido;
  // si no, se navega a la pantalla de ese módulo.
  function irAVista(v: VistaCentro) {
    if (vista === v) setTab(v);
    else if (v === "reservaciones") router.push("/sala-juntas");
    else router.push(`/centro/${v}`);
  }
  const [loading, setLoading] = useState(true);

  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [oficinas, setOficinas] = useState<Oficina[]>([]);
  const [extensiones, setExtensiones] = useState<Extension[]>([]);
  const [internet, setInternet] = useState<Internet | null>(null);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [gastosSistemas, setGastosSistemas] = useState<Gasto[]>([]);
  const [formGastoCentro, setFormGastoCentro] = useState("");
  const [prospectos, setProspectos] = useState<Prospecto[]>([]);
  const [reservaciones, setReservaciones] = useState<Reservacion[]>([]);
  // Horas Cowork: saldo del contrato de cada reservación de Coworking, y la
  // reservación cuya llegada se está registrando (recepción puede ajustar las horas).
  const [saldosCowork, setSaldosCowork] = useState<Record<string, SaldoHoras>>({});
  const [llegadaEditando, setLlegadaEditando] = useState<{ id: string; horas: string } | null>(null);
  const [guardandoLlegada, setGuardandoLlegada] = useState(false);
  // Motivo que el CLIENTE escribió al cancelar su propia reservación (ver
  // app/mis-reservaciones/page.tsx → confirmarCancelacion) — se guarda como
  // una notificación tipo "reservacion_cancelada_cliente" y se mapea aquí
  // por reservacion_id, mismo criterio que ya usa mis-reservaciones para
  // mostrar el motivo de rechazo del admin.
  const [motivosCancelacion, setMotivosCancelacion] = useState<Record<string, string>>({});
  // Motivo que el ADMIN escribió al rechazar (mismo motivo que ya se le
  // manda al cliente) — se mapea aquí también para que el propio admin lo
  // vea junto a la reservación, sin tener que recordarlo.
  const [motivosRechazoAdmin, setMotivosRechazoAdmin] = useState<Record<string, string>>({});
  // Motivo que el CENTRO escribió al cancelar una reservación ya confirmada
  // (ver confirmarCancelacionCentro) — el cliente lo ve en Mis reservaciones.
  const [motivosCancelCentro, setMotivosCancelCentro] = useState<Record<string, string>>({});
  const [mostrarCalReservaciones, setMostrarCalReservaciones] = useState(false);
  const [calEspacio, setCalEspacio] = useState("");
  const [calInicioSemana, setCalInicioSemana] = useState(calLunesDeLaSemana(new Date()));
  const [calReservas, setCalReservas] = useState<
    { id: string; espacio: string; fecha: string; hora_inicio: string; hora_fin: string; estado: string; user_id: string; cliente_nombre: string | null; para_nombre?: string | null }[]
  >([]);
  const [calSeleccion, setCalSeleccion] = useState<{ fecha: string; horaInicio: number; horaFin: number } | null>(null);
  const [calGuardando, setCalGuardando] = useState(false);
  const [calError, setCalError] = useState("");
  // A quién se le aparta el espacio: "c:<id de cliente>" o "p:<id de prospecto>".
  const [calPara, setCalPara] = useState("");
  // Horas de sala del cliente elegido en "¿para quién?": la reserva que
  // hace la admin para un cliente se liga a su contrato vigente y le
  // descuenta horas igual que si él la hubiera hecho; lo que se pase son
  // horas extra con costo.
  const [calHorasCliente, setCalHorasCliente] = useState<{
    contratoId: string;
    restantes: number;
    precioHora: number;
  } | null>(null);
  // Ventana que pregunta a quién se le aparta el horario al pulsar "Reservar".
  const [calPreguntaPara, setCalPreguntaPara] = useState(false);
  // Reservaciones que ya tienen su carta responsiva firmada.
  const [cartasPorReserva, setCartasPorReserva] = useState<Record<string, boolean>>({});
  const [calCargando, setCalCargando] = useState(false);
  const [solicitudesInvitados, setSolicitudesInvitados] = useState<SolicitudInvitado[]>([]);
  const [dayPasses, setDayPasses] = useState<DayPass[]>([]);
  const [solicitudEnAgendamiento, setSolicitudEnAgendamiento] = useState<SolicitudInvitado | null>(null);
  const [mostrarGeneradorDayPass, setMostrarGeneradorDayPass] = useState(false);
  const [dayPassForm, setDayPassForm] = useState<{
    tipo: "coworking" | "oficina_privada" | "working_desk";
    nombre: string;
    telefono: string;
    email: string;
    fecha: string;
    solicitudId: string | null;
  }>({
    tipo: "coworking",
    nombre: "",
    telefono: "",
    email: "",
    fecha: "",
    solicitudId: null,
  });
  const [generandoDayPass, setGenerandoDayPass] = useState(false);
  const [errorDayPass, setErrorDayPass] = useState("");
  const [dayPassGenerado, setDayPassGenerado] = useState<DayPass | null>(null);
  // Si ya usó un Day Pass antes (es cortesía de un solo uso por persona),
  // guardamos aquí el folio/fecha de ese pase anterior para avisar y
  // bloquear que se genere otro.
  const [dayPassPrevioUsado, setDayPassPrevioUsado] = useState<{ fecha: string; folio: number } | null>(null);
  const [dayPassQR, setDayPassQR] = useState("");
  const [dayPassCorreoEstado, setDayPassCorreoEstado] = useState<"enviado" | "error" | null>(null);
  const [rechazandoInvitado, setRechazandoInvitado] = useState<SolicitudInvitado | null>(null);
  const [motivoRechazoInvitado, setMotivoRechazoInvitado] = useState("");
  // Evita generar dos Day Pass con un doble clic.
  const generandoDayPassRef = useRef(false);
  const [solicitudesCliente, setSolicitudesCliente] = useState<SolicitudCliente[]>([]);
  const [visitasCliente, setVisitasCliente] = useState<VisitaCliente[]>([]);
  const [notificaciones, setNotificaciones] = useState<Notificacion[]>([]);
  const [menuNotifAbierto, setMenuNotifAbierto] = useState(false);
  const [vouchers, setVouchers] = useState<VoucherCentro[]>([]);
  const [generandoVoucherPara, setGenerandoVoucherPara] = useState<string | null>(null);
  // Confirmaciones con el modal de la app en vez del confirm() nativo
  // ("localhost dice…"): confirmar() abre el modal y espera la respuesta.
  const [confirmacion, setConfirmacion] = useState<{
    titulo: string;
    mensaje: string;
    boton: string;
    responder: (ok: boolean) => void;
  } | null>(null);
  function confirmar(titulo: string, mensaje: string, boton = "Aceptar"): Promise<boolean> {
    return new Promise((resolve) => {
      setConfirmacion({
        titulo,
        mensaje,
        boton,
        responder: (ok) => {
          setConfirmacion(null);
          resolve(ok);
        },
      });
    });
  }
  // Contratos vigentes de los clientes: quién es de Coworking (a ellos se
  // les genera voucher normal) y qué espacio dice su contrato (para
  // agrupar). null = todavía cargando. Ver lib/coworking.ts.
  const [espaciosClientes, setEspaciosClientes] = useState<EspaciosClientes | null>(null);
  // Voucher manual "por si acaso", para quien sea (sin cliente).
  const [paraVoucherManual, setParaVoucherManual] = useState("");
  const [centroVoucherManual, setCentroVoucherManual] = useState("Bosques");
  const [generandoManual, setGenerandoManual] = useState(false);
  const [codigoManualGenerado, setCodigoManualGenerado] = useState("");
  const [duracionVoucher, setDuracionVoucher] = useState(43200);
  const [errorVoucher, setErrorVoucher] = useState("");
  const [errorProveedor, setErrorProveedor] = useState("");
  const [vouchersPorCentro, setVouchersPorCentro] = useState<
    Record<string, { clientes: Cliente[]; vouchers: VoucherCentro[] }>
  >({});
  const [cargandoVouchersGlobal, setCargandoVouchersGlobal] = useState(false);
  const [datosGlobales, setDatosGlobales] = useState<
    Record<
      string,
      { proveedores: Proveedor[]; internet: Internet | null; tickets: { id: string; estado: string }[]; gastos: Gasto[] }
    >
  >({});
  const [cargandoDatosGlobales, setCargandoDatosGlobales] = useState(false);

  useEffect(() => {
    if (centro) fetchTodo(centro);
  }, [centro]);

  useEffect(() => {
    if (tab !== "vouchers") return;
    espaciosDeClientes(supabase).then(setEspaciosClientes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    if (rol === "sistemas") fetchGastosSistemas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Los datos de todos los centros solo los usan Resumen, Vouchers, Proveedores y
  // Gastos; en las demás pantallas (Sala de Juntas, Invitados…) eran consultas de más.
  const usaDatosGlobales = !vista || ["resumen", "vouchers", "proveedores", "gastos"].includes(vista);
  useEffect(() => {
    if (esGlobal && usaDatosGlobales) {
      // Operaciones / Mantenimiento no usan vouchers.
      if (!esOps) fetchVouchersTodosLosCentros();
      fetchDatosGlobales();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esGlobal]);

  async function fetchVouchersTodosLosCentros() {
    setCargandoVouchersGlobal(true);
    const resultados = await Promise.all(
      centrosDisponibles.map(async (c) => {
        const [{ data: clis }, { data: vchs }] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, nombre, email, numero_oficina, empresa, centro")
            .eq("rol", "cliente")
            .eq("centro", c),
          supabase
            .from("vouchers")
            .select("*")
            .eq("centro", c)
            .order("created_at", { ascending: false }),
        ]);
        return [c, { clientes: clis || [], vouchers: vchs || [] }] as const;
      })
    );
    setVouchersPorCentro(Object.fromEntries(resultados));
    setCargandoVouchersGlobal(false);
  }

  // Trae proveedores, internet, tickets y gastos operativos de TODOS los
  // centros de un jalón — usado por Resumen, Internet, Proveedores y Gastos
  // cuando el rol ve todos los centros.
  async function fetchDatosGlobales() {
    setCargandoDatosGlobales(true);
    // En Proveedores, Operaciones / Mantenimiento solo ocupan la lista de proveedores
    // (sus pagos los carga PagosProveedores): 1 consulta en vez de 4 por centro.
    if (esOps) {
      const { data: provsOps } = await supabase.from("proveedores").select("*").in("centro", centrosDisponibles).order("nombre");
      setDatosGlobales(
        Object.fromEntries(
          centrosDisponibles.map((c) => [c, { proveedores: (provsOps || []).filter((p) => p.centro === c), internet: null, tickets: [], gastos: [] }])
        )
      );
      setCargandoDatosGlobales(false);
      return;
    }
    const resultados = await Promise.all(
      centrosDisponibles.map(async (c) => {
        const [{ data: provs }, { data: net }, { data: tks }, { data: gts }] = await Promise.all([
          supabase.from("proveedores").select("*").eq("centro", c).order("nombre"),
          supabase.from("centros_internet").select("*").eq("centro", c).maybeSingle(),
          supabase.from("tickets").select("id, estado").eq("centro", c),
          supabase.from("gastos").select("*").eq("centro", c).neq("tipo", "sistemas").order("fecha", { ascending: false }),
        ]);
        return [
          c,
          { proveedores: provs || [], internet: net || null, tickets: tks || [], gastos: gts || [] },
        ] as const;
      })
    );
    setDatosGlobales(Object.fromEntries(resultados));
    setCargandoDatosGlobales(false);
  }

  async function recargarDatosCentroGlobal(c: string) {
    const [{ data: provs }, { data: net }, { data: tks }, { data: gts }] = await Promise.all([
      supabase.from("proveedores").select("*").eq("centro", c).order("nombre"),
      supabase.from("centros_internet").select("*").eq("centro", c).maybeSingle(),
      supabase.from("tickets").select("id, estado").eq("centro", c),
      supabase.from("gastos").select("*").eq("centro", c).neq("tipo", "sistemas").order("fecha", { ascending: false }),
    ]);
    setDatosGlobales((prev) => ({
      ...prev,
      [c]: { proveedores: provs || [], internet: net || null, tickets: tks || [], gastos: gts || [] },
    }));
  }

  async function fetchGastosSistemas() {
    const { data } = await supabase
      .from("gastos")
      .select("*")
      .eq("tipo", "sistemas")
      .order("fecha", { ascending: false });
    setGastosSistemas(data || []);
  }

  async function fetchTodo(c: string) {
    setLoading(true);
    // Operaciones / Mantenimiento solo trabajan Proveedores: de todo lo del
    // centro (clientes, reservaciones, prospectos…) solo necesitan su campanita.
    if (esOps) {
      const { data: notifsOps } = await supabase
        .from("notificaciones")
        .select("*")
        .in("centro", centrosDisponibles)
        .in("tipo", ["ticket_en_proceso", "ticket_resuelto", "nuevo_ticket", "proximo_mantenimiento"])
        .order("created_at", { ascending: false })
        .limit(20);
      const TIPOS_TICKET_OPS = ["nuevo_ticket", "ticket_en_proceso", "ticket_resuelto"];
      setNotificaciones((notifsOps || []).filter((n) => !TIPOS_TICKET_OPS.includes(n.tipo) || n.categoria === "mantenimiento"));
      setLoading(false);
      return;
    }
    // Una solicitud de reservación que sigue pendiente cuando ya pasó su fecha
    // se cancela sola, para que no estorbe en "Pendientes de confirmar".
    // No se espera a que termine: abajo se marcan igual en la lista que se muestra.
    const hoyVencidas = hoyMexicoISO();
    supabase
      .from("reservaciones")
      .update({ estado: "cancelada" })
      .eq("centro", c)
      .eq("estado", "pendiente")
      .lt("fecha", hoyVencidas)
      .or(`fecha_fin.is.null,fecha_fin.lt.${hoyVencidas}`)
      .then(() => {});
    // Todo lo que solo depende del centro va en una sola tanda (antes eran ~9
    // rondas en fila y Sala de Juntas tardaba ~3 s).
    const [
      { data: clis },
      { data: ofis },
      { data: exts },
      { data: net },
      { data: provs },
      { data: gts },
      { data: pros },
      { data: reservasRaw },
      { data: notifs },
      { data: vchs },
      { data: sols },
      { data: dps },
      { data: solsCli },
      { data: visitasCli },
      { data: solsAgendadas },
      { data: cartasHechas },
    ] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, nombre, email, numero_oficina, empresa, centro, telefono")
        .eq("rol", "cliente")
        .eq("centro", c),
      supabase.from("oficinas").select("numero, tipo, estado").eq("centro", c),
      supabase.from("extensiones").select("*").eq("centro", c).order("extension"),
      supabase.from("centros_internet").select("*").eq("centro", c).maybeSingle(),
      supabase.from("proveedores").select("*").eq("centro", c).order("nombre"),
      supabase.from("gastos").select("*").eq("centro", c).eq("tipo", "admin").order("fecha", { ascending: false }),
      // Sin filtrar por centro a propósito — un prospecto puede interesarse
      // en cualquier Nodus, y cualquier admin (sin importar qué centro
      // tenga seleccionado arriba) debe poder ver y dar seguimiento a
      // todos los prospectos, no solo los del centro activo.
      supabase.from("prospectos").select("*").order("created_at", { ascending: false }),
      supabase
        .from("reservaciones")
        .select("id, espacio, fecha, fecha_fin, hora, estado, user_id, fuera_horario, horas_extra, costo_extra, cotizacion_id, para_nombre, hora_inicio, hora_fin, contrato_id, asistencia, horas_cobradas, para_cliente_id")
        .eq("centro", c)
        .order("fecha", { ascending: false }),
      supabase
        .from("notificaciones")
        .select("*")
        .in("centro", esGlobal ? centrosDisponibles : [c])
        .in(
          "tipo",
          rol === "sistemas"
            ? ["ticket_en_proceso", "ticket_resuelto", "baja_extension", "nuevo_ticket", "nuevo_voucher", "nuevo_did"]
            : esOps
            ? ["ticket_en_proceso", "ticket_resuelto", "nuevo_ticket", "proximo_mantenimiento"]
            : ["nueva_reservacion", "ticket_en_proceso", "ticket_resuelto", "baja_extension", "nuevo_tour", "pago_confirmado", "servicio_pausado_admin", "nuevo_ticket", "nueva_solicitud_invitado", "solicitud_cliente", "visita_cliente"]
        )
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("vouchers")
        .select("*")
        .eq("centro", c)
        .order("created_at", { ascending: false }),
      supabase
        .from("solicitudes_invitados")
        .select("*")
        .eq("centro", c)
        .order("created_at", { ascending: false }),
      supabase
        .from("day_passes")
        .select("*")
        .eq("centro", c)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("solicitudes_cliente")
        .select("*")
        .eq("centro", c)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("visitas_cliente")
        .select("*")
        .eq("centro", c)
        .order("fecha", { ascending: false })
        .order("hora", { ascending: false })
        .limit(200),
      // Reservaciones que el admin agendó a partir de una solicitud de invitado.
      supabase
        .from("solicitudes_invitados")
        .select("reservacion_id, nombre")
        .eq("centro", c)
        .not("reservacion_id", "is", null),
      supabase.from("registros_sala_juntas").select("reservacion_id").eq("centro", c).not("reservacion_id", "is", null),
    ]);
    const reservas = (reservasRaw || []).map((r) =>
      r.estado === "pendiente" && r.fecha < hoyVencidas && (!r.fecha_fin || r.fecha_fin < hoyVencidas)
        ? { ...r, estado: "cancelada" }
        : r
    );
    setClientes(clis || []);
    setOficinas(ofis || []);
    setExtensiones(exts || []);
    setInternet(net || null);
    setProveedores(provs || []);
    setGastos(gts || []);
    setProspectos(pros || []);

    // Le pegamos el nombre del cliente a cada reservación (join manual, ya
    // tenemos "clis" con los mismos clientes de este centro)
    const nombrePorId: Record<string, string> = {};
    (clis || []).forEach((cl) => {
      nombrePorId[cl.id] = cl.nombre;
    });
    // Reservaciones hechas por personal (ej. Ventas desde el calendario) no son de un
    // cliente: su nombre se busca aparte para que se vea quién la pidió.
    const sinNombre = Array.from(new Set((reservas || []).map((r) => r.user_id).filter((id) => id && !nombrePorId[id])));

    // Lo que sigue depende solo de "reservas": se pide todo al mismo tiempo y
    // después se arma cada parte.
    const cotizacionIds = Array.from(
      new Set((reservas || []).map((r) => r.cotizacion_id).filter((id): id is string => !!id))
    );
    const contratosCowork = Array.from(
      new Set((reservas || []).filter((r) => esEspacioCowork(r.espacio) && r.contrato_id).map((r) => r.contrato_id as string))
    );
    const canceladasIds = (reservas || []).filter((r) => r.estado === "cancelada").map((r) => r.id);
    const rechazadasIds = (reservas || []).filter((r) => r.estado === "rechazada").map((r) => r.id);
    const idsParaMotivos = [...canceladasIds, ...rechazadasIds];
    const [personalRes, cotsRes, coworkRes, motivosRes] = await Promise.all([
      sinNombre.length > 0 ? supabase.from("profiles").select("id, nombre").in("id", sinNombre) : null,
      cotizacionIds.length > 0
        ? supabase
            .from("cotizaciones_comerciales")
            .select("id, paquete_id, modalidad_paquete, tipo_espacio, nombre_contesta_telefono")
            .in("id", cotizacionIds)
        : null,
      contratosCowork.length > 0
        ? Promise.all([
            supabase.from("contratos").select("id, horas_bolsa, fecha_inicio, fecha_vencimiento").in("id", contratosCowork),
            supabase
              .from("reservaciones")
              .select("contrato_id, espacio, fecha, hora_inicio, hora_fin, estado, horas_cobradas, asistencia")
              .in("contrato_id", contratosCowork)
              .in("estado", ["pendiente", "confirmada", "cancelada"]),
          ])
        : null,
      idsParaMotivos.length > 0
        ? supabase
            .from("notificaciones")
            .select("reservacion_id, mensaje, tipo")
            .in("tipo", ["reservacion_cancelada_cliente", "reservacion_cancelada_centro", "reservacion_rechazada"])
            .in("reservacion_id", idsParaMotivos)
        : null,
    ]);

    (personalRes?.data || []).forEach((pf) => {
      if (pf.nombre) nombrePorId[pf.id] = pf.nombre;
    });

    // Reservaciones creadas desde Cotizar traen cotizacion_id — se resuelve
    // el label 📦 {paquete} · {modalidad} vía join manual a
    // cotizaciones_comerciales → paquetes.
    const labelPorCotizacion: Record<string, string> = {};
    const nombreSalaPorCotizacion: Record<string, string> = {};
    if (cotsRes) {
      const cots = cotsRes.data;
      const paqueteIds = Array.from(new Set((cots || []).map((ct) => ct.paquete_id).filter((id): id is string => !!id)));
      const { data: paqs } =
        paqueteIds.length > 0
          ? await supabase.from("paquetes").select("id, nombre").in("id", paqueteIds)
          : { data: [] as { id: string; nombre: string }[] };
      const nombrePaquetePorId: Record<string, string> = {};
      (paqs || []).forEach((p) => {
        nombrePaquetePorId[p.id] = p.nombre;
      });
      (cots || []).forEach((ct) => {
        if (ct.nombre_contesta_telefono && (ct.tipo_espacio || "").startsWith("Sala de Juntas")) {
          nombreSalaPorCotizacion[ct.id] = ct.nombre_contesta_telefono;
        }
        if (!ct.paquete_id) return;
        const partes = [`📦 ${nombrePaquetePorId[ct.paquete_id] || "Paquete"}`, ct.modalidad_paquete || null].filter(Boolean);
        labelPorCotizacion[ct.id] = partes.join(" · ");
      });
    }

    // Reservaciones que el admin agendó a partir de una solicitud de invitado: se
    // muestra el nombre de quien la pidió, no el de quien la capturó.
    const invitadoPorReserva: Record<string, string> = {};
    (solsAgendadas || []).forEach((sol) => {
      if (sol.reservacion_id && sol.nombre) invitadoPorReserva[sol.reservacion_id] = sol.nombre;
    });

    const conCarta: Record<string, boolean> = {};
    (cartasHechas || []).forEach((x) => {
      if (x.reservacion_id) conCarta[x.reservacion_id] = true;
    });
    setCartasPorReserva(conCarta);

    setReservaciones(
      (reservas || []).map((r) => ({
        ...r,
        cliente_nombre:
          r.para_nombre ||
          (r.cotizacion_id && nombreSalaPorCotizacion[r.cotizacion_id]) ||
          invitadoPorReserva[r.id] ||
          nombrePorId[r.user_id] ||
          "Cliente",
        paquete_label: r.cotizacion_id ? labelPorCotizacion[r.cotizacion_id] || null : null,
      }))
    );

    // Saldo de Horas Cowork de cada contrato con reservaciones de Coworking.
    const saldos: Record<string, SaldoHoras> = {};
    if (coworkRes) {
      const [{ data: conts }, { data: resCont }] = coworkRes;
      (conts || []).forEach((ct) => {
        const v = ventanaHoras(ct);
        const delContrato = (resCont || []).filter(
          (r) => r.contrato_id === ct.id && esEspacioCowork(r.espacio) && r.fecha >= v.desde && r.fecha <= v.hasta
        );
        saldos[ct.id] = saldoHoras(Number(ct.horas_bolsa || 0), delContrato);
      });
    }
    setSaldosCowork(saldos);

    if (motivosRes) {
      const notifsMotivos = motivosRes.data;
      const mapaCancel: Record<string, string> = {};
      const mapaRechazo: Record<string, string> = {};
      const mapaCancelCentro: Record<string, string> = {};
      (notifsMotivos || []).forEach((n) => {
        if (!n.reservacion_id) return;
        if (n.tipo === "reservacion_cancelada_cliente") mapaCancel[n.reservacion_id] = n.mensaje;
        else if (n.tipo === "reservacion_cancelada_centro") mapaCancelCentro[n.reservacion_id] = n.mensaje;
        else if (n.tipo === "reservacion_rechazada") mapaRechazo[n.reservacion_id] = n.mensaje;
      });
      setMotivosCancelacion(mapaCancel);
      setMotivosRechazoAdmin(mapaRechazo);
      setMotivosCancelCentro(mapaCancelCentro);
    } else {
      setMotivosCancelacion({});
      setMotivosRechazoAdmin({});
      setMotivosCancelCentro({});
    }

    const TIPOS_TICKET = ["nuevo_ticket", "ticket_en_proceso", "ticket_resuelto"];
    let notifsFiltradas = notifs || [];
    if (rol === "sistemas") {
      notifsFiltradas = notifsFiltradas.filter((n) => !TIPOS_TICKET.includes(n.tipo) || n.categoria === "sistemas");
    } else if (esOps) {
      notifsFiltradas = notifsFiltradas.filter((n) => !TIPOS_TICKET.includes(n.tipo) || n.categoria === "mantenimiento");
    }
    setNotificaciones(notifsFiltradas);
    setVouchers(vchs || []);
    setSolicitudesInvitados(sols || []);
    setDayPasses(dps || []);
    setSolicitudesCliente(solsCli || []);
    setVisitasCliente(visitasCli || []);
    setLoading(false);
  }

  async function handleLogout() {
    await soltarDispositivoNativo();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const ocupacion = useMemo(() => {
    const total = oficinas.length;
    const ocupadas = oficinas.filter((o) => o.estado === "ocupada").length;
    const disponibles = oficinas.filter((o) => o.estado === "disponible").length;
    const porcentaje = total ? Math.round((ocupadas / total) * 100) : 0;
    return { total, ocupadas, disponibles, porcentaje };
  }, [oficinas]);

  const totalGastos = gastos.reduce((s, g) => s + Number(g.monto), 0);

  // ---- Formularios ----
  const [formProveedor, setFormProveedor] = useState({ nombre: "", categoria: "", contacto: "", telefono: "", email: "", notas: "" });
  // Datos de pago del proveedor (opcionales): Contabilidad los ve al pagarle.
  const [formPagoProveedor, setFormPagoProveedor] = useState(DATOS_PAGO_VACIOS);
  const [mostrarFormProveedor, setMostrarFormProveedor] = useState(false);
  // Buscador de la lista de proveedores (nombre, especialidad, contacto…) y filtro por especialidad.
  const [buscarProv, setBuscarProv] = useState("");
  const [especialidadProv, setEspecialidadProv] = useState("");
  const [formProveedorCentro, setFormProveedorCentro] = useState(centrosDisponibles[0] || "");
  const [centroGastosActivo, setCentroGastosActivo] = useState(centrosDisponibles[0] || "");
  const [anioGastosCentro, setAnioGastosCentro] = useState(new Date().getFullYear());
  const [anioGastosSistemas, setAnioGastosSistemas] = useState(new Date().getFullYear());
  const [formGasto, setFormGasto] = useState({ concepto: "", categoria: "", monto: "", fecha: new Date().toISOString().split("T")[0], notas: "" });
  const [gastoProveedorId, setGastoProveedorId] = useState("");
  const [gastoFactura, setGastoFactura] = useState<File[]>([]);
  const [gastoComprobante, setGastoComprobante] = useState<File[]>([]);
  const [formProspecto, setFormProspecto] = useState({
    nombre: "",
    telefono: "",
    email: "",
    interes: "",
    notas: "",
    medio: "",
    // Mismos campos que se piden al dar de alta un cliente (ver
    // app/alta-cliente/page.tsx) — capturarlos desde el prospecto evita
    // volver a preguntarlos si se convierte en cliente más adelante. El día
    // de pago se quitó de aquí: se sigue preguntando hasta alta-cliente,
    // cuando ya hay un contrato de por medio.
    empresa: "",
    rfc: "",
    // Centro de interés del prospecto — independiente del centro que el
    // admin tenga seleccionado arriba en el panel (un prospecto puede
    // interesarse en otro Nodus distinto al que el admin está viendo).
    // Se precarga con el centro activo solo como punto de partida.
    centroInteres: centro,
  });
  const [formInternet, setFormInternet] = useState<Internet>({ proveedor_principal: "", velocidad_principal: "", proveedor_respaldo: "", velocidad_respaldo: "", notas: "" });
  const [editandoInternet, setEditandoInternet] = useState(false);
  const [editandoInternetCentro, setEditandoInternetCentro] = useState<string | null>(null);

  useEffect(() => {
    setFormInternet(
      internet || {
        proveedor_principal: "",
        velocidad_principal: "",
        proveedor_respaldo: "",
        velocidad_respaldo: "",
        notas: "",
      }
    );
  }, [internet]);

  // Cada departamento solo ve y da de alta lo suyo — el tipo queda grabado
  // según el rol de quien lo registra.
  function tipoPorRol() {
    if (rol === "sistemas") return "sistemas";
    if (esOps) return "operaciones";
    return "admin";
  }

  // Filtra una lista de proveedores para que cada rol solo vea los suyos.
  // Los proveedores viejos sin "tipo" guardado se tratan como "admin"
  // (comportamiento antiguo, antes de que existiera esta separación).
  // Superadmin ve todos, sin filtrar.
  const sinAcentos = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  const hayBusquedaProv = !!buscarProv.trim() || !!especialidadProv;
  // Lo que se ve en la lista: los del rol, filtrados por el buscador y la especialidad.
  function proveedoresVisibles(lista: Proveedor[]) {
    const q = sinAcentos(buscarProv);
    return filtrarProveedoresPorRol(lista).filter((p) => {
      if (especialidadProv && sinAcentos(p.categoria || "") !== especialidadProv) return false;
      if (!q) return true;
      return sinAcentos([p.nombre, p.categoria, p.contacto, p.telefono, p.email, p.notas, p.banco, p.titular_cuenta, p.rfc].filter(Boolean).join(" ")).includes(q);
    });
  }

  function filtrarProveedoresPorRol(lista: Proveedor[]) {
    if ((rol === "superadmin" || rol === "gerente")) return lista;
    return lista.filter((p) => (p.tipo || "admin") === tipoPorRol());
  }

  async function agregarProveedor(e: React.FormEvent) {
    e.preventDefault();
    setErrorProveedor("");
    if (!formProveedor.nombre.trim()) return;
    const centroDestino = esGlobal ? formProveedorCentro || centrosDisponibles[0] : centro;
    if (!centroDestino) return;
    const { datos: datosPago, error: errorPago } = limpiarDatosPago(formPagoProveedor);
    if (errorPago) {
      setErrorProveedor(errorPago);
      return;
    }
    // Los datos de pago solo se mandan si se capturó alguno (así el alta sigue funcionando
    // aunque todavía no se corra migracion_proveedores_datos_pago.sql).
    const { error } = await supabase
      .from("proveedores")
      .insert({ centro: centroDestino, tipo: tipoPorRol(), ...formProveedor, ...(tieneDatosPago(datosPago) ? datosPago : {}) });
    if (error) {
      setErrorProveedor(esErrorColumnasPago(error.message) ? ERROR_FALTA_MIGRACION_PAGO : `No se pudo guardar: ${error.message}`);
      return;
    }
    setFormProveedor({ nombre: "", categoria: "", contacto: "", telefono: "", email: "", notas: "" });
    setFormPagoProveedor(DATOS_PAGO_VACIOS);
    setMostrarFormProveedor(false);
    if (esGlobal) {
      recargarDatosCentroGlobal(centroDestino);
    } else {
      fetchTodo(centro);
    }
  }

  async function borrarProveedor(id: string, centroDelProveedor?: string) {
    if (!(await confirmar("Borrar proveedor", "¿Borrar este proveedor?", "🗑 Borrar"))) return;
    await supabase.from("proveedores").delete().eq("id", id);
    if (esGlobal && centroDelProveedor) {
      recargarDatosCentroGlobal(centroDelProveedor);
    } else {
      fetchTodo(centro);
    }
  }

  async function subirArchivoGasto(archivo: File, prefijo: string) {
    const fileName = `${prefijo}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${
      archivo.name.split(".").pop() || "jpg"
    }`;
    const { error: uploadError } = await supabase.storage
      .from("comprobantes")
      .upload(fileName, archivo, { contentType: archivo.type, upsert: true });
    if (uploadError) return null;
    const { data: urlData } = supabase.storage.from("comprobantes").getPublicUrl(fileName);
    return urlData.publicUrl;
  }

  async function agregarGasto(e: React.FormEvent) {
    e.preventDefault();
    if (!formGasto.concepto.trim() || !formGasto.monto) return;

    const tipoGasto = tipoPorRol();
    // Sistemas y operaciones eligen a qué centro pertenece el gasto (ven
    // todos los centros); admin/otros roles locales usan su propio centro.
    const centroDelGasto =
      rol === "sistemas" ? formGastoCentro : esOps ? centroGastosActivo : centro;
    if ((rol === "sistemas" || esOps) && !centroDelGasto) return;

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const facturaUrl = gastoFactura[0] ? await subirArchivoGasto(gastoFactura[0], "factura") : null;
    const comprobanteUrl = gastoComprobante[0] ? await subirArchivoGasto(gastoComprobante[0], "pago") : null;

    let { error: insertError } = await supabase.from("gastos").insert({
      centro: centroDelGasto,
      concepto: formGasto.concepto,
      categoria: formGasto.categoria || null,
      monto: Number(formGasto.monto),
      fecha: formGasto.fecha,
      notas: formGasto.notas || null,
      tipo: tipoGasto,
      registrado_por: user?.id,
      registrado_por_nombre: nombre,
      proveedor_id: gastoProveedorId || null,
      factura_url: facturaUrl,
      comprobante_pago_url: comprobanteUrl,
    });

    // Si todavía no corriste la migración que agrega proveedor_id /
    // factura_url / comprobante_pago_url / registrado_por_nombre a
    // "gastos", reintenta sin esos campos para que el gasto por lo menos
    // quede registrado.
    if (
      insertError &&
      /(proveedor_id|factura_url|comprobante_pago_url|registrado_por_nombre)/i.test(insertError.message || "")
    ) {
      ({ error: insertError } = await supabase.from("gastos").insert({
        centro: centroDelGasto,
        concepto: formGasto.concepto,
        categoria: formGasto.categoria || null,
        monto: Number(formGasto.monto),
        fecha: formGasto.fecha,
        notas: formGasto.notas || null,
        tipo: tipoGasto,
        registrado_por: user?.id,
      }));
    }

    if (insertError) {
      alert(`No se pudo guardar el gasto: ${insertError.message}`);
      return;
    }

    await supabase.from("notificaciones").insert({
      centro: centroDelGasto,
      tipo: "nuevo_gasto",
      mensaje: `💸 Nuevo gasto (${tipoGasto === "sistemas" ? "Sistemas" : tipoGasto === "operaciones" ? "Operaciones" : "Admin"}) en ${centroDelGasto}: ${formGasto.concepto} — $${Number(formGasto.monto).toLocaleString("es-MX")}`,
    });
    setFormGasto({ concepto: "", categoria: "", monto: "", fecha: new Date().toISOString().split("T")[0], notas: "" });
    setFormGastoCentro("");
    setGastoProveedorId("");
    setGastoFactura([]);
    setGastoComprobante([]);
    if (rol === "sistemas") fetchGastosSistemas();
    else if (esOps && centroDelGasto) recargarDatosCentroGlobal(centroDelGasto);
    else if (centro) fetchTodo(centro);
  }

  async function borrarGasto(id: string, centroDelGasto?: string) {
    if (!(await confirmar("Borrar gasto", "¿Borrar este gasto?", "🗑 Borrar"))) return;
    await supabase.from("gastos").delete().eq("id", id);
    if (rol === "sistemas") fetchGastosSistemas();
    else if (esGlobal && centroDelGasto) recargarDatosCentroGlobal(centroDelGasto);
    else if (centro) fetchTodo(centro);
  }

  // ---------- Calendario de reservaciones (admin) ----------
  const calEspaciosDisponibles = (centro && CAL_ESPACIOS_POR_CENTRO[centro]) || CAL_ESPACIOS_DEFAULT;

  useEffect(() => {
    if (!calEspacio && calEspaciosDisponibles.length > 0) {
      setCalEspacio(calEspaciosDisponibles[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centro]);

  useEffect(() => {
    if (mostrarCalReservaciones && calEspacio && centro) fetchCalReservas();
    setCalSeleccion(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calEspacio, calInicioSemana, mostrarCalReservaciones, centro]);

  async function fetchCalReservas() {
    setCalCargando(true);
    const desde = calFormatFechaISO(calInicioSemana);
    const hasta = calFormatFechaISO(new Date(calInicioSemana.getTime() + 6 * 86400000));
    const { data } = await supabase
      .from("reservaciones")
      .select("id, espacio, fecha, hora_inicio, hora_fin, estado, user_id, cotizacion_id, para_nombre")
      .eq("centro", centro)
      .eq("espacio", calEspacio)
      .gte("fecha", desde)
      .lte("fecha", hasta)
      .in("estado", ["pendiente", "confirmada"]);

    const reservas = data || [];
    const userIds = Array.from(new Set(reservas.map((r) => r.user_id).filter(Boolean)));
    let nombrePorId: Record<string, string> = {};
    if (userIds.length > 0) {
      const { data: perfiles } = await supabase.from("profiles").select("id, nombre").in("id", userIds);
      nombrePorId = Object.fromEntries((perfiles || []).map((p) => [p.id, p.nombre]));
    }

    // Una reservación agendada por el admin a nombre de otra persona (cotización de
    // sala aceptada o solicitud de invitado) muestra debajo el nombre de esa persona.
    const cotIds = Array.from(new Set(reservas.map((r) => r.cotizacion_id).filter(Boolean)));
    const nombrePorCot: Record<string, string> = {};
    if (cotIds.length > 0) {
      const { data: cots } = await supabase
        .from("cotizaciones_comerciales")
        .select("id, tipo_espacio, nombre_contesta_telefono")
        .in("id", cotIds);
      (cots || []).forEach((ct) => {
        if (ct.nombre_contesta_telefono && (ct.tipo_espacio || "").startsWith("Sala de Juntas")) nombrePorCot[ct.id] = ct.nombre_contesta_telefono;
      });
    }

    const { data: solsAgendadas } = await supabase
      .from("solicitudes_invitados")
      .select("reservacion_id, nombre")
      .eq("centro", centro)
      .not("reservacion_id", "is", null);
    const invitadoPorReserva: Record<string, string> = {};
    (solsAgendadas || []).forEach((sol) => {
      if (sol.reservacion_id && sol.nombre) invitadoPorReserva[sol.reservacion_id] = sol.nombre;
    });

    setCalReservas(
      reservas.map((r) => {
        const quien = nombrePorId[r.user_id] || "Cliente";
        const para = r.para_nombre || (r.cotizacion_id && nombrePorCot[r.cotizacion_id]) || invitadoPorReserva[r.id] || null;
        return { ...r, cliente_nombre: quien, para_nombre: para && para !== quien ? para : null };
      })
    );
    setCalCargando(false);
  }

  const calDiasSemana = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(calInicioSemana);
    d.setDate(d.getDate() + i);
    return d;
  });

  // ¿Alguna reservación se traslapa con [desde, hasta)? (horas decimales, precisión de minutos)
  function calReservaTraslapa(fechaISO: string, desde: number, hasta: number) {
    return calReservas.some((r) => {
      if (r.fecha !== fechaISO || !r.hora_inicio || !r.hora_fin) return false;
      const ri = calHhmmADecimal(r.hora_inicio);
      const rf = calHhmmADecimal(r.hora_fin);
      return desde < rf - 1e-9 && hasta > ri + 1e-9;
    });
  }

  // Para la cuadrícula (hora entera): ¿ocupada en algún momento de [h, h+1)?
  function calEstaOcupado(fechaISO: string, hora: number) {
    return calReservaTraslapa(fechaISO, hora, hora + 1);
  }

  function calEsPasado(fechaISO: string, hora: number) {
    const ahora = new Date();
    const [y, m, d] = fechaISO.split("-").map(Number);
    const h = Math.floor(hora + 1e-9);
    const min = Math.round((hora - h) * 60);
    const fechaHora = new Date(y, m - 1, d, h, min);
    return fechaHora < ahora;
  }

  // ¿El rango [ini, fin) (horas decimales) está libre? Sin traslape ni pasado.
  function calRangoLibre(fechaISO: string, ini: number, fin: number) {
    if (calReservaTraslapa(fechaISO, ini, fin)) return false;
    for (let t = ini; t < fin - 1e-9; t += CAL_PASO) {
      if (calEsPasado(fechaISO, t)) return false;
    }
    return true;
  }

  // Clic en la cuadrícula: elige la HORA de inicio (1 hora por defecto). Los minutos exactos
  // de inicio y fin se ajustan con los selectores de cuarto de hora (abajo del calendario).
  function calClickSlot(fechaISO: string, hora: number) {
    if (calEstaOcupado(fechaISO, hora) || calEsPasado(fechaISO, hora)) return;
    if (calSeleccion && calSeleccion.fecha === fechaISO && Math.floor(calSeleccion.horaInicio + 1e-9) === hora) {
      setCalSeleccion(null);
      return;
    }
    let fin = hora + 1;
    if (!calRangoLibre(fechaISO, hora, fin)) fin = hora + CAL_PASO;
    setCalSeleccion({ fecha: fechaISO, horaInicio: hora, horaFin: fin });
  }

  // Ajusta el minuto de INICIO (dentro de su hora) desde el selector de cuartos.
  function calCambiarInicio(nuevoInicio: number) {
    if (!calSeleccion) return;
    let fin = calSeleccion.horaFin;
    if (fin <= nuevoInicio + 1e-9) fin = nuevoInicio + CAL_PASO;
    if (!calRangoLibre(calSeleccion.fecha, nuevoInicio, fin)) return;
    setCalSeleccion({ ...calSeleccion, horaInicio: nuevoInicio, horaFin: fin });
  }

  // Ajusta la hora/minuto de FIN desde el selector de cuartos.
  function calCambiarFin(nuevoFin: number) {
    if (!calSeleccion || nuevoFin <= calSeleccion.horaInicio + 1e-9) return;
    if (!calRangoLibre(calSeleccion.fecha, calSeleccion.horaInicio, nuevoFin)) return;
    setCalSeleccion({ ...calSeleccion, horaFin: nuevoFin });
  }

  // Fines válidos (cuartos de hora) desde el inicio actual, hasta el primer choque o el cierre (23:00).
  function calFinesValidos(): number[] {
    if (!calSeleccion) return [];
    const out: number[] = [];
    const tope = Math.min(23, calSeleccion.horaInicio + 12);
    for (let f = calSeleccion.horaInicio + CAL_PASO; f <= tope + 1e-9; f += CAL_PASO) {
      if (!calRangoLibre(calSeleccion.fecha, calSeleccion.horaInicio, f)) break;
      out.push(Number(f.toFixed(2)));
    }
    return out;
  }

  function normalizarTelefono(t: string | null | undefined) {
    return (t || "").replace(/\D/g, "");
  }

  // Mismo cálculo que la pantalla del cliente (app/reservaciones): horas de
  // sala del contrato vigente menos las ya reservadas en el mes calendario
  // (sin contar canceladas), y el precio por hora extra del centro.
  async function horasSalaDeCliente(clienteId: string) {
    const { data: contrato } = await supabase
      .from("contratos")
      .select("id, horas_sala_juntas")
      .eq("user_id", clienteId)
      .eq("estatus", "vigente")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!contrato) return null;
    const ventMes = ventanaHoras({});
    const { data: usadas } = await supabase
      .from("reservaciones")
      .select("espacio, hora_inicio, hora_fin, estado, fecha")
      .eq("contrato_id", contrato.id)
      .in("estado", ["pendiente", "confirmada"])
      .gte("fecha", ventMes.desde)
      .lte("fecha", ventMes.hasta);
    let usadasSala = 0;
    (usadas || []).forEach((r) => {
      if (!r.espacio || !r.hora_inicio || !r.hora_fin || esEspacioCowork(r.espacio)) return;
      // Sala de Juntas se cobra por hora entera (redondeo hacia arriba): 1 h 15 cuenta como 2 h.
      usadasSala += Math.max(Math.ceil(calHhmmADecimal(r.hora_fin) - calHhmmADecimal(r.hora_inicio) - 1e-9), 0);
    });
    const { data: precio } = await supabase.from("precios_sala_juntas").select("precio_hora").eq("centro", centro).maybeSingle();
    return {
      contratoId: contrato.id as string,
      restantes: Math.max(Number(contrato.horas_sala_juntas || 0) - usadasSala, 0),
      precioHora: Number(precio?.precio_hora ?? 150),
    };
  }

  useEffect(() => {
    setCalHorasCliente(null);
    if (!calPara.startsWith("c:")) return;
    let vigente = true;
    horasSalaDeCliente(calPara.slice(2)).then((h) => vigente && setCalHorasCliente(h));
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calPara]);

  // Un prospecto que ya se volvió cliente sin marcarse "convertido" salía
  // dos veces en "¿para quién?" y, si elegían el prospecto, el cliente no
  // veía la reservación en su app. Se reconoce por correo (basta solo) o,
  // si no hay correo que coincida, por nombre/empresa + teléfono juntos —
  // el nombre solo no basta: dos personas distintas pueden compartir
  // nombre, y eso ocultaría (o mezclaría) a un prospecto que en realidad
  // es alguien nuevo.
  function clienteDeProspecto(pr: { nombre: string; email: string | null; telefono: string | null }) {
    const correo = (pr.email || "").trim().toLowerCase();
    if (correo) {
      const porCorreo = clientes.find((cl) => (cl.email || "").trim().toLowerCase() === correo);
      if (porCorreo) return porCorreo;
    }
    const telefono = normalizarTelefono(pr.telefono);
    if (!telefono) return null;
    const nombre = pr.nombre.trim().toLowerCase();
    return (
      clientes.find(
        (cl) =>
          normalizarTelefono(cl.telefono) === telefono &&
          (cl.nombre.trim().toLowerCase() === nombre || (cl.empresa || "").trim().toLowerCase() === nombre)
      ) || null
    );
  }

  // El admin reserva directo, sin límite de horas de contrato y ya
  // confirmada (no necesita aprobarse a sí mismo).
  async function confirmarReservaAdmin() {
    if (!calSeleccion || !centro) return;
    setCalError("");
    // A quién se le aparta: una solicitud de invitado ya trae su nombre; si no, hay
    // que elegir un cliente o, si todavía no es cliente, un prospecto.
    let paraNombre: string | null = null;
    let paraClienteId: string | null = null;
    let prospectoId: string | null = null;
    if (solicitudEnAgendamiento) {
      paraNombre = solicitudEnAgendamiento.nombre;
    } else {
      if (!calPara) {
        setCalError("Elige a qué cliente le apartas este horario o, si todavía no es cliente, selecciona un prospecto.");
        return;
      }
      const [tipoPara, idPara] = calPara.split(":");
      if (tipoPara === "c") {
        paraNombre = clientes.find((cl) => cl.id === idPara)?.nombre || null;
        paraClienteId = idPara;
      } else {
        const pr = prospectos.find((x) => x.id === idPara);
        paraNombre = pr?.nombre || null;
        prospectoId = idPara;
        // Si ese prospecto ya es cliente, la reservación también se le liga
        // a su cuenta para que la vea en su app.
        const cl = pr ? clienteDeProspecto(pr) : null;
        if (cl) paraClienteId = cl.id;
      }
    }
    setCalGuardando(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const horarioTexto = `${calFormatHora(calSeleccion.horaInicio)} - ${calFormatHora(calSeleccion.horaFin)}`;

    // Para un cliente con contrato vigente: cuenta en sus horas; lo que se
    // pase de lo que le queda son horas extra con costo (igual que cuando
    // él reserva de más). Horas Cowork no tiene extras.
    const duracion = calSeleccion.horaFin - calSeleccion.horaInicio;
    const esSala = !esEspacioCowork(calEspacio);
    // Sala de Juntas cobra/descuenta por hora entera (redondeo hacia arriba); Cowork, la fracción real.
    const horasCobradas = esSala ? Math.ceil(duracion - 1e-9) : duracion;
    const horasCliente = paraClienteId ? await horasSalaDeCliente(paraClienteId) : null;
    const horasIncluidas = horasCliente ? (esSala ? Math.min(horasCobradas, horasCliente.restantes) : duracion) : 0;
    const horasExtra = horasCliente && esSala ? Math.max(horasCobradas - horasCliente.restantes, 0) : 0;
    const costoExtra = horasCliente ? horasExtra * horasCliente.precioHora : 0;
    const { data: nuevaReserva, error: insertError } = await supabase
      .from("reservaciones")
      .insert({
        user_id: user?.id,
        espacio: calEspacio,
        fecha: calSeleccion.fecha,
        hora: horarioTexto,
        hora_inicio: calAHHMM(calSeleccion.horaInicio),
        hora_fin: calAHHMM(calSeleccion.horaFin),
        centro,
        // Las vendedoras también están sujetas a disponibilidad: su reservación queda
        // pendiente hasta que la administradora la confirme.
        estado: esVendedora(rol) ? "pendiente" : "confirmada",
        fuera_horario: Array.from(
          { length: Math.ceil(calSeleccion.horaFin - 1e-9) - Math.floor(calSeleccion.horaInicio + 1e-9) },
          (_, i) => Math.floor(calSeleccion.horaInicio + 1e-9) + i
        ).some((h) => esFueraDeHorario(calSeleccion.fecha, h)),
        horas_incluidas: horasIncluidas,
        horas_extra: horasExtra,
        costo_extra: costoExtra,
        contrato_id: horasCliente?.contratoId ?? null,
        para_nombre: paraNombre,
        para_cliente_id: paraClienteId,
        prospecto_id: prospectoId,
      })
      .select()
      .single();
    if (insertError || !nuevaReserva) {
      // Código 23P01 = violación de la restricción de exclusión que evita
      // traslapes de horario (ver migracion_no_traslape_reservaciones.sql).
      setCalError(
        insertError?.code === "23P01"
          ? "Ese horario ya quedó ocupado por otra reservación. Elige otro horario."
          : `No se pudo guardar: ${insertError?.message}`
      );
      setCalGuardando(false);
      return;
    }
    // Ventas: se avisa a la administradora para que revise la disponibilidad.
    if (esVendedora(rol)) {
      const { data: perfilVentas } = user
        ? await supabase.from("profiles").select("nombre").eq("id", user.id).maybeSingle()
        : { data: null };
      await supabase.from("notificaciones").insert({
        centro,
        tipo: "nueva_reservacion",
        mensaje: `${perfilVentas?.nombre || "Ventas"} (Ventas) solicitó ${calEspacio}${paraNombre ? ` para ${paraNombre}` : ""} el ${calSeleccion.fecha} (${horarioTexto}) — falta confirmar la disponibilidad.`,
        reservacion_id: nuevaReserva.id,
      });
    }

    // Si esta reservación vino de una solicitud de invitado (pestaña
    // "Invitados"), la marcamos como atendida y la enlazamos a la
    // reservación real que se acaba de crear.
    if (solicitudEnAgendamiento) {
      await supabase
        .from("solicitudes_invitados")
        .update({ estado: "agendada", atendido_por: user?.id, reservacion_id: nuevaReserva.id })
        .eq("id", solicitudEnAgendamiento.id);
      setSolicitudEnAgendamiento(null);
    }
    setCalSeleccion(null);
    setCalPara("");
    setCalPreguntaPara(false);
    setCalGuardando(false);
    fetchCalReservas();
    fetchTodo(centro);
  }

  // Sugiere qué espacio del catálogo del centro conviene preseleccionar en
  // el calendario admin al agendar una solicitud de invitado (sala de
  // juntas vs. coworking/bolsa).
  function espacioSugeridoParaTipo(tipo: "sala_juntas" | "coworking" | "working_desk", espacios: { id: string; icono: string }[]) {
    if (tipo === "coworking") {
      return espacios.find((e) => e.id.startsWith("Coworking"))?.id || espacios[0]?.id || "";
    }
    if (tipo === "working_desk") {
      return espacios.find((e) => e.id.startsWith("Working Desk"))?.id || espacios[0]?.id || "";
    }
    return (
      espacios.find((e) => !e.id.startsWith("Coworking") && !e.id.startsWith("Sala de Capacitación"))?.id ||
      espacios[0]?.id ||
      ""
    );
  }

  // Botón "📅 Agendar" de una solicitud de invitado (sala de juntas,
  // coworking o working desk) — abre el calendario admin ya existente,
  // preseleccionando espacio y semana; el admin solo elige el horario
  // final y confirma.
  function agendarSolicitud(s: SolicitudInvitado) {
    setTab("reservaciones");
    setMostrarCalReservaciones(true);
    setCalEspacio(
      espacioSugeridoParaTipo(
        s.tipo === "coworking" || s.tipo === "working_desk" ? s.tipo : "sala_juntas",
        calEspaciosDisponibles
      )
    );
    if (s.fecha_deseada) {
      const [y, m, d] = s.fecha_deseada.split("-").map(Number);
      if (y && m && d) setCalInicioSemana(calLunesDeLaSemana(new Date(y, m - 1, d)));
    }
    setCalSeleccion(null);
    setSolicitudEnAgendamiento(s);
  }

  // Botón "📇 Convertir a prospecto" para solicitudes de oficina privada —
  // esto no es una reserva por hora, es un interesado en rentar, así que
  // se atiende igual que cualquier otro prospecto (Prospecto → Cotizar →
  // Nuevo cliente).
  async function convertirSolicitudAProspecto(s: SolicitudInvitado) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    await supabase.from("prospectos").insert({
      centro,
      nombre: s.nombre,
      telefono: s.telefono,
      email: s.email,
      empresa: s.empresa || null,
      interes: "Oficina privada",
      notas: s.notas || null,
      registrado_por: user?.id,
    });
    await supabase.from("solicitudes_invitados").update({ estado: "agendada", atendido_por: user?.id }).eq("id", s.id);
    router.push("/prospectos");
    fetchTodo(centro);
  }

  // El QR del ticket se regenera cada vez que se emite un Day Pass nuevo.
  useEffect(() => {
    if (!dayPassGenerado) {
      setDayPassQR("");
      return;
    }
    // El QR manda a la pantalla de check-in (requiere sesión) donde se
    // acepta la llegada del invitado — no a la página pública del boleto.
    const link = `${window.location.origin}/day-pass/${dayPassGenerado.id}/checkin`;
    QRCode.toDataURL(link, { margin: 0, width: 200 })
      .then(setDayPassQR)
      .catch(() => setDayPassQR(""));
  }, [dayPassGenerado]);

  // El Day Pass es una cortesía de un solo uso por persona. Solo cuenta
  // como "ya usado" cuando el admin lo aceptó en el check-in (escaneó el
  // QR y confirmó su llegada) — no basta con haberlo generado, porque
  // todavía no se ha verificado que en verdad se presentó.
  async function buscarDayPassPrevioUsado(nombreP: string, telefonoP: string, emailP: string) {
    const nombreNorm = nombreP.trim();
    const telefonoNorm = telefonoP.trim();
    const emailNorm = emailP.trim();
    const filtros: string[] = [];
    if (telefonoNorm) filtros.push(`telefono.eq.${telefonoNorm}`);
    if (emailNorm) filtros.push(`email.ilike.${emailNorm}`);
    if (nombreNorm) filtros.push(`nombre.ilike.${nombreNorm}`);
    if (filtros.length === 0) return null;
    const { data, error } = await supabase
      .from("day_passes")
      .select("fecha, folio")
      .eq("usado", true)
      .or(filtros.join(","))
      .order("fecha", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      // Si falla (ej. porque todavía no se corrió la migración y las
      // columnas nuevas no existen), no bloqueamos silenciosamente sin
      // avisar — lo dejamos en la consola para poder diagnosticarlo.
      console.error("No se pudo verificar Day Pass previo:", error.message);
      return null;
    }
    return data || null;
  }

  useEffect(() => {
    if (!mostrarGeneradorDayPass || dayPassGenerado) return;
    const nombreP = dayPassForm.nombre.trim();
    const telefonoP = dayPassForm.telefono.trim();
    const emailP = dayPassForm.email.trim();
    if (!nombreP && !telefonoP && !emailP) {
      setDayPassPrevioUsado(null);
      return;
    }
    const timeoutId = setTimeout(() => {
      buscarDayPassPrevioUsado(nombreP, telefonoP, emailP).then(setDayPassPrevioUsado);
    }, 500);
    return () => clearTimeout(timeoutId);
  }, [mostrarGeneradorDayPass, dayPassGenerado, dayPassForm.nombre, dayPassForm.telefono, dayPassForm.email]);

  function abrirGeneradorDayPass(solicitud?: SolicitudInvitado | null) {
    setErrorDayPass("");
    setDayPassGenerado(null);
    setDayPassCorreoEstado(null);
    setDayPassPrevioUsado(null);
    setDayPassForm({
      tipo:
        solicitud?.tipo === "day_pass_oficina_privada"
          ? "oficina_privada"
          : solicitud?.tipo === "day_pass_working_desk"
            ? "working_desk"
            : "coworking",
      nombre: solicitud?.nombre || "",
      telefono: solicitud?.telefono || "",
      email: solicitud?.email || "",
      fecha: solicitud?.fecha_deseada || calFormatFechaISO(new Date()),
      solicitudId: solicitud?.id || null,
    });
    setMostrarGeneradorDayPass(true);
  }

  async function generarDayPass() {
    if (generandoDayPassRef.current) return;
    if (!dayPassForm.nombre.trim() || !centro || !dayPassForm.fecha) {
      setErrorDayPass("Falta el nombre de quien va a usar el pase, o la fecha");
      return;
    }
    setErrorDayPass("");
    generandoDayPassRef.current = true;
    setGenerandoDayPass(true);
    try {
      await generarDayPassUnaVez();
    } finally {
      generandoDayPassRef.current = false;
    }
  }

  async function generarDayPassUnaVez() {
    // Verificación "fresca" justo antes de generar — no nos confiamos del
    // todo del aviso que se calcula mientras escribe (ese tiene un
    // pequeño retraso a propósito para no consultar la base en cada
    // tecla, y un clic muy rápido en "Generar" se le podía escapar).
    const previo = await buscarDayPassPrevioUsado(dayPassForm.nombre, dayPassForm.telefono, dayPassForm.email);
    if (previo) {
      setDayPassPrevioUsado(previo);
      setGenerandoDayPass(false);
      setErrorDayPass(
        `Este invitado ya usó un Day Pass el ${previo.fecha} (folio NODUS-${String(previo.folio).padStart(3, "0")}). Es una cortesía de un solo uso, no se puede generar otro.`
      );
      return;
    }
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { data: nuevoPase, error: insertError } = await supabase
      .from("day_passes")
      .insert({
        tipo: dayPassForm.tipo,
        centro,
        nombre: dayPassForm.nombre.trim(),
        telefono: dayPassForm.telefono.trim() || null,
        email: dayPassForm.email.trim() || null,
        fecha: dayPassForm.fecha,
        emitido_por: user?.id,
        emitido_por_nombre: nombre,
        solicitud_id: dayPassForm.solicitudId,
      })
      .select()
      .single();
    setGenerandoDayPass(false);
    if (insertError || !nuevoPase) {
      // Mostramos el motivo real (ej. si faltan columnas por no haber
      // corrido la migración, Supabase lo dice aquí) en vez de un mensaje
      // genérico que no ayuda a saber qué pasó.
      setErrorDayPass(
        insertError?.message
          ? `No se pudo generar el Day Pass: ${insertError.message}`
          : "No se pudo generar el Day Pass. Intenta de nuevo."
      );
      return;
    }
    if (dayPassForm.solicitudId) {
      await supabase
        .from("solicitudes_invitados")
        .update({ estado: "agendada", day_pass_id: nuevoPase.id, atendido_por: user?.id })
        .eq("id", dayPassForm.solicitudId);
    }
    setDayPassGenerado(nuevoPase);
    fetchTodo(centro);

    // Si dejaron un correo, le llega su Day Pass (con el link para verlo y descargarlo). Lo manda la app
    // (/api/day-pass/enviar-correo) y si falla lo dice; el WhatsApp y el PDF quedan de respaldo.
    if (dayPassForm.email.trim()) setDayPassCorreoEstado((await enviarCorreoDayPass(nuevoPase.id)) ? "enviado" : "error");
  }

  async function enviarCorreoDayPass(id: string): Promise<boolean> {
    try {
      const res = await fetch("/api/day-pass/enviar-correo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dayPassId: id }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  const [reenviandoDayPass, setReenviandoDayPass] = useState<string | null>(null);
  async function reenviarCorreoDayPass(dp: DayPass) {
    if (reenviandoDayPass) return;
    setReenviandoDayPass(dp.id);
    const ok = await enviarCorreoDayPass(dp.id);
    setReenviandoDayPass(null);
    alert(ok ? `✓ Day Pass enviado a ${dp.email}` : "No se pudo enviar el correo. Revisa el correo del invitado o mándalo por WhatsApp.");
  }

  // Mensaje de WhatsApp al número que dejó el invitado, con el link a su pase.
  function whatsappDeDayPass(dp: DayPass | null) {
    if (!dp) return "";
    const link = `${window.location.origin}/day-pass/${dp.id}`;
    return linkWhatsApp(
      dp.telefono,
      `Hola ${dp.nombre}, tu Day Pass para el ${dp.fecha} en Nodus Flex Center ${dp.centro} está listo (folio NODUS-${String(dp.folio).padStart(3, "0")}). Preséntalo en recepción: ${link}`
    );
  }
  const whatsappDayPass = () => whatsappDeDayPass(dayPassGenerado);

  // PDF del boleto; el QR (check-in) se arma si no está a la mano.
  async function descargarPdfDe(dp: DayPass, qr?: string) {
    let codigo = qr || "";
    if (!codigo) {
      try {
        codigo = await QRCode.toDataURL(`${window.location.origin}/day-pass/${dp.id}/checkin`, { margin: 0, width: 200 });
      } catch {
        codigo = "";
      }
    }
    await descargarDayPassPdf({
      nombre: dp.nombre,
      fecha: dp.fecha,
      centro: dp.centro,
      emitidoPor: dp.emitido_por_nombre,
      tipo: dp.tipo,
      folio: dp.folio,
      qr: codigo,
    });
  }

  function descargarDayPass() {
    if (dayPassGenerado) descargarPdfDe(dayPassGenerado, dayPassQR);
  }

  // Ver un Day Pass ya emitido (el mismo cuadro del boleto).
  function verDayPass(dp: DayPass) {
    setErrorDayPass("");
    setDayPassCorreoEstado(null);
    setDayPassPrevioUsado(null);
    setDayPassGenerado(dp);
    setMostrarGeneradorDayPass(true);
  }

  // Registrar la llegada sin escanear el QR: igual que el check-in del QR (/day-pass/[id]/checkin). Ya registrado, el
  // pase no se puede volver a usar.
  const [registrandoDayPass, setRegistrandoDayPass] = useState<string | null>(null);
  // "No puedo usar el escáner": buscar el pase por su folio (NODUS-019 o 19) y registrar su llegada a mano.
  const [manualDayPass, setManualDayPass] = useState<{ folio: string; pase: DayPass | null; buscado: boolean } | null>(null);
  function buscarDayPassPorFolio(texto: string) {
    const n = parseInt(texto.replace(/\D/g, ""), 10);
    const pase = Number.isFinite(n) ? dayPasses.find((dp) => Number(dp.folio) === n) || null : null;
    setManualDayPass({ folio: texto, pase, buscado: true });
  }
  const registrandoDayPassRef = useRef(false);
  // sinConfirmar: desde el registro manual por folio, que ya es un paso explícito.
  async function registrarLlegadaDayPass(dp: DayPass, sinConfirmar = false) {
    if (registrandoDayPassRef.current) return;
    if (!sinConfirmar && !(await confirmar("Registrar llegada", `¿${dp.nombre} ya llegó? Su Day Pass NODUS-${String(dp.folio).padStart(3, "0")} queda usado y ya no se puede volver a usar.`, "Sí, ya llegó"))) return;
    registrandoDayPassRef.current = true;
    setRegistrandoDayPass(dp.id);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("day_passes")
      .update({ usado: true, usado_en: new Date().toISOString(), aceptado_por: user?.id, aceptado_por_nombre: nombre })
      .eq("id", dp.id)
      .eq("usado", false);
    registrandoDayPassRef.current = false;
    setRegistrandoDayPass(null);
    if (error) {
      alert("No se pudo registrar la llegada: " + error.message);
      return;
    }
    fetchTodo(centro);
  }

  // Recepción marca que el visitante de un cliente ya llegó.
  async function marcarVisitaLlego(id: string) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("visitas_cliente")
      .update({ estado: "llego", llego_en: new Date().toISOString(), atendido_por: user?.id || null })
      .eq("id", id);
    if (!error) {
      setVisitasCliente((prev) => prev.map((v) => (v.id === id ? { ...v, estado: "llego" } : v)));
    }
  }

  // El staff da por atendida una solicitud que el cliente mandó desde su panel.
  async function marcarSolicitudAtendida(id: string) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("solicitudes_cliente")
      .update({ estado: "atendida", atendido_por: user?.id || null, atendido_en: new Date().toISOString() })
      .eq("id", id);
    if (!error) {
      setSolicitudesCliente((prev) => prev.map((s) => (s.id === id ? { ...s, estado: "atendida" } : s)));
    }
  }

  async function confirmarRechazoInvitado() {
    if (!rechazandoInvitado) return;
    await supabase
      .from("solicitudes_invitados")
      .update({ estado: "rechazada", motivo_rechazo: motivoRechazoInvitado.trim() || null })
      .eq("id", rechazandoInvitado.id);
    setSolicitudesInvitados((prev) =>
      prev.map((s) => (s.id === rechazandoInvitado.id ? { ...s, estado: "rechazada" } : s))
    );
    setRechazandoInvitado(null);
    setMotivoRechazoInvitado("");
  }

  async function agregarProspecto(e: React.FormEvent) {
    e.preventDefault();
    if (!formProspecto.nombre.trim() || !formProspecto.centroInteres) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    await supabase.from("prospectos").insert({
      centro: formProspecto.centroInteres,
      nombre: formProspecto.nombre,
      telefono: formProspecto.telefono,
      email: formProspecto.email,
      interes: formProspecto.interes,
      notas: formProspecto.notas,
      medio: formProspecto.medio || null,
      empresa: formProspecto.empresa || null,
      rfc: formProspecto.rfc || null,
      registrado_por: user?.id,
    });
    setFormProspecto({
      nombre: "",
      telefono: "",
      email: "",
      interes: "",
      notas: "",
      medio: "",
      empresa: "",
      rfc: "",
      centroInteres: centro,
    });
    fetchTodo(centro);
  }

  async function cambiarEstadoProspecto(id: string, estado: string) {
    if (estado === "perdido") {
      const p = prospectos.find((x) => x.id === id) || null;
      setComentarioPerdido("");
      setProspectoPerdiendo(p);
      return;
    }
    await supabase.from("prospectos").update({ estado, comentario_perdido: null }).eq("id", id);
    setProspectos((prev) => prev.map((p) => (p.id === id ? { ...p, estado, comentario_perdido: null } : p)));
  }

  const [prospectoPerdiendo, setProspectoPerdiendo] = useState<Prospecto | null>(null);
  const [comentarioPerdido, setComentarioPerdido] = useState("");

  async function confirmarProspectoPerdido() {
    if (!prospectoPerdiendo) return;
    if (!comentarioPerdido.trim()) {
      alert("Escribe un comentario para marcarlo como Perdido.");
      return;
    }
    const id = prospectoPerdiendo.id;
    await supabase.from("prospectos").update({ estado: "perdido", comentario_perdido: comentarioPerdido.trim() }).eq("id", id);
    setProspectos((prev) =>
      prev.map((p) => (p.id === id ? { ...p, estado: "perdido", comentario_perdido: comentarioPerdido.trim() } : p))
    );
    setProspectoPerdiendo(null);
    setComentarioPerdido("");
  }

  async function borrarProspecto(id: string) {
    if (!(await confirmar("Borrar prospecto", "¿Borrar este prospecto?", "🗑 Borrar"))) return;
    await supabase.from("prospectos").delete().eq("id", id);
    fetchTodo(centro);
  }

  const [formExtension, setFormExtension] = useState({ extension: "", did: "", tipo: "interna", departamento: "", asignado_a: "" });

  async function agregarExtension(e: React.FormEvent) {
    e.preventDefault();
    if (!formExtension.extension.trim()) return;
    await supabase.from("extensiones").insert({
      centro,
      extension: formExtension.extension.trim(),
      did: formExtension.did.trim() || null,
      tipo: formExtension.tipo,
      departamento: formExtension.departamento.trim() || null,
      asignado_a: formExtension.asignado_a.trim() || null,
      activo: true,
    });
    setFormExtension({ extension: "", did: "", tipo: "interna", departamento: "", asignado_a: "" });
    fetchTodo(centro);
  }

  const [rechazando, setRechazando] = useState<Reservacion | null>(null);
  const [motivoRechazo, setMotivoRechazo] = useState("");
  // El centro cancela una reservación ya confirmada (p. ej. el cliente llamó
  // y ya no puede cancelarla en línea). El motivo es obligatorio y le llega al
  // cliente como aviso; en Mis reservaciones lo ve junto a la reservación.
  const [cancelandoCentro, setCancelandoCentro] = useState<Reservacion | null>(null);
  const [motivoCancelCentro, setMotivoCancelCentro] = useState("");
  const [guardandoCancelCentro, setGuardandoCancelCentro] = useState(false);

  async function confirmarCancelacionCentro() {
    if (!cancelandoCentro || guardandoCancelCentro) return;
    const reserva = cancelandoCentro;
    const motivo = motivoCancelCentro.trim();
    if (!motivo) {
      alert("Escribe el motivo de la cancelación; el cliente lo verá.");
      return;
    }
    setGuardandoCancelCentro(true);
    const { error } = await supabase.from("reservaciones").update({ estado: "cancelada" }).eq("id", reserva.id);
    if (error) {
      setGuardandoCancelCentro(false);
      alert("No se pudo cancelar la reservación: " + error.message);
      return;
    }
    // Las que aparta el centro van a nombre de la admin con el cliente en para_cliente_id.
    const { error: notifError } = await supabase.from("notificaciones").insert({
      centro,
      user_id: reserva.para_cliente_id || reserva.user_id,
      tipo: "reservacion_cancelada_centro",
      mensaje: `Tu reservación de ${reserva.espacio} el ${reserva.fecha} (${reserva.hora}) fue cancelada por el centro. Motivo: ${motivo}`,
      reservacion_id: reserva.id,
    });
    setGuardandoCancelCentro(false);
    if (notifError) {
      alert("Se canceló la reservación, pero no se pudo avisar al cliente: " + notifError.message);
    }
    setCancelandoCentro(null);
    setMotivoCancelCentro("");
    fetchTodo(centro);
    // El calendario de disponibilidad se alimenta aparte (calReservas); sin esto
    // el bloque cancelado se quedaba pintado hasta recargar la página.
    fetchCalReservas();
  }

  // Recepción registra que el cliente llegó a usar sus Horas Cowork: las horas
  // agendadas (o las que ajuste recepción) pasan de apartadas a consumidas.
  async function registrarLlegada(reserva: Reservacion, horas: number) {
    if (!(horas >= 0) || guardandoLlegada) return;
    setGuardandoLlegada(true);
    const { error } = await supabase
      .from("reservaciones")
      .update({ asistencia: "llego", horas_cobradas: horas, llegada_at: new Date().toISOString() })
      .eq("id", reserva.id);
    setGuardandoLlegada(false);
    if (error) {
      alert("No se pudo registrar la llegada: " + error.message);
      return;
    }
    setLlegadaEditando(null);
    fetchTodo(centro);
  }

  // El cliente no llegó ni avisó: sus horas quedan cobradas.
  async function marcarNoAsistio(reserva: Reservacion) {
    const horas = horasPlaneadas(reserva);
    if (
      !(await confirmar(
        "No asistió",
        `¿Marcar que ${reserva.cliente_nombre || "el cliente"} no asistió? Sus ${fmtHoras(horas)} hora(s) quedan cobradas.`,
        "Sí, no asistió"
      ))
    )
      return;
    const { error } = await supabase
      .from("reservaciones")
      .update({ asistencia: "no_llego", horas_cobradas: horas })
      .eq("id", reserva.id);
    if (error) {
      alert("No se pudo registrar: " + error.message);
      return;
    }
    fetchTodo(centro);
  }

  async function responderReserva(reserva: Reservacion, aceptar: boolean) {
    if (!aceptar) {
      setMotivoRechazo("");
      setRechazando(reserva); // solo abre el modal, no muta nada aún
      return;
    }

    await supabase.from("reservaciones").update({ estado: "confirmada" }).eq("id", reserva.id);
    setReservaciones((prev) => prev.map((r) => (r.id === reserva.id ? { ...r, estado: "confirmada" } : r)));

    await supabase.from("notificaciones").insert({
      centro,
      user_id: reserva.user_id,
      tipo: "reservacion_confirmada",
      mensaje: `✓ Tu reservación de ${reserva.espacio} el ${reserva.fecha} (${reserva.hora}) fue confirmada.`,
      reservacion_id: reserva.id,
    });

    const { data: cliente } = await supabase
      .from("profiles")
      .select("email, nombre")
      .eq("id", reserva.user_id)
      .single();

    if (cliente?.email) {
      try {
        await fetch("/api/correo/aviso", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tipo: "reservacion_confirmada", reservacionId: reserva.id }),
        });
      } catch {
        // no crítico
      }
    }
  }

  // Orden de operaciones importante: el UPDATE del estado se ejecuta antes
  // de intentar la notificación. Si el INSERT en notificaciones falla, el
  // rechazo ya quedó persistido — solo se avisa al admin, no se revierte.
  async function confirmarRechazo() {
    if (!rechazando) return;
    const reserva = rechazando;
    const motivo = motivoRechazo.trim();

    await supabase.from("reservaciones").update({ estado: "rechazada" }).eq("id", reserva.id);
    setReservaciones((prev) => prev.map((r) => (r.id === reserva.id ? { ...r, estado: "rechazada" } : r)));

    const mensaje = motivo
      ? `Tu reservación de ${reserva.espacio} el ${reserva.fecha} (${reserva.hora}) fue rechazada. Motivo: ${motivo}`
      : `Tu reservación de ${reserva.espacio} el ${reserva.fecha} (${reserva.hora}) fue rechazada.`;

    const { error: notifError } = await supabase.from("notificaciones").insert({
      centro,
      user_id: reserva.user_id,
      tipo: "reservacion_rechazada",
      mensaje,
      reservacion_id: reserva.id,
    });
    if (notifError) {
      alert("Se rechazó la reservación, pero no se pudo avisar al cliente: " + notifError.message);
    }

    const { data: cliente } = await supabase
      .from("profiles")
      .select("email, nombre")
      .eq("id", reserva.user_id)
      .single();

    if (cliente?.email) {
      try {
        await fetch("/api/correo/aviso", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tipo: "reservacion_rechazada", reservacionId: reserva.id, motivo }),
        });
      } catch {
        // no crítico
      }
    }

    setRechazando(null);
    setMotivoRechazo("");
  }

  async function marcarNotifLeida(id: string) {
    await fetch("/api/notificaciones", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, accion: "leida" }) });
    setNotificaciones((prev) => prev.map((n) => (n.id === id ? { ...n, leida: true } : n)));
  }

  async function descartarNotificacion(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    setNotificaciones((prev) => prev.filter((n) => n.id !== id));
    await fetch("/api/notificaciones", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, accion: "descartar" }) });
  }

  const notifsSinLeer = notificaciones.filter((n) => !n.leida).length;
  const reservasPendientes = reservaciones.filter((r) => r.estado === "pendiente");

  // Refleja un voucher nuevo tanto en la lista del centro seleccionado como
  // en la vista global agrupada por centro, para que ambas queden en sync
  // sin tener que recargar todo.
  function agregarVoucherAEstado(centroDelVoucher: string, voucher: VoucherCentro) {
    if (centroDelVoucher === centro) {
      setVouchers((prev) => [voucher, ...prev]);
    }
    setVouchersPorCentro((prev) => {
      const actual = prev[centroDelVoucher];
      if (!actual) return prev;
      return {
        ...prev,
        [centroDelVoucher]: { ...actual, vouchers: [voucher, ...actual.vouchers] },
      };
    });
  }

  async function generarVoucherManual() {
    setErrorVoucher("");
    setCodigoManualGenerado("");
    const para = paraVoucherManual.trim();
    if (!para) {
      setErrorVoucher("Escribe para quién es el voucher manual");
      return;
    }
    const centroManual = esGlobal ? centroVoucherManual : centro;
    if (!centroManual) return;
    setGenerandoManual(true);
    try {
      const res = await fetch("/api/voucher-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ para, minutos: duracionVoucher, centro: centroManual }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorVoucher(data.error || "No se pudo generar el voucher");
      } else {
        agregarVoucherAEstado(centroManual, data.voucher);
        setCodigoManualGenerado(data.voucher.codigo);
        setParaVoucherManual("");
        await supabase.from("notificaciones").insert({
          centro: centroManual,
          tipo: "nuevo_voucher",
          mensaje: `🎟️ Voucher manual para ${para} (${centroManual})`,
        });
      }
    } catch {
      setErrorVoucher("No se pudo conectar con UniFi. Intenta de nuevo.");
    }
    setGenerandoManual(false);
  }

  async function generarVoucherParaCliente(cliente: Cliente) {
    setErrorVoucher("");
    setGenerandoVoucherPara(cliente.id);
    // Usamos el centro real del cliente (importante en la vista global, donde
    // se listan clientes de varios centros a la vez) y no el del selector.
    const centroCliente = cliente.centro || centro;

    if (centroCliente === "Bosques") {
      try {
        const res = await fetch("/api/generar-voucher", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clienteId: cliente.id, minutos: duracionVoucher }),
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorVoucher(data.error || "No se pudo generar el voucher");
        } else {
          agregarVoucherAEstado(centroCliente, data.voucher);
          await supabase.from("notificaciones").insert({
            centro: centroCliente,
            tipo: "nuevo_voucher",
            mensaje: `🎟️ Nuevo voucher generado para ${cliente.nombre} (${centroCliente})`,
          });
        }
      } catch {
        setErrorVoucher("No se pudo conectar con UniFi. Intenta de nuevo.");
      }
      setGenerandoVoucherPara(null);
      return;
    }

    const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let codigo = "";
    for (let i = 0; i < 8; i++) codigo += letras[Math.floor(Math.random() * letras.length)];
    codigo = `${codigo.slice(0, 4)}-${codigo.slice(4)}`;

    const {
      data: { user },
    } = await supabase.auth.getUser();
    const folio = `VCH-${Date.now().toString().slice(-6)}`;
    const expiraEn = new Date(Date.now() + duracionVoucher * 60 * 1000).toISOString();

    const { data, error } = await supabase
      .from("vouchers")
      .insert({
        user_id: cliente.id,
        codigo,
        folio,
        centro: centroCliente,
        generado_por: user?.id,
        duracion_minutos: duracionVoucher,
        expira_en: expiraEn,
      })
      .select()
      .single();

    if (!error && data) {
      agregarVoucherAEstado(centroCliente, data);
      await supabase.from("notificaciones").insert({
        centro: centroCliente,
        tipo: "nuevo_voucher",
        mensaje: `🎟️ Nuevo voucher generado para ${cliente.nombre} (${centroCliente})`,
      });
    }
    setGenerandoVoucherPara(null);
  }

  async function borrarVoucherCentro(voucherId: string) {
    if (!(await confirmar("Borrar voucher", "¿Borrar este voucher? Si es real, también se elimina del controlador UniFi.", "🗑 Borrar")))
      return;
    setErrorVoucher("");
    try {
      const res = await fetch("/api/eliminar-voucher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voucherId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorVoucher(data.error || "No se pudo borrar el voucher");
      } else {
        setVouchers((prev) => prev.filter((v) => v.id !== voucherId));
        setVouchersPorCentro((prev) => {
          const actualizado: typeof prev = {};
          Object.keys(prev).forEach((c) => {
            actualizado[c] = { ...prev[c], vouchers: prev[c].vouchers.filter((v) => v.id !== voucherId) };
          });
          return actualizado;
        });
      }
    } catch {
      setErrorVoucher("No se pudo conectar. Intenta de nuevo.");
    }
  }

  // Agrupa una lista de clientes por número de oficina y, para cada uno,
  // despliega TODOS sus vouchers (no solo el más reciente).
  function renderOficinasConVouchers(clientesLista: Cliente[], vouchersLista: VoucherCentro[]) {
    const porOficina: Record<string, Cliente[]> = {};
    clientesLista.forEach((c) => {
      // Primero lo que dice su contrato vigente; si no, el dato del perfil.
      const delContrato = espaciosClientes?.espacios.get(c.id);
      const key = delContrato?.length
        ? delContrato.join(", ")
        : c.numero_oficina
          ? `Oficina ${c.numero_oficina}`
          : "Sin espacio asignado";
      if (!porOficina[key]) porOficina[key] = [];
      porOficina[key].push(c);
    });
    const oficinasOrdenadas = Object.keys(porOficina).sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
    const manuales = vouchersLista.filter((v) => !v.user_id);

    const listaManuales =
      manuales.length > 0 ? (
        <div key="__manuales">
          <p className="panel-section-label" style={{ marginTop: 12 }}>
            🎫 Vouchers manuales
          </p>
          {manuales.map((v) => {
            const vencido = v.expira_en && new Date(v.expira_en) < new Date();
            return (
              <div className="item-card" key={v.id} style={{ marginBottom: 8, alignItems: "center" }}>
                <div className="item-card-info" style={{ flex: 1 }}>
                  <p className="item-card-titulo">{v.para || "Voucher manual"}</p>
                  <p className="item-card-extra" style={{ color: vencido ? "#A32D2D" : "#0F6E56", margin: 0 }}>
                    {vencido ? "⚠️ Venció: " : "✓ Vigente: "}
                    <span style={{ fontFamily: "monospace" }}>{v.codigo}</span>
                    {v.expira_en && ` · ${new Date(v.expira_en).toLocaleDateString("es-MX")}`}
                  </p>
                </div>
                <button className="tel-borrar-btn" style={{ fontSize: 11 }} onClick={() => borrarVoucherCentro(v.id)}>
                  🗑 Borrar
                </button>
              </div>
            );
          })}
        </div>
      ) : null;

    if (oficinasOrdenadas.length === 0) {
      return (
        <>
          {listaManuales}
          <div className="empty-card">Sin clientes registrados en este centro</div>
        </>
      );
    }

    return [listaManuales, ...oficinasOrdenadas.map((oficina) => (
      <div key={oficina}>
        <p className="panel-section-label" style={{ marginTop: 12 }}>
          🏢 {oficina}
        </p>
        {porOficina[oficina].map((c) => {
          const vouchersDeCliente = vouchersLista.filter((v) => v.user_id === c.id);
          return (
            <div className="item-card" key={c.id} style={{ marginBottom: 8, flexWrap: "wrap" }}>
              <div className="item-card-info" style={{ flex: 1, minWidth: 200 }}>
                {c.empresa && (
                  <p
                    className="item-card-titulo"
                    style={{ color: "#0d1b3e", fontSize: 12, marginBottom: 2 }}
                  >
                    🏛️ {c.empresa}
                  </p>
                )}
                <p className="item-card-titulo">{c.nombre}</p>
                <p className="item-card-sub">{c.email}</p>

                {vouchersDeCliente.length === 0 ? (
                  <p className="item-card-extra" style={{ color: "#888", marginTop: 4 }}>
                    Sin vouchers generados
                  </p>
                ) : (
                  <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
                    {vouchersDeCliente.map((v) => {
                      const vencido = v.expira_en && new Date(v.expira_en) < new Date();
                      return (
                        <div
                          key={v.id}
                          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
                        >
                          <p
                            className="item-card-extra"
                            style={{ color: vencido ? "#A32D2D" : "#0F6E56", margin: 0 }}
                          >
                            {vencido ? "⚠️ Venció: " : "✓ Vigente: "}
                            <span style={{ fontFamily: "monospace" }}>{v.codigo}</span>
                            {v.expira_en && ` · ${new Date(v.expira_en).toLocaleDateString("es-MX")}`}
                          </p>
                          <button
                            className="tel-borrar-btn"
                            style={{ fontSize: 11, flexShrink: 0 }}
                            onClick={() => borrarVoucherCentro(v.id)}
                          >
                            🗑 Borrar
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                {espaciosClientes === null ? null : espaciosClientes.coworking.has(c.id) ? (
                  <button
                    className="tel-borrar-btn"
                    style={{ color: "#0d1b3e", fontWeight: 700 }}
                    onClick={() => generarVoucherParaCliente(c)}
                    disabled={generandoVoucherPara === c.id}
                  >
                    {generandoVoucherPara === c.id ? "..." : "🎫 Generar"}
                  </button>
                ) : (
                  <span style={{ fontSize: 11, color: "#888" }}>No es de Coworking</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    ))];
  }

  const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

  // Suma de gastos por mes de un año específico, en el orden Ene→Dic.
  function gastosPorMes(lista: Gasto[], anio: number) {
    const totales = new Array(12).fill(0);
    lista.forEach((g) => {
      const d = fechaLocal(g.fecha);
      if (d.getFullYear() === anio) totales[d.getMonth()] += Number(g.monto);
    });
    return MESES.map((m, i) => ({ centro: m, valor: Math.round(totales[i] * 100) / 100 }));
  }

  // Suma de gastos por año (para el comparativo anual).
  function gastosPorAnio(lista: Gasto[]) {
    const porAnio: Record<number, number> = {};
    lista.forEach((g) => {
      const anio = fechaLocal(g.fecha).getFullYear();
      porAnio[anio] = (porAnio[anio] || 0) + Number(g.monto);
    });
    return Object.keys(porAnio)
      .sort()
      .map((a) => ({ centro: a, valor: Math.round(porAnio[Number(a)] * 100) / 100 }));
  }

  // Años que tienen al menos un gasto registrado, más el año actual.
  function aniosConDatos(lista: Gasto[]) {
    const anios = new Set(lista.map((g) => fechaLocal(g.fecha).getFullYear()));
    anios.add(new Date().getFullYear());
    return Array.from(anios).sort((a, b) => b - a);
  }

  // Gráfica de barras simple (sin librerías externas) para comparar un valor
  // entre todos los centros — usada en el Resumen global.
  function renderBarrasPorCentro(
    titulo: string,
    datos: { centro: string; valor: number }[],
    color: string
  ) {
    const max = Math.max(...datos.map((d) => d.valor), 1);
    const total = datos.reduce((s, d) => s + d.valor, 0);
    return (
      <div className="rep-ocupacion-card" style={{ marginBottom: 12 }}>
        <div className="rep-ocupacion-header">
          <span className="rep-ocupacion-centro">{titulo}</span>
          <span className="rep-ocupacion-porcentaje">{total}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
          {datos.map((d) => (
            <div key={d.centro}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
                <span>{d.centro}</span>
                <b>{d.valor}</b>
              </div>
              <div style={{ background: "#f0f0f0", borderRadius: 6, height: 10, overflow: "hidden" }}>
                <div
                  style={{
                    width: `${(d.valor / max) * 100}%`,
                    background: color,
                    height: "100%",
                    borderRadius: 6,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  async function guardarInternet() {
    await supabase.from("centros_internet").upsert(
      { centro, ...formInternet, updated_at: new Date().toISOString() },
      { onConflict: "centro" }
    );
    setEditandoInternet(false);
    fetchTodo(centro);
  }

  async function guardarInternetGlobal(c: string) {
    await supabase.from("centros_internet").upsert(
      { centro: c, ...formInternet, updated_at: new Date().toISOString() },
      { onConflict: "centro" }
    );
    setEditandoInternetCentro(null);
    recargarDatosCentroGlobal(c);
  }

  return (
    <div className={embebido ? undefined : "panel"}>
      {!embebido && (
      <div className="panel-header">
        <div>
          {/* Si el contenido cambió dentro de la misma pantalla (ej. "Agendar"
              en Invitados abre el calendario de reservaciones), Regresar
              vuelve primero a lo que se estaba viendo. */}
          {vista && tab !== vista ? (
            <a
              className="rep-back"
              href="#"
              onClick={(e) => {
                e.preventDefault();
                setTab(vista);
              }}
            >
              ← Regresar
            </a>
          ) : (
            <Link className="rep-back" href="/dashboard">
              ← Regresar
            </Link>
          )}
          <p className="panel-header-title">{TITULO_POR_TAB[tab] || "Panel de Centro"}</p>
          <p className="panel-header-sub">
            {conSelectorCentroOps ? centroOps || (rol === "mantenimiento" ? "Todos tus centros" : "Todos los centros") : esGlobal ? "Todos tus centros" : centro || "Sin centro asignado"}
          </p>
          {conSelectorCentroOps && (
            <div className="centro-selector" style={{ marginTop: 10 }}>
              <select
                value={centroOps}
                onChange={(e) => {
                  setCentroOps(e.target.value);
                  if (e.target.value) setFormProveedorCentro(e.target.value);
                }}
              >
                <option value="">{rol === "mantenimiento" ? "Todos tus centros" : "Todos los centros"}</option>
                {centrosDisponibles.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <BannerAnioNuevo />
          <div style={{ position: "relative" }}>
            <button
              className={"notif-bell" + (notifsSinLeer > 0 ? " notif-bell-ring" : "")}
              onClick={() => setMenuNotifAbierto((v) => !v)}
              title="Notificaciones"
            >
              <svg className="notif-bell-svg" viewBox="0 0 448 512" xmlns="http://www.w3.org/2000/svg">
                <path d="M224 0c-17.7 0-32 14.3-32 32V49.9C119.5 61.4 64 124.2 64 200v33.4c0 45.4-15.5 89.5-43.8 124.9L5.3 377c-5.8 7.2-6.9 17.1-2.9 25.4S14.8 416 24 416H424c9.2 0 17.6-5.3 21.6-13.6s2.9-18.2-2.9-25.4l-14.9-18.6c-28.3-35.4-43.8-79.5-43.8-124.9V200c0-75.8-55.5-138.6-128-150.1V32c0-17.7-14.3-32-32-32zm0 96h8c57.4 0 104 46.6 104 104v33.4c0 47.9 13.9 94.6 39.7 134.6H72.3c25.8-40 39.7-86.7 39.7-134.6V200c0-57.4 46.6-104 104-104h8zm64 352H160c0 17 6.7 33.3 18.7 45.3S207 512 224 512s33.3-6.7 45.3-18.7S288 465 288 448z" />
              </svg>
              {notifsSinLeer > 0 && <span className="notif-badge">{notifsSinLeer}</span>}
            </button>
            {menuNotifAbierto && (
              <>
                <div className="menu-overlay-click" onClick={() => setMenuNotifAbierto(false)} />
                <div className="notif-dropdown">
                  {notificaciones.length === 0 ? (
                    <p className="notif-empty">Sin notificaciones</p>
                  ) : (
                    notificaciones.map((n) => (
                      <div
                        key={n.id}
                        className={"notif-item" + (!n.leida ? " no-leida" : "")}
                        onClick={() => {
                          if (!n.leida) marcarNotifLeida(n.id);
                          if (n.tipo === "nueva_reservacion") {
                            setMenuNotifAbierto(false);
                            irAVista("reservaciones");
                          } else if (
                            n.tipo === "nuevo_ticket" ||
                            n.tipo === "ticket_en_proceso" ||
                            n.tipo === "ticket_resuelto"
                          ) {
                            router.push("/tickets");
                          } else if (n.tipo === "nuevo_voucher") {
                            irAVista("vouchers");
                            setMenuNotifAbierto(false);
                          } else if (n.tipo === "nuevo_did" || n.tipo === "baja_extension") {
                            router.push("/telefonia");
                          } else if (n.tipo === "proximo_mantenimiento") {
                            router.push("/mantenimiento");
                          }
                        }}
                        style={{ position: "relative", paddingRight: 26 }}
                      >
                        <button
                          onClick={(e) => descartarNotificacion(n.id, e)}
                          title="Quitar"
                          style={{
                            position: "absolute",
                            top: 6,
                            right: 6,
                            border: "none",
                            background: "transparent",
                            color: "#aaa",
                            fontSize: 14,
                            lineHeight: 1,
                            cursor: "pointer",
                            padding: 4,
                          }}
                        >
                          ✕
                        </button>
                        <p className="notif-item-msg">{n.mensaje}</p>
                        <p className="notif-item-fecha">
                          {new Date(n.created_at).toLocaleString("es-MX")}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
          <div style={{ position: "relative" }}>
            <button
              className="panel-avatar"
              onClick={() => setMenuAbierto((v) => !v)}
              title="Opciones de cuenta"
            >
              {nombre.charAt(0).toUpperCase()}
            </button>
            {menuAbierto && (
              <>
                <div className="menu-overlay-click" onClick={() => setMenuAbierto(false)} />
                <div className="avatar-dropdown">
                  <p className="avatar-dropdown-nombre">{nombre}</p>
                  <p className="avatar-dropdown-rol">
                    {labelRol(rol)}
                    {centro ? ` · ${centro}` : ""}
                  </p>
                  <button className="avatar-dropdown-item" onClick={handleLogout}>
                    🚪 Cerrar sesión
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      )}

      {!centro && !esGlobal ? (
        <div className="rep-content">
          <div className="empty-card">
            <p style={{ fontSize: 40, margin: 0 }}>🏢</p>
            <p style={{ fontWeight: 700, color: "#1a1a1a", margin: "8px 0 4px" }}>
              Tu cuenta no tiene un centro asignado
            </p>
            <p style={{ fontSize: 13, color: "#888", margin: 0 }}>
              Pide a sistemas o superadmin que le pongan un centro a tu perfil para poder ver esta
              información.
            </p>
          </div>
        </div>
      ) : (
        <>


          <div className="panel-content">
            {loading ? (
              <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>Cargando...</p>
          </div>
            ) : (
              <>
                {/* ---------------- RESUMEN ---------------- */}
            {tab === "resumen" && (
              <>
                {esGlobal ? (
                  cargandoDatosGlobales || cargandoVouchersGlobal ? (
                    <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>Cargando resumen de todos los centros...</p>
          </div>
                  ) : (
                    <>
                      {renderBarrasPorCentro(
                        "🖥️ Reportes por centro",
                        centrosDisponibles.map((c) => ({
                          centro: c,
                          valor: datosGlobales[c]?.tickets.length || 0,
                        })),
                        "#185FA5"
                      )}
                      {renderBarrasPorCentro(
                        "🎟️ Vouchers generados por centro",
                        centrosDisponibles.map((c) => ({
                          centro: c,
                          valor: vouchersPorCentro[c]?.vouchers.length || 0,
                        })),
                        "#0F6E56"
                      )}
                    </>
                  )
                ) : (
                  <>
                    <p className="panel-section-label">Ocupación de {centro}</p>
                    <div className="rep-ocupacion-card">
                      <div className="rep-ocupacion-header">
                        <span className="rep-ocupacion-centro">🏢 {centro}</span>
                        <span className="rep-ocupacion-porcentaje">{ocupacion.porcentaje}%</span>
                      </div>
                      <div className="rep-progress-bar">
                        <div
                          className="rep-progress-fill"
                          style={{
                            width: `${ocupacion.porcentaje}%`,
                            background:
                              ocupacion.porcentaje >= 80
                                ? "#A32D2D"
                                : ocupacion.porcentaje >= 50
                                ? "#F07E3A"
                                : "#0F6E56",
                          }}
                        />
                      </div>
                      <div className="rep-ocupacion-detalle">
                        <span>🔴 {ocupacion.ocupadas} ocupadas</span>
                        <span>✅ {ocupacion.disponibles} disponibles</span>
                        <span>📊 {ocupacion.total} total</span>
                      </div>
                    </div>

                    {(() => {
                      const otras = Math.max(ocupacion.total - ocupacion.ocupadas - ocupacion.disponibles, 0);
                      const segmentos = [
                        { label: "Ocupadas", valor: ocupacion.ocupadas, color: "#A32D2D" },
                        { label: "Disponibles", valor: ocupacion.disponibles, color: "#0F6E56" },
                        { label: "Otras", valor: otras, color: "#ccc" },
                      ].filter((s) => s.valor > 0);

                      if (ocupacion.total === 0) return null;

                      const r = 42;
                      const circ = 2 * Math.PI * r;
                      let acumulado = 0;

                      return (
                        <div className="donut-wrap">
                          <svg width={110} height={110} viewBox="0 0 110 110">
                            <g transform="rotate(-90 55 55)">
                              <circle cx={55} cy={55} r={r} fill="none" stroke="#f0f0f0" strokeWidth={16} />
                              {segmentos.map((s) => {
                                const dash = (s.valor / ocupacion.total) * circ;
                                const el = (
                                  <circle
                                    key={s.label}
                                    cx={55}
                                    cy={55}
                                    r={r}
                                    fill="none"
                                    stroke={s.color}
                                    strokeWidth={16}
                                    strokeDasharray={`${dash} ${circ - dash}`}
                                    strokeDashoffset={-acumulado}
                                  />
                                );
                                acumulado += dash;
                                return el;
                              })}
                            </g>
                            <text x="55" y="50" textAnchor="middle" fontSize="20" fontWeight="700" fill="#1a1a1a">
                              {ocupacion.porcentaje}%
                            </text>
                            <text x="55" y="66" textAnchor="middle" fontSize="10" fill="#888">
                              ocupado
                            </text>
                          </svg>
                          <div className="donut-leyenda">
                            {segmentos.map((s) => (
                              <div className="donut-leyenda-item" key={s.label}>
                                <span className="donut-leyenda-dot" style={{ background: s.color }} />
                                {s.label}: <span className="donut-leyenda-num">{s.valor}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                      <p className="panel-section-label" style={{ margin: 0 }}>
                        Clientes en {centro} ({clientes.length})
                      </p>
                      <button
                        className="btn-exportar"
                        onClick={() =>
                          exportarExcel(
                            `clientes-${centro}`,
                            clientes.map((c) => ({
                              Nombre: c.nombre,
                              Email: c.email,
                              Empresa: c.empresa || "",
                              Oficina: c.numero_oficina || "",
                            }))
                          )
                        }
                      >
                        📥 Excel
                      </button>
                    </div>
                    {clientes.length === 0 ? (
                      <div className="empty-card">Sin clientes registrados en este centro</div>
                    ) : (
                      clientes.map((c) => (
                        <div className="item-card" key={c.id}>
                          <div className="item-card-info">
                            <p className="item-card-titulo">{c.nombre}</p>
                            <p className="item-card-sub">{c.email}</p>
                            {c.numero_oficina && (
                              <p className="item-card-extra">Oficina {c.numero_oficina}</p>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </>
                )}
              </>
            )}

            {/* ---------------- RESERVACIONES ---------------- */}
            {tab === "reservaciones" && (
              <>
                <button
                  className="btn-enviar"
                  style={{ marginBottom: 12 }}
                  onClick={() => setMostrarCalReservaciones((v) => !v)}
                >
                  {mostrarCalReservaciones ? "Ocultar calendario" : "📅 Ver calendario y reservar"}
                </button>

                {mostrarCalReservaciones && (
                  <div style={{ marginBottom: 20 }}>
                    {calEspaciosDisponibles.length > 1 && (
                      <div className="cal-espacio-tabs">
                        {calEspaciosDisponibles.map((e) => (
                          <button
                            key={e.id}
                            className={"cal-espacio-tab" + (calEspacio === e.id ? " active" : "")}
                            onClick={() => setCalEspacio(e.id)}
                          >
                            {e.icono} {e.id}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="cal-semana-nav">
                      <button onClick={() => setCalInicioSemana(new Date(calInicioSemana.getTime() - 7 * 86400000))}>
                        ‹
                      </button>
                      <span className="cal-semana-label">
                        {calDiasSemana[0].toLocaleDateString("es-MX", { day: "numeric", month: "short" })} –{" "}
                        {calDiasSemana[6].toLocaleDateString("es-MX", { day: "numeric", month: "short" })}
                      </span>
                      <button onClick={() => setCalInicioSemana(new Date(calInicioSemana.getTime() + 7 * 86400000))}>
                        ›
                      </button>
                    </div>

                    {calCargando ? (
                      <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>Cargando calendario...</p>
          </div>
                    ) : (
                      <div className="cal-grid-wrap">
                        <div className="cal-grid">
                          <div className="cal-head-cell"></div>
                          {calDiasSemana.map((d) => (
                            <div className="cal-head-cell" key={d.toISOString()}>
                              {CAL_DIAS_CORTOS[d.getDay()]}
                              <span className="num">{d.getDate()}</span>
                            </div>
                          ))}

                          {CAL_HORAS.map((h) => (
                            <Fragment key={`cal-row-${h}`}>
                              <div className="cal-hour-cell" key={`cal-h-${h}`}>
                                {h}:00
                              </div>
                              {calDiasSemana.map((d) => {
                                const fechaISO = calFormatFechaISO(d);
                                const ocupado = calEstaOcupado(fechaISO, h);
                                const pasado = calEsPasado(fechaISO, h);
                                const sel =
                                  calSeleccion &&
                                  calSeleccion.fecha === fechaISO &&
                                  h >= Math.floor(calSeleccion.horaInicio + 1e-9) &&
                                  h < calSeleccion.horaFin;
                                const reservaAqui = calReservas.find((r) => {
                                  if (r.fecha !== fechaISO || !r.hora_inicio || !r.hora_fin) return false;
                                  const ini = parseInt(r.hora_inicio.split(":")[0]);
                                  return h === ini;
                                });
                                return (
                                  <div
                                    key={`cal-${fechaISO}-${h}`}
                                    className={
                                      "cal-slot" +
                                      (sel ? " seleccionado" : ocupado ? " ocupado" : pasado ? " pasado" : esFueraDeHorario(fechaISO, h) ? " fuera-horario" : "")
                                    }
                                    title={
                                      reservaAqui
                                        ? [reservaAqui.cliente_nombre, reservaAqui.para_nombre].filter(Boolean).join(" · para ") || "Ocupado"
                                        : ocupado
                                        ? "Ocupado"
                                        : pasado
                                        ? "Ya pasó"
                                        : calFormatHora(h)
                                    }
                                    onClick={() => calClickSlot(fechaISO, h)}
                                  >
                                    {reservaAqui && (
                                      <span
                                        style={{
                                          fontSize: 9,
                                          display: "block",
                                          overflow: "hidden",
                                          whiteSpace: "nowrap",
                                          textOverflow: "ellipsis",
                                          padding: "0 2px",
                                        }}
                                      >
                                        {reservaAqui.cliente_nombre}
                                      </span>
                                    )}
                                    {reservaAqui?.para_nombre && (
                                      <span
                                        style={{
                                          fontSize: 9,
                                          display: "block",
                                          overflow: "hidden",
                                          whiteSpace: "nowrap",
                                          textOverflow: "ellipsis",
                                          padding: "0 2px",
                                          fontWeight: 700,
                                        }}
                                      >
                                        {reservaAqui.para_nombre}
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </Fragment>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="cal-leyenda">
                      <span className="cal-leyenda-item">
                        <span className="cal-leyenda-dot" style={{ background: "#8fe0b3" }} /> Libre
                      </span>
                      <span className="cal-leyenda-item">
                        <span className="cal-leyenda-dot" style={{ background: "#f29494" }} /> Ocupado
                      </span>
                      <span className="cal-leyenda-item">
                        <span className="cal-leyenda-dot" style={{ background: "#f07e3a" }} /> Tu selección
                      </span>
                      <span className="cal-leyenda-item">
                        <span className="cal-leyenda-dot" style={{ background: "#d8d8d8" }} /> Ya pasó
                      </span>
                    </div>

                    {calSeleccion && (
                      <div className="resumen-reserva-card">
                        <p className="resumen-reserva-title">Resumen de reservación</p>
                        <div className="resumen-reserva-row">
                          <span className="resumen-reserva-label">Espacio</span>
                          <span className="resumen-reserva-val">{calEspacio}</span>
                        </div>
                        <div className="resumen-reserva-row">
                          <span className="resumen-reserva-label">Fecha</span>
                          <span className="resumen-reserva-val">{calSeleccion.fecha}</span>
                        </div>
                        <div className="resumen-reserva-row">
                          <span className="resumen-reserva-label">Horario</span>
                          <span className="resumen-reserva-val">
                            {calFormatHora(calSeleccion.horaInicio)} - {calFormatHora(calSeleccion.horaFin)}
                          </span>
                        </div>
                        <div className="resumen-reserva-row" style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                          <label style={{ flex: 1, minWidth: 110 }}>
                            <span className="resumen-reserva-label" style={{ display: "block" }}>Inicio</span>
                            <select className="resumen-reserva-select" value={calSeleccion.horaInicio} onChange={(e) => calCambiarInicio(Number(e.target.value))}>
                              {[0, 0.25, 0.5, 0.75].map((q) => {
                                const v = Math.floor(calSeleccion.horaInicio + 1e-9) + q;
                                return (
                                  <option key={v} value={v}>
                                    {calFormatHora(v)}
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                          <label style={{ flex: 1, minWidth: 110 }}>
                            <span className="resumen-reserva-label" style={{ display: "block" }}>Termina</span>
                            <select className="resumen-reserva-select" value={calSeleccion.horaFin} onChange={(e) => calCambiarFin(Number(e.target.value))}>
                              {calFinesValidos().map((f) => (
                                <option key={f} value={f}>
                                  {calFormatHora(f)}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        {(() => {
                          const dur = calSeleccion.horaFin - calSeleccion.horaInicio;
                          const esSala = !esEspacioCowork(calEspacio);
                          const cobradas = esSala ? Math.ceil(dur - 1e-9) : dur;
                          return (
                            <div className="resumen-reserva-row">
                              <span className="resumen-reserva-label">Duración</span>
                              <span className="resumen-reserva-val">
                                {dur} h{esSala && cobradas !== dur ? ` · se cobra${cobradas === 1 ? "" : "n"} ${cobradas} h` : ""}
                              </span>
                            </div>
                          );
                        })()}
                        {solicitudEnAgendamiento && (
                          <div className="resumen-reserva-row">
                            <span className="resumen-reserva-label">Para</span>
                            <span className="resumen-reserva-val">{solicitudEnAgendamiento.nombre}</span>
                          </div>
                        )}
                        <div className="nota-info">
                          {esVendedora(rol)
                            ? "⏳ Queda pendiente: la administradora confirma la disponibilidad antes de que se aparte."
                            : "✓ Se guarda directo como confirmada — no necesita aprobación."}
                        </div>
                      </div>
                    )}

                    {calError && !calPreguntaPara && <p style={{ color: "#A32D2D", fontSize: 13 }}>{calError}</p>}

                    <button
                      className="reservar-btn"
                      onClick={() => {
                        // Una solicitud de invitado ya trae a quién; en los demás casos se pregunta.
                        if (solicitudEnAgendamiento) {
                          confirmarReservaAdmin();
                        } else {
                          setCalError("");
                          setCalPreguntaPara(true);
                        }
                      }}
                      disabled={!calSeleccion || calGuardando}
                    >
                      {calGuardando ? "Guardando..." : esVendedora(rol) ? "Solicitar este horario" : "Reservar este horario"}
                    </button>

                    {calPreguntaPara && calSeleccion && (
                      <div className="modal-overlay" onClick={() => !calGuardando && setCalPreguntaPara(false)}>
                        <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                          <p className="modal-nombre">¿A quién le apartas este horario?</p>
                          <p className="modal-email">
                            {calEspacio} · {calSeleccion.fecha} · {calFormatHora(calSeleccion.horaInicio)} -{" "}
                            {calFormatHora(calSeleccion.horaFin)}
                          </p>
                          <p className="sub-label" style={{ marginTop: 10 }}>
                            Cliente o, si todavía no es cliente, prospecto
                          </p>
                          <select
                            autoFocus
                            value={calPara}
                            onChange={(e) => setCalPara(e.target.value)}
                            style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1px solid #eee", fontSize: 14 }}
                          >
                            <option value="">Selecciona un cliente o prospecto…</option>
                            <optgroup label="Clientes">
                              {[...clientes]
                                .sort((a, b) => a.nombre.localeCompare(b.nombre))
                                .map((cl) => (
                                  <option key={cl.id} value={`c:${cl.id}`}>
                                    {cl.nombre}
                                    {cl.empresa ? ` · ${cl.empresa}` : ""}
                                  </option>
                                ))}
                            </optgroup>
                            <optgroup label="Prospectos (si todavía no es cliente)">
                              {prospectos
                                .filter((pr) => pr.estado !== "convertido" && !clienteDeProspecto(pr))
                                .sort((a, b) => a.nombre.localeCompare(b.nombre))
                                .map((pr) => (
                                  <option key={pr.id} value={`p:${pr.id}`}>
                                    {pr.nombre}
                                  </option>
                                ))}
                            </optgroup>
                          </select>
                          <p style={{ fontSize: 12, color: "#888", margin: "6px 0 0" }}>
                            Su nombre aparece en el calendario debajo del tuyo.
                          </p>
                          {calPara.startsWith("c:") && calSeleccion && (
                            (() => {
                              if (!calHorasCliente) {
                                return (
                                  <p style={{ fontSize: 12, color: "#888", margin: "6px 0 0" }}>
                                    Revisando sus horas de sala… (si no tiene contrato vigente, no se le descuentan)
                                  </p>
                                );
                              }
                              const dur = calSeleccion.horaFin - calSeleccion.horaInicio;
                              const esSala = !esEspacioCowork(calEspacio);
                              // Sala de Juntas descuenta por hora entera (redondeo arriba); Cowork, la fracción real.
                              const cobradas = esSala ? Math.ceil(dur - 1e-9) : dur;
                              const extra = esSala ? Math.max(cobradas - calHorasCliente.restantes, 0) : 0;
                              return (
                                <p
                                  style={{
                                    fontSize: 12,
                                    margin: "6px 0 0",
                                    color: extra > 0 ? "#A32D2D" : "#0F6E56",
                                    fontWeight: extra > 0 ? 600 : 400,
                                  }}
                                >
                                  {extra > 0
                                    ? `Le quedan ${calHorasCliente.restantes} h este mes: ${extra} h serán extra a $${calHorasCliente.precioHora}/h = $${(
                                        extra * calHorasCliente.precioHora
                                      ).toLocaleString("es-MX")}`
                                    : `Se descuentan ${cobradas} h de sus horas del mes (le quedan ${calHorasCliente.restantes}).`}
                                </p>
                              );
                            })()
                          )}
                          {calError && <p style={{ color: "#A32D2D", fontSize: 13, margin: "8px 0 0" }}>{calError}</p>}
                          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                            <button className="tel-borrar-btn" onClick={() => setCalPreguntaPara(false)} disabled={calGuardando}>
                              Cancelar
                            </button>
                            <button className="btn-aceptar" onClick={confirmarReservaAdmin} disabled={calGuardando}>
                              {calGuardando ? "Guardando..." : esVendedora(rol) ? "Solicitar horario" : "Reservar horario"}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {onFirmarResponsiva && (() => {
                  // Entrega de sala: al llegar la hora hay que hacer firmar la carta responsiva
                  // (la sala se entrega en orden y se anota lo que falte).
                  const ahora = new Date();
                  const hoyCarta = calFormatFechaISO(ahora);
                  const hace3 = calFormatFechaISO(new Date(Date.now() - 3 * 86400000));
                  const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
                  const minInicio = (h: string) => parseInt(h.split(":")[0]) * 60 + (parseInt(h.split(":")[1]) || 0);
                  const porFirmar = reservaciones
                    .filter(
                      (r) =>
                        r.estado === "confirmada" &&
                        !esEspacioCowork(r.espacio) &&
                        !cartasPorReserva[r.id] &&
                        !!r.hora_inicio &&
                        ((r.fecha < hoyCarta && r.fecha >= hace3) ||
                          (r.fecha === hoyCarta && minInicio(r.hora_inicio as string) - 15 <= minAhora))
                    )
                    .sort((a, b) => (a.fecha === b.fecha ? (a.hora_inicio || "").localeCompare(b.hora_inicio || "") : a.fecha < b.fecha ? 1 : -1));
                  if (porFirmar.length === 0) return null;
                  return (
                    <>
                      <p className="sec-label-red">📝 Entrega de sala: falta la carta responsiva ({porFirmar.length})</p>
                      {porFirmar.map((r) => (
                        <div className="reserva-admin-card" key={r.id}>
                          <div className="reserva-admin-top">
                            <div>
                              <p className="reserva-admin-cliente">{r.cliente_nombre}</p>
                              <p className="reserva-admin-detalle">
                                {r.espacio} · {r.fecha === hoyCarta ? "Hoy" : r.fecha} · {r.hora}
                              </p>
                              <p className="reserva-admin-detalle" style={{ color: r.fecha === hoyCarta ? "#a3701f" : "#A32D2D" }}>
                                {r.fecha === hoyCarta
                                  ? "⏰ Ya es la hora: que firme la carta al recibir la sala en orden."
                                  : "⚠️ Se entregó la sala y no hay carta firmada."}
                              </p>
                            </div>
                          </div>
                          <div className="reserva-admin-acciones">
                            <button className="btn-aceptar" onClick={() => onFirmarResponsiva(r.id)}>
                              📝 Firmar carta responsiva
                            </button>
                          </div>
                        </div>
                      ))}
                    </>
                  );
                })()}

                {(() => {
                  const hoyStr = calFormatFechaISO(new Date());
                  const hace7 = calFormatFechaISO(new Date(Date.now() - 7 * 86400000));
                  const porRegistrar = reservaciones
                    .filter(
                      (r) =>
                        r.estado === "confirmada" &&
                        esEspacioCowork(r.espacio) &&
                        !r.asistencia &&
                        r.fecha <= hoyStr &&
                        r.fecha >= hace7
                    )
                    .sort((a, b) => (a.fecha === b.fecha ? (a.hora_inicio || "").localeCompare(b.hora_inicio || "") : a.fecha < b.fecha ? 1 : -1));
                  if (porRegistrar.length === 0) return null;
                  return (
                    <>
                      <p className="sec-label-red">🎟️ Horas Cowork: registrar llegada ({porRegistrar.length})</p>
                      {porRegistrar.map((r) => {
                        const saldo = r.contrato_id ? saldosCowork[r.contrato_id] : undefined;
                        const editando = llegadaEditando?.id === r.id;
                        return (
                          <div className="reserva-admin-card" key={r.id}>
                            <div className="reserva-admin-top">
                              <div>
                                <p className="reserva-admin-cliente">{r.cliente_nombre}</p>
                                <p className="reserva-admin-detalle">
                                  {r.espacio} · {r.fecha === hoyStr ? "Hoy" : r.fecha} · {r.hora}
                                </p>
                                {saldo && (
                                  <p className="reserva-admin-detalle">
                                    Le quedan {fmtHoras(saldo.disponibles)} de {fmtHoras(saldo.totales)} horas Cowork
                                    (consumidas {fmtHoras(saldo.consumidas)} · apartadas {fmtHoras(saldo.apartadas)})
                                  </p>
                                )}
                              </div>
                            </div>
                            {editando ? (
                              <div className="reserva-admin-acciones" style={{ alignItems: "center" }}>
                                <span style={{ fontSize: 13 }}>Horas a descontar:</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={12}
                                  step={0.5}
                                  value={llegadaEditando?.horas ?? ""}
                                  onChange={(e) => setLlegadaEditando({ id: r.id, horas: e.target.value })}
                                  style={{ width: 70 }}
                                />
                                <button
                                  className="btn-aceptar"
                                  disabled={guardandoLlegada}
                                  onClick={() => registrarLlegada(r, Number(llegadaEditando?.horas))}
                                >
                                  {guardandoLlegada ? "Guardando..." : "✓ Confirmar"}
                                </button>
                                <button className="btn-rechazar" onClick={() => setLlegadaEditando(null)}>
                                  Regresar
                                </button>
                              </div>
                            ) : (
                              <div className="reserva-admin-acciones">
                                <button
                                  className="btn-aceptar"
                                  onClick={() => setLlegadaEditando({ id: r.id, horas: String(horasPlaneadas(r)) })}
                                >
                                  ✓ Registrar llegada
                                </button>
                                <button className="btn-rechazar" onClick={() => marcarNoAsistio(r)}>
                                  ✗ No asistió
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </>
                  );
                })()}

                {reservasPendientes.length > 0 && (
                  <>
                    <p className="sec-label-red">⏳ Pendientes de confirmar ({reservasPendientes.length})</p>
                    {reservasPendientes.map((r) => (
                      <div className="reserva-admin-card" key={r.id}>
                        <div className="reserva-admin-top">
                          <div>
                            <p className="reserva-admin-cliente">{r.cliente_nombre}</p>
                            <p className="reserva-admin-detalle">
                              {r.espacio} · {r.fecha} · {r.hora}
                            </p>
                            {r.paquete_label && <p className="reserva-admin-detalle">{r.paquete_label}</p>}
                            {r.fuera_horario && (
                              <span
                                className="factura-badge"
                                style={{ background: "#FFF3E0", marginTop: 4, display: "inline-block" }}
                              >
                                <span className="factura-badge-text" style={{ color: "#a3701f" }}>
                                  ⚠️ Fuera de horario — cotizar con recepción antes de aceptar
                                </span>
                              </span>
                            )}
                            {!!r.costo_extra && r.costo_extra > 0 && (
                              <span
                                className="factura-badge"
                                style={{ background: "#FCEBEB", marginTop: 4, marginLeft: 6, display: "inline-block" }}
                              >
                                <span className="factura-badge-text" style={{ color: "#a32d2d" }}>
                                  💲 {r.horas_extra}h extra · ${Number(r.costo_extra).toLocaleString("es-MX")}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                        {esVendedora(rol) ? (
                          <p style={{ fontSize: 12, color: "#a3701f", margin: "6px 0 0" }}>
                            ⏳ Espera a que la administradora confirme la disponibilidad.
                          </p>
                        ) : (
                          <div className="reserva-admin-acciones">
                            <button className="btn-aceptar" onClick={() => responderReserva(r, true)}>
                              ✓ Aceptar
                            </button>
                            <button className="btn-rechazar" onClick={() => responderReserva(r, false)}>
                              ✗ Rechazar
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                  <p className="panel-section-label" style={{ margin: 0 }}>
                    Todas las reservaciones de {centro} ({reservaciones.length})
                  </p>
                  <button
                    className="btn-exportar"
                    onClick={() =>
                      exportarExcel(
                        `reservaciones-${centro}`,
                        reservaciones.map((r) => ({
                          Cliente: r.cliente_nombre || "",
                          Espacio: r.espacio,
                          Fecha: r.fecha,
                          Horario: r.hora,
                          Estado: r.estado,
                          Asistencia: r.asistencia === "llego" ? "Llegó" : r.asistencia === "no_llego" ? "No asistió" : "",
                          "Horas cobradas": r.horas_cobradas ?? "",
                        }))
                      )
                    }
                  >
                    📥 Excel
                  </button>
                </div>
                {reservaciones.length === 0 ? (
                  <div className="empty-card">Sin reservaciones registradas</div>
                ) : (
                  reservaciones
                    .filter((r) => r.estado !== "pendiente")
                    .map((r) => (
                      <div className="item-card" key={r.id}>
                        <div className="item-card-info">
                          <p className="item-card-titulo">{r.cliente_nombre}</p>
                          <p className="item-card-sub">
                            {r.espacio} · {r.fecha} · {r.hora}
                          </p>
                          {r.paquete_label && <p className="item-card-sub">{r.paquete_label}</p>}
                          {esEspacioCowork(r.espacio) && r.asistencia === "llego" && (
                            <p className="item-card-sub">✓ Llegó · {fmtHoras(Number(r.horas_cobradas ?? horasPlaneadas(r)))} h consumidas</p>
                          )}
                          {esEspacioCowork(r.espacio) && r.asistencia === "no_llego" && (
                            <p className="item-card-sub">✗ No asistió · {fmtHoras(Number(r.horas_cobradas ?? horasPlaneadas(r)))} h cobradas</p>
                          )}
                          {r.estado === "cancelada" && r.horas_cobradas != null && (
                            <p className="item-card-sub">⏱ Canceló con poca anticipación · {fmtHoras(Number(r.horas_cobradas))} h cobradas</p>
                          )}
                          {r.estado === "cancelada" && motivosCancelacion[r.id] && (
                            <p style={{ fontSize: 12, color: "#A32D2D", margin: "4px 0 0" }}>
                              ❌ Motivo del cliente: {motivosCancelacion[r.id]}
                            </p>
                          )}
                          {r.estado === "rechazada" && motivosRechazoAdmin[r.id] && (
                            <p style={{ fontSize: 12, color: "#A32D2D", margin: "4px 0 0" }}>
                              ❌ Motivo del rechazo: {motivosRechazoAdmin[r.id]}
                            </p>
                          )}
                          {r.estado === "cancelada" && motivosCancelCentro[r.id] && (
                            <p style={{ fontSize: 12, color: "#A32D2D", margin: "4px 0 0" }}>
                              ❌ Cancelada por el centro: {motivosCancelCentro[r.id].replace(/^.*Motivo: /, "")}
                            </p>
                          )}
                        </div>
                        {rol !== "ventas" && r.estado === "confirmada" && (r.fecha_fin || r.fecha) >= hoyMexicoISO() && (
                          <button
                            className="btn-rechazar"
                            style={{ flex: "none", width: "auto", padding: "6px 12px", fontSize: 12, marginLeft: "auto", marginRight: 8 }}
                            onClick={() => {
                              setMotivoCancelCentro("");
                              setCancelandoCentro(r);
                            }}
                          >
                            ✗ Cancelar
                          </button>
                        )}
                        <span
                          className="factura-badge"
                          style={{
                            background:
                              r.estado === "confirmada"
                                ? "#E1F5EE"
                                : r.estado === "rechazada"
                                ? "#FCEBEB"
                                : "#F5F5F5",
                          }}
                        >
                          <span className="factura-badge-text">
                            {r.estado === "confirmada"
                              ? "✓ Confirmada"
                              : r.estado === "rechazada"
                              ? "✗ Rechazada"
                              : "Cancelada"}
                          </span>
                        </span>
                      </div>
                    ))
                )}
              </>
            )}

            {/* ---------------- INVITADOS (solicitudes públicas + Day Pass) ---------------- */}
            {tab === "invitados" && (
              <>
                <p style={{ fontSize: 13, color: "#666", margin: "0 0 4px" }}>
                  Lo que piden personas sin cuenta desde la página "¿No eres cliente aún?" del login.
                </p>
                <button className="btn-enviar" style={{ marginBottom: 12 }} onClick={() => abrirGeneradorDayPass(null)}>
                  🎫 + Nuevo Day Pass
                </button>

                {(() => {
                  const pendientes = solicitudesInvitados.filter((s) => s.estado === "pendiente");
                  const atendidas = solicitudesInvitados.filter((s) => s.estado !== "pendiente");
                  return (
                    <>
                      {pendientes.length > 0 && (
                        <>
                          <p className="sec-label-red">⏳ Pendientes de atender ({pendientes.length})</p>
                          {pendientes.map((s) => (
                            <div className="reserva-admin-card" key={s.id}>
                              <div className="reserva-admin-top">
                                <div>
                                  <p className="reserva-admin-cliente">{s.nombre}</p>
                                  <p className="reserva-admin-detalle">{LABEL_TIPO_SOLICITUD[s.tipo]}</p>
                                  <p className="reserva-admin-detalle">
                                    {s.telefono || "Sin teléfono"} · {s.email || "Sin correo"}
                                  </p>
                                  {s.empresa && <p className="reserva-admin-detalle">Empresa: {s.empresa}</p>}
                                  {s.fecha_deseada && (
                                    <p className="reserva-admin-detalle">
                                      {s.duracion_tipo === "semana" && s.fecha_fin_deseada
                                        ? `Semana deseada: ${s.fecha_deseada} al ${s.fecha_fin_deseada}`
                                        : s.duracion_tipo === "dia"
                                          ? `Fecha deseada: ${s.fecha_deseada} · Todo el día${
                                              s.hora_inicio_deseada ? ` · llega ~${s.hora_inicio_deseada.slice(0, 5)}` : ""
                                            }`
                                          : `Fecha deseada: ${s.fecha_deseada}${
                                              s.hora_inicio_deseada && s.hora_fin_deseada
                                                ? ` · ${s.hora_inicio_deseada} - ${s.hora_fin_deseada}`
                                                : ""
                                            }`}
                                    </p>
                                  )}
                                  {s.notas && <p className="reserva-admin-detalle">📝 {s.notas}</p>}
                                </div>
                              </div>
                              <div className="reserva-admin-acciones">
                                {(s.tipo === "sala_juntas" || s.tipo === "coworking" || s.tipo === "working_desk") && (
                                  <button className="btn-aceptar" onClick={() => agendarSolicitud(s)}>
                                    📅 Agendar
                                  </button>
                                )}
                                {s.tipo === "oficina_privada" && (
                                  <button className="btn-aceptar" onClick={() => convertirSolicitudAProspecto(s)}>
                                    📇 Convertir a prospecto
                                  </button>
                                )}
                                {(s.tipo === "day_pass_coworking" ||
                                  s.tipo === "day_pass_oficina_privada" ||
                                  s.tipo === "day_pass_working_desk") && (
                                  <button className="btn-aceptar" onClick={() => abrirGeneradorDayPass(s)}>
                                    🎫 Generar Day Pass
                                  </button>
                                )}
                                <button
                                  className="btn-rechazar"
                                  onClick={() => {
                                    setMotivoRechazoInvitado("");
                                    setRechazandoInvitado(s);
                                  }}
                                >
                                  ✗ Rechazar
                                </button>
                              </div>
                            </div>
                          ))}
                        </>
                      )}

                      <p className="panel-section-label" style={{ marginTop: 8 }}>
                        Historial ({atendidas.length})
                      </p>
                      {atendidas.length === 0 ? (
                        <div className="empty-card">Sin solicitudes atendidas todavía</div>
                      ) : (
                        atendidas.map((s) => (
                          <div className="item-card" key={s.id}>
                            <div className="item-card-info">
                              <p className="item-card-titulo">{s.nombre}</p>
                              <p className="item-card-sub">{LABEL_TIPO_SOLICITUD[s.tipo]}</p>
                            </div>
                            <span
                              className="factura-badge"
                              style={{ background: s.estado === "rechazada" ? "#FCEBEB" : "#E1F5EE" }}
                            >
                              <span className="factura-badge-text">
                                {s.estado === "rechazada" ? "✗ Rechazada" : "✓ Atendida"}
                              </span>
                            </span>
                          </div>
                        ))
                      )}

                      {dayPasses.length > 0 &&
                        (() => {
                          // Quién viene hoy y después, y lo ya pasado (llegó / no vino). Mismo estado que el check-in del QR.
                          const hoyDp = hoyMexicoISO();
                          const porVenir = dayPasses.filter((dp) => !dp.usado && dp.fecha >= hoyDp).sort((a, b) => a.fecha.localeCompare(b.fecha));
                          const pasados = dayPasses.filter((dp) => dp.usado || dp.fecha < hoyDp);
                          const tarjeta = (dp: DayPass) => {
                            const estado = dp.usado
                              ? { texto: `✓ Llegó${dp.usado_en ? " · " + new Date(dp.usado_en).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}${dp.aceptado_por_nombre ? " · registró " + dp.aceptado_por_nombre : ""}`, bg: "#E1F5EE", color: "#0F6E56" }
                              : dp.fecha < hoyDp
                                ? { texto: "No vino", bg: "#FCEBEB", color: "#A32D2D" }
                                : dp.fecha === hoyDp
                                  ? { texto: "Viene hoy", bg: "#FAEEDA", color: "#854F0B" }
                                  : { texto: "Programado", bg: "#F0F0F0", color: "#555" };
                            const wa = whatsappDeDayPass(dp);
                            return (
                              <div className="item-card" key={dp.id} style={{ flexWrap: "wrap", gap: 8 }}>
                                <div className="item-card-info">
                                  <p className="item-card-titulo">
                                    #{String(dp.folio).padStart(3, "0")} · {dp.nombre}
                                  </p>
                                  <p className="item-card-sub">
                                    {LABEL_TIPO_DAYPASS[dp.tipo]} · {dp.fecha} · emitió {dp.emitido_por_nombre || "—"}
                                  </p>
                                  <span className="factura-badge" style={{ background: estado.bg, marginTop: 4 }}>
                                    <span className="factura-badge-text" style={{ color: estado.color }}>
                                      {estado.texto}
                                    </span>
                                  </span>
                                </div>
                                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                                  {!dp.usado && dp.fecha === hoyDp && (
                                    <button className="btn-aceptar" disabled={registrandoDayPass === dp.id} onClick={() => registrarLlegadaDayPass(dp)}>
                                      {registrandoDayPass === dp.id ? "Registrando..." : "✓ Registrar llegada"}
                                    </button>
                                  )}
                                  <button className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }} onClick={() => verDayPass(dp)}>
                                    Ver
                                  </button>
                                  <button className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }} onClick={() => descargarPdfDe(dp)}>
                                    📄 PDF
                                  </button>
                                  {dp.email && !dp.usado && dp.fecha >= hoyDp && (
                                    <button className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }} disabled={reenviandoDayPass === dp.id} onClick={() => reenviarCorreoDayPass(dp)}>
                                      {reenviandoDayPass === dp.id ? "Enviando..." : "✉ Reenviar correo"}
                                    </button>
                                  )}
                                  {wa && !dp.usado && dp.fecha >= hoyDp && (
                                    <a className="tel-borrar-btn" style={{ color: "#0F6E56", fontWeight: 600 }} href={wa} target="_blank" rel="noopener noreferrer">
                                      💬 WhatsApp
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          };
                          return (
                            <>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 16, gap: 8, flexWrap: "wrap" }}>
                                <p className="panel-section-label" style={{ margin: 0 }}>
                                  Day Passes · quién viene ({porVenir.length})
                                </p>
                                <button className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }} onClick={() => setManualDayPass({ folio: "", pase: null, buscado: false })}>
                                  📷 No puedo usar el escáner · registrar manual
                                </button>
                              </div>
                              {porVenir.length === 0 ? <div className="empty-card">Nadie con Day Pass para hoy ni los próximos días</div> : porVenir.map(tarjeta)}
                              {pasados.length > 0 && (
                                <>
                                  <p className="panel-section-label" style={{ marginTop: 16 }}>
                                    Day Passes · ya pasaron ({pasados.length})
                                  </p>
                                  {pasados.map(tarjeta)}
                                </>
                              )}
                            </>
                          );
                        })()}
                    </>
                  );
                })()}
              </>
            )}

            {/* ---------------- SOLICITUDES DE CLIENTES ---------------- */}
            {tab === "solicitudes" && (
              <>
                {(() => {
                  const pendientes = solicitudesCliente.filter((s) => s.estado === "pendiente");
                  const atendidas = solicitudesCliente.filter((s) => s.estado !== "pendiente");
                  return (
                    <>
                      <p className="sec-label-red">⏳ Pendientes de atender ({pendientes.length})</p>
                      {pendientes.length === 0 && <div className="empty-card">No hay solicitudes pendientes</div>}
                      {pendientes.map((s) => (
                        <div className="reserva-admin-card" key={s.id}>
                          <div className="reserva-admin-top">
                            <div>
                              <p className="reserva-admin-cliente">{s.cliente_nombre || "Cliente"}</p>
                              <p className="reserva-admin-detalle">📨 {LABEL_SOLICITUD_CLIENTE[s.tipo]}</p>
                              <p className="reserva-admin-detalle">
                                {s.cliente_telefono || "Sin teléfono"} · {s.cliente_email || "Sin correo"}
                              </p>
                              {s.mensaje && <p className="reserva-admin-detalle">📝 {s.mensaje}</p>}
                              <p className="reserva-admin-detalle">{new Date(s.created_at).toLocaleString("es-MX")}</p>
                            </div>
                          </div>
                          <div className="reserva-admin-acciones">
                            {s.contrato_id && (
                              <a
                                className="btn-aceptar"
                                style={{ textDecoration: "none" }}
                                href={`/contratos?contratoId=${s.contrato_id}${centro ? `&centro=${encodeURIComponent(centro)}` : ""}`}
                              >
                                Ver contrato
                              </a>
                            )}
                            <button className="btn-aceptar" onClick={() => marcarSolicitudAtendida(s.id)}>
                              ✓ Marcar atendida
                            </button>
                          </div>
                        </div>
                      ))}

                      <p className="panel-section-label" style={{ marginTop: 8 }}>
                        Historial ({atendidas.length})
                      </p>
                      {atendidas.length === 0 ? (
                        <div className="empty-card">Sin solicitudes atendidas todavía</div>
                      ) : (
                        atendidas.map((s) => (
                          <div className="item-card" key={s.id}>
                            <div className="item-card-info">
                              <p className="item-card-titulo">{s.cliente_nombre || "Cliente"}</p>
                              <p className="item-card-sub">
                                {LABEL_SOLICITUD_CLIENTE[s.tipo]} · {new Date(s.created_at).toLocaleDateString("es-MX")}
                              </p>
                            </div>
                            <span className="factura-badge" style={{ background: "#E1F5EE" }}>
                              <span className="factura-badge-text">✓ Atendida</span>
                            </span>
                          </div>
                        ))
                      )}
                    </>
                  );
                })()}
              </>
            )}

            {/* ---------------- VISITAS DE CLIENTES ---------------- */}
            {tab === "visitas" && (
              <>
                {(() => {
                  const hoyStr = calFormatFechaISO(new Date());
                  const esperadas = visitasCliente
                    .filter((v) => v.estado === "esperada" && v.fecha >= hoyStr)
                    .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
                  const deHoy = esperadas.filter((v) => v.fecha === hoyStr);
                  const proximas = esperadas.filter((v) => v.fecha > hoyStr);
                  const historial = visitasCliente.filter((v) => !esperadas.includes(v)).slice(0, 30);
                  const tarjeta = (v: VisitaCliente, conBoton: boolean) => (
                    <div className="reserva-admin-card" key={v.id}>
                      <div className="reserva-admin-top">
                        <div>
                          <p className="reserva-admin-cliente">
                            {v.visitante_nombre}
                            {v.visitante_empresa ? ` · ${v.visitante_empresa}` : ""}
                          </p>
                          <p className="reserva-admin-detalle">
                            🕐 {v.fecha} · {v.hora}
                          </p>
                          <p className="reserva-admin-detalle">
                            Visita a {v.cliente_nombre || "cliente"}
                            {v.cliente_empresa ? ` (${v.cliente_empresa})` : ""}
                            {v.numero_oficina ? ` · oficina ${v.numero_oficina}` : ""}
                          </p>
                          {v.visitante_telefono && <p className="reserva-admin-detalle">📞 {v.visitante_telefono}</p>}
                          {v.motivo && <p className="reserva-admin-detalle">📝 {v.motivo}</p>}
                        </div>
                      </div>
                      {conBoton && (
                        <div className="reserva-admin-acciones">
                          <button className="btn-aceptar" onClick={() => marcarVisitaLlego(v.id)}>
                            ✓ Ya llegó
                          </button>
                        </div>
                      )}
                    </div>
                  );
                  return (
                    <>
                      <p className="sec-label-red">🚪 Hoy ({deHoy.length})</p>
                      {deHoy.length === 0 ? (
                        <div className="empty-card">No hay visitas esperadas hoy</div>
                      ) : (
                        deHoy.map((v) => tarjeta(v, true))
                      )}

                      <p className="panel-section-label" style={{ marginTop: 8 }}>
                        Próximos días ({proximas.length})
                      </p>
                      {proximas.length === 0 ? (
                        <div className="empty-card">Sin visitas próximas</div>
                      ) : (
                        proximas.map((v) => tarjeta(v, false))
                      )}

                      <p className="panel-section-label" style={{ marginTop: 8 }}>
                        Historial reciente
                      </p>
                      {historial.length === 0 ? (
                        <div className="empty-card">Sin historial todavía</div>
                      ) : (
                        historial.map((v) => (
                          <div className="item-card" key={v.id}>
                            <div className="item-card-info">
                              <p className="item-card-titulo">{v.visitante_nombre}</p>
                              <p className="item-card-sub">
                                {v.fecha} · {v.hora} · {v.cliente_nombre || "cliente"}
                              </p>
                            </div>
                            <span
                              className="factura-badge"
                              style={{
                                background: v.estado === "llego" ? "#E1F5EE" : v.estado === "cancelada" ? "#FCEBEB" : "#FAEEDA",
                              }}
                            >
                              <span className="factura-badge-text">
                                {v.estado === "llego" ? "✓ Llegó" : v.estado === "cancelada" ? "✗ Cancelada" : "Sin llegar"}
                              </span>
                            </span>
                          </div>
                        ))
                      )}
                    </>
                  );
                })()}
              </>
            )}

            {/* ---------------- VOUCHERS ---------------- */}
            {tab === "vouchers" && (
              <>
                {/* Solicitudes de WiFi de los clientes de Coworking (antes
                    tarjeta aparte "WiFi" → /wifi-solicitudes). */}
                <SolicitudesWifi
                  centro={centro}
                  esGlobal={esGlobal}
                  onVoucherGenerado={() => (esGlobal ? fetchVouchersTodosLosCentros() : centro ? fetchTodo(centro) : undefined)}
                />

                <p className="panel-section-label">Duración al generar</p>
                <select
                  className="ticket-admin-select"
                  style={{ width: "100%", padding: "10px 12px", background: "#fff" }}
                  value={duracionVoucher}
                  onChange={(e) => setDuracionVoucher(Number(e.target.value))}
                >
                  <option value={60}>1 hora</option>
                  <option value={480}>8 horas</option>
                  <option value={1440}>1 día</option>
                  <option value={10080}>7 días</option>
                  <option value={43200}>30 días</option>
                  <option value={129600}>90 días</option>
                </select>
                {errorVoucher && (
                  <p style={{ color: "#A32D2D", fontSize: 12 }}>{errorVoucher}</p>
                )}

                <div className="form-card" style={{ marginTop: 4 }}>
                  <p className="sub-label" style={{ fontWeight: 600, color: "#0d1b3e" }}>
                    🎫 Voucher manual (para quien sea)
                  </p>
                  <p style={{ fontSize: 12, color: "#888", margin: "2px 0 8px" }}>
                    Para una visita, un proveedor o alguien de paso. Usa la duración de arriba.
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <input
                      type="text"
                      placeholder="¿Para quién? (ej. Visita de Juan Pérez)"
                      value={paraVoucherManual}
                      onChange={(e) => setParaVoucherManual(e.target.value)}
                      style={{ flex: 1, minWidth: 200 }}
                    />
                    {esGlobal && (
                      <select value={centroVoucherManual} onChange={(e) => setCentroVoucherManual(e.target.value)}>
                        {centrosDisponibles.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      className="btn-aceptar"
                      style={{ width: "auto" }}
                      disabled={generandoManual || !paraVoucherManual.trim()}
                      onClick={generarVoucherManual}
                    >
                      {generandoManual ? "Generando..." : "Generar voucher"}
                    </button>
                  </div>
                  {codigoManualGenerado && (
                    <p style={{ marginTop: 8, fontSize: 14, color: "#0F6E56" }}>
                      ✓ Código generado: <strong style={{ fontFamily: "monospace", fontSize: 16 }}>{codigoManualGenerado}</strong>
                    </p>
                  )}
                </div>

                {esGlobal ? (
                  cargandoVouchersGlobal ? (
                    <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>Cargando vouchers de todos los centros...</p>
          </div>
                  ) : centrosDisponibles.length === 0 ? (
                    <div className="empty-card">Sin centros disponibles</div>
                  ) : (
                    centrosDisponibles.map((c) => {
                      const datos = vouchersPorCentro[c];
                      return (
                        <div key={c} style={{ marginBottom: 16 }}>
                          <p className="panel-section-label" style={{ marginTop: 12 }}>
                            🏢 {c} ({datos?.clientes.length || 0})
                          </p>
                          {c !== "Bosques" && (
                            <p style={{ color: "#aaa", fontSize: 11, fontStyle: "italic", marginBottom: 6 }}>
                              Este centro aún no está conectado al controlador UniFi real — los códigos
                              generados aquí son solo de prueba.
                            </p>
                          )}
                          {renderOficinasConVouchers(datos?.clientes || [], datos?.vouchers || [])}
                        </div>
                      );
                    })
                  )
                ) : (
                  <>
                    {centro !== "Bosques" && (
                      <p style={{ color: "#aaa", fontSize: 11, fontStyle: "italic" }}>
                        Este centro aún no está conectado al controlador UniFi real — los códigos
                        generados aquí son solo de prueba.
                      </p>
                    )}
                    {renderOficinasConVouchers(clientes, vouchers)}
                  </>
                )}
              </>
            )}

            {/* ---------------- PROVEEDORES ---------------- */}
            {/* Pagos y Desglose (montos) son solo de la arquitecta; Mantenimiento solo ve la lista de proveedores. */}
            {tab === "proveedores" && rol === "operaciones" && (
              <div className="pm-vistas" style={{ alignSelf: "flex-start" }}>
                {(
                  [
                    ["pagos", "💸 Pagos a proveedores"],
                    ["desglose", "📊 Desglose"],
                    ["proveedores", "🧾 Proveedores"],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} type="button" className={"pm-vista" + (subProv === id ? " activa" : "")} onClick={() => setSubProv(id)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {tab === "proveedores" && rol === "operaciones" && subProv !== "proveedores" && (
              <PagosProveedores key={subProv} modo={subProv} centros={centrosDisponibles} centroInicial={centroPerfil} centroFiltro={centroOps} centrosFijos={CENTROS_POR_ROL[rol]} />
            )}
            {tab === "proveedores" && (rol !== "operaciones" || subProv === "proveedores") && (
              <>
                {(() => {
                  const todos = esGlobal ? centrosDisponibles.flatMap((c) => datosGlobales[c]?.proveedores || []) : proveedores;
                  const especialidades = new Map<string, string>();
                  filtrarProveedoresPorRol(todos).forEach((p) => {
                    const t = (p.categoria || "").trim();
                    if (t && !especialidades.has(sinAcentos(t))) especialidades.set(sinAcentos(t), t);
                  });
                  return (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                      <input
                        type="search"
                        className="ticket-admin-select"
                        style={{ flex: "1 1 240px" }}
                        placeholder="Buscar por nombre, especialidad, contacto, teléfono…"
                        value={buscarProv}
                        onChange={(e) => setBuscarProv(e.target.value)}
                      />
                      <select className="ticket-admin-select" value={especialidadProv} onChange={(e) => setEspecialidadProv(e.target.value)}>
                        <option value="">Todas las especialidades</option>
                        {Array.from(especialidades.entries())
                          .sort((a, b) => a[1].localeCompare(b[1], "es"))
                          .map(([k, t]) => (
                            <option key={k} value={k}>
                              {t}
                            </option>
                          ))}
                      </select>
                    </div>
                  );
                })()}

                {/* El alta queda oculta hasta que se pide, para que lo primero sea la lista. El Excel va en el mismo renglón. */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-enviar"
                    style={{ flex: "none", width: "auto", padding: "10px 18px", margin: 0 }}
                    onClick={() => setMostrarFormProveedor((v) => !v)}
                  >
                    {mostrarFormProveedor ? "Cancelar" : "+ Registrar proveedor"}
                  </button>
                  {esGlobal && !cargandoDatosGlobales && (
                    <button
                      className="btn-exportar"
                      onClick={() => {
                        const porCentroExport: Record<string, Record<string, any>[]> = {};
                        centrosDisponibles
                          .filter((c) => !esOps || !centroOps || c === centroOps)
                          .forEach((c) => {
                            porCentroExport[c] = proveedoresVisibles(datosGlobales[c]?.proveedores || []).map((p) => ({
                              Departamento: p.tipo === "sistemas" ? "Sistemas" : p.tipo === "operaciones" ? "Operaciones" : "Admin",
                              Nombre: p.nombre,
                              Categoria: p.categoria || "",
                              Contacto: p.contacto || "",
                              Telefono: p.telefono || "",
                              Email: p.email || "",
                              Notas: p.notas || "",
                              Banco: p.banco || "",
                              Titular: p.titular_cuenta || "",
                              CLABE: p.clabe || "",
                              Cuenta: p.numero_cuenta || "",
                              RFC: p.rfc || "",
                            }));
                          });
                        exportarExcelPorCentro("proveedores", porCentroExport);
                      }}
                    >
                      📥 {esOps && centroOps ? `Excel (${centroOps})` : rol === "mantenimiento" ? "Excel (tus centros)" : "Excel (todos los centros)"}
                    </button>
                  )}
                </div>
                {mostrarFormProveedor && (
                <form className="form-card" onSubmit={agregarProveedor}>
                  {esGlobal && (
                    <select
                      value={formProveedorCentro}
                      onChange={(e) => setFormProveedorCentro(e.target.value)}
                    >
                      {centrosDisponibles.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="tel-form-grid">
                    <input
                      placeholder="Nombre del proveedor"
                      value={formProveedor.nombre}
                      onChange={(e) => setFormProveedor({ ...formProveedor, nombre: e.target.value })}
                    />
                    <input
                      placeholder="Categoría (ej. Internet, Limpieza)"
                      value={formProveedor.categoria}
                      onChange={(e) => setFormProveedor({ ...formProveedor, categoria: e.target.value })}
                    />
                    <input
                      placeholder="Persona de contacto"
                      value={formProveedor.contacto}
                      onChange={(e) => setFormProveedor({ ...formProveedor, contacto: e.target.value })}
                    />
                    <input
                      placeholder="Teléfono"
                      value={formProveedor.telefono}
                      onChange={(e) => setFormProveedor({ ...formProveedor, telefono: e.target.value })}
                    />
                    <input
                      placeholder="Correo"
                      value={formProveedor.email}
                      onChange={(e) => setFormProveedor({ ...formProveedor, email: e.target.value })}
                    />
                  </div>
                  <input
                    type="text"
                    placeholder="Notas"
                    value={formProveedor.notas}
                    onChange={(e) => setFormProveedor({ ...formProveedor, notas: e.target.value })}
                  />
                  <p className="sub-label" style={{ margin: "4px 0 0" }}>
                    Datos de pago
                  </p>
                  <CamposDatosPago valor={formPagoProveedor} onChange={setFormPagoProveedor} />
                  {errorProveedor && (
                    <p style={{ color: "#A32D2D", fontSize: 12 }}>{errorProveedor}</p>
                  )}
                  <button className="btn-enviar" type="submit">
                    + Agregar proveedor
                  </button>
                </form>
                )}

                {esGlobal ? (
                  cargandoDatosGlobales ? (
                    <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>Cargando proveedores de todos los centros...</p>
          </div>
                  ) : esOps ? (
                    // Operaciones / Mantenimiento ya eligen el centro arriba: una sola lista,
                    // sin un encabezado por centro (con "Todos" el centro va en cada tarjeta).
                    (() => {
                      const lista = centrosDisponibles
                        .filter((c) => !centroOps || c === centroOps)
                        .flatMap((c) => proveedoresVisibles(datosGlobales[c]?.proveedores || []).map((p) => ({ p, c })))
                        .sort((x, y) => x.p.nombre.localeCompare(y.p.nombre));
                      if (lista.length === 0)
                        return (
                          <div className="empty-card" style={{ marginTop: 12 }}>
                            {hayBusquedaProv ? "Ningún proveedor coincide con la búsqueda" : "Sin proveedores registrados"}
                          </div>
                        );
                      return (
                        <div style={{ marginTop: 12 }}>
                          <p className="panel-section-label" style={{ marginBottom: 8 }}>
                            {lista.length} proveedor{lista.length === 1 ? "" : "es"}
                          </p>
                          {lista.map(({ p, c }) => (
                            <div className="item-card" key={p.id}>
                              <div className="item-card-info">
                                <p className="item-card-titulo">{p.nombre}</p>
                                <p className="item-card-sub">
                                  {p.categoria || "—"} {p.contacto ? `· ${p.contacto}` : ""}
                                  {!centroOps ? ` · ${c}` : ""}
                                </p>
                                <p className="item-card-extra">
                                  {p.telefono || ""} {p.email ? `· ${p.email}` : ""}
                                </p>
                                <LineaDatosPago p={p} />
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                                <button className="tel-borrar-btn" onClick={() => borrarProveedor(p.id, c)}>
                                  🗑
                                </button>
                                <BotonDatosPago proveedor={p} onGuardado={() => recargarDatosCentroGlobal(c)} />
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()
                  ) : (
                    <>
                      {centrosDisponibles.map((c) => {
                        const provs = proveedoresVisibles(datosGlobales[c]?.proveedores || []);
                        // Con búsqueda, los centros sin coincidencias no se muestran.
                        if (hayBusquedaProv && provs.length === 0) return null;
                        return (
                          <div key={c} style={{ marginBottom: 16 }}>
                            <p className="panel-section-label" style={{ marginTop: 12 }}>
                              🏢 {c} ({provs.length})
                            </p>
                            {provs.length === 0 ? (
                            <div className="empty-card">Sin proveedores registrados</div>
                          ) : (
                            provs.map((p) => (
                              <div className="item-card" key={p.id}>
                                <div className="item-card-info">
                                  <p className="item-card-titulo">{p.nombre}</p>
                                  <p className="item-card-sub">
                                    {(rol === "superadmin" || rol === "gerente") && (
                                      <>{p.tipo === "sistemas" ? "🖥️ Sistemas" : p.tipo === "operaciones" ? "🔧 Operaciones" : "🧑‍💼 Admin"} · </>
                                    )}
                                    {p.categoria || "—"} {p.contacto ? `· ${p.contacto}` : ""}
                                  </p>
                                  <p className="item-card-extra">
                                    {p.telefono || ""} {p.email ? `· ${p.email}` : ""}
                                  </p>
                                  <LineaDatosPago p={p} />
                                </div>
                                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                                  <button className="tel-borrar-btn" onClick={() => borrarProveedor(p.id, c)}>
                                    🗑
                                  </button>
                                  <BotonDatosPago proveedor={p} onGuardado={() => recargarDatosCentroGlobal(c)} />
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      );
                    })}
                    </>
                  )
                ) : (
                  <>
                    <div className="rowBetween" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                      <p className="panel-section-label" style={{ margin: 0 }}>
                        Proveedores de {centro} ({proveedoresVisibles(proveedores).length})
                      </p>
                      <button
                        className="btn-exportar"
                        onClick={() =>
                          exportarExcel(
                            `proveedores-${centro}`,
                            proveedoresVisibles(proveedores).map((p) => ({
                              Nombre: p.nombre,
                              Categoria: p.categoria || "",
                              Contacto: p.contacto || "",
                              Telefono: p.telefono || "",
                              Email: p.email || "",
                              Notas: p.notas || "",
                              Banco: p.banco || "",
                              Titular: p.titular_cuenta || "",
                              CLABE: p.clabe || "",
                              Cuenta: p.numero_cuenta || "",
                              RFC: p.rfc || "",
                            }))
                          )
                        }
                      >
                        📥 Excel
                      </button>
                    </div>
                    {proveedoresVisibles(proveedores).length === 0 ? (
                      <div className="empty-card">{hayBusquedaProv ? "Ningún proveedor con esa búsqueda" : "Sin proveedores registrados"}</div>
                    ) : (
                      proveedoresVisibles(proveedores).map((p) => (
                        <div className="item-card" key={p.id}>
                          <div className="item-card-info">
                            <p className="item-card-titulo">{p.nombre}</p>
                            <p className="item-card-sub">
                              {p.categoria || "—"} {p.contacto ? `· ${p.contacto}` : ""}
                            </p>
                            <p className="item-card-extra">
                              {p.telefono || ""} {p.email ? `· ${p.email}` : ""}
                            </p>
                            <LineaDatosPago p={p} />
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                            <button className="tel-borrar-btn" onClick={() => borrarProveedor(p.id)}>
                              🗑
                            </button>
                            <BotonDatosPago proveedor={p} onGuardado={() => fetchTodo(centro)} />
                          </div>
                        </div>
                      ))
                    )}
                  </>
                )}
              </>
            )}

            {/* ---------------- GASTOS ---------------- */}
            {tab === "gastos" && (
              <>
                {esGlobal ? (
                  <>
                    {rol !== "sistemas" && (
                      <>
                        <p className="panel-section-label">
                          {esOps ? "Gastos de operaciones por centro" : "Gastos operativos por centro"}
                        </p>
                        <div className="tickets-filtros">
                          {centrosDisponibles.map((c) => (
                            <button
                              key={c}
                          className={"filtro-chip" + (centroGastosActivo === c ? " active" : "")}
                          onClick={() => setCentroGastosActivo(c)}
                        >
                          {c}
                        </button>
                      ))}
                    </div>

                    {esOps && (
                      <form className="form-card" onSubmit={agregarGasto} style={{ marginTop: 8 }}>
                        <p style={{ fontSize: 12, color: "#888", margin: 0 }}>
                          Se registra en <b>{centroGastosActivo}</b> (el centro que tengas seleccionado arriba)
                        </p>
                        <div className="tel-form-grid">
                          <input
                            placeholder="Concepto"
                            value={formGasto.concepto}
                            onChange={(e) => setFormGasto({ ...formGasto, concepto: e.target.value })}
                          />
                          <input
                            placeholder="Categoría (ej. Mantenimiento, Limpieza)"
                            value={formGasto.categoria}
                            onChange={(e) => setFormGasto({ ...formGasto, categoria: e.target.value })}
                          />
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Monto"
                            value={formGasto.monto}
                            onChange={(e) => setFormGasto({ ...formGasto, monto: e.target.value })}
                          />
                          <input
                            type="date"
                            value={formGasto.fecha}
                            onChange={(e) => setFormGasto({ ...formGasto, fecha: e.target.value })}
                          />
                        </div>
                        <input
                          type="text"
                          placeholder="Notas"
                          value={formGasto.notas}
                          onChange={(e) => setFormGasto({ ...formGasto, notas: e.target.value })}
                        />
                        <select value={gastoProveedorId} onChange={(e) => setGastoProveedorId(e.target.value)}>
                          <option value="">Sin proveedor (opcional)</option>
                          {filtrarProveedoresPorRol(datosGlobales[centroGastosActivo]?.proveedores || []).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.nombre}
                            </option>
                          ))}
                        </select>
                        <p className="sub-label">Factura</p>
                        <FileDropzone files={gastoFactura} onChange={setGastoFactura} maxFiles={1} accept="image/*,.pdf" />
                        <p className="sub-label">Comprobante de pago</p>
                        <FileDropzone files={gastoComprobante} onChange={setGastoComprobante} maxFiles={1} accept="image/*,.pdf" />
                        <button className="btn-enviar" type="submit">
                          + Agregar gasto
                        </button>
                      </form>
                    )}

                    {cargandoDatosGlobales ? (
                      <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>Cargando gastos...</p>
          </div>
                    ) : (
                      (() => {
                        const listaCentro = (datosGlobales[centroGastosActivo]?.gastos || []).filter(
                          (g) => !esOps || g.tipo === "operaciones"
                        );
                        const totalAnio = listaCentro
                          .filter((g) => fechaLocal(g.fecha).getFullYear() === anioGastosCentro)
                          .reduce((s, g) => s + Number(g.monto), 0);
                        return (
                          <>
                            <div className="gastos-total-card">
                              <p className="gastos-total-monto">
                                ${totalAnio.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                              </p>
                              <p className="gastos-total-lbl">
                                Total en {centroGastosActivo} · {anioGastosCentro}
                              </p>
                            </div>

                            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
                              <select
                                className="ticket-admin-select"
                                value={anioGastosCentro}
                                onChange={(e) => setAnioGastosCentro(Number(e.target.value))}
                              >
                                {aniosConDatos(listaCentro).map((a) => (
                                  <option key={a} value={a}>
                                    {a}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {renderBarrasPorCentro(
                              `💸 Gastos por mes · ${centroGastosActivo} (${anioGastosCentro})`,
                              gastosPorMes(listaCentro, anioGastosCentro),
                              "#F07E3A"
                            )}
                            {renderBarrasPorCentro(
                              `📅 Comparativo anual · ${centroGastosActivo}`,
                              gastosPorAnio(listaCentro),
                              "#185FA5"
                            )}

                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                              <p className="panel-section-label" style={{ margin: 0 }}>
                                Historial en {centroGastosActivo} ({listaCentro.length})
                              </p>
                              <button
                                className="btn-exportar"
                                onClick={() =>
                                  exportarExcel(
                                    `gastos-${centroGastosActivo}`,
                                    listaCentro.map((g) => ({
                                      Departamento: g.tipo === "admin" ? "Admin" : g.tipo === "operaciones" ? "Operaciones" : g.tipo || "",
                                      Concepto: g.concepto,
                                      Categoria: g.categoria || "",
                                      Monto: g.monto,
                                      Fecha: g.fecha,
                                    }))
                                  )
                                }
                              >
                                📥 Excel
                              </button>
                            </div>
                            {listaCentro.length === 0 ? (
                              <div className="empty-card">Sin gastos registrados en este centro</div>
                            ) : (
                              listaCentro.map((g) => (
                                <div className="item-card" key={g.id}>
                                  <div className="item-card-info">
                                    <p className="item-card-titulo">{g.concepto}</p>
                                    <p className="item-card-sub">
                                      {(rol === "superadmin" || rol === "gerente") && (
                                        <>{g.tipo === "admin" ? "🧑‍💼 Admin" : "🔧 Operaciones"} · </>
                                      )}
                                      {g.categoria || "—"} · {fechaLocal(g.fecha).toLocaleDateString("es-MX")}
                                    </p>
                                    {g.notas && <p className="item-card-extra">{g.notas}</p>}
                                    {(g.factura_url || g.comprobante_pago_url) && (
                                      <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                                        {g.factura_url && (
                                          <button
                                            type="button"
                                            onClick={() => abrirComprobante(g.factura_url!)}
                                            disabled={abriendoArchivoUrl === g.factura_url}
                                            style={{ fontSize: 11, color: "#185FA5", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                                          >
                                            {abriendoArchivoUrl === g.factura_url ? "Abriendo…" : "📎 Factura"}
                                          </button>
                                        )}
                                        {g.comprobante_pago_url && (
                                          <button
                                            type="button"
                                            onClick={() => abrirComprobante(g.comprobante_pago_url!)}
                                            disabled={abriendoArchivoUrl === g.comprobante_pago_url}
                                            style={{ fontSize: 11, color: "#185FA5", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                                          >
                                            {abriendoArchivoUrl === g.comprobante_pago_url ? "Abriendo…" : "🧾 Comprobante de pago"}
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  <div style={{ textAlign: "right" }}>
                                    <p className="item-card-monto">
                                      ${Number(g.monto).toLocaleString("es-MX")}
                                    </p>
                                    {esOps && (
                                      <button
                                        className="tel-borrar-btn"
                                        onClick={() => borrarGasto(g.id, centroGastosActivo)}
                                      >
                                        🗑
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))
                            )}
                          </>
                        );
                      })()
                    )}
                  </>
                )}

                {(rol === "sistemas" || (rol === "superadmin" || rol === "gerente")) && (
                  <>
                    <p className="panel-section-label" style={{ marginTop: 24 }}>
                      🖥️ Gastos de sistemas (todos los centros)
                    </p>
                    <div className="gastos-total-card">
                      <p className="gastos-total-monto">
                        $
                        {gastosSistemas
                          .reduce((s, g) => s + Number(g.monto), 0)
                          .toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                      </p>
                      <p className="gastos-total-lbl">Total de gastos de sistemas (todos los centros)</p>
                    </div>

                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
                      <select
                        className="ticket-admin-select"
                        value={anioGastosSistemas}
                        onChange={(e) => setAnioGastosSistemas(Number(e.target.value))}
                      >
                        {aniosConDatos(gastosSistemas).map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>
                    {renderBarrasPorCentro(
                      `🖥️ Gastos de sistemas por mes (${anioGastosSistemas})`,
                      gastosPorMes(gastosSistemas, anioGastosSistemas),
                      "#0F6E56"
                    )}

                    <p className="panel-section-label" style={{ marginTop: 8 }}>
                      Registrar gasto de sistemas
                    </p>
                    <form className="form-card" onSubmit={agregarGasto}>
                      <p className="sub-label">Centro al que pertenece este gasto</p>
                      <select value={formGastoCentro} onChange={(e) => setFormGastoCentro(e.target.value)}>
                        <option value="">Selecciona un centro</option>
                        {centrosDisponibles.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <div className="tel-form-grid">
                        <input
                          placeholder="Concepto"
                          value={formGasto.concepto}
                          onChange={(e) => setFormGasto({ ...formGasto, concepto: e.target.value })}
                        />
                        <input
                          placeholder="Categoría (ej. Equipo, Licencias)"
                          value={formGasto.categoria}
                          onChange={(e) => setFormGasto({ ...formGasto, categoria: e.target.value })}
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Monto"
                          value={formGasto.monto}
                          onChange={(e) => setFormGasto({ ...formGasto, monto: e.target.value })}
                        />
                        <input
                          type="date"
                          value={formGasto.fecha}
                          onChange={(e) => setFormGasto({ ...formGasto, fecha: e.target.value })}
                        />
                      </div>
                      <input
                        type="text"
                        placeholder="Notas"
                        value={formGasto.notas}
                        onChange={(e) => setFormGasto({ ...formGasto, notas: e.target.value })}
                      />
                      <select value={gastoProveedorId} onChange={(e) => setGastoProveedorId(e.target.value)}>
                        <option value="">Sin proveedor (opcional)</option>
                        {filtrarProveedoresPorRol(datosGlobales[formGastoCentro]?.proveedores || []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre}
                          </option>
                        ))}
                      </select>
                      <p className="sub-label">Factura</p>
                      <FileDropzone files={gastoFactura} onChange={setGastoFactura} maxFiles={1} accept="image/*,.pdf" />
                      <p className="sub-label">Comprobante de pago</p>
                      <FileDropzone files={gastoComprobante} onChange={setGastoComprobante} maxFiles={1} accept="image/*,.pdf" />
                      <button className="btn-enviar" type="submit">
                        + Agregar gasto
                      </button>
                    </form>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                      <p className="panel-section-label" style={{ margin: 0 }}>
                        Historial ({gastosSistemas.length})
                      </p>
                      <button
                        className="btn-exportar"
                        onClick={() => {
                          const porCentroExport: Record<string, Record<string, any>[]> = {};
                          gastosSistemas.forEach((g) => {
                            const key = g.centro || "Sin centro";
                            if (!porCentroExport[key]) porCentroExport[key] = [];
                            porCentroExport[key].push({
                              Concepto: g.concepto,
                              Categoria: g.categoria || "",
                              Monto: g.monto,
                              Fecha: g.fecha,
                            });
                          });
                          exportarExcelPorCentro("gastos-sistemas", porCentroExport);
                        }}
                      >
                        📥 Excel
                      </button>
                    </div>
                    {gastosSistemas.length === 0 ? (
                      <div className="empty-card">Sin gastos de sistemas registrados</div>
                    ) : (
                      gastosSistemas.map((g) => (
                        <div className="item-card" key={g.id}>
                          <div className="item-card-info">
                            <p className="item-card-titulo">{g.concepto}</p>
                            <p className="item-card-sub">
                              🏢 {g.centro} · {g.categoria || "—"} ·{" "}
                              {fechaLocal(g.fecha).toLocaleDateString("es-MX")}
                            </p>
                            {g.notas && <p className="item-card-extra">{g.notas}</p>}
                            {(g.factura_url || g.comprobante_pago_url) && (
                              <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                                {g.factura_url && (
                                  <button
                                    type="button"
                                    onClick={() => abrirComprobante(g.factura_url!)}
                                    disabled={abriendoArchivoUrl === g.factura_url}
                                    style={{ fontSize: 11, color: "#185FA5", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                                  >
                                    {abriendoArchivoUrl === g.factura_url ? "Abriendo…" : "📎 Factura"}
                                  </button>
                                )}
                                {g.comprobante_pago_url && (
                                  <button
                                    type="button"
                                    onClick={() => abrirComprobante(g.comprobante_pago_url!)}
                                    disabled={abriendoArchivoUrl === g.comprobante_pago_url}
                                    style={{ fontSize: 11, color: "#185FA5", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                                  >
                                    {abriendoArchivoUrl === g.comprobante_pago_url ? "Abriendo…" : "🧾 Comprobante de pago"}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <p className="item-card-monto">
                              ${Number(g.monto).toLocaleString("es-MX")}
                            </p>
                            <button className="tel-borrar-btn" onClick={() => borrarGasto(g.id)}>
                              🗑
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </>
                )}
                  </>
                ) : (
                  <>
                    <div className="gastos-total-card">
                      <p className="gastos-total-monto">
                        ${totalGastos.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                      </p>
                      <p className="gastos-total-lbl">Total registrado en {centro}</p>
                    </div>

                    <p className="panel-section-label" style={{ marginTop: 8 }}>
                      Registrar gasto
                    </p>
                    <form className="form-card" onSubmit={agregarGasto}>
                      <div className="tel-form-grid">
                        <input
                          placeholder="Concepto"
                          value={formGasto.concepto}
                          onChange={(e) => setFormGasto({ ...formGasto, concepto: e.target.value })}
                        />
                        <input
                          placeholder="Categoría (ej. Renta, Servicios)"
                          value={formGasto.categoria}
                          onChange={(e) => setFormGasto({ ...formGasto, categoria: e.target.value })}
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Monto"
                          value={formGasto.monto}
                          onChange={(e) => setFormGasto({ ...formGasto, monto: e.target.value })}
                        />
                        <input
                          type="date"
                          value={formGasto.fecha}
                          onChange={(e) => setFormGasto({ ...formGasto, fecha: e.target.value })}
                        />
                      </div>
                      <input
                        type="text"
                        placeholder="Notas"
                        value={formGasto.notas}
                        onChange={(e) => setFormGasto({ ...formGasto, notas: e.target.value })}
                      />
                      <select value={gastoProveedorId} onChange={(e) => setGastoProveedorId(e.target.value)}>
                        <option value="">Sin proveedor (opcional)</option>
                        {filtrarProveedoresPorRol(proveedores).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre}
                          </option>
                        ))}
                      </select>
                      <p className="sub-label">Factura</p>
                      <FileDropzone files={gastoFactura} onChange={setGastoFactura} maxFiles={1} accept="image/*,.pdf" />
                      <p className="sub-label">Comprobante de pago</p>
                      <FileDropzone files={gastoComprobante} onChange={setGastoComprobante} maxFiles={1} accept="image/*,.pdf" />
                      <button className="btn-enviar" type="submit">
                        + Agregar gasto
                      </button>
                    </form>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                      <p className="panel-section-label" style={{ margin: 0 }}>
                        Historial ({gastos.length})
                      </p>
                      <button
                        className="btn-exportar"
                        onClick={() =>
                          exportarExcel(
                            `gastos-${centro}`,
                            gastos.map((g) => ({
                              Concepto: g.concepto,
                              Categoria: g.categoria || "",
                              Monto: g.monto,
                              Fecha: g.fecha,
                            }))
                          )
                        }
                      >
                        📥 Excel
                      </button>
                    </div>
                    {gastos.length === 0 ? (
                      <div className="empty-card">Sin gastos registrados</div>
                    ) : (
                      gastos.map((g) => (
                        <div className="item-card" key={g.id}>
                          <div className="item-card-info">
                            <p className="item-card-titulo">{g.concepto}</p>
                            <p className="item-card-sub">
                              {g.categoria || "—"} · {fechaLocal(g.fecha).toLocaleDateString("es-MX")}
                            </p>
                            {g.notas && <p className="item-card-extra">{g.notas}</p>}
                            {(g.factura_url || g.comprobante_pago_url) && (
                              <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                                {g.factura_url && (
                                  <button
                                    type="button"
                                    onClick={() => abrirComprobante(g.factura_url!)}
                                    disabled={abriendoArchivoUrl === g.factura_url}
                                    style={{ fontSize: 11, color: "#185FA5", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                                  >
                                    {abriendoArchivoUrl === g.factura_url ? "Abriendo…" : "📎 Factura"}
                                  </button>
                                )}
                                {g.comprobante_pago_url && (
                                  <button
                                    type="button"
                                    onClick={() => abrirComprobante(g.comprobante_pago_url!)}
                                    disabled={abriendoArchivoUrl === g.comprobante_pago_url}
                                    style={{ fontSize: 11, color: "#185FA5", background: "none", border: "none", padding: 0, cursor: "pointer" }}
                                  >
                                    {abriendoArchivoUrl === g.comprobante_pago_url ? "Abriendo…" : "🧾 Comprobante de pago"}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <p className="item-card-monto">
                              ${Number(g.monto).toLocaleString("es-MX")}
                            </p>
                            <button className="tel-borrar-btn" onClick={() => borrarGasto(g.id)}>
                              🗑
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </>
                )}
              </>
            )}

            {/* ---------------- PROSPECTOS ---------------- */}
            {tab === "prospectos" && (
              <>
                <p className="panel-section-label">Registrar prospecto</p>
                <form className="form-card" onSubmit={agregarProspecto}>
                  <div className="tel-form-grid">
                    <input
                      placeholder="Nombre"
                      value={formProspecto.nombre}
                      onChange={(e) => setFormProspecto({ ...formProspecto, nombre: e.target.value })}
                    />
                    <input
                      placeholder="Teléfono"
                      value={formProspecto.telefono}
                      onChange={(e) => setFormProspecto({ ...formProspecto, telefono: e.target.value })}
                    />
                    <input
                      placeholder="Correo"
                      value={formProspecto.email}
                      onChange={(e) => setFormProspecto({ ...formProspecto, email: e.target.value })}
                    />
                    <input
                      placeholder="Interés (ej. oficina 2 personas)"
                      value={formProspecto.interes}
                      onChange={(e) => setFormProspecto({ ...formProspecto, interes: e.target.value })}
                    />
                    <input
                      placeholder="Empresa"
                      value={formProspecto.empresa}
                      onChange={(e) => setFormProspecto({ ...formProspecto, empresa: e.target.value })}
                    />
                    <input
                      placeholder="RFC"
                      value={formProspecto.rfc}
                      onChange={(e) => setFormProspecto({ ...formProspecto, rfc: e.target.value })}
                    />
                    <select
                      value={formProspecto.medio}
                      onChange={(e) => setFormProspecto({ ...formProspecto, medio: e.target.value })}
                    >
                      <option value="" hidden>
                        Medio de contacto
                      </option>
                      {MEDIOS_PROSPECTO.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <select
                      value={formProspecto.centroInteres}
                      onChange={(e) => setFormProspecto({ ...formProspecto, centroInteres: e.target.value })}
                    >
                      <option value="" hidden>
                    Centro de interés
                  </option>
                      {centrosDisponibles.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    placeholder="Notas"
                    value={formProspecto.notas}
                    onChange={(e) => setFormProspecto({ ...formProspecto, notas: e.target.value })}
                  />
                  <button className="btn-enviar" type="submit">
                    + Agregar prospecto
                  </button>
                </form>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                  <p className="panel-section-label" style={{ margin: 0 }}>
                    Todos los prospectos ({prospectos.length})
                  </p>
                  <button
                    className="btn-exportar"
                    onClick={() =>
                      exportarExcel(
                        "prospectos",
                        prospectos.map((p) => ({
                          Nombre: p.nombre,
                          Telefono: p.telefono || "",
                          Email: p.email || "",
                          Empresa: p.empresa || "",
                          RFC: p.rfc || "",
                          DiaPago: p.dia_pago ?? "",
                          Interes: p.interes || "",
                          Medio: p.medio || "",
                          Centro: p.centro || "",
                          Estado: p.estado,
                          "Motivo perdido": p.comentario_perdido || "",
                          Notas: p.notas || "",
                        }))
                      )
                    }
                  >
                    📥 Excel
                  </button>
                </div>
                {prospectos.length === 0 ? (
                  <div className="empty-card">Sin prospectos registrados</div>
                ) : (
                  (() => {
                    const meses = [
                      "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
                      "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
                    ];
                    const porMes: Record<string, Prospecto[]> = {};
                    prospectos.forEach((p) => {
                      const d = new Date(p.created_at);
                      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
                      if (!porMes[key]) porMes[key] = [];
                      porMes[key].push(p);
                    });
                    const mesesOrdenados = Object.keys(porMes).sort().reverse();

                    return mesesOrdenados.map((mesKey) => {
                      const [anio, mesNum] = mesKey.split("-");
                      const lista = [...porMes[mesKey]].sort((a, b) => {
                        const interesCmp = (a.interes || "").localeCompare(b.interes || "");
                        if (interesCmp !== 0) return interesCmp;
                        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
                      });
                      return (
                        <div key={mesKey}>
                          <p className="panel-section-label" style={{ marginTop: 12 }}>
                            📅 {meses[Number(mesNum) - 1]} {anio} ({lista.length})
                          </p>
                          {lista.map((p) => {
                            const est = ESTADOS_PROSPECTO[p.estado] || ESTADOS_PROSPECTO.nuevo;
                            return (
                              <div className="item-card" key={p.id} style={{ marginBottom: 8 }}>
                                <div className="item-card-info">
                                  <p className="item-card-titulo">{p.nombre}</p>
                                  <p className="item-card-sub">
                                    {p.telefono || ""} {p.email ? `· ${p.email}` : ""}
                                  </p>
                                  <p className="item-card-extra">
                                    🏢 {p.centro || "—"} {p.medio ? `· 📞 ${p.medio}` : ""}
                                  </p>
                                  {p.empresa && <p className="item-card-extra">🏬 {p.empresa}</p>}
                                  {p.interes && <p className="item-card-extra">Interés: {p.interes}</p>}
                                  {p.estado === "perdido" && p.comentario_perdido && (
                                    <p className="item-card-extra" style={{ color: "#A32D2D" }}>
                                      ❌ {p.comentario_perdido}
                                    </p>
                                  )}
                                  <p className="item-card-extra" style={{ color: "#aaa" }}>
                                    {new Date(p.created_at).toLocaleDateString("es-MX")}
                                  </p>
                                </div>
                                <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                                  <select
                                    className="estado-select-prospecto"
                                    style={{ background: est.bg, color: est.color }}
                                    value={p.estado}
                                    onChange={(e) => cambiarEstadoProspecto(p.id, e.target.value)}
                                  >
                                    {Object.entries(ESTADOS_PROSPECTO)
                                      .filter(([k]) => k !== "convertido")
                                      .map(([k, v]) => (
                                        <option key={k} value={k}>
                                          {v.label}
                                        </option>
                                      ))}
                                  </select>
                                  <a
                                    className="tel-borrar-btn"
                                    style={{ color: "#0d1b3e", fontWeight: 600, textDecoration: "none" }}
                                    href={`/registrar-plan?centro=${encodeURIComponent(centro)}&prospectoNombre=${encodeURIComponent(
                                      p.nombre
                                    )}&prospectoTelefono=${encodeURIComponent(p.telefono || "")}&prospectoEmail=${encodeURIComponent(
                                      p.email || ""
                                    )}&prospectoInteres=${encodeURIComponent(p.interes || "")}`}
                                  >
                                    🧾 Cotizar
                                  </a>
                                  <button className="tel-borrar-btn" onClick={() => borrarProspecto(p.id)}>
                                    🗑
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    });
                  })()
                )}
              </>
            )}
          </>
        )}
          </div>
        </>
      )}

      {rechazando && (
        <div className="modal-overlay" onClick={() => setRechazando(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">Rechazar reservación</p>
            <p className="modal-email">
              {rechazando.espacio} · {rechazando.fecha} · {rechazando.hora}
            </p>
            <p className="sub-label" style={{ marginTop: 8 }}>
              Motivo (opcional, el cliente lo verá)
            </p>
            <textarea
              placeholder="Ej. Mantenimiento programado de 8am a 8pm ese día"
              value={motivoRechazo}
              onChange={(e) => setMotivoRechazo(e.target.value)}
            />
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="tel-borrar-btn" onClick={() => setRechazando(null)}>
                Cancelar
              </button>
              <button className="btn-rechazar" onClick={confirmarRechazo}>
                Confirmar rechazo
              </button>
            </div>
          </div>
        </div>
      )}

      {cancelandoCentro && (
        <div className="modal-overlay" onClick={() => setCancelandoCentro(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">Cancelar reservación</p>
            <p className="modal-email">
              {cancelandoCentro.cliente_nombre ? `${cancelandoCentro.cliente_nombre} · ` : ""}
              {cancelandoCentro.espacio} · {cancelandoCentro.fecha} · {cancelandoCentro.hora}
            </p>
            <p className="sub-label" style={{ marginTop: 8 }}>
              Motivo de la cancelación (obligatorio, el cliente lo verá)
            </p>
            <textarea
              placeholder="Ej. El cliente llamó para cancelar porque se le cruzó otra junta"
              value={motivoCancelCentro}
              onChange={(e) => setMotivoCancelCentro(e.target.value)}
            />
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="tel-borrar-btn" onClick={() => setCancelandoCentro(null)}>
                Regresar
              </button>
              <button className="btn-rechazar" onClick={confirmarCancelacionCentro} disabled={guardandoCancelCentro}>
                {guardandoCancelCentro ? "Cancelando..." : "Confirmar cancelación"}
              </button>
            </div>
          </div>
        </div>
      )}

      {rechazandoInvitado && (
        <div className="modal-overlay" onClick={() => setRechazandoInvitado(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">Rechazar solicitud</p>
            <p className="modal-email">
              {rechazandoInvitado.nombre} · {LABEL_TIPO_SOLICITUD[rechazandoInvitado.tipo]}
            </p>
            <p className="sub-label" style={{ marginTop: 8 }}>
              Motivo (opcional, solo para uso interno)
            </p>
            <textarea
              placeholder="Ej. No contestó, ya no le interesa, etc."
              value={motivoRechazoInvitado}
              onChange={(e) => setMotivoRechazoInvitado(e.target.value)}
            />
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="tel-borrar-btn" onClick={() => setRechazandoInvitado(null)}>
                Cancelar
              </button>
              <button className="btn-rechazar" onClick={confirmarRechazoInvitado}>
                Confirmar rechazo
              </button>
            </div>
          </div>
        </div>
      )}

      {mostrarGeneradorDayPass && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!generandoDayPass) setMostrarGeneradorDayPass(false);
          }}
        >
          <div className="daypass-modal-card" onClick={(e) => e.stopPropagation()}>
            {!dayPassGenerado ? (
              <>
                <p className="modal-nombre">Generar Day Pass</p>
                <p className="sub-label">Tipo</p>
                <select
                  value={dayPassForm.tipo}
                  onChange={(e) =>
                    setDayPassForm({ ...dayPassForm, tipo: e.target.value as "coworking" | "oficina_privada" | "working_desk" })
                  }
                >
                  <option value="coworking">Coworking</option>
                  <option value="oficina_privada">Oficina privada</option>
                  <option value="working_desk">Working desk</option>
                </select>
                <p className="sub-label">Nombre de quien lo va a usar</p>
                <input
                  value={dayPassForm.nombre}
                  onChange={(e) => setDayPassForm({ ...dayPassForm, nombre: e.target.value })}
                  placeholder="Nombre completo"
                />
                <p className="sub-label">Teléfono</p>
                <input
                  type="tel"
                  value={dayPassForm.telefono}
                  onChange={(e) => setDayPassForm({ ...dayPassForm, telefono: e.target.value })}
                  placeholder="10 dígitos"
                />
                <p className="sub-label">Correo (opcional — le llega el Day Pass por ahí)</p>
                <input
                  type="email"
                  value={dayPassForm.email}
                  onChange={(e) => setDayPassForm({ ...dayPassForm, email: e.target.value })}
                  placeholder="correo@ejemplo.com"
                />
                <p className="sub-label">Fecha</p>
                <input
                  type="date"
                  value={dayPassForm.fecha}
                  onChange={(e) => setDayPassForm({ ...dayPassForm, fecha: e.target.value })}
                />
                {dayPassPrevioUsado && (
                  <div className="daypass-bloqueo-aviso">
                    ⚠️ Este invitado ya usó un Day Pass el {dayPassPrevioUsado.fecha} (folio NODUS-
                    {String(dayPassPrevioUsado.folio).padStart(3, "0")}). Es una cortesía de un solo uso por
                    persona — no se puede generar otro.
                  </div>
                )}
                {errorDayPass && <p style={{ color: "#A32D2D", fontSize: 13 }}>{errorDayPass}</p>}
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  <button className="tel-borrar-btn" onClick={() => setMostrarGeneradorDayPass(false)} disabled={generandoDayPass}>
                    Cancelar
                  </button>
                  <button className="reservar-btn" onClick={generarDayPass} disabled={generandoDayPass || !!dayPassPrevioUsado}>
                    {generandoDayPass ? "Generando..." : "Generar"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="modal-nombre">Day Pass generado</p>
                <div className="daypass-ticket-wrap">
                  <div className="daypass-ticket-3d">
                    <div className="daypass-ticket daypass-ticket-imprimible">
                      <div className="daypass-main">
                        <div className="daypass-content">
                          <div className="daypass-header">
                            <div className="daypass-brand-wrap">
                              <img src="/images/nodus-icon.png" className="daypass-brand-icon" alt="" />
                              <div>
                                <div className="daypass-brand">NODUS</div>
                                <div className="daypass-brand-sub">Flex Center</div>
                              </div>
                            </div>
                            <span className="daypass-type-badge">{LABEL_TIPO_DAYPASS[dayPassGenerado.tipo]}</span>
                          </div>
                          <p className="daypass-title">Day Pass</p>
                          <p className="daypass-subtitle">
                            Disfruta de trabajar un día en{" "}
                            {dayPassGenerado.tipo === "coworking"
                              ? "nuestro coworking"
                              : dayPassGenerado.tipo === "working_desk"
                                ? "tu working desk"
                                : "tu oficina privada"}
                          </p>
                          <div className="daypass-details">
                            <div className="daypass-detail-item">
                              <span className="daypass-label">Nombre</span>
                              <span className="daypass-value">{dayPassGenerado.nombre}</span>
                            </div>
                            <div className="daypass-detail-item">
                              <span className="daypass-label">Fecha</span>
                              <span className="daypass-value">{dayPassGenerado.fecha}</span>
                            </div>
                            <div className="daypass-detail-item">
                              <span className="daypass-label">Centro</span>
                              <span className="daypass-value">{dayPassGenerado.centro}</span>
                            </div>
                            <div className="daypass-detail-item">
                              <span className="daypass-label">Emite</span>
                              <span className="daypass-value">{dayPassGenerado.emitido_por_nombre || "—"}</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="daypass-perforation" />

                      <div className="daypass-stub">
                        <div className="daypass-barcode-wrap">
                          {dayPassQR ? (
                            <img src={dayPassQR} className="daypass-qr" alt="Código QR del Day Pass" />
                          ) : (
                            <div className="daypass-barcode" />
                          )}
                          <p className="daypass-barcode-id">
                            NODUS-{String(dayPassGenerado.folio).padStart(3, "0")}
                          </p>
                        </div>
                        <div className="daypass-admit">
                          <p className="daypass-admit-label">Folio</p>
                          <p className="daypass-admit-num">{String(dayPassGenerado.folio).padStart(3, "0")}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {dayPassCorreoEstado === "enviado" && (
                  <p style={{ fontSize: 12, color: "#0F6E56", textAlign: "center", margin: "4px 0 0", fontWeight: 600 }}>
                    📧 Se envió a {dayPassForm.email}
                  </p>
                )}
                {dayPassCorreoEstado === "error" && (
                  <p style={{ fontSize: 12, color: "#A32D2D", textAlign: "center", margin: "4px 0 0", fontWeight: 600 }}>
                    ⚠️ No se pudo enviar el correo a {dayPassForm.email}: mándalo por WhatsApp o descarga el PDF.
                  </p>
                )}
                <div style={{ display: "flex", gap: 8, marginTop: 4, flexWrap: "wrap", alignItems: "center" }}>
                  <button className="tel-borrar-btn" onClick={() => setMostrarGeneradorDayPass(false)}>
                    Cerrar
                  </button>
                  <button className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }} onClick={descargarDayPass}>
                    📄 Descargar PDF
                  </button>
                  {whatsappDayPass() ? (
                    <a className="reservar-btn" href={whatsappDayPass()} target="_blank" rel="noopener noreferrer" style={{ textAlign: "center", textDecoration: "none" }}>
                      💬 Enviar por WhatsApp
                    </a>
                  ) : (
                    <span style={{ fontSize: 12, color: "#888" }}>Sin teléfono válido para WhatsApp</span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {manualDayPass && (
        <div className="modal-overlay" onClick={() => setManualDayPass(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">Registrar llegada manual</p>
            <p style={{ fontSize: 13, color: "#666", margin: "4px 0 10px" }}>Escribe el folio que trae el invitado en su pase (por ejemplo NODUS-019 o 19).</p>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                placeholder="Folio"
                value={manualDayPass.folio}
                onChange={(e) => setManualDayPass({ folio: e.target.value, pase: null, buscado: false })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") buscarDayPassPorFolio(manualDayPass.folio);
                }}
              />
              <button className="reservar-btn" style={{ width: "auto" }} onClick={() => buscarDayPassPorFolio(manualDayPass.folio)}>
                Buscar
              </button>
            </div>
            {manualDayPass.buscado && !manualDayPass.pase && (
              <p style={{ fontSize: 13, color: "#A32D2D", margin: "10px 0 0" }}>No encontré ese folio entre los Day Passes recientes de {centro}.</p>
            )}
            {manualDayPass.pase &&
              (() => {
                const dp = manualDayPass.pase;
                const hoyDp = hoyMexicoISO();
                return (
                  <div className="form-card" style={{ marginTop: 10 }}>
                    <p style={{ margin: 0, fontWeight: 700 }}>
                      #{String(dp.folio).padStart(3, "0")} · {dp.nombre}
                    </p>
                    <p style={{ margin: "2px 0 8px", fontSize: 12, color: "#888" }}>
                      {LABEL_TIPO_DAYPASS[dp.tipo]} · válido el {dp.fecha}
                    </p>
                    {dp.usado ? (
                      <p style={{ margin: 0, fontSize: 13, color: "#A32D2D" }}>
                        ⚠️ Ya se usó{dp.aceptado_por_nombre ? ` (lo registró ${dp.aceptado_por_nombre})` : ""}: no se puede volver a usar.
                      </p>
                    ) : dp.fecha !== hoyDp ? (
                      <p style={{ margin: 0, fontSize: 13, color: "#854F0B" }}>
                        ⚠️ Este pase es para el {dp.fecha}: {dp.fecha < hoyDp ? "ya venció" : "todavía no aplica"}.
                      </p>
                    ) : (
                      <button
                        className="btn-aceptar"
                        disabled={registrandoDayPass === dp.id}
                        onClick={async () => {
                          await registrarLlegadaDayPass(dp, true);
                          setManualDayPass(null);
                        }}
                      >
                        {registrandoDayPass === dp.id ? "Registrando..." : "✓ Registrar llegada"}
                      </button>
                    )}
                  </div>
                );
              })()}
            <button className="tel-borrar-btn" style={{ marginTop: 10 }} onClick={() => setManualDayPass(null)}>
              Cerrar
            </button>
          </div>
        </div>
      )}

      {prospectoPerdiendo && (
        <div
          className="modal-overlay"
          onClick={() => {
            setProspectoPerdiendo(null);
            setComentarioPerdido("");
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">Marcar como Perdido</p>
            <p className="modal-email">{prospectoPerdiendo.nombre}</p>
            <p className="sub-label" style={{ marginTop: 8 }}>
              ¿Por qué se perdió este prospecto o por qué ya no se le dio seguimiento?
            </p>
            <textarea
              autoFocus
              placeholder="Ej. Ya no contestó llamadas ni mensajes"
              value={comentarioPerdido}
              onChange={(e) => setComentarioPerdido(e.target.value)}
            />
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button
                className="tel-borrar-btn"
                onClick={() => {
                  setProspectoPerdiendo(null);
                  setComentarioPerdido("");
                }}
              >
                Cancelar
              </button>
              <button className="btn-rechazar" onClick={confirmarProspectoPerdido}>
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmacion && (
        <div className="modal-overlay" onClick={() => confirmacion.responder(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">{confirmacion.titulo}</p>
            <p className="sub-label" style={{ marginTop: 8 }}>
              {confirmacion.mensaje}
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="tel-borrar-btn" onClick={() => confirmacion.responder(false)}>
                Cancelar
              </button>
              <button className="btn-aceptar" onClick={() => confirmacion.responder(true)}>
                {confirmacion.boton}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
