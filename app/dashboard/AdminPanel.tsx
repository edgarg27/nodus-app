"use client";

import { soltarDispositivoNativo } from "@/lib/appNativa";
import AvisoContratoVentas from "./AvisoContratoVentas";
import AvisosPush from "@/app/components/AvisosPush";
import BannerAnioNuevo from "@/app/components/BannerAnioNuevo";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { pedirLinkFirmado } from "@/lib/storage";
import { exportarExcel } from "@/lib/exportExcel";
import { CarruselDestacados, fetchBannersPromocionales, type BannerDestacado } from "@/app/components/CarruselBanners";
import { CENTROS_POR_ROL, esSuperadmin, labelRol } from "@/lib/roles";
import { contarPorAtender, revisaActividades } from "@/lib/actividadesCentro";
import { rolPuede } from "@/lib/permisosApi";
import {
  CAMPOS_DOMICILIO_FISCAL,
  DOMICILIO_FISCAL_VACIO,
  REGIMENES_FISCALES,
  USOS_CFDI,
  USO_CFDI_DEFAULT,
  avisosDatosFiscales,
  domicilioDePerfil,
  normalizarRfc,
  textoDomicilioFiscal,
  usosParaTipo,
  type CampoDomicilioFiscal,
} from "@/lib/datosFiscales";
import { MAXIMO_CORREOS_EXTRA, correosExtraDe } from "@/lib/correosFactura";
import { METODOS_PAGO, textoPagoHabitual } from "@/lib/pagoHabitual";
import { FORMAS_PAGO_SAT } from "@/lib/formasPagoSat";
import { AVISOS_POR_ROL, AVISOS_PROPIOS, avisoEsParaRol } from "@/lib/avisosPorRol";
import { espaciosDeClientes } from "@/lib/coworking";
import { cambiarCentroActivo } from "@/lib/cambiarCentro";
import { urlDeAviso } from "@/lib/urlDeAviso";
import AnexosZora, {
  ANEXOS_VACIOS,
  guardarAnexos,
  hayAnexos,
  validarAnexos,
  type Anexos,
  type Oficina as OficinaAnexo,
  type ResultadoAnexos,
} from "@/app/alta-cliente/AnexosZora";
import Link from "next/link";

// Cuentas de superadmin/gerente a las que el encabezado saluda con "Bienvenida"
// (no guardamos el género en el perfil; las demás dicen "Bienvenido").
const CORREOS_BIENVENIDA = ["mflores@nodusbc.mx"];

// Cuentas admin de un solo centro que son de una persona (no del equipo): se les saluda por su
// nombre en vez de "Bienvenida, Equipo …".
const CUENTAS_ADMIN_PERSONALES = ["administracion_stadium@nodusbc.mx"];

type Cliente = {
  id: string;
  numero_usuario?: string | null;
  nombre: string;
  email: string;
  centro: string | null;
  ciudad: string | null;
  rfc: string | null;
  numero_oficina: string | null;
  tipo_oficina: string | null;
  activo: boolean | null;
  empresa: string | null;
  telefono: string | null;
  ocupantes_oficina: string | null;
  notas?: string | null;
  dia_pago?: number | null;
  nombre_fiscal?: string | null;
  regimen_fiscal?: string | null;
  cp_fiscal?: string | null;
  uso_cfdi?: string | null;
  correos_factura?: string[] | null;
  metodo_pago_habitual?: string | null;
  forma_pago_habitual?: string | null;
} & Partial<Record<CampoDomicilioFiscal, string | null>>;

// Ticket de conexión en el detalle del cliente: oculto mientras se define cómo quedará Vouchers.
const MOSTRAR_VOUCHER_CLIENTE = false;

// Centros que se pueden asignar a un cliente al editarlo (mismos que usa el
// resto de la app).
const CENTROS_CLIENTE = ["Bosques", "Punto 45", "San Telmo", "Puerta Bajío Piso 2", "Puerta Bajío Piso 8", "Stadium", "ILEVA"];

type Factura = {
  id: string;
  folio: string;
  concepto: string;
  monto: number;
  fecha_vencimiento: string;
  estado: string;
  // Origen: 'facturapi_auto' = timbrada por la app; 'cfdi_import' = CFDI subido a mano (ZORA).
  fuente?: string | null;
};

type Voucher = {
  id: string;
  codigo: string;
  folio: string;
  centro: string | null;
  created_at: string;
  duracion_minutos: number | null;
  expira_en: string | null;
};

type Notificacion = { id: string; tipo: string; centro: string | null; categoria: string | null; mensaje: string; leida: boolean; created_at: string };

// Etiqueta para lo que se subió a mano (migración ZORA) y no se generó desde la app.
const ESTILO_TAG_MANUAL = {
  display: "inline-block",
  marginTop: 4,
  fontSize: 11,
  fontWeight: 600,
  color: "#854F0B",
  background: "#FAEEDA",
  borderRadius: 6,
  padding: "2px 7px",
} as const;
const TEXTO_SUBIDO_MANUAL = "⬆ Subido a mano · no se generó desde la app";
// Las facturas con estas fuentes se trajeron de fuera (no las timbró la app).
const FUENTES_FACTURA_MANUAL = ["cfdi_import", "contpaq", "portal_sat"];

const ESTATUS_CONTRATO_LABEL: Record<string, { label: string; bg: string; color: string }> = {
  pre_aprobado: { label: "⏳ Pre-aprobado", bg: "#FAEEDA", color: "#854F0B" },
  vigente: { label: "✓ Activo", bg: "#E1F5EE", color: "#0F6E56" },
  rechazado: { label: "✗ Rechazado", bg: "#FCEBEB", color: "#A32D2D" },
  inactivo_debe: { label: "⚠️ Inactivo · debe", bg: "#FCEBEB", color: "#A32D2D" },
  inactivo_pagado: { label: "✓ Inactivo · pagado", bg: "#F0F0F0", color: "#555" },
};

type ContratoResumen = {
  id: string;
  fecha_inicio: string;
  fecha_vencimiento: string;
  renta_mensual: number;
  estatus: string | null;
  archivo_url: string | null;
  oficina_id: string | null;
  paquete_id: string | null;
  // Origen: 'app' = generado desde la app; 'zora_import' = contrato subido a mano (ZORA).
  fuente?: string | null;
  // Resueltos aparte (oficinas / paquetes) para mostrar qué renta.
  espacio?: string | null;
  paquete?: string | null;
};

type Resumen = {
  totalClientes: number;
  facturasPendientes: number;
  facturasVencidas: number;
  montoVencido: number;
  comprobantesRevisar: number;
  solicitudesInvitados: number;
  solicitudesClientes: number;
  reservacionesPendientes: number;
  toursPendientes: number;
  ticketsAbiertos: number;
  ticketsUrgentes: number;
  oficinasTotal: number;
  oficinasOcupadas: number;
  contratosPorVencer: number;
  eventosProximos: number;
};

// Mismos colores que ya usa /tickets para la urgencia.
const URGENCIA_INFO: Record<string, { label: string; color: string; bg: string }> = {
  urgente: { label: "🔴 Urgente", color: "#A32D2D", bg: "#FCEBEB" },
  media: { label: "🟡 Media", color: "#8A6D00", bg: "#FEF6D8" },
  baja: { label: "🟢 No urgente", color: "#0F6E56", bg: "#E1F5EE" },
};

export default function AdminPanel({
  nombre,
  rol,
  centro,
  resumen,
  clientesIniciales,
  numeroUsuario = null,
  correo = null,
}: {
  nombre: string;
  rol: string;
  centro: string | null;
  resumen: Resumen;
  clientesIniciales: Cliente[];
  // N.º de usuario (N-1234): con él también se inicia sesión y se recupera
  // la contraseña; se muestra en el menú de la cuenta.
  numeroUsuario?: string | null;
  // Correo de la cuenta: decide "Bienvenida" o "Bienvenido" del superadmin/gerente.
  correo?: string | null;
}) {
  const router = useRouter();
  const supabase = createClient();

  const [tab, setTab] = useState<"admin" | "clientes">("admin");
  // Admin/superadmin/gerente: el resumen ("Por atender" + "Resumen del
  // centro") sigue siendo lo principal; con la flecha de a un lado se
  // cambia a los banners (los mismos que ve el cliente) y se regresa.
  // Es un carrusel que da la vuelta: [banners, pendientes, banners,
  // pendientes] arrancando en la posición 1; al llegar a una copia de la
  // orilla (0 o 3) se brinca sin animación a la original (2 o 1), así
  // ambas flechas siempre deslizan hacia su lado.
  const [posResumen, setPosResumen] = useState(1);
  const [animandoResumen, setAnimandoResumen] = useState(false);
  // Centros que lleva esta admin (más de uno solo si está en centros_permitidos).
  // null mientras carga: así el saludo no enseña "Equipo ..." y luego cambia al nombre.
  const [centrosAdmin, setCentrosAdmin] = useState<string[] | null>(null);
  const moviendoResumen = useRef(false);

  function moverResumen(dir: -1 | 1) {
    if (moviendoResumen.current) return;
    moviendoResumen.current = true;
    setAnimandoResumen(true);
    setPosResumen((p) => p + dir);
  }

  // Deslizador con flechitas a los lados: lo principal del panel (el
  // resumen de admin, los últimos tickets de Sistemas) ↔ los banners.
  // Es una función que devuelve JSX, no un componente, para que no se
  // re-monte en cada render (ver la nota de "Fila" en el resumen).
  function deslizadorConBanners(panelPrincipal: React.ReactNode) {
    const panelBanners = (
      <div className="resumen-panel-banners">
        <p className="panel-section-label">Banners</p>
        <div style={{ maxWidth: 700, width: "100%", margin: "8px auto 0" }}>
          <CarruselDestacados banners={[...bannersPromo, ...bannersLogros]} />
        </div>
      </div>
    );
    return (
      <div className="resumen-deslizable">
        <button type="button" className="resumen-flecha" onClick={() => moverResumen(-1)} aria-label="Anterior" title="Anterior">
          ‹
        </button>
        <div className="resumen-ventana">
          <div
            className="resumen-pista"
            style={{
              transform: `translateX(-${posResumen * 100}%)`,
              transition: animandoResumen ? "transform 0.5s cubic-bezier(0.4, 0, 0.2, 1)" : "none",
            }}
            onTransitionEnd={finMovimientoResumen}
          >
            {[panelBanners, panelPrincipal, panelBanners, panelPrincipal].map((panel, i) => (
              <div className="resumen-panel" key={i} aria-hidden={i !== posResumen}>
                {panel}
              </div>
            ))}
          </div>
        </div>
        <button type="button" className="resumen-flecha" onClick={() => moverResumen(1)} aria-label="Siguiente" title="Siguiente">
          ›
        </button>
      </div>
    );
  }

  function finMovimientoResumen(e: React.TransitionEvent<HTMLDivElement>) {
    // Las transiciones de adentro (puntitos del carrusel, etc.) también
    // burbujean hasta aquí: solo cuenta la de la pista.
    if (e.target !== e.currentTarget) return;
    setAnimandoResumen(false);
    setPosResumen((p) => (p === 0 ? 2 : p === 3 ? 1 : p));
    moviendoResumen.current = false;
  }
  const [busqueda, setBusqueda] = useState("");
  const [clientes, setClientes] = useState<Cliente[]>(clientesIniciales);
  const [clienteSeleccionado, setClienteSeleccionado] = useState<Cliente | null>(null);
  const [facturasCliente, setFacturasCliente] = useState<Factura[]>([]);
  const [loadingDetalle, setLoadingDetalle] = useState(false);
  const [abriendoArchivoId, setAbriendoArchivoId] = useState<string | null>(null);

  async function abrirArchivoContrato(id: string, archivoUrl: string) {
    setAbriendoArchivoId(id);
    const { url, error: signErr } = await pedirLinkFirmado(archivoUrl);
    setAbriendoArchivoId(null);
    if (!url) {
      alert("No se pudo abrir el archivo: " + (signErr || "intenta de nuevo"));
      return;
    }
    window.open(url, "_blank");
  }
  const [vouchersCliente, setVouchersCliente] = useState<Voucher[]>([]);
  const [contratosCliente, setContratosCliente] = useState<ContratoResumen[]>([]);

  // Anexar historial de ZORA desde el modal de "Editar cliente": facturas (CFDI ya
  // timbrados) y, si el cliente no tiene contrato, también el contrato. Quedan marcados
  // como subidos a mano (facturas: fuente 'cfdi_import'; contrato: fuente 'zora_import').
  const [anexarAbierto, setAnexarAbierto] = useState(false);
  const [anexos, setAnexos] = useState<Anexos>(ANEXOS_VACIOS);
  const [oficinasAnexar, setOficinasAnexar] = useState<OficinaAnexo[]>([]);
  const [guardandoAnexos, setGuardandoAnexos] = useState(false);
  const [errorAnexos, setErrorAnexos] = useState("");
  const [resultadoAnexos, setResultadoAnexos] = useState<ResultadoAnexos | null>(null);

  // user_id → espacios de sus contratos vigentes (ej. ["Oficina 3"]).
  // profiles.numero_oficina casi nunca se llena al dar de alta, así que la
  // oficina se toma del contrato cuando el perfil no la trae.
  const [espaciosPorCliente, setEspaciosPorCliente] = useState<Map<string, string[]>>(new Map());
  const [generandoVoucher, setGenerandoVoucher] = useState(false);
  const [voucherEnviado, setVoucherEnviado] = useState(false);
  const [errorVoucher, setErrorVoucher] = useState("");
  const [reenviandoInvitacion, setReenviandoInvitacion] = useState(false);
  const [invitacionReenviada, setInvitacionReenviada] = useState(false);
  const [errorInvitacion, setErrorInvitacion] = useState("");
  const [duracionVoucher, setDuracionVoucher] = useState(43200); // 30 días default
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [notificaciones, setNotificaciones] = useState<Notificacion[]>([]);
  const [menuNotifAbierto, setMenuNotifAbierto] = useState(false);
  const [misReportesEnProceso, setMisReportesEnProceso] = useState<{ id: string; folio: string; asunto: string }[]>([]);
  const [reporteResuelto, setReporteResuelto] = useState<{ id: string; folio: string; asunto: string } | null>(null);
  const [mostrarCelebracionReporte, setMostrarCelebracionReporte] = useState(false);
  const [editandoDatos, setEditandoDatos] = useState(false);
  const [formEmpresa, setFormEmpresa] = useState("");
  const [formOficina, setFormOficina] = useState("");
  const [formTelefono, setFormTelefono] = useState("");
  const [formOcupantes, setFormOcupantes] = useState("");
  // Edición completa (solo admin/gerente/superadmin, vía /api/gestion-clientes).
  const puedeGestionarClientes = rol === "admin" || rol === "gerente" || rol === "superadmin" || rol === "gerente_ventas";
  const [formNombre, setFormNombre] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formRfc, setFormRfc] = useState("");
  // Datos fiscales del cliente: con estos se timbran sus facturas. Van aparte de los datos generales porque se
  // validan completos y los guarda quien puede facturar (la misma API de Configuración fiscal).
  const puedeEditarFiscal = rolPuede(rol, "facturaEmitir");
  // Bitácora de pagos y facturas: los mismos roles que Facturas/Cobranza (igual que la política RLS de la tabla).
  const puedeVerBitacora =
    rol === "admin" || rol === "superadmin" || rol === "gerente" || rol === "gerente_ventas" || rol === "cobranza";
  const [editandoFiscal, setEditandoFiscal] = useState(false);
  const [formFiscal, setFormFiscal] = useState({ rfc: "", nombre_fiscal: "", regimen_fiscal: "", cp_fiscal: "", uso_cfdi: USO_CFDI_DEFAULT, correos_factura: "", ...DOMICILIO_FISCAL_VACIO });
  const [guardandoFiscal, setGuardandoFiscal] = useState(false);
  const [errorFiscal, setErrorFiscal] = useState("");
  const tipoFiscal = normalizarRfc(formFiscal.rfc).length === 12 ? "moral" : "fisica";
  const [formDiaPago, setFormDiaPago] = useState("");
  const [formCentro, setFormCentro] = useState("");
  const [formActivo, setFormActivo] = useState(true);
  const [formNotas, setFormNotas] = useState("");
  const [errorDatos, setErrorDatos] = useState("");
  const [enviandoReset, setEnviandoReset] = useState(false);
  const [nuevaPassword, setNuevaPassword] = useState("");
  const [guardandoPassword, setGuardandoPassword] = useState(false);
  const [mensajeAcceso, setMensajeAcceso] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [guardandoDatos, setGuardandoDatos] = useState(false);
  const [datosClienteEnviado, setDatosClienteEnviado] = useState(false);
  const [ticketsUrgentes, setTicketsUrgentes] = useState<{ id: string; folio: string; asunto: string; categoria: string }[]>([]);
  // Solo para Diseño: mismos banners que ve el cliente en su dashboard
  // (promocionales + logros publicados, ver CarruselDestacados), para
  // corroborar que un cambio se refleja, sin salir al dashboard de un
  // cliente.
  const [bannersPromo, setBannersPromo] = useState<BannerDestacado[]>([]);
  const [bannersLogros, setBannersLogros] = useState<BannerDestacado[]>([]);
  // Solo para Sistemas: los últimos 3 tickets abiertos, para no dejar el
  // dashboard tan vacío.
  const [ultimosTicketsSistemas, setUltimosTicketsSistemas] = useState<
    {
      id: string;
      folio: string;
      asunto: string;
      centro: string | null;
      urgencia: string | null;
      created_at: string;
      cliente_nombre: string | null;
      cliente_email: string | null;
    }[]
  >([]);

  const esGlobal =
    rol === "sistemas" ||
    (rol === "superadmin" || rol === "gerente") ||
    rol === "gerente_ventas" ||
    rol === "operaciones" ||
    rol === "cobranza" ||
    rol === "atencion_cliente" ||
    rol === "diseno";

  useEffect(() => {
    fetchNotificaciones();
    espaciosDeClientes(supabase).then((r) => setEspaciosPorCliente(r.espacios));
    fetchMisReportes();
    fetchTicketsUrgentes();
    fetchBannersPromocionales(supabase).then(setBannersPromo);
    fetchBannersLogros();
    if (rol === "sistemas") fetchUltimosTicketsSistemas();
    if (rol === "ventas") fetchContratosPorSubir();
    if (rol === "admin" || revisaActividades(rol)) contarPorAtender(supabase, rol, centro || null).then(setDecoracionesPorAtender);
    if (rol === "mantenimiento") fetchMapaLeonListo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mantenimiento: Mapa de oficinas sale "Próximamente" hasta que la arquitecta suba el
  // plano de alguno de sus centros; en cuanto hay uno, la tarjeta se desbloquea sola.
  const [mapaLeonListo, setMapaLeonListo] = useState<boolean | null>(null);
  async function fetchMapaLeonListo() {
    const { data } = await supabase
      .from("mapa_oficinas")
      .select("centro")
      .in("centro", CENTROS_POR_ROL.mantenimiento || [])
      .not("imagen_url", "is", null)
      .limit(1);
    setMapaLeonListo((data || []).length > 0);
  }

  // La campanita se actualiza sola: cada minuto y al regresar a la pestaña
  // (antes solo al entrar al panel, y lo nuevo no aparecía hasta recargar).
  useEffect(() => {
    const refrescar = () => {
      if (document.visibilityState === "visible") fetchNotificaciones();
    };
    const t = setInterval(refrescar, 60000);
    document.addEventListener("visibilitychange", refrescar);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", refrescar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El middleware manda aquí (?sin_permiso=1) a quien intenta abrir una pantalla que no es de su rol.
  const [sinPermiso, setSinPermiso] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("sin_permiso")) {
      setSinPermiso(true);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // Decoraciones: lo que le falta subir a este centro o, para Atención al Cliente, lo que falta revisar.
  const [decoracionesPorAtender, setDecoracionesPorAtender] = useState(0);

  // Ventas: contratos que la administradora le mandó a firma y aún no tienen la versión firmada.
  const [contratosPorSubir, setContratosPorSubir] = useState(0);
  async function fetchContratosPorSubir() {
    const { count } = await supabase
      .from("contratos")
      .select("*", { count: "exact", head: true })
      .eq("estatus", "pre_aprobado")
      .not("enviado_a_ventas_at", "is", null)
      .is("archivo_firmado_url", null);
    setContratosPorSubir(count || 0);
  }

  async function fetchUltimosTicketsSistemas() {
    const { data } = await supabase
      .from("tickets")
      .select("id, folio, asunto, centro, urgencia, created_at, cliente_nombre, cliente_email")
      .eq("categoria", "sistemas")
      .neq("estado", "cerrado")
      .neq("asunto", "📶 Solicitud de nuevo WiFi")
      .order("created_at", { ascending: false })
      .limit(3);
    setUltimosTicketsSistemas(data || []);
  }

  async function fetchBannersLogros() {
    const { data } = await supabase
      .from("logros")
      .select("banner_url, titulo, empresa")
      .eq("estado", "publicado")
      .not("banner_url", "is", null)
      .order("updated_at", { ascending: false });
    setBannersLogros(
      (data || [])
        .filter((l) => l.banner_url)
        .map((l) => ({ src: l.banner_url as string, alt: `Logro de ${l.empresa || "un cliente"}: ${l.titulo}` }))
    );
  }

  async function fetchTicketsUrgentes() {
    let query = supabase
      .from("tickets")
      .select("id, folio, asunto, categoria")
      .eq("urgencia", "urgente")
      .neq("estado", "cerrado")
      .neq("asunto", "📶 Solicitud de nuevo WiFi")
      .order("created_at", { ascending: false });
    if (rol === "mantenimiento") query = query.in("centro", CENTROS_POR_ROL.mantenimiento);
    else if (!esGlobal && centro) query = query.eq("centro", centro);
    if (rol === "sistemas") query = query.eq("categoria", "sistemas");
    else if (rol === "operaciones" || rol === "mantenimiento") query = query.eq("categoria", "mantenimiento");
    const { data } = await query;
    setTicketsUrgentes(data || []);
  }


  async function fetchMisReportes() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const { data: enProceso } = await supabase
      .from("tickets")
      .select("id, folio, asunto")
      .eq("user_id", user.id)
      .eq("estado", "en_proceso");
    setMisReportesEnProceso(enProceso || []);

    const { data: resuelto } = await supabase
      .from("tickets")
      .select("id, folio, asunto")
      .eq("user_id", user.id)
      .eq("estado", "cerrado")
      .eq("notificado_resuelto", false)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (resuelto) {
      setReporteResuelto(resuelto);
      setMostrarCelebracionReporte(true);
      await supabase.from("tickets").update({ notificado_resuelto: true }).eq("id", resuelto.id);
    }
  }

  // Qué avisos le tocan a cada rol: lib/avisosPorRol.ts (un solo lugar).
  async function fetchNotificaciones() {
    const tipos = AVISOS_POR_ROL[rol] || [];
    let query = supabase
      .from("notificaciones")
      .select("*")
      .in("tipo", tipos)
      .order("created_at", { ascending: false })
      .limit(20);
    // Mantenimiento (León) ve los avisos de sus 3 centros, no solo el de su perfil.
    if (rol === "mantenimiento") query = query.in("centro", CENTROS_POR_ROL.mantenimiento);
    else if (!esGlobal && centro) {
      // Admin que lleva varios centros: la campana le muestra los de todos.
      const { data: varios } = rol === "admin" ? await supabase.from("centros_permitidos").select("centro") : { data: null };
      const suyos = Array.from(new Set([centro, ...(varios || []).map((v) => v.centro as string)]));
      setCentrosAdmin(suyos);
      query = suyos.length > 1 ? query.in("centro", suyos) : query.eq("centro", centro);
    }
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const [{ data }, { data: propias }] = await Promise.all([
      query,
      user
        ? supabase
            .from("notificaciones")
            .select("*")
            .eq("user_id", user.id)
            .in("tipo", AVISOS_PROPIOS)
            .order("created_at", { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const lista = [...(data || []), ...(propias || [])]
      .filter((n) => AVISOS_PROPIOS.includes(n.tipo) || avisoEsParaRol(rol, n))
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .slice(0, 20);
    setNotificaciones(lista);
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

  function esDeOtroCentro(n: Notificacion) {
    return !!n.centro && n.centro !== centro && !!centrosAdmin?.includes(n.centro);
  }

  // El aviso puede ser del otro centro que lleva: se cambia a ese antes de abrirlo.
  async function abrirNotificacion(n: Notificacion) {
    if (!n.leida) marcarNotifLeida(n.id);
    if (esDeOtroCentro(n) && n.centro) {
      if (!(await cambiarCentroActivo(n.centro))) {
        alert("No se pudo cambiar de centro para abrir el aviso.");
        return;
      }
      window.location.href = urlDeAviso(n, true);
      return;
    }
    setMenuNotifAbierto(false);
    if (n.tipo === "nueva_reservacion") {
      router.push("/sala-juntas");
    } else if (n.tipo === "nuevo_tour") {
      router.push("/tours");
    } else if (n.tipo === "contrato_a_firma") {
      router.push("/contratos");
    } else if (n.tipo === "reservacion_confirmada" || n.tipo === "reservacion_rechazada" || n.tipo === "reservacion_cancelada_centro") {
      router.push("/sala-juntas");
    } else if (n.tipo === "baja_extension" || n.tipo === "nuevo_did") {
      router.push("/telefonia");
    } else if (n.tipo === "nuevo_voucher") {
      router.push("/centro/vouchers");
    } else if (n.tipo === "ticket_en_proceso" || n.tipo === "ticket_resuelto" || n.tipo === "nuevo_ticket") {
      // La Ejecutiva de Ventas sigue sus reportes en Soporte, como un cliente.
      router.push(n.mensaje?.includes("📶") ? "/centro/vouchers" : rol === "ejecutiva_ventas" ? "/soporte" : "/tickets");
    } else if (n.tipo === "proximo_mantenimiento") {
      router.push("/mantenimiento");
    } else if (n.tipo === "propuesta_layout" || n.tipo === "propuesta_layout_respuesta") {
      router.push("/propuestas-layout");
    } else if (n.tipo === "comparativo_nuevo") {
      router.push("/precios-cotizacion");
    } else if (n.tipo === "reparacion_para_mantenimiento" || n.tipo === "reparacion_para_operaciones") {
      router.push("/reparaciones");
    } else if (n.tipo === "comparativo_elegido") {
      // La decisión ya no está "por decidir": se abre en la lista de elegidas.
      router.push("/precios-cotizacion?ver=elegido");
    } else if (n.tipo === "nuevo_gasto" || n.tipo === "gasto_pagado" || n.tipo === "gasto_no_pagado") {
      // La pestaña de gastos en /cobranza solo renderiza contenido para roles
      // con alcance global (esGlobal); admin (alcance de un solo centro) debe
      // ir a /gastos, que sí muestra los gastos de su centro.
      router.push("/gastos");
    } else if (
      n.tipo === "pago_confirmado" ||
      n.tipo === "fecha_pago_hoy" ||
      n.tipo === "pago_hoy" ||
      n.tipo === "recordatorio_pago" ||
      n.tipo === "aviso_suspension" ||
      n.tipo === "cuenta_pausada"
    ) {
      router.push("/cobranza");
    } else if (n.tipo === "factura_automatica_fallida" || n.tipo === "complemento_pago_pendiente" || n.tipo === "cancelacion_factura") {
      router.push("/facturas-admin");
    } else if (n.tipo === "nueva_solicitud_invitado") {
      // Day Pass y demás solicitudes de invitados: ahí mismo se genera el pase.
      router.push("/centro/invitados");
    } else if (n.tipo === "nueva_tarjeta_fidelidad") {
      router.push("/fidelidad-admin");
    } else if (n.tipo === "solicitud_cliente") {
      router.push("/centro/solicitudes");
    } else if (n.tipo === "visita_cliente") {
      router.push("/centro/visitas");
    } else if (n.tipo === "reservacion_cancelada_cliente") {
      router.push("/sala-juntas");
    } else if (n.tipo === "nueva_queja") {
      // Mismo tipo para quejas Y sugerencias (ver app/quejas-sugerencias/page.tsx)
      router.push("/atencion-cliente");
    } else if (n.tipo === "nuevo_logro") {
      router.push("/diseno");
    }
  }

  const notifsSinLeer = notificaciones.filter((n) => !n.leida).length;

  // Quien ve varios centros (Cobranza, gerencia) filtra la lista por centro.
  const [centroClientes, setCentroClientes] = useState("");
  const centrosDeClientes = useMemo(() => Array.from(new Set(clientes.map((c) => c.centro).filter(Boolean))).sort() as string[], [clientes]);
  const clientesFiltrados = useMemo(() => {
    const delCentro = centroClientes ? clientes.filter((c) => c.centro === centroClientes) : clientes;
    if (!busqueda.trim()) return delCentro;
    const q = busqueda.toLowerCase();
    return delCentro.filter(
      (c) =>
        c.nombre?.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q) ||
        c.rfc?.toLowerCase().includes(q) ||
        c.numero_oficina?.toLowerCase().includes(q) ||
        c.centro?.toLowerCase().includes(q) ||
        c.empresa?.toLowerCase().includes(q)
    );
  }, [busqueda, clientes, centroClientes]);

  // "Oficina 3" (o "Espacio A"): primero lo que dice el perfil; si está
  // vacío, lo que dice su contrato vigente.
  function oficinaDeCliente(c: { id: string; numero_oficina: string | null }) {
    if (c.numero_oficina) return `Oficina ${c.numero_oficina}`;
    return espaciosPorCliente.get(c.id)?.join(", ") || "";
  }

  // Igual que oficinaDeCliente, pero le anexa la modalidad (ej. "Espacio A ·
  // Coworking") tomándola del contrato vigente ya cargado en
  // verDetalleCliente (contratosCliente) — ese sí trae el tipo real de la
  // oficina, a diferencia de espaciosPorCliente que solo trae el número.
  function oficinaConModalidad(c: { id: string; numero_oficina: string | null }) {
    const base = oficinaDeCliente(c);
    if (!base) return base;
    const vigente = contratosCliente.find((ct) => ct.estatus === "vigente" && ct.espacio);
    if (vigente?.espacio?.includes(" · Coworking")) return `${base} · Coworking`;
    return base;
  }

  // Solo los números ("3", "A") para prellenar el campo al editar.
  function numerosOficinaDeContrato(clienteId: string) {
    return (espaciosPorCliente.get(clienteId) || []).map((e) => e.replace(/^(Oficina|Espacio)\s+/, "")).join(", ");
  }

  async function verDetalleCliente(cliente: Cliente) {
    setEditandoDatos(false);
    setFormEmpresa(cliente.empresa || "");
    setFormOficina(cliente.numero_oficina || numerosOficinaDeContrato(cliente.id));
    setFormTelefono(cliente.telefono || "");
    setFormOcupantes(cliente.ocupantes_oficina || "");
    setFormNombre(cliente.nombre || "");
    setFormEmail(cliente.email || "");
    setFormRfc(cliente.rfc || "");
    setFormDiaPago(cliente.dia_pago != null ? String(cliente.dia_pago) : "");
    setFormCentro(cliente.centro || "");
    setFormActivo(cliente.activo !== false);
    setFormNotas(cliente.notas || "");
    setErrorDatos("");
    setEditandoFiscal(false);
    setErrorFiscal("");
    setEditandoPago(false);
    setMensajeAcceso(null);
    setNuevaPassword("");
    setAnexarAbierto(false);
    setAnexos(ANEXOS_VACIOS);
    setOficinasAnexar([]);
    setErrorAnexos("");
    setResultadoAnexos(null);
    setClienteSeleccionado(cliente);
    setLoadingDetalle(true);
    setErrorVoucher("");
    const [{ data: vouchers }] = await Promise.all([
      supabase
        .from("vouchers")
        .select("*")
        .eq("user_id", cliente.id)
        .order("created_at", { ascending: false }),
      cargarFacturasYContratos(cliente.id),
    ]);
    setVouchersCliente(vouchers || []);
    setLoadingDetalle(false);
  }

  // Carga (o recarga) las facturas y los contratos del cliente y resuelve, para cada
  // contrato, el espacio y el paquete (que solo se guardan por id). Se usa al abrir el
  // detalle y al refrescar tras anexar historial de ZORA.
  async function cargarFacturasYContratos(clienteId: string) {
    const [{ data: facturas }, { data: contratos }] = await Promise.all([
      supabase.from("facturas").select("*").eq("user_id", clienteId).order("fecha_vencimiento", { ascending: false }),
      supabase
        .from("contratos")
        .select("id, fecha_inicio, fecha_vencimiento, renta_mensual, estatus, archivo_url, oficina_id, paquete_id, fuente")
        .eq("user_id", clienteId)
        .order("created_at", { ascending: false }),
    ]);
    setFacturasCliente(facturas || []);
    const listaContratos = contratos || [];
    const oficinaIds = Array.from(new Set(listaContratos.map((c) => c.oficina_id).filter((x): x is string => !!x)));
    const paqueteIds = Array.from(new Set(listaContratos.map((c) => c.paquete_id).filter((x): x is string => !!x)));
    const [{ data: ofs }, { data: paqs }] = await Promise.all([
      oficinaIds.length > 0
        ? supabase.from("oficinas").select("id, numero, tipo").in("id", oficinaIds)
        : Promise.resolve({ data: [] as { id: string; numero: string | null; tipo: string | null }[] }),
      paqueteIds.length > 0
        ? supabase.from("paquetes").select("id, nombre").in("id", paqueteIds)
        : Promise.resolve({ data: [] as { id: string; nombre: string | null }[] }),
    ]);
    const oficinaPorId = new Map((ofs || []).map((o) => [o.id, o]));
    const paquetePorId = new Map((paqs || []).map((p) => [p.id, p.nombre]));
    setContratosCliente(
      listaContratos.map((c) => {
        const o = c.oficina_id ? oficinaPorId.get(c.oficina_id) : undefined;
        const esCow = (o?.tipo || "").toLowerCase() === "coworking";
        return {
          ...c,
          espacio: o ? `${esCow ? "Espacio" : "Oficina"} ${o.numero}${o.tipo && !esCow ? ` · ${o.tipo}` : esCow ? " · Coworking" : ""}` : null,
          paquete: c.paquete_id ? paquetePorId.get(c.paquete_id) || null : null,
        };
      })
    );
  }

  const [borrandoVoucher, setBorrandoVoucher] = useState<string | null>(null);
  // Confirmación con el modal de la app (antes confirm() nativo).
  const [confirmarBorrarVoucherId, setConfirmarBorrarVoucherId] = useState<string | null>(null);

  async function borrarVoucher(voucherId: string) {
    setConfirmarBorrarVoucherId(null);
    setBorrandoVoucher(voucherId);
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
        setVouchersCliente((prev) => prev.filter((v) => v.id !== voucherId));
      }
    } catch {
      setErrorVoucher("No se pudo conectar. Intenta de nuevo.");
    }
    setBorrandoVoucher(null);
  }

  function abrirEdicionFiscal(c: Cliente) {
    setFormFiscal({
      rfc: c.rfc || "",
      nombre_fiscal: c.nombre_fiscal || "",
      regimen_fiscal: c.regimen_fiscal || "",
      cp_fiscal: c.cp_fiscal || "",
      uso_cfdi: c.uso_cfdi || USO_CFDI_DEFAULT,
      correos_factura: correosExtraDe(c).join("\n"),
      ...domicilioDePerfil(c),
    });
    setErrorFiscal("");
    setEditandoFiscal(true);
  }

  async function guardarDatosFiscales() {
    if (!clienteSeleccionado) return;
    setGuardandoFiscal(true);
    setErrorFiscal("");
    try {
      const res = await fetch("/api/facturas/datos-fiscales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: clienteSeleccionado.id, ...formFiscal }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorFiscal(data.error || "No se pudieron guardar los datos fiscales");
      } else {
        const actualizado: Cliente = { ...clienteSeleccionado, ...data.datos };
        setClienteSeleccionado(actualizado);
        setClientes((prev) => prev.map((x) => (x.id === actualizado.id ? actualizado : x)));
        setFormRfc(actualizado.rfc || "");
        setEditandoFiscal(false);
      }
    } catch {
      setErrorFiscal("No se pudo conectar. Intenta de nuevo.");
    }
    setGuardandoFiscal(false);
  }

  // Pago habitual (también en Configuración fiscal): cómo paga normalmente; se propone al integrar por lote, timbrar
  // y en Cobranza.
  const [editandoPago, setEditandoPago] = useState(false);
  const [formPago, setFormPago] = useState({ metodo: "", forma: "" });
  const [guardandoPago, setGuardandoPago] = useState(false);
  const [errorPago, setErrorPago] = useState("");

  async function guardarPagoHabitual() {
    if (!clienteSeleccionado) return;
    setGuardandoPago(true);
    setErrorPago("");
    try {
      const res = await fetch("/api/facturas/pago-habitual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: clienteSeleccionado.id, ...formPago }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorPago(data.error || "No se pudo guardar");
      } else {
        const actualizado: Cliente = { ...clienteSeleccionado, ...data.datos };
        setClienteSeleccionado(actualizado);
        setClientes((prev) => prev.map((x) => (x.id === actualizado.id ? actualizado : x)));
        setEditandoPago(false);
      }
    } catch {
      setErrorPago("No se pudo conectar. Intenta de nuevo.");
    }
    setGuardandoPago(false);
  }

  // Abre/cierra el bloque para anexar historial de ZORA. Al abrirlo por primera vez
  // carga las oficinas del centro del cliente (las necesita el formulario de contrato).
  async function alternarAnexar() {
    if (anexarAbierto) {
      setAnexarAbierto(false);
      return;
    }
    setAnexarAbierto(true);
    setErrorAnexos("");
    setResultadoAnexos(null);
    if (oficinasAnexar.length === 0 && clienteSeleccionado?.centro) {
      const { data } = await supabase
        .from("oficinas")
        .select("id, numero, tipo, estado, compartida")
        .eq("centro", clienteSeleccionado.centro)
        .order("numero", { ascending: true });
      setOficinasAnexar((data as OficinaAnexo[]) || []);
    }
  }

  async function guardarAnexado() {
    if (!clienteSeleccionado) return;
    // Solo se anexa el contrato si el cliente aún no tiene uno.
    const conContrato = contratosCliente.length === 0 && !!anexos.contrato.fecha_inicio;
    const error = validarAnexos(anexos, conContrato);
    if (error && (conContrato || hayAnexos(anexos))) {
      setErrorAnexos(error);
      return;
    }
    if (!conContrato && !hayAnexos(anexos)) {
      setErrorAnexos("Agrega al menos una factura (o un contrato) para anexar.");
      return;
    }
    setGuardandoAnexos(true);
    setErrorAnexos("");
    setResultadoAnexos(null);
    const diaPago = clienteSeleccionado.dia_pago != null ? String(clienteSeleccionado.dia_pago) : "";
    const r = await guardarAnexos(supabase, clienteSeleccionado.id, anexos, conContrato, diaPago);
    setGuardandoAnexos(false);
    if ("resultado" in r) {
      setResultadoAnexos(r.resultado);
      setAnexos(ANEXOS_VACIOS);
      // Recarga solo facturas y contratos (sin resetear el bloque) para que aparezcan ya los anexados.
      await cargarFacturasYContratos(clienteSeleccionado.id);
    } else {
      setErrorAnexos(r.error);
    }
  }

  async function llamarGestionClientes(payload: Record<string, unknown>) {
    const res = await fetch("/api/gestion-clientes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: clienteSeleccionado?.id, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  }

  async function guardarDatosClienteCompleto() {
    if (!clienteSeleccionado) return;
    setGuardandoDatos(true);
    setErrorDatos("");
    try {
      const { ok, data } = await llamarGestionClientes({
        accion: "actualizar",
        nombre: formNombre,
        email: formEmail,
        telefono: formTelefono,
        empresa: formEmpresa,
        rfc: formRfc,
        diaPago: formDiaPago,
        centro: formCentro,
        numeroOficina: formOficina,
        ocupantes: formOcupantes,
        activo: formActivo,
        notas: formNotas,
      });
      if (!ok) {
        setErrorDatos(data.error || "No se pudieron guardar los cambios");
      } else {
        const c = data.cliente;
        const actualizado: Cliente = {
          ...clienteSeleccionado,
          nombre: c.nombre,
          email: c.email,
          telefono: c.telefono,
          empresa: c.empresa,
          rfc: c.rfc,
          centro: c.centro,
          numero_oficina: c.numero_oficina,
          ocupantes_oficina: c.ocupantes_oficina,
          dia_pago: c.dia_pago,
          activo: c.activo,
          notas: formNotas.trim().slice(0, 1000) || null,
        };
        setClienteSeleccionado(actualizado);
        setClientes((prev) => prev.map((x) => (x.id === actualizado.id ? actualizado : x)));
        setEditandoDatos(false);
        setDatosClienteEnviado(true);
        setTimeout(() => setDatosClienteEnviado(false), 1800);
      }
    } catch {
      setErrorDatos("No se pudo conectar. Intenta de nuevo.");
    }
    setGuardandoDatos(false);
  }

  async function enviarCorreoRestablecer() {
    if (!clienteSeleccionado) return;
    setEnviandoReset(true);
    setMensajeAcceso(null);
    try {
      const { ok, data } = await llamarGestionClientes({ accion: "restablecer_correo" });
      setMensajeAcceso(
        ok
          ? { tipo: "ok", texto: `Se envió el correo para restablecer la contraseña a ${data.correo}.` }
          : { tipo: "error", texto: data.error || "No se pudo enviar el correo" }
      );
    } catch {
      setMensajeAcceso({ tipo: "error", texto: "No se pudo conectar. Intenta de nuevo." });
    }
    setEnviandoReset(false);
  }

  async function ponerPasswordNueva() {
    if (!clienteSeleccionado) return;
    if (nuevaPassword.length < 8) {
      setMensajeAcceso({ tipo: "error", texto: "La contraseña debe tener al menos 8 caracteres" });
      return;
    }
    if (!confirm(`¿Cambiar la contraseña de ${clienteSeleccionado.nombre}? La anterior dejará de funcionar.`)) return;
    setGuardandoPassword(true);
    setMensajeAcceso(null);
    try {
      const { ok, data } = await llamarGestionClientes({ accion: "poner_password", password: nuevaPassword });
      if (ok) {
        setNuevaPassword("");
        setMensajeAcceso({ tipo: "ok", texto: "Contraseña cambiada. Ya puede entrar con la nueva." });
      } else {
        setMensajeAcceso({ tipo: "error", texto: data.error || "No se pudo cambiar la contraseña" });
      }
    } catch {
      setMensajeAcceso({ tipo: "error", texto: "No se pudo conectar. Intenta de nuevo." });
    }
    setGuardandoPassword(false);
  }

  async function guardarDatosCliente() {
    if (!clienteSeleccionado) return;
    if (puedeGestionarClientes) return guardarDatosClienteCompleto();
    setGuardandoDatos(true);
    const { error } = await supabase
      .from("profiles")
      .update({
        empresa: formEmpresa.trim() || null,
        numero_oficina: formOficina.trim() || null,
        telefono: formTelefono.trim() || null,
        ocupantes_oficina: formOcupantes.trim() || null,
      })
      .eq("id", clienteSeleccionado.id);

    if (!error) {
      const actualizado = {
        ...clienteSeleccionado,
        empresa: formEmpresa.trim() || null,
        numero_oficina: formOficina.trim() || null,
        telefono: formTelefono.trim() || null,
        ocupantes_oficina: formOcupantes.trim() || null,
      };
      setClienteSeleccionado(actualizado);
      setClientes((prev) => prev.map((c) => (c.id === actualizado.id ? actualizado : c)));
      setEditandoDatos(false);
      setDatosClienteEnviado(true);
      setTimeout(() => setDatosClienteEnviado(false), 1800);
    }
    setGuardandoDatos(false);
  }

  function generarCodigoPrueba() {
    const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let codigo = "";
    for (let i = 0; i < 8; i++) codigo += letras[Math.floor(Math.random() * letras.length)];
    return `${codigo.slice(0, 4)}-${codigo.slice(4)}`;
  }

  async function generarVoucherPrueba() {
    if (!clienteSeleccionado) return;
    setGenerandoVoucher(true);
    setErrorVoucher("");

    // Bosques ya está conectado de verdad al controlador UniFi. Los demás
    // centros siguen en modo simulado mientras se les configura su conexión.
    if (clienteSeleccionado.centro === "Bosques") {
      try {
        const res = await fetch("/api/generar-voucher", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clienteId: clienteSeleccionado.id, minutos: duracionVoucher }),
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorVoucher(data.error || "No se pudo generar el voucher");
        } else {
          setVouchersCliente((prev) => [data.voucher, ...prev]);
          setVoucherEnviado(true);
          setTimeout(() => setVoucherEnviado(false), 1800);
        }
      } catch {
        setErrorVoucher("No se pudo conectar con UniFi. Intenta de nuevo.");
      }
      setGenerandoVoucher(false);
      return;
    }

    // Modo simulado (código de prueba) para centros aún sin UniFi conectado
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const folio = `VCH-${Date.now().toString().slice(-6)}`;
    const codigo = generarCodigoPrueba();
    const expiraEn = new Date(Date.now() + duracionVoucher * 60 * 1000).toISOString();

    const { data, error } = await supabase
      .from("vouchers")
      .insert({
        user_id: clienteSeleccionado.id,
        codigo,
        folio,
        centro: clienteSeleccionado.centro,
        generado_por: user?.id,
        duracion_minutos: duracionVoucher,
        expira_en: expiraEn,
      })
      .select()
      .single();

    if (!error && data) {
      setVouchersCliente((prev) => [data, ...prev]);
      setVoucherEnviado(true);
      setTimeout(() => setVoucherEnviado(false), 1800);
    }
    setGenerandoVoucher(false);
  }

  async function reenviarInvitacion() {
    if (!clienteSeleccionado) return;
    setReenviandoInvitacion(true);
    setErrorInvitacion("");
    try {
      const res = await fetch("/api/reenviar-invitacion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: clienteSeleccionado.email, nombre: clienteSeleccionado.nombre }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorInvitacion(data.error || "No se pudo reenviar la invitación");
      } else {
        setInvitacionReenviada(true);
        setTimeout(() => setInvitacionReenviada(false), 1800);
      }
    } catch {
      setErrorInvitacion("No se pudo conectar. Intenta de nuevo.");
    }
    setReenviandoInvitacion(false);
  }

  async function handleLogout() {
    await soltarDispositivoNativo();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const resumenCliente = {
    pendientes: facturasCliente.filter((f) => f.estado === "pendiente").length,
    vencidas: facturasCliente.filter((f) => f.estado === "vencida").length,
    pagadas: facturasCliente.filter((f) => f.estado === "pagada").length,
  };

  return (
    <div className="panel">
      {rol === "ventas" && <AvisoContratoVentas />}
      <div className="panel-header">
        <div>
          <p className="panel-header-title">
            {rol === "sistemas"
              ? "Panel de Sistemas"
              : rol === "operaciones"
              ? // Operaciones es una sola cuenta: la de la arquitecta.
                "Hola, Arqui"
              : rol === "diseno"
              ? "Panel de Diseño"
              : rol === "ventas" || rol === "gerente_ventas" || rol === "cobranza" || rol === "ejecutiva_ventas" || rol === "mantenimiento" || rol === "atencion_cliente"
              ? nombre.trim()
                ? `Hola, ${nombre.trim().split(/\s+/)[0]}`
                : "Hola"
              : esSuperadmin(rol)
              ? `${CORREOS_BIENVENIDA.includes((correo || "").toLowerCase()) ? "Bienvenida" : "Bienvenido"}${
                  nombre.trim() ? `, ${nombre.trim().split(/\s+/)[0]}` : ""
                }`
              : rol === "admin"
              ? // La cuenta admin de cada centro es del equipo, no de una persona; la que lleva
                // varios centros (centros_permitidos) sí es de una persona y se le saluda por su nombre.
                centrosAdmin === null
                ? "Bienvenida"
                : (centrosAdmin.length > 1 || CUENTAS_ADMIN_PERSONALES.includes((correo || "").toLowerCase())) &&
                  nombre.trim()
                ? `Bienvenida, ${nombre.trim().split(/\s+/)[0]}`
                : centro
                ? `Bienvenida, Equipo ${centro}`
                : "Bienvenida"
              : "Panel Admin"}
          </p>
          <p className="panel-header-sub">
            Nodus Flex Center{!esGlobal && centro ? ` · ${centro}` : ""}
          </p>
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
                        onClick={() => abrirNotificacion(n)}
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
                        {(centrosAdmin?.length ?? 0) > 1 && n.centro && (
                          <p className="notif-item-fecha" style={{ fontWeight: 700 }}>🏢 {n.centro}</p>
                        )}
                        <p className="notif-item-msg">{n.mensaje}</p>
                        <p className="notif-item-fecha">
                          {new Date(n.created_at).toLocaleString("es-MX")}
                        </p>
                      </div>
                    ))
                  )}
                  <AvisosPush />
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
                  {numeroUsuario && (
                    <p className="avatar-dropdown-rol" style={{ marginTop: 2 }}>
                      N.º de usuario: <strong style={{ color: "#0d1b3e" }}>{numeroUsuario}</strong>
                    </p>
                  )}
                  <button className="avatar-dropdown-item" onClick={handleLogout}>
                    🚪 Cerrar sesión
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {sinPermiso && (
        <div className="nota-info" style={{ margin: "10px 16px 0", display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span>🔒 Esa pantalla no está disponible para tu rol.</span>
          <button className="tel-borrar-btn" onClick={() => setSinPermiso(false)}>
            ✕
          </button>
        </div>
      )}

      {rol !== "diseno" && rol !== "sistemas" && rol !== "atencion_cliente" && rol !== "operaciones" && rol !== "mantenimiento" && rol !== "ventas" && rol !== "ejecutiva_ventas" && (
        <div className="panel-tabs">
          <button
            className={"panel-tab" + (tab === "admin" ? " active" : "")}
            onClick={() => setTab("admin")}
          >
            Panel
          </button>
          {rol !== "sistemas" && rol !== "operaciones" && rol !== "atencion_cliente" && (
            <button
              className={"panel-tab" + (tab === "clientes" ? " active" : "")}
              onClick={() => setTab("clientes")}
            >
              Clientes
            </button>
          )}
        </div>
      )}


      {tab === "admin" && (
        <div className="panel-content">
          {misReportesEnProceso.length > 0 &&
            misReportesEnProceso.map((r) => (
              <div className="ticket-en-proceso-banner" key={r.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/herramientas.png" alt="" className="ticket-en-proceso-icon icon-img-24" />
                <div>
                  <p className="ticket-en-proceso-title">Tu reporte {r.folio} está en proceso</p>
                  <p className="ticket-en-proceso-sub">Se está trabajando en &quot;{r.asunto}&quot;</p>
                </div>
              </div>
            ))}

          {ticketsUrgentes.length > 0 && rol !== "ventas" && rol !== "gerente_ventas" && rol !== "ejecutiva_ventas" && (
            <Link href="/tickets" className="alerta-urgente alerta-urgente-link">
              <span className="alerta-urgente-dot" />
              <span className="alerta-urgente-body">
                <p className="alerta-urgente-titulo">
                  {ticketsUrgentes.length} reporte{ticketsUrgentes.length > 1 ? "s" : ""} urgente
                  {ticketsUrgentes.length > 1 ? "s" : ""} sin resolver
                </p>
                <p className="alerta-urgente-item">
                  {ticketsUrgentes
                    .slice(0, 3)
                    .map((t) => t.asunto)
                    .join(" · ")}
                  {ticketsUrgentes.length > 3 ? "…" : ""}
                </p>
              </span>
            </Link>
          )}

          {rol !== "sistemas" && rol !== "operaciones" && rol !== "mantenimiento" && rol !== "cobranza" && rol !== "atencion_cliente" && rol !== "diseno" && rol !== "ventas" && rol !== "gerente_ventas" && rol !== "ejecutiva_ventas" && (
            deslizadorConBanners(
                <div className="resumen-deslizable-contenido">
              <p className="panel-section-label">Por atender</p>
              <div className="stats-row">
                {(() => {
                  const solicitudes = resumen.solicitudesInvitados + resumen.solicitudesClientes;
                  return (
                    <a
                      className={`stat-card${solicitudes > 0 ? " stat-card-alerta" : ""}`}
                      href={resumen.solicitudesInvitados === 0 && resumen.solicitudesClientes > 0 ? "/centro/solicitudes" : "/centro/invitados"}
                    >
                      <p className="stat-val">{solicitudes}</p>
                      <p className="stat-lbl">Solicitudes por atender</p>
                      <p className="stat-delta">
                        {resumen.solicitudesInvitados} de invitados · {resumen.solicitudesClientes} de clientes
                      </p>
                    </a>
                  );
                })()}
                <a
                  className={`stat-card${resumen.reservacionesPendientes > 0 ? " stat-card-alerta" : ""}`}
                  href="/sala-juntas"
                >
                  <p className="stat-val">{resumen.reservacionesPendientes}</p>
                  <p className="stat-lbl">Reservaciones por confirmar</p>
                  <p className="stat-delta">Salas pendientes →</p>
                </a>
                <Link className={`stat-card${resumen.toursPendientes > 0 ? " stat-card-alerta" : ""}`} href="/tours">
                  <p className="stat-val">{resumen.toursPendientes}</p>
                  <p className="stat-lbl">Tours pendientes</p>
                  <p className="stat-delta">{resumen.toursPendientes > 0 ? "Tours por realizar →" : "Sin tours por realizar"}</p>
                </Link>
                <a
                  className={`stat-card${resumen.facturasVencidas > 0 ? " stat-card-alerta" : ""}`}
                  href="/facturas-admin"
                >
                  <p className="stat-val">{resumen.facturasVencidas}</p>
                  <p className="stat-lbl">Pagos vencidos</p>
                  <p className="stat-delta" style={resumen.facturasVencidas > 0 ? { color: "#A32D2D" } : undefined}>
                    ${resumen.montoVencido.toLocaleString("es-MX")} por cobrar · {resumen.facturasPendientes} pendientes
                  </p>
                </a>
                <Link className={`stat-card${resumen.ticketsAbiertos > 0 ? " stat-card-alerta" : ""}`} href="/tickets">
                  <p className="stat-val">{resumen.ticketsAbiertos}</p>
                  <p className="stat-lbl">Tickets abiertos</p>
                  <p className="stat-delta" style={resumen.ticketsUrgentes > 0 ? { color: "#A32D2D", fontWeight: 700 } : undefined}>
                    {resumen.ticketsUrgentes > 0 ? `🔴 ${resumen.ticketsUrgentes} urgente${resumen.ticketsUrgentes === 1 ? "" : "s"}` : "Sin urgentes"}
                  </p>
                </Link>
                <Link className="stat-card" href="/experiencia-cliente">
                  <p className="stat-val">{resumen.eventosProximos}</p>
                  <p className="stat-lbl">Calendario de Eventos</p>
                  <p className="stat-delta">
                    {resumen.eventosProximos > 0 ? "Eventos por venir →" : "Sin eventos por venir"}
                  </p>
                </Link>
              </div>

              <p className="panel-section-label" style={{ marginTop: 8 }}>
                Resumen del centro
              </p>
              <div className="stats-row">
                <button className="stat-card" onClick={() => setTab("clientes")}>
                  <p className="stat-val">{resumen.totalClientes}</p>
                  <p className="stat-lbl">Clientes activos</p>
                  <p className="stat-delta">Ver clientes →</p>
                </button>
                <Link className="stat-card" href="/reportes">
                  <p className="stat-val">
                    {resumen.oficinasOcupadas}
                    <span style={{ fontSize: 14, fontWeight: 500, color: "#888" }}> de {resumen.oficinasTotal}</span>
                  </p>
                  <p className="stat-lbl">Oficinas ocupadas</p>
                  <p className="stat-delta">
                    {resumen.oficinasTotal > 0 ? Math.round((resumen.oficinasOcupadas / resumen.oficinasTotal) * 100) : 0}% de ocupación
                  </p>
                </Link>
                <Link className={`stat-card${resumen.contratosPorVencer > 0 ? " stat-card-alerta" : ""}`} href="/contratos?vista=por_renovar">
                  <p className="stat-val">{resumen.contratosPorVencer}</p>
                  <p className="stat-lbl">Contratos por renovar</p>
                  <p className="stat-delta">Vencidos o por vencer (30 días)</p>
                </Link>
                <Link className="stat-card" href="/cobranza?revisar=1">
                  <p className="stat-val">{resumen.comprobantesRevisar}</p>
                  <p className="stat-lbl">Comprobantes por revisar</p>
                </Link>
              </div>
                </div>
            )
          )}

          {rol === "sistemas" && (
            // Mismo ancho que la cuadrícula de 5 módulos de abajo.
            <div style={{ maxWidth: 800, margin: "0 auto", width: "100%" }}>
              {deslizadorConBanners(
                <div>
              <p className="panel-section-label">Últimos tickets</p>
              {ultimosTicketsSistemas.length === 0 ? (
                <div className="empty-card" style={{ marginTop: 8 }}>
                  Sin tickets abiertos por ahora
                </div>
              ) : (
                <div style={{ marginTop: 8, background: "#fff", borderRadius: 12, border: "1px solid #eee", overflow: "hidden" }}>
                  {ultimosTicketsSistemas.map((t, i) => (
                    <a
                      key={t.id}
                      href="/tickets"
                      style={{
                        textDecoration: "none",
                        color: "inherit",
                        display: "block",
                        padding: "10px 12px",
                        borderTop: i === 0 ? "none" : "1px solid #f0f0f0",
                      }}
                    >
                      <div className="ticket-top">
                        <div className="ticket-icono">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src="/icons/sistemas.png" alt="" className="icon-img-20" />
                        </div>
                        <div className="ticket-info">
                          <p className="ticket-folio">{t.folio}</p>
                          <p className="ticket-asunto">{t.asunto}</p>
                          <p className="ticket-categoria">
                            {t.cliente_nombre || t.cliente_email || "Cliente"} · {t.centro || "Sin centro"} ·{" "}
                            {new Date(t.created_at).toLocaleDateString("es-MX")}
                          </p>
                          {(() => {
                            const info = (t.urgencia && URGENCIA_INFO[t.urgencia]) || {
                              label: "⚪ Sin urgencia",
                              color: "#666",
                              bg: "#EEE",
                            };
                            return (
                              <span
                                style={{
                                  display: "inline-block",
                                  marginTop: 4,
                                  fontSize: 11,
                                  fontWeight: 600,
                                  padding: "2px 8px",
                                  borderRadius: 999,
                                  background: info.bg,
                                  color: info.color,
                                }}
                              >
                                {info.label}
                              </span>
                            );
                          })()}
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              )}
                </div>
              )}
            </div>
          )}

          {(rol === "diseno" || rol === "atencion_cliente" || rol === "cobranza" || rol === "operaciones" || rol === "mantenimiento" || rol === "ventas" || rol === "gerente_ventas" || rol === "ejecutiva_ventas") && (
            <div style={{ maxWidth: 700, width: "100%", margin: "0 auto" }}>
              <CarruselDestacados banners={[...bannersPromo, ...bannersLogros]} />
              {rol === "diseno" && (
                <div style={{ textAlign: "right", marginTop: 6 }}>
                  <Link href="/diseno/banners" className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }}>
                    ✎ Editar banners
                  </Link>
                </div>
              )}
            </div>
          )}

          {rol === "mantenimiento" ? (
          // Mantenimiento (León): SOLO estos módulos (mismas rutas que REGLAS en
          // lib/permisosRutas.ts). Va aparte para que no herede los de la admin.
          <div style={{ maxWidth: 800, margin: "0 auto", width: "100%" }}>
            <p className="panel-section-label" style={{ marginTop: 8 }}>
              Módulos
            </p>
            <div className="modulos-grid modulos-grid-5" style={{ marginTop: 8 }}>
              <Link className="modulo-card" href="/reparaciones">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/reparaciones.svg" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Reparaciones</span>
              </Link>
              <Link className="modulo-card" href="/tickets">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/tickets.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Tickets</span>
              </Link>
              <Link className="modulo-card" href="/mantenimiento">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/herramientas.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Mtto.</span>
              </Link>
              <Link className="modulo-card" href="/centro/proveedores">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/proveedores.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Proveedores</span>
              </Link>
              {mapaLeonListo === false ? (
                <div className="modulo-card disabled modulo-proximamente" title="En cuanto la arquitecta suba el plano de algún centro de León se activa">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/mapa-oficinas.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Mapa oficinas</span>
                  <span className="modulo-badge-proximamente">Próximamente</span>
                </div>
              ) : (
                <Link className="modulo-card" href="/mapa-oficinas">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/mapa-oficinas.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Mapa oficinas</span>
                </Link>
              )}
            </div>
          </div>
          ) : rol === "ejecutiva_ventas" ? (
          // Ejecutiva de Ventas (León): SOLO estos módulos (mismas rutas que
          // RUTAS_EJECUTIVA_VENTAS en lib/permisosRutas.ts). Va aparte por el
          // mismo motivo que el bloque de Asesora de Ventas. 5 por renglón,
          // con el ancho de .modulos-grid-5 para que los títulos queden alineados.
          <div style={{ maxWidth: 800, margin: "0 auto", width: "100%" }}>
            <p className="panel-section-label" style={{ marginTop: 8 }}>
              Ventas y clientes
            </p>
            <div className="modulos-grid modulos-grid-5" style={{ marginTop: 8 }}>
              <Link className="modulo-card" href="/prospectos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/prospectos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Prospectos</span>
              </Link>
              <Link className="modulo-card" href="/registrar-plan">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/cotizar.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Cotizar</span>
              </Link>
              <Link className="modulo-card" href="/cotizaciones">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/cotizaciones.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Cotizaciones</span>
              </Link>
              <Link className="modulo-card" href="/contratos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/contrato.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Contratos</span>
              </Link>
              <Link className="modulo-card" href="/alta-cliente">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/nuevo-cliente.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Nuevo cliente</span>
              </Link>
            </div>
            <p className="panel-section-label" style={{ marginTop: 16 }}>
              Operación del centro
            </p>
            <div className="modulos-grid modulos-grid-5" style={{ marginTop: 8 }}>
              <Link className="modulo-card" href="/sala-juntas">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/sala-juntas.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Sala de Juntas</span>
              </Link>
              <Link className="modulo-card" href="/mapa-oficinas">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/mapa-oficinas.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Mapa oficinas</span>
              </Link>
              <Link className="modulo-card" href="/tours">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/tours.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Tours</span>
              </Link>
              <Link className="modulo-card" href="/paquetes">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/planes.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Planes</span>
              </Link>
              <Link className="modulo-card" href="/expedientes">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/expediente-clientes.svg" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Expediente de clientes</span>
              </Link>
              <Link className="modulo-card" href="/soporte">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/tickets.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Tickets</span>
              </Link>
              <Link className="modulo-card" href="/documentacion-centro">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/documentacion-centro.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Documentación del centro</span>
              </Link>
              <Link className="modulo-card" href="/experiencia-cliente">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/calendario-eventos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Calendario de Eventos</span>
              </Link>
            </div>
          </div>
          ) : rol === "ventas" ? (
          // Mismo ancho que .modulos-grid-5, para que "Módulos" quede alineado con las tarjetas.
          <div style={{ maxWidth: 800, margin: "0 auto", width: "100%" }}>
            <p className="panel-section-label" style={{ marginTop: 8 }}>
              Módulos
            </p>
            <div className="modulos-grid modulos-grid-5" style={{ marginTop: 8 }}>
              {/* Asesora de Ventas: SOLO estos módulos. Va aparte a propósito:
                  las condiciones de la lista general son "a quién no se le
                  muestra" y un rol nuevo recibiría todo lo de la admin. */}
              <Link className="modulo-card" href="/prospectos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/prospectos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Prospectos</span>
              </Link>
              <Link className="modulo-card" href="/registrar-plan">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/cotizar.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Cotizar</span>
              </Link>
              <Link className="modulo-card" href="/cotizaciones">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/cotizaciones.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Cotizaciones</span>
              </Link>
              <Link className="modulo-card" href="/contratos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/contrato.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Contratos{contratosPorSubir > 0 ? ` (${contratosPorSubir} por firmar)` : ""}</span>
              </Link>
              <Link className="modulo-card" href="/alta-cliente">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/nuevo-cliente.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Nuevo cliente</span>
              </Link>
              <Link className="modulo-card" href="/correos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/correos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Correos</span>
              </Link>
              <Link className="modulo-card" href="/tours">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/tours.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Tours</span>
              </Link>
              {/* Planes: solo consulta (crear/editar es de gerencia, app/paquetes/page.tsx). */}
              <Link className="modulo-card" href="/paquetes">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/planes.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Planes</span>
              </Link>
              <Link className="modulo-card" href="/sala-juntas">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/sala-juntas.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Sala de Juntas</span>
              </Link>
              <Link className="modulo-card" href="/mapa-oficinas">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/mapa-oficinas.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Mapa oficinas</span>
              </Link>
              <Link className="modulo-card" href="/experiencia-cliente">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/calendario-eventos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Calendario de Eventos</span>
              </Link>
            </div>
          </div>
          ) : rol === "gerente_ventas" ? (
          <div style={{ width: "100%" }}>
            <p className="panel-section-label" style={{ marginTop: 8 }}>
              Ventas y clientes
            </p>
            <div className="modulos-grid modulos-grid-6" style={{ marginTop: 8 }}>
              {/* Gerente de Ventas: ventas, cobros y servicios, en todos los centros
                  (mismas pantallas que permite lib/permisosRutas.ts). Va aparte
                  por el mismo motivo que el bloque de Asesora de Ventas. */}
              <Link className="modulo-card" href="/prospectos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/prospectos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Prospectos</span>
              </Link>
              <Link className="modulo-card" href="/registrar-plan">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/cotizar.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Cotizar</span>
              </Link>
              <Link className="modulo-card" href="/cotizaciones">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/cotizaciones.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Cotizaciones</span>
              </Link>
              <Link className="modulo-card" href="/contratos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/contrato.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Contratos</span>
              </Link>
              <Link className="modulo-card" href="/alta-cliente">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/nuevo-cliente.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Nuevo cliente</span>
              </Link>
              <Link className="modulo-card" href="/baja-cliente">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/baja-cliente.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Baja de cliente</span>
              </Link>
              <Link className="modulo-card" href="/reportes">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/reportes.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Reportes de ventas</span>
              </Link>
            </div>
            <p className="panel-section-label" style={{ marginTop: 16 }}>
              Cobros y finanzas
            </p>
            <div className="modulos-grid modulos-grid-6" style={{ marginTop: 8 }}>
              <Link className="modulo-card" href="/cobranza">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/cobranza.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Cobranza</span>
              </Link>
              <Link className="modulo-card" href="/facturas-admin">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/factura.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Facturas</span>
              </Link>
              {puedeVerBitacora && (
                <Link className="modulo-card" href="/bitacora">
                  <span className="modulo-icon" style={{ fontSize: 28, lineHeight: "32px" }}>📒</span>
                  <span className="modulo-name">Bitácora</span>
                </Link>
              )}
              <Link className="modulo-card" href="/adicionales">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/adicionales.svg" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Adicionales</span>
              </Link>
              <Link className="modulo-card" href="/deposito-garantia">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/deposito-garantia.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Depósito en garantía</span>
              </Link>
              <Link className="modulo-card" href="/ingresos-centro">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/ingresos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Ingresos por Centro</span>
              </Link>
            </div>
            <p className="panel-section-label" style={{ marginTop: 16 }}>
              Servicios y administración
            </p>
            <div className="modulos-grid modulos-grid-6" style={{ marginTop: 8 }}>
              <Link className="modulo-card" href="/tours">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/tours.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Tours</span>
              </Link>
              <Link className="modulo-card" href="/paquetes">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/planes.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Planes</span>
              </Link>
              <Link className="modulo-card" href="/experiencia-cliente">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/calendario-eventos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Calendario de Eventos</span>
              </Link>
              <Link className="modulo-card" href="/correos">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/correos.png" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Correos</span>
              </Link>
              <Link className="modulo-card" href="/expedientes">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icons/expediente-clientes.svg" alt="" className="modulo-icon icon-img-32" />
                <span className="modulo-name">Expediente de clientes</span>
              </Link>
            </div>
          </div>
          ) : (() => {
            // Módulos en el orden en que se trabaja: primero el flujo de
            // ventas (prospecto → cotización → contrato → alta/baja), luego
            // cobros, la operación del día, espacios y al final reportes.
            // Cada tarjeta conserva exactamente su condición de antes (quién
            // la ve); solo cambia el orden. Admin/superadmin/gerente los ven
            // con título por grupo; los demás roles, en el mismo orden sin
            // títulos.
            const GRUPOS = [
              "Ventas y clientes",
              "Cobros y finanzas",
              "Operación diaria del centro",
              "Espacios y servicios",
              "Reportes y administración",
            ];
            const esVentasCom = rol !== "sistemas" && rol !== "operaciones" && rol !== "cobranza" && rol !== "atencion_cliente" && rol !== "diseno";
            const modulos: { grupo: number; ver: boolean; key: string; tarjeta: React.ReactNode }[] = [
              // ---------- 1. Ventas y clientes ----------
              { grupo: 0, ver: esVentasCom, key: "prospectos", tarjeta: (
                <Link className="modulo-card" href="/prospectos">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/prospectos.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Prospectos</span>
                </Link>
              ) },
              { grupo: 0, ver: esVentasCom, key: "cotizar", tarjeta: (
                <Link className="modulo-card" href="/registrar-plan">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/cotizar.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Cotizar</span>
                </Link>
              ) },
              { grupo: 0, ver: esVentasCom, key: "cotizaciones", tarjeta: (
                <Link className="modulo-card" href="/cotizaciones">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/cotizaciones.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Cotizaciones</span>
                </Link>
              ) },
              { grupo: 0, ver: esVentasCom, key: "contratos", tarjeta: (
                <Link className="modulo-card" href="/contratos">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/contrato.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Contratos</span>
                </Link>
              ) },
              { grupo: 0, ver: esVentasCom, key: "alta", tarjeta: (
                <Link className="modulo-card" href="/alta-cliente">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/nuevo-cliente.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Nuevo cliente</span>
                </Link>
              ) },
              { grupo: 0, ver: esVentasCom, key: "baja", tarjeta: (
                <Link className="modulo-card" href="/baja-cliente">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/baja-cliente.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Baja de cliente</span>
                </Link>
              ) },

              // ---------- 2. Cobros y finanzas ----------
              { grupo: 1, ver: rol !== "sistemas" && rol !== "operaciones" && rol !== "atencion_cliente" && rol !== "diseno", key: "cobranza", tarjeta: (
                <Link className="modulo-card" href="/cobranza">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/cobranza.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Cobranza</span>
                </Link>
              ) },
              { grupo: 1, ver: rol !== "sistemas" && rol !== "operaciones" && rol !== "atencion_cliente" && rol !== "diseno", key: "facturas", tarjeta: (
                <Link className="modulo-card" href="/facturas-admin">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/factura.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Facturas</span>
                </Link>
              ) },
              { grupo: 1, ver: puedeVerBitacora, key: "bitacora", tarjeta: (
                <Link className="modulo-card" href="/bitacora">
                  <span className="modulo-icon" style={{ fontSize: 28, lineHeight: "32px" }}>📒</span>
                  <span className="modulo-name">Bitácora</span>
                </Link>
              ) },
              // Mismos roles que pueden editarlos (facturaEmitir, ver lib/permisosApi.ts).
              { grupo: 1, ver: rol === "admin" || rol === "superadmin" || rol === "gerente" || rol === "cobranza", key: "datos-fiscales", tarjeta: (
                <Link className="modulo-card" href="/facturas-admin/configuracion-fiscal">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/factura.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Datos fiscales</span>
                </Link>
              ) },
              // Adicionales: cobros sueltos (hora extra de sala, copias, frituras…).
              // Mismos roles que su ruta y su API (permisosRutas.ts / permisosApi.ts).
              { grupo: 1, ver: rol === "admin" || rol === "superadmin" || rol === "gerente" || rol === "cobranza", key: "adicionales", tarjeta: (
                <Link className="modulo-card" href="/adicionales">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/adicionales.svg" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Adicionales</span>
                </Link>
              ) },
              { grupo: 1, ver: esVentasCom || rol === "cobranza", key: "deposito", tarjeta: (
                <Link className="modulo-card" href="/deposito-garantia">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/deposito-garantia.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Depósito en garantía</span>
                </Link>
              ) },
              { grupo: 1, ver: rol !== "sistemas" && rol !== "operaciones" && rol !== "atencion_cliente" && rol !== "diseno", key: "ingresos", tarjeta: (
                <Link className="modulo-card" href="/ingresos-centro">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/ingresos.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Ingresos por Centro</span>
                </Link>
              ) },
              // La admin del centro registra aquí sus gastos con factura y semáforo para que
              // contabilidad los pague. Cobranza los consulta (ya no hay pestaña en Ingresos por Centro).
              { grupo: 1, ver: rol === "superadmin" || rol === "gerente" || rol === "admin" || rol === "cobranza", key: "gastos", tarjeta: (
                <Link className="modulo-card" href="/gastos">
                  <span className="modulo-icon">💸</span>
                  <span className="modulo-name">Gastos</span>
                </Link>
              ) },

              // ---------- 3. Operación diaria del centro ----------
              { grupo: 2, ver: esVentasCom, key: "sala", tarjeta: (
                <Link className="modulo-card" href="/sala-juntas">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/sala-juntas.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Sala de Juntas</span>
                </Link>
              ) },
              // Horas Cowork (paquete de 30 horas): saldo de cada cliente y calendario para registrar llegadas.
              { grupo: 2, ver: rol === "admin" || rol === "superadmin" || rol === "gerente", key: "horas-cowork", tarjeta: (
                <Link className="modulo-card" href="/horas-cowork">
                  <span className="modulo-icon">🎟️</span>
                  <span className="modulo-name">Horas Cowork</span>
                </Link>
              ) },
              // Lo que antes eran pestañas del Panel de Centro: cada uno tiene
              // su propia pantalla (/centro/<módulo>), con el mismo acceso.
              { grupo: 2, ver: rol === "admin" || rol === "superadmin" || rol === "gerente", key: "invitados", tarjeta: (
                <Link className="modulo-card" href="/centro/invitados">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/invitados.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Invitados</span>
                </Link>
              ) },
              { grupo: 2, ver: rol === "admin" || rol === "superadmin" || rol === "gerente", key: "solicitudes", tarjeta: (
                <Link className="modulo-card" href="/centro/solicitudes">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/solicitudes.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Solicitudes</span>
                </Link>
              ) },
              { grupo: 2, ver: rol === "admin" || rol === "superadmin" || rol === "gerente", key: "visitas", tarjeta: (
                <Link className="modulo-card" href="/centro/visitas">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/visitas.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Visitas</span>
                </Link>
              ) },
              { grupo: 2, ver: rol !== "sistemas" && rol !== "operaciones" && rol !== "cobranza" && rol !== "diseno", key: "tours", tarjeta: (
                <Link className="modulo-card" href="/tours">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/tours.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Tours</span>
                </Link>
              ) },
              { grupo: 2, ver: esVentasCom, key: "paquetes", tarjeta: (
                <Link className="modulo-card" href="/paquetes">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/planes.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Planes</span>
                </Link>
              ) },
              { grupo: 2, ver: esVentasCom, key: "paqueteria", tarjeta: (
                <Link className="modulo-card" href="/paqueteria">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/paqueteria-mensajeria.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Paquetería y Mensajería</span>
                </Link>
              ) },
              { grupo: 2, ver: rol !== "sistemas" && rol !== "operaciones" && rol !== "diseno", key: "calendario", tarjeta: (
                <Link className="modulo-card" href="/experiencia-cliente">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/calendario-eventos.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Calendario de Eventos</span>
                </Link>
              ) },
              { grupo: 2, ver: rol === "admin" || revisaActividades(rol), key: "decoraciones", tarjeta: (
                <Link className="modulo-card" href="/decoraciones">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/decoraciones.svg" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">
                    Decoraciones
                    {decoracionesPorAtender > 0 ? ` (${decoracionesPorAtender} ${rol === "admin" ? "por hacer" : "por revisar"})` : ""}
                  </span>
                </Link>
              ) },
              { grupo: 2, ver: rol === "diseno", key: "eventos-diseno", tarjeta: (
                <Link className="modulo-card" href="/experiencia-cliente?tab=eventos">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/eventos.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Eventos</span>
                </Link>
              ) },
              { grupo: 2, ver: esVentasCom, key: "correos", tarjeta: (
                <Link className="modulo-card" href="/correos">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/correos.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Correos</span>
                </Link>
              ) },
              { grupo: 2, ver: rol !== "cobranza" && rol !== "atencion_cliente" && rol !== "diseno", key: "tickets", tarjeta: (
                <Link className="modulo-card" href="/tickets">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/tickets.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Tickets</span>
                </Link>
              ) },
              { grupo: 2, ver: rol === "atencion_cliente" || rol === "superadmin" || rol === "gerente", key: "quejas", tarjeta: (
                <Link className="modulo-card" href="/atencion-cliente">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/queja.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Quejas y Sugerencias</span>
                </Link>
              ) },

              // ---------- 4. Espacios y servicios ----------
              { grupo: 3, ver: rol !== "cobranza" && rol !== "diseno", key: "mapa", tarjeta: (
                <Link className="modulo-card" href="/mapa-oficinas">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/mapa-oficinas.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Mapa oficinas</span>
                </Link>
              ) },
              // Vouchers oculto en todas las cuentas mientras se define cómo quedará;
              // para volver a mostrarlo basta con quitar el "false &&".
              { grupo: 3, ver: false && (rol === "admin" || rol === "superadmin" || rol === "gerente" || rol === "sistemas"), key: "vouchers", tarjeta: (
                <Link className="modulo-card" href="/centro/vouchers">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/vouchers.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Vouchers</span>
                </Link>
              ) },
              { grupo: 3, ver: rol !== "cobranza" && rol !== "operaciones" && rol !== "atencion_cliente" && rol !== "diseno", key: "telefonia", tarjeta: (
                <Link className="modulo-card" href="/telefonia">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/telefonia.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Telefonía</span>
                </Link>
              ) },
              { grupo: 3, ver: rol !== "cobranza" && rol !== "atencion_cliente" && rol !== "diseno", key: "mtto", tarjeta: (
                <Link className="modulo-card" href="/mantenimiento">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/herramientas.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Mtto.</span>
                </Link>
              ) },
              { grupo: 3, ver: rol !== "cobranza" && rol !== "operaciones" && rol !== "diseno", key: "inventario", tarjeta: (
                <Link className="modulo-card" href="/inventario">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/inventario.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Inventario</span>
                </Link>
              ) },
              { grupo: 3, ver: rol === "sistemas" || rol === "superadmin" || rol === "gerente", key: "equipos", tarjeta: (
                <Link className="modulo-card" href="/equipos">
                  <span className="modulo-icon">💻</span>
                  <span className="modulo-name">Equipos</span>
                </Link>
              ) },
              { grupo: 3, ver: rol === "superadmin" || rol === "gerente" || rol === "operaciones", key: "reparaciones", tarjeta: (
                <Link className="modulo-card" href="/reparaciones">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/reparaciones.svg" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Reparaciones</span>
                </Link>
              ) },
              { grupo: 3, ver: rol === "superadmin" || rol === "gerente" || rol === "operaciones", key: "precios-cotizacion", tarjeta: (
                <Link className="modulo-card" href="/precios-cotizacion">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/precios-cotizacion.svg" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Precios de cotización</span>
                </Link>
              ) },
              { grupo: 3, ver: rol === "admin" || rol === "superadmin" || rol === "gerente" || rol === "operaciones", key: "propuestas-layout", tarjeta: (
                <Link className="modulo-card" href="/propuestas-layout">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/propuesta-layout.svg" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Propuesta de layout</span>
                </Link>
              ) },
              { grupo: 3, ver: rol === "admin" || rol === "superadmin" || rol === "gerente" || rol === "sistemas" || rol === "operaciones", key: "proveedores", tarjeta: (
                <Link className="modulo-card" href="/centro/proveedores">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/proveedores.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Proveedores</span>
                </Link>
              ) },

              // ---------- 5. Reportes y administración ----------
              // Diseño entra a Reportes solo para "Prospectos y ventas por medio" (app/reportes/page.tsx).
              { grupo: 4, ver: esVentasCom || rol === "diseno", key: "reportes", tarjeta: (
                <Link className="modulo-card" href="/reportes">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/reportes.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Reportes</span>
                </Link>
              ) },
              { grupo: 4, ver: esVentasCom, key: "fidelidad", tarjeta: (
                <Link className="modulo-card" href="/fidelidad-admin">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/images/icons/tarjeta-fidelidad.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Tarjeta de fidelidad</span>
                </Link>
              ) },
              { grupo: 4, ver: rol === "diseno" || rol === "superadmin" || rol === "gerente", key: "logros", tarjeta: (
                <Link className="modulo-card" href="/diseno">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/insignia.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Logros</span>
                </Link>
              ) },
              // Documentación: admin, superadmin, gerente y atencion_cliente (Diseño ya no la usa).
              { grupo: 4, ver: rol === "admin" || esSuperadmin(rol) || rol === "atencion_cliente", key: "documentacion", tarjeta: (
                <Link className="modulo-card" href="/documentacion-centro">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/documentacion-centro.png" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Documentación del centro</span>
                </Link>
              ) },
              // Expediente de clientes: admin, superadmin y gerente (mismas
              // listas que su política RLS en migracion_expedientes_clientes.sql);
              // cobranza solo consulta (migracion_expedientes_cobranza_consulta.sql).
              { grupo: 4, ver: rol === "admin" || rol === "superadmin" || rol === "gerente" || rol === "cobranza", key: "expedientes", tarjeta: (
                <Link className="modulo-card" href="/expedientes">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/icons/expediente-clientes.svg" alt="" className="modulo-icon icon-img-32" />
                  <span className="modulo-name">Expediente de clientes</span>
                </Link>
              ) },
              { grupo: 4, ver: rol === "diseno", key: "plantillas", tarjeta: (
                <Link className="modulo-card" href="/diseno/plantillas">
                  <span className="modulo-icon">📝</span>
                  <span className="modulo-name">Plantillas</span>
                </Link>
              ) },
              { grupo: 4, ver: rol === "superadmin" || rol === "gerente", key: "usuarios", tarjeta: (
                <Link className="modulo-card" href="/usuarios">
                  <span className="modulo-icon">🔑</span>
                  <span className="modulo-name">Usuarios</span>
                </Link>
              ) },
            ];
            const visibles = modulos.filter((m) => m.ver);
            const conTitulos = rol === "admin" || rol === "superadmin" || rol === "gerente";
            const claseGrid =
              "modulos-grid" +
              (rol === "sistemas" ? " modulos-grid-5" : rol === "operaciones" ? " modulos-grid-4" : rol === "atencion_cliente" ? " modulos-grid-compacta" : "");

            return (
              <div
                style={
                  rol === "sistemas"
                    ? { maxWidth: 800, margin: "0 auto", width: "100%" }
                    : rol === "operaciones"
                    ? { maxWidth: 760, margin: "0 auto", width: "100%" }
                    : rol === "atencion_cliente"
                      ? { maxWidth: 620, margin: "0 auto", width: "100%" }
                      : undefined
                }
              >
                {conTitulos ? (
                  GRUPOS.map((titulo, g) => {
                    const delGrupo = visibles.filter((m) => m.grupo === g);
                    if (delGrupo.length === 0) return null;
                    return (
                      <div key={titulo}>
                        <p className="panel-section-label" style={{ marginTop: g === 0 ? 8 : 18 }}>
                          {titulo}
                        </p>
                        <div className={claseGrid + " modulos-grid-fija"} style={{ marginTop: 8 }}>
                          {delGrupo.map((m) => (
                            <Fragment key={m.key}>{m.tarjeta}</Fragment>
                          ))}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <>
                    <p className="panel-section-label" style={{ marginTop: 8 }}>
                      Módulos
                    </p>
                    <div className={claseGrid} style={{ marginTop: 8 }}>
                      {visibles.map((m) => (
                        <Fragment key={m.key}>{m.tarjeta}</Fragment>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {tab === "clientes" && (
        <div className="panel-content">
          <div className="search-box">
            <span>🔍</span>
            <input
              placeholder="Buscar por nombre, correo, RFC, oficina o centro..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
            {busqueda && (
              <button
                className="modal-cerrar"
                onClick={() => setBusqueda("")}
                aria-label="Limpiar búsqueda"
              >
                ✕
              </button>
            )}
          </div>

          {centrosDeClientes.length > 1 && (
            <select value={centroClientes} onChange={(e) => setCentroClientes(e.target.value)} style={{ maxWidth: 260 }}>
              <option value="">Todos los centros ({clientes.length})</option>
              {centrosDeClientes.map((c) => (
                <option key={c} value={c}>
                  {c} ({clientes.filter((x) => x.centro === c).length})
                </option>
              ))}
            </select>
          )}

          <button
            className="btn-exportar"
            style={{ alignSelf: "flex-start" }}
            onClick={() =>
              exportarExcel(
                "clientes",
                clientesFiltrados.map((c) => ({
                  Nombre: c.nombre,
                  Email: c.email,
                  Empresa: c.empresa || "",
                  Centro: c.centro || "",
                  Oficina: oficinaDeCliente(c).replace(/^Oficina /, ""),
                  RFC: c.rfc || "",
                  Activo: c.activo ? "Sí" : "No",
                }))
              )
            }
          >
            📥 Exportar Excel
          </button>

          <div className="cliente-list">
            {clientesFiltrados.length === 0 ? (
              <div className="empty-card">Sin clientes que coincidan con la búsqueda</div>
            ) : (
              clientesFiltrados.map((c) => (
                <button
                  key={c.id}
                  className="cliente-card"
                  onClick={() => verDetalleCliente(c)}
                >
                  <div className="cliente-avatar">
                    {c.nombre ? c.nombre.charAt(0).toUpperCase() : "?"}
                  </div>
                  <div className="cliente-info">
                    <p className="cliente-nombre">{c.nombre}</p>
                    <p className="cliente-email">{c.email}</p>
                    {c.empresa && (
                      <p className="cliente-centro" style={{ color: "#0d1b3e", fontWeight: 600 }}>
                        🏛️ {c.empresa}
                      </p>
                    )}
                    {c.centro && (
                      <p className="cliente-centro">
                        🏢 {c.centro}
                        {oficinaDeCliente(c) ? ` · ${oficinaDeCliente(c)}` : ""}
                      </p>
                    )}
                  </div>
                  <span
                    style={{
                      padding: "3px 8px",
                      borderRadius: 20,
                      fontSize: 10,
                      fontWeight: 600,
                      background: c.activo ? "#E1F5EE" : "#FCEBEB",
                      color: c.activo ? "#0F6E56" : "#A32D2D",
                      flexShrink: 0,
                    }}
                  >
                    {c.activo ? "Activo" : "Inactivo"}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {clienteSeleccionado && (
        <div className="modal-overlay" onClick={() => setClienteSeleccionado(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-row">
              <div className="modal-avatar">
                {clienteSeleccionado.nombre
                  ? clienteSeleccionado.nombre.charAt(0).toUpperCase()
                  : "?"}
              </div>
              <div style={{ flex: 1 }}>
                <p className="modal-nombre">{clienteSeleccionado.nombre}</p>
                <p className="modal-email">{clienteSeleccionado.email}</p>
              </div>
              <button className="modal-cerrar" onClick={() => setClienteSeleccionado(null)}>
                ✕
              </button>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <p className="modal-seccion" style={{ margin: 0 }}>
                Datos del cliente
              </p>
              {!editandoDatos && (
                <button
                  className="tel-borrar-btn"
                  style={{ color: "#0d1b3e", fontWeight: 600 }}
                  onClick={() => setEditandoDatos(true)}
                >
                  Editar
                </button>
              )}
            </div>

            {editandoDatos ? (
              <div className="form-card" style={{ padding: 0, border: "none" }}>
                {puedeGestionarClientes && (
                  <>
                    <p className="sub-label">Nombre</p>
                    <input type="text" value={formNombre} onChange={(e) => setFormNombre(e.target.value)} placeholder="Nombre completo" />
                    <p className="sub-label">Correo (con el que entra)</p>
                    <input
                      type="email"
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      placeholder="correo@empresa.com"
                    />
                    <p className="sub-label">RFC</p>
                    <input type="text" value={formRfc} onChange={(e) => setFormRfc(e.target.value)} placeholder="RFC" />
                    <p className="sub-label">Centro</p>
                    <select value={formCentro} onChange={(e) => setFormCentro(e.target.value)}>
                      <option value="">Sin centro</option>
                      {(formCentro && !CENTROS_CLIENTE.includes(formCentro) ? [formCentro, ...CENTROS_CLIENTE] : CENTROS_CLIENTE).map(
                        (c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        )
                      )}
                    </select>
                    <p className="sub-label">Día del mes que paga</p>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={formDiaPago}
                      onChange={(e) => setFormDiaPago(e.target.value)}
                      placeholder="Ej. 15"
                    />
                    <p style={{ fontSize: 11, color: "#aaa", margin: "2px 0 0" }}>
                      Se aplica también a sus contratos vigentes. Los contratos mes a mes siempre pagan del 1 al 10.
                    </p>
                  </>
                )}
                <p className="sub-label">Empresa</p>
                <input
                  value={formEmpresa}
                  onChange={(e) => setFormEmpresa(e.target.value)}
                  placeholder="Nombre de la empresa"
                />
                <p className="sub-label">Número de oficina</p>
                <input
                  value={formOficina}
                  onChange={(e) => setFormOficina(e.target.value)}
                  placeholder="Ej. 102"
                />
                <p className="sub-label">Teléfono</p>
                <input
                  value={formTelefono}
                  onChange={(e) => setFormTelefono(e.target.value)}
                  placeholder="Ej. 449 123 4567"
                />
                <p className="sub-label">Personas en la oficina</p>
                <input
                  value={formOcupantes}
                  onChange={(e) => setFormOcupantes(e.target.value)}
                  placeholder="Ej. Juan Pérez, María López"
                />
                {puedeGestionarClientes && (
                  <>
                    <p className="sub-label">Notas internas (cobranza)</p>
                    <textarea
                      value={formNotas}
                      onChange={(e) => setFormNotas(e.target.value)}
                      placeholder="Ej. Mes gratis por promoción · Contrato 6 meses, el último no se cobra"
                      rows={2}
                      style={{ resize: "vertical" }}
                    />
                    <p style={{ fontSize: 11, color: "#aaa", margin: "2px 0 0" }}>Solo lo ve el personal. Aparece en Cobranza para identificar al cliente.</p>
                  </>
                )}
                {puedeGestionarClientes && (
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#555", marginTop: 8 }}>
                    <input
                      type="checkbox"
                      checked={formActivo}
                      onChange={(e) => setFormActivo(e.target.checked)}
                      style={{ width: "auto" }}
                    />
                    Cuenta activa
                  </label>
                )}
                {errorDatos && <p style={{ color: "#A32D2D", fontSize: 12, margin: "6px 0 0" }}>{errorDatos}</p>}
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  <button
                    className={"btn-enviar" + (guardandoDatos ? " sending" : "") + (datosClienteEnviado ? " sent" : "")}
                    style={{ flex: 1 }}
                    onClick={guardarDatosCliente}
                    disabled={guardandoDatos}
                  >
                    <span className="btn-enviar-icon-wrapper">
                      <svg
                        className="btn-enviar-icon"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path fill="none" d="M0 0h24v24H0z"></path>
                        <path
                          fill="currentColor"
                          d="M1.101 21.757 23.8 12.028 1.101 2.3l.011 7.912 13.623 1.816-13.623 1.817-.011 7.912z"
                        ></path>
                      </svg>
                    </span>
                    <span className="btn-enviar-check-wrapper">
                      <svg
                        className="btn-enviar-check"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                      <span>¡Listo!</span>
                    </span>
                    <span className="btn-enviar-text">Guardar</span>
                  </button>
                  <button
                    className="tel-borrar-btn"
                    style={{ color: "#888" }}
                    onClick={() => setEditandoDatos(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="modal-row">
                  <span className="modal-label">Número de usuario</span>
                  <span
                    className="modal-val"
                    style={{ fontFamily: "monospace", userSelect: "all" }}
                    title="Número único del usuario"
                  >
                    {clienteSeleccionado.numero_usuario || "-"}
                  </span>
                </div>
                {clienteSeleccionado.empresa && (
                  <div className="modal-row">
                    <span className="modal-label">Empresa</span>
                    <span className="modal-val">{clienteSeleccionado.empresa}</span>
                  </div>
                )}
                <div className="modal-row">
                  <span className="modal-label">Ciudad</span>
                  <span className="modal-val">{clienteSeleccionado.ciudad || "-"}</span>
                </div>
                <div className="modal-row">
                  <span className="modal-label">Centro</span>
                  <span className="modal-val">{clienteSeleccionado.centro || "-"}</span>
                </div>
                {oficinaDeCliente(clienteSeleccionado) && (
                  <div className="modal-row">
                    <span className="modal-label">Oficina</span>
                    <span className="modal-val">{oficinaConModalidad(clienteSeleccionado).replace(/^Oficina /, "")}</span>
                  </div>
                )}
                {clienteSeleccionado.tipo_oficina && (
                  <div className="modal-row">
                    <span className="modal-label">Tipo</span>
                    <span className="modal-val">{clienteSeleccionado.tipo_oficina}</span>
                  </div>
                )}
                {clienteSeleccionado.telefono && (
                  <div className="modal-row">
                    <span className="modal-label">Teléfono</span>
                    <span className="modal-val">{clienteSeleccionado.telefono}</span>
                  </div>
                )}
                {clienteSeleccionado.ocupantes_oficina && (
                  <div className="modal-row">
                    <span className="modal-label">Personas en la oficina</span>
                    <span className="modal-val">{clienteSeleccionado.ocupantes_oficina}</span>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14 }}>
              <p className="modal-seccion" style={{ margin: 0 }}>
                Datos fiscales
              </p>
              {puedeEditarFiscal && !editandoFiscal && (
                <button
                  className="tel-borrar-btn"
                  style={{ color: "#0d1b3e", fontWeight: 600 }}
                  onClick={() => abrirEdicionFiscal(clienteSeleccionado)}
                >
                  Editar
                </button>
              )}
            </div>
            {editandoFiscal ? (
              <div className="form-card" style={{ padding: 0, border: "none" }}>
                <p className="sub-label">RFC</p>
                <input
                  type="text"
                  maxLength={13}
                  value={formFiscal.rfc}
                  onChange={(e) => setFormFiscal({ ...formFiscal, rfc: e.target.value.toUpperCase() })}
                  placeholder={tipoFiscal === "moral" ? "12 caracteres: persona moral" : "13 caracteres: persona física"}
                />
                <p className="sub-label">Razón social</p>
                <input
                  type="text"
                  maxLength={200}
                  value={formFiscal.nombre_fiscal}
                  onChange={(e) => setFormFiscal({ ...formFiscal, nombre_fiscal: e.target.value.toUpperCase() })}
                  placeholder='Como en la Constancia, sin "S.A. DE C.V."'
                />
                <p className="sub-label">Régimen fiscal</p>
                <select value={formFiscal.regimen_fiscal} onChange={(e) => setFormFiscal({ ...formFiscal, regimen_fiscal: e.target.value })}>
                  <option value="">Elige el régimen</option>
                  {REGIMENES_FISCALES.filter((r) => r.aplica.includes(tipoFiscal)).map((r) => (
                    <option key={r.clave} value={r.clave}>
                      {r.clave} · {r.nombre}
                    </option>
                  ))}
                </select>
                <p className="sub-label">Código postal fiscal</p>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={formFiscal.cp_fiscal}
                  onChange={(e) => setFormFiscal({ ...formFiscal, cp_fiscal: e.target.value.replace(/\D/g, "") })}
                />
                <p className="sub-label">Uso del CFDI</p>
                <select value={formFiscal.uso_cfdi} onChange={(e) => setFormFiscal({ ...formFiscal, uso_cfdi: e.target.value })}>
                  {usosParaTipo(tipoFiscal).map((u) => (
                    <option key={u.clave} value={u.clave}>
                      {u.clave} · {u.nombre}
                    </option>
                  ))}
                </select>
                <p className="panel-section-label" style={{ marginTop: 10 }}>
                  Domicilio fiscal
                </p>
                {CAMPOS_DOMICILIO_FISCAL.map((c) => (
                  <Fragment key={c.campo}>
                    <p className="sub-label">{c.label}</p>
                    <input
                      type="text"
                      maxLength={200}
                      placeholder={c.placeholder}
                      value={formFiscal[c.campo]}
                      onChange={(e) => setFormFiscal({ ...formFiscal, [c.campo]: e.target.value.toUpperCase() })}
                    />
                  </Fragment>
                ))}
                <p className="sub-label" style={{ marginTop: 10 }}>
                  Correos adicionales para facturas (opcional)
                </p>
                <textarea
                  rows={2}
                  placeholder="Uno por renglón (ej. contabilidad@empresa.com)"
                  value={formFiscal.correos_factura}
                  onChange={(e) => setFormFiscal({ ...formFiscal, correos_factura: e.target.value })}
                />
                <p style={{ color: "#888", fontSize: 11, margin: "4px 0 0" }}>La factura siempre va a su correo de la cuenta; además, a estos (hasta {MAXIMO_CORREOS_EXTRA}).</p>
                {avisosDatosFiscales(formFiscal).length > 0 && (
                  <p style={{ color: "#854F0B", fontSize: 12, margin: "6px 0 0" }}>{avisosDatosFiscales(formFiscal)[0]}</p>
                )}
                {errorFiscal && <p style={{ color: "#A32D2D", fontSize: 12, margin: "6px 0 0" }}>{errorFiscal}</p>}
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button className="btn-enviar" style={{ flex: 1 }} onClick={guardarDatosFiscales} disabled={guardandoFiscal}>
                    <span className="btn-enviar-text">{guardandoFiscal ? "Guardando..." : "Guardar datos fiscales"}</span>
                  </button>
                  <button className="tel-borrar-btn" style={{ color: "#888" }} disabled={guardandoFiscal} onClick={() => setEditandoFiscal(false)}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div>
                {[
                  { label: "RFC", valor: clienteSeleccionado.rfc },
                  { label: "Razón social", valor: clienteSeleccionado.nombre_fiscal },
                  {
                    label: "Régimen",
                    valor:
                      clienteSeleccionado.regimen_fiscal &&
                      [clienteSeleccionado.regimen_fiscal, REGIMENES_FISCALES.find((r) => r.clave === clienteSeleccionado.regimen_fiscal)?.nombre].filter(Boolean).join(" · "),
                  },
                  { label: "C.P. fiscal", valor: clienteSeleccionado.cp_fiscal },
                  ...(correosExtraDe(clienteSeleccionado).length > 0 ? [{ label: "Correos adicionales", valor: correosExtraDe(clienteSeleccionado).join(", ") }] : []),
                  { label: "Domicilio", valor: textoDomicilioFiscal(clienteSeleccionado) },
                  {
                    label: "Uso del CFDI",
                    valor:
                      clienteSeleccionado.uso_cfdi &&
                      [clienteSeleccionado.uso_cfdi, USOS_CFDI.find((u) => u.clave === clienteSeleccionado.uso_cfdi)?.nombre].filter(Boolean).join(" · "),
                  },
                ].map((d) => (
                  <div className="modal-row" key={d.label}>
                    <span className="modal-label">{d.label}</span>
                    <span className="modal-val" style={d.valor ? undefined : { color: "#A32D2D" }}>
                      {d.valor || "Falta"}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14 }}>
              <p className="modal-seccion" style={{ margin: 0 }}>
                Pago habitual
              </p>
              {puedeEditarFiscal && !editandoPago && (
                <button
                  className="tel-borrar-btn"
                  style={{ color: "#0d1b3e", fontWeight: 600 }}
                  onClick={() => {
                    setFormPago({ metodo: clienteSeleccionado.metodo_pago_habitual || "", forma: clienteSeleccionado.forma_pago_habitual || "" });
                    setErrorPago("");
                    setEditandoPago(true);
                  }}
                >
                  Editar
                </button>
              )}
            </div>
            {editandoPago ? (
              <div className="form-card" style={{ padding: 0, border: "none" }}>
                <p className="sub-label">Método de pago</p>
                <select value={formPago.metodo} onChange={(e) => setFormPago({ ...formPago, metodo: e.target.value })}>
                  <option value="">Según su estado (pagado PUE · pendiente PPD)</option>
                  {METODOS_PAGO.map((m) => (
                    <option key={m.clave} value={m.clave}>
                      {m.texto}
                    </option>
                  ))}
                </select>
                <p className="sub-label">Forma de pago</p>
                <select value={formPago.forma} onChange={(e) => setFormPago({ ...formPago, forma: e.target.value })}>
                  <option value="">Sin definir</option>
                  {FORMAS_PAGO_SAT.filter((f) => f.clave !== "99").map((f) => (
                    <option key={f.clave} value={f.clave}>
                      {f.clave} · {f.texto}
                    </option>
                  ))}
                </select>
                <p style={{ color: "#888", fontSize: 11, margin: "4px 0 0" }}>Se propone al integrar por lote, al timbrar y al registrar su pago en Cobranza.</p>
                {errorPago && <p style={{ color: "#A32D2D", fontSize: 12, margin: "6px 0 0" }}>{errorPago}</p>}
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button className="btn-enviar" style={{ flex: 1 }} onClick={guardarPagoHabitual} disabled={guardandoPago}>
                    <span className="btn-enviar-text">{guardandoPago ? "Guardando..." : "Guardar pago habitual"}</span>
                  </button>
                  <button className="tel-borrar-btn" style={{ color: "#888" }} disabled={guardandoPago} onClick={() => setEditandoPago(false)}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div className="modal-row">
                <span className="modal-label">Método y forma</span>
                <span className="modal-val" style={textoPagoHabitual(clienteSeleccionado) ? undefined : { color: "#888" }}>
                  {textoPagoHabitual(clienteSeleccionado) || "Sin definir"}
                </span>
              </div>
            )}

            <p className="modal-seccion">Contratos</p>
            {loadingDetalle ? (
              <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>Cargando...</p>
          </div>
            ) : contratosCliente.length === 0 ? (
              <p style={{ fontSize: 13, color: "#888" }}>Este cliente no tiene contratos registrados.</p>
            ) : (
              contratosCliente.map((ct) => {
                const badge = ESTATUS_CONTRATO_LABEL[ct.estatus || ""] || { label: ct.estatus || "—", bg: "#F0F0F0", color: "#555" };
                return (
                  <div className="factura-row" key={ct.id}>
                    <div>
                      {(ct.espacio || ct.paquete) && (
                        <p className="factura-folio" style={{ marginBottom: 2 }}>
                          {ct.espacio ? `${ct.espacio}` : ""}
                          {ct.espacio && ct.paquete ? " · " : ""}
                          {ct.paquete ? `${ct.paquete}` : ""}
                        </p>
                      )}
                      <p className="factura-folio">
                        {ct.fecha_inicio} → {ct.fecha_vencimiento}
                      </p>
                      <p className="factura-concepto">${Number(ct.renta_mensual).toLocaleString("es-MX")}/mes</p>
                      {ct.fuente && ct.fuente !== "app" && (
                        <p style={ESTILO_TAG_MANUAL}>{TEXTO_SUBIDO_MANUAL}</p>
                      )}
                      {ct.archivo_url && (
                        <button
                          type="button"
                          className="ver-pdf-btn"
                          onClick={() => abrirArchivoContrato(ct.id, ct.archivo_url!)}
                          disabled={abriendoArchivoId === ct.id}
                        >
                          {abriendoArchivoId === ct.id ? "Abriendo…" : "Ver PDF"}
                        </button>
                      )}
                      {puedeGestionarClientes && (
                        <a
                          className="ver-pdf-btn"
                          style={{ marginLeft: ct.archivo_url ? 8 : 0 }}
                          href={`/contratos?contratoId=${ct.id}${
                            clienteSeleccionado.centro ? `&centro=${encodeURIComponent(clienteSeleccionado.centro)}` : ""
                          }`}
                        >
                          Editar contrato
                        </a>
                      )}
                    </div>
                    <span className="factura-badge" style={{ background: badge.bg }}>
                      <span className="factura-badge-text" style={{ color: badge.color }}>
                        {badge.label}
                      </span>
                    </span>
                  </div>
                );
              })
            )}

            <p className="modal-seccion">Estado de cuenta</p>
            {loadingDetalle ? (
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
                <div className="resumen-pagos">
                  <div className="resumen-pago-card" style={{ borderLeftColor: "#854F0B" }}>
                    <p className="resumen-pago-num">{resumenCliente.pendientes}</p>
                    <p className="resumen-pago-lbl">Pendientes</p>
                  </div>
                  <div className="resumen-pago-card" style={{ borderLeftColor: "#A32D2D" }}>
                    <p className="resumen-pago-num">{resumenCliente.vencidas}</p>
                    <p className="resumen-pago-lbl">Vencidas</p>
                  </div>
                  <div className="resumen-pago-card" style={{ borderLeftColor: "#0F6E56" }}>
                    <p className="resumen-pago-num">{resumenCliente.pagadas}</p>
                    <p className="resumen-pago-lbl">Pagadas</p>
                  </div>
                </div>

                {facturasCliente.slice(0, 4).map((f) => (
                  <div className="factura-row" key={f.id}>
                    <div>
                      <p className="factura-folio">{f.folio}</p>
                      <p className="factura-concepto">{f.concepto}</p>
                      <p className="factura-fecha">Vence: {f.fecha_vencimiento}</p>
                      {FUENTES_FACTURA_MANUAL.includes(f.fuente || "") && (
                        <p style={ESTILO_TAG_MANUAL}>{TEXTO_SUBIDO_MANUAL}</p>
                      )}
                    </div>
                    <div>
                      <p className="factura-monto">
                        ${Number(f.monto).toLocaleString("es-MX")}
                      </p>
                      <span
                        className="factura-badge"
                        style={{
                          background:
                            f.estado === "pagada"
                              ? "#E1F5EE"
                              : f.estado === "vencida"
                              ? "#FCEBEB"
                              : "#FAEEDA",
                        }}
                      >
                        <span className="factura-badge-text">
                          {f.estado === "pagada"
                            ? "Pagada"
                            : f.estado === "vencida"
                            ? "Vencida"
                            : "Pendiente"}
                        </span>
                      </span>
                    </div>
                  </div>
                ))}
                {facturasCliente.length === 0 && (
                  <p style={{ textAlign: "center", color: "#888", fontSize: 13, padding: "16px 0" }}>
                    Sin facturas registradas
                  </p>
                )}

                {puedeGestionarClientes && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="tel-borrar-btn"
                      style={{ color: "#0d1b3e", fontWeight: 600, padding: 0 }}
                      onClick={alternarAnexar}
                    >
                      {anexarAbierto ? "▲ Cerrar" : "＋ Anexar facturas o contrato de ZORA"}
                    </button>
                    {anexarAbierto && (
                      <div style={{ marginTop: 10 }}>
                        <p style={{ color: "#888", fontSize: 12, margin: "0 0 10px" }}>
                          Sube aquí las facturas (CFDI ya timbrados) que no se generaron desde la app
                          {contratosCliente.length === 0 ? ", y el contrato de ZORA si aún no tiene uno" : ""}. Quedan
                          marcados como subidos a mano.
                        </p>
                        <AnexosZora
                          valor={anexos}
                          onChange={setAnexos}
                          conContrato={contratosCliente.length === 0}
                          mostrarContrato={contratosCliente.length === 0}
                          mostrarPagos={false}
                          oficinas={oficinasAnexar}
                          rfcCliente={clienteSeleccionado.rfc || ""}
                        />
                        {errorAnexos && <p style={{ color: "#A32D2D", fontSize: 13, margin: "8px 0 0" }}>{errorAnexos}</p>}
                        {resultadoAnexos && (
                          <div style={{ background: "#E1F5EE", borderRadius: 10, padding: "10px 12px", margin: "8px 0 0" }}>
                            <p style={{ color: "#0F6E56", fontSize: 13, fontWeight: 600, margin: 0 }}>
                              Anexado: {resultadoAnexos.facturas} factura(s)
                              {resultadoAnexos.folioContrato ? ` y el contrato ${resultadoAnexos.folioContrato}` : ""}.
                            </p>
                            {resultadoAnexos.avisos.map((a, i) => (
                              <p key={i} style={{ color: "#854F0B", fontSize: 12, margin: "4px 0 0" }}>
                                {a}
                              </p>
                            ))}
                          </div>
                        )}
                        <button className="btn-enviar" style={{ marginTop: 10, width: "100%" }} onClick={guardarAnexado} disabled={guardandoAnexos}>
                          <span className="btn-enviar-text">{guardandoAnexos ? "Guardando..." : "Guardar lo anexado"}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {MOSTRAR_VOUCHER_CLIENTE && (
                <>
                <p className="modal-seccion">
                  <img
                    src="/icons/wifi.png"
                    alt=""
                    style={{ width: 16, height: 16, verticalAlign: -3, marginRight: 6 }}
                  />
                  Ticket de conexión
                </p>
                {vouchersCliente.length > 0 ? (
                  <div
                    style={{
                      background: "#0d1b3e",
                      borderRadius: 12,
                      padding: 14,
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 12, margin: 0 }}>
                      Tu ticket de conexión es:
                    </p>
                    <p
                      style={{
                        color: "#fff",
                        fontSize: 22,
                        fontWeight: 700,
                        letterSpacing: 1,
                        margin: 0,
                        fontFamily: "monospace",
                      }}
                    >
                      {vouchersCliente[0].codigo}
                    </p>
                    <p style={{ color: "#f07e3a", fontSize: 12, fontWeight: 600, margin: "4px 0 0" }}>
                      Folio: {vouchersCliente[0].folio}
                    </p>
                    <p style={{ color: "rgba(255,255,255,0.4)", fontSize: 11, margin: "2px 0 0" }}>
                      Generado el{" "}
                      {new Date(vouchersCliente[0].created_at).toLocaleDateString("es-MX")}
                    </p>
                    {vouchersCliente[0].expira_en && (
                      <p
                        style={{
                          color:
                            new Date(vouchersCliente[0].expira_en) < new Date()
                              ? "#f07e3a"
                              : "rgba(255,255,255,0.5)",
                          fontSize: 11,
                          margin: "1px 0 0",
                          fontWeight: 600,
                        }}
                      >
                        {new Date(vouchersCliente[0].expira_en) < new Date() && (
                          <img
                            src="/icons/advertencia.png"
                            alt=""
                            style={{ width: 12, height: 12, verticalAlign: -1, marginRight: 4 }}
                          />
                        )}
                        {new Date(vouchersCliente[0].expira_en) < new Date()
                          ? "Venció el "
                          : "Vence el "}
                        {new Date(vouchersCliente[0].expira_en).toLocaleString("es-MX")}
                      </p>
                    )}
                    <button
                      onClick={() => setConfirmarBorrarVoucherId(vouchersCliente[0].id)}
                      disabled={borrandoVoucher === vouchersCliente[0].id}
                      style={{
                        marginTop: 8,
                        alignSelf: "flex-start",
                        background: "rgba(255,255,255,0.1)",
                        border: "none",
                        color: "#fca5a5",
                        fontSize: 11,
                        padding: "6px 10px",
                        borderRadius: 6,
                        cursor: "pointer",
                      }}
                    >
                      {borrandoVoucher === vouchersCliente[0].id ? "Borrando..." : "Borrar este voucher"}
                    </button>
                  </div>
                ) : (
                  <p style={{ color: "#888", fontSize: 13 }}>
                    Este cliente aún no tiene un voucher generado.
                  </p>
                )}

                <div>
                  <p className="sub-label" style={{ marginBottom: 6 }}>
                    Duración del voucher
                  </p>
                  <select
                    className="ticket-admin-select"
                    style={{ width: "100%", padding: "10px 12px" }}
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
                </div>

                <button
                  className={"btn-enviar" + (generandoVoucher ? " sending" : "") + (voucherEnviado ? " sent" : "")}
                  onClick={generarVoucherPrueba}
                  disabled={generandoVoucher}
                >
                  <span className="btn-enviar-icon-wrapper">
                    <svg
                      className="btn-enviar-icon"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path fill="none" d="M0 0h24v24H0z"></path>
                      <path
                        fill="currentColor"
                        d="M1.101 21.757 23.8 12.028 1.101 2.3l.011 7.912 13.623 1.816-13.623 1.817-.011 7.912z"
                      ></path>
                    </svg>
                  </span>
                  <span className="btn-enviar-check-wrapper">
                    <svg
                      className="btn-enviar-check"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    <span>¡Listo!</span>
                  </span>
                  <span className="btn-enviar-text">
                    {clienteSeleccionado.centro === "Bosques"
                      ? "Generar voucher (real, vía UniFi)"
                      : "Generar voucher (prueba)"}
                  </span>
                </button>
                {errorVoucher && (
                  <p style={{ color: "#A32D2D", fontSize: 12, margin: 0 }}>{errorVoucher}</p>
                )}
                {clienteSeleccionado.centro !== "Bosques" && (
                  <p style={{ color: "#aaa", fontSize: 11, margin: 0, fontStyle: "italic" }}>
                    Este centro aún no está conectado al controlador UniFi real — el código
                    generado es solo de prueba.
                  </p>
                )}

                {vouchersCliente.length > 1 && (
                  <>
                    <p className="sub-label" style={{ marginTop: 4 }}>
                      Vouchers anteriores
                    </p>
                    {vouchersCliente.slice(1).map((v) => (
                      <div className="factura-row" key={v.id}>
                        <div>
                          <p className="factura-folio">{v.folio}</p>
                          <p className="factura-fecha">
                            {new Date(v.created_at).toLocaleDateString("es-MX")}
                          </p>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <p className="factura-monto" style={{ fontFamily: "monospace" }}>
                            {v.codigo}
                          </p>
                          <button
                            onClick={() => setConfirmarBorrarVoucherId(v.id)}
                            disabled={borrandoVoucher === v.id}
                            className="tel-borrar-btn"
                            style={{ fontSize: 11 }}
                          >
                            {borrandoVoucher === v.id ? "..." : "Borrar"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </>
                )}

                </>
                )}

                {puedeGestionarClientes && (
                  <>
                    <p className="panel-section-label" style={{ marginTop: 12 }}>
                      Contraseña y acceso
                    </p>
                    <p style={{ fontSize: 11, color: "#aaa", margin: "0 0 4px" }}>
                      Si el cliente perdió su contraseña, mándale un correo para restablecerla o ponle una nueva
                      tú mismo (útil si el correo no le llega).
                    </p>
                    <button className="btn-enviar" onClick={enviarCorreoRestablecer} disabled={enviandoReset}>
                      <span className="btn-enviar-text">
                        {enviandoReset ? "Enviando..." : "Enviar correo para restablecer contraseña"}
                      </span>
                    </button>
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                      <input
                        type="text"
                        value={nuevaPassword}
                        onChange={(e) => setNuevaPassword(e.target.value)}
                        placeholder="Contraseña nueva (mín. 8 caracteres)"
                        autoComplete="off"
                        style={{ flex: 1 }}
                      />
                      <button
                        className="tel-borrar-btn"
                        style={{ color: "#0d1b3e", fontWeight: 600 }}
                        onClick={ponerPasswordNueva}
                        disabled={guardandoPassword || !nuevaPassword}
                      >
                        {guardandoPassword ? "..." : "Guardar"}
                      </button>
                    </div>
                    {mensajeAcceso && (
                      <p
                        style={{
                          fontSize: 12,
                          margin: "6px 0 0",
                          color: mensajeAcceso.tipo === "ok" ? "#0F6E56" : "#A32D2D",
                        }}
                      >
                        {mensajeAcceso.texto}
                      </p>
                    )}
                  </>
                )}

                <p className="panel-section-label" style={{ marginTop: 12 }}>
                  Invitación por correo
                </p>
                <p style={{ fontSize: 11, color: "#aaa", margin: "0 0 4px" }}>
                  Si el link del correo original venció o el cliente nunca lo recibió, reenvíaselo
                  aquí (mientras no haya puesto su contraseña).
                </p>
                <button
                  className={
                    "btn-enviar" + (reenviandoInvitacion ? " sending" : "") + (invitacionReenviada ? " sent" : "")
                  }
                  onClick={reenviarInvitacion}
                  disabled={reenviandoInvitacion}
                >
                  <span className="btn-enviar-icon-wrapper">
                    <svg
                      className="btn-enviar-icon"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path fill="none" d="M0 0h24v24H0z"></path>
                      <path
                        fill="currentColor"
                        d="M1.101 21.757 23.8 12.028 1.101 2.3l.011 7.912 13.623 1.816-13.623 1.817-.011 7.912z"
                      ></path>
                    </svg>
                  </span>
                  <span className="btn-enviar-check-wrapper">
                    <svg
                      className="btn-enviar-check"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    <span>¡Listo!</span>
                  </span>
                  <span className="btn-enviar-text">Reenviar invitación</span>
                </button>
                {errorInvitacion && (
                  <p style={{ color: "#A32D2D", fontSize: 12, margin: 0 }}>{errorInvitacion}</p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {mostrarCelebracionReporte && reporteResuelto && (
        <div className="modal-overlay" onClick={() => setMostrarCelebracionReporte(false)}>
          <div className="confetti-wrap">
            {Array.from({ length: 24 }).map((_, i) => (
              <span
                key={i}
                className="confetti-piece"
                style={{
                  left: `${Math.random() * 100}%`,
                  animationDelay: `${Math.random() * 0.6}s`,
                  background: ["#f07e3a", "#0d1b3e", "#0f6e56", "#185fa5", "#f4c542"][i % 5],
                }}
              />
            ))}
          </div>
          <div className="celebracion-card" onClick={(e) => e.stopPropagation()}>
            <p className="celebracion-icon">🎉</p>
            <p className="celebracion-title">¡Tu reporte fue resuelto!</p>
            <p className="celebracion-sub">
              {reporteResuelto.folio} · {reporteResuelto.asunto}
            </p>
            <button className="reservar-btn" onClick={() => setMostrarCelebracionReporte(false)}>
              Entendido
            </button>
          </div>
        </div>
      )}

      {confirmarBorrarVoucherId && (
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setConfirmarBorrarVoucherId(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">Borrar voucher</p>
            <p className="sub-label" style={{ marginTop: 8 }}>
              ¿Borrar este voucher? Si es real, también se elimina del controlador UniFi.
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="tel-borrar-btn" onClick={() => setConfirmarBorrarVoucherId(null)}>
                Cancelar
              </button>
              <button className="btn-aceptar" onClick={() => borrarVoucher(confirmarBorrarVoucherId)}>
                🗑 Borrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
