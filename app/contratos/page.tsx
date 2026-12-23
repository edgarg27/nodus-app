"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { pedirLinkFirmado } from "@/lib/storage";
import { exportarExcel } from "@/lib/exportExcel";
import { conIva, quitarIva, totalDesdeSubtotal } from "@/lib/adicionales";
import { etiquetaFormaPago } from "@/lib/formaPago";
import { ETAPA_LABEL, etapaContrato } from "@/lib/contratoPasos";
import ContratoModal, { ESTATUS_LABEL } from "./ContratoModal";
import ContratosVentas from "./ContratosVentas";
import FileDropzone from "@/app/soporte/FileDropzone";
import { CENTROS_POR_ROL } from "@/lib/roles";
import Link from "next/link";

// Lead de la pestaña Prospectos de Centro — todavía sin cuenta (profiles.id).
// "+ Nuevo contrato" liga uno de estos, nunca un cliente ya existente: la
// cuenta se crea después, en /alta-cliente, ligando este mismo contrato.
type ProspectoBusqueda = {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  empresa: string | null;
  rfc: string | null;
  dia_pago: number | null;
};

// Cotización ya trabajada con ese prospecto (si existe) — se ofrece para
// jalar sus datos (fechas, precio, depósito, oficina/paquete) al contrato
// nuevo, en vez de volver a capturarlos a mano.
type CotizacionCandidata = {
  id: string;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  precio_neto: number | null;
  deposito_garantia: number | null;
  oficina_id: string | null;
  paquete_id: string | null;
  tipo_espacio: string | null;
};

type OficinaOpcion = { id: string; numero: string; tipo: string; estado: string };

export type Contrato = {
  id: string;
  folio?: string | null;
  user_id: string | null;
  centro: string;
  fecha_inicio: string;
  fecha_vencimiento: string;
  renta_mensual: number;
  forma_pago?: string | null;
  horas_sala_juntas: number | null;
  horas_bolsa: number | null;
  deposito_garantia: number | null;
  estatus: string | null;
  archivo_url: string | null;
  archivo_machote_url: string | null;
  cliente_nombre_historico: string | null;
  cliente_email_historico: string | null;
  cliente_empresa_historico: string | null;
  // Oficina privada, Coworking, Working desk u Oficina virtual (migracion_tipo_servicio.sql).
  tipo_servicio?: string | null;
  oficina_id?: string | null;
  monto_adeudado: number | null;
  fecha_baja: string | null;
  dia_pago: number | null;
  cotizacion_id: string | null;
  firmado: boolean;
  firmado_at: string | null;
  enviado_a_firma_at: string | null;
  // Flujo por pasos (migracion_contratos_por_pasos.sql)
  enviado_a_ventas_at?: string | null;
  mensaje_ventas?: string | null;
  archivo_firmado_url?: string | null;
  archivo_firmado_at?: string | null;
  plan_nombre?: string | null;
  cliente_nombre?: string;
  cliente_empresa?: string | null;
  cliente_email?: string;
  cliente_telefono?: string | null;
};

const ROLES_GLOBALES = ["sistemas", "superadmin", "gerente", "gerente_ventas"];
// Roles que ven la lista de contratos de solo consulta: sin aprobar, editar, renovar ni crear.
// La Ejecutiva de Ventas lleva aparte los de sus propias cotizaciones (ver ContratosVentas).
const ROLES_SOLO_CONSULTA = ["ejecutiva_ventas"];
const CENTROS_SUGERIDOS = ["Bosques", "Punto 45", "San Telmo", "Puerta Bajío Piso 2", "Puerta Bajío Piso 8", "Stadium", "ILEVA"];

export default function ContratosPage() {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Handoff desde /cotizaciones (botón "✓ Aceptar") — abre directo el
  // contrato recién creado, en vez de que el staff tenga que buscarlo.
  const contratoIdDesdeUrl = searchParams.get("contratoId");
  const centroDesdeUrl = searchParams.get("centro");
  const abrioContratoDesdeUrl = useRef(false);
  const [loading, setLoading] = useState(true);
  const [miRol, setMiRol] = useState("");
  const [centro, setCentro] = useState<string | null>(null);
  const [centrosDisponibles, setCentrosDisponibles] = useState<string[]>([]);

  const [contratos, setContratos] = useState<Contrato[]>([]);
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
  const [prospectosBusqueda, setProspectosBusqueda] = useState<ProspectoBusqueda[]>([]);
  const [oficinasDisponibles, setOficinasDisponibles] = useState<OficinaOpcion[]>([]);

  const esGlobal = ROLES_GLOBALES.includes(miRol);
  const soloConsulta = ROLES_SOLO_CONSULTA.includes(miRol);

  useEffect(() => {
    init();
  }, []);

  useEffect(() => {
    if (centro) fetchTodo(centro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centro]);

  useEffect(() => {
    // De solo consulta no se abre aquí: el suyo lo abre ContratosVentas.
    if (!contratoIdDesdeUrl || abrioContratoDesdeUrl.current || contratos.length === 0 || soloConsulta) return;
    const match = contratos.find((c) => c.id === contratoIdDesdeUrl);
    if (!match) return;
    abrioContratoDesdeUrl.current = true;
    setContratoEditando(match);
    setBusquedaContratos(match.cliente_nombre || match.cliente_nombre_historico || "");
  }, [contratos, contratoIdDesdeUrl]);

  async function init() {
    setLoading(true);
    // getSession lee la sesión ya guardada (el middleware ya la validó), sin ir a la red.
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return;
    const { data: profile } = await supabase.from("profiles").select("rol, centro").eq("id", user.id).single();
    const rol = profile?.rol || "";
    setMiRol(rol);

    const centrosRol = CENTROS_POR_ROL[rol];
    if (ROLES_GLOBALES.includes(rol)) {
      setCentrosDisponibles(CENTROS_SUGERIDOS);
      setCentro(centroDesdeUrl || profile?.centro || CENTROS_SUGERIDOS[0]);
    } else if (centrosRol) {
      // Ejecutiva de Ventas: solo los contratos de León.
      setCentrosDisponibles(centrosRol);
      setCentro(centroDesdeUrl && centrosRol.includes(centroDesdeUrl) ? centroDesdeUrl : centrosRol[0]);
    } else {
      setCentro(profile?.centro || null);
    }
    if (ROLES_SOLO_CONSULTA.includes(rol)) setVistaContratos("todos");
    // Desde el aviso del panel se llega directo a los contratos por renovar.
    else if (searchParams.get("vista") === "por_renovar") setVistaContratos("por_renovar");
  }

  async function fetchTodo(c: string) {
    setLoading(true);
    // Las cuatro consultas no dependen entre sí: van al mismo tiempo (antes
    // iban en fila y la pantalla tardaba ~3 s).
    const [{ data: clis }, { data: prospectos }, { data: ofs }, { data: conts }] = await Promise.all([
      supabase.from("profiles").select("id, nombre, email, empresa, telefono").eq("rol", "cliente").eq("centro", c).order("nombre"),
      supabase
        .from("prospectos")
        .select("id, nombre, telefono, email, empresa, rfc, dia_pago")
        .eq("centro", c)
        .order("created_at", { ascending: false }),
      supabase.from("oficinas").select("id, numero, tipo, estado").eq("centro", c),
      supabase.from("contratos").select("*").eq("centro", c).order("created_at", { ascending: false }),
    ]);
    setProspectosBusqueda(prospectos || []);

    // .order("numero") de Supabase ordena como texto (1, 10, 11, 2, 20...) —
    // aquí se ordena numéricamente (1, 2, 3...) y, si empatan, por tipo.
    setOficinasDisponibles(
      (ofs || []).slice().sort((a, b) => {
        const na = parseInt(a.numero, 10);
        const nb = parseInt(b.numero, 10);
        if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
        return a.numero.localeCompare(b.numero, "es", { numeric: true }) || a.tipo.localeCompare(b.tipo, "es");
      })
    );

    const nombrePorId: Record<string, string> = {};
    const empresaPorId: Record<string, string | null> = {};
    const emailPorId: Record<string, string> = {};
    const telefonoPorId: Record<string, string | null> = {};
    (clis || []).forEach((cl) => {
      nombrePorId[cl.id] = cl.nombre;
      empresaPorId[cl.id] = cl.empresa;
      emailPorId[cl.id] = cl.email;
      telefonoPorId[cl.id] = cl.telefono;
    });

    // Contratos creados desde Cotizar no tienen "plan" — su origen (paquete
    // y/o oficina) se resuelve vía cotizacion_id → cotizaciones_comerciales.
    const cotizacionIds = Array.from(
      new Set((conts || []).map((ct) => ct.cotizacion_id).filter((id): id is string => !!id))
    );
    const labelPorCotizacion: Record<string, string> = {};
    const prospectoPorCotizacion: Record<string, { nombre: string | null; email: string | null }> = {};
    if (cotizacionIds.length > 0) {
      const { data: cots } = await supabase
        .from("cotizaciones_comerciales")
        .select("id, paquete_id, oficina_id, modalidad_paquete, nombre_contesta_telefono, correo_contesta")
        .in("id", cotizacionIds);
      const paqueteIds = Array.from(new Set((cots || []).map((c) => c.paquete_id).filter((id): id is string => !!id)));
      const oficinaIds = Array.from(new Set((cots || []).map((c) => c.oficina_id).filter((id): id is string => !!id)));
      const [{ data: paqs }, { data: ofs }] = await Promise.all([
        paqueteIds.length > 0
          ? supabase.from("paquetes").select("id, nombre").in("id", paqueteIds)
          : Promise.resolve({ data: [] as { id: string; nombre: string }[] }),
        oficinaIds.length > 0
          ? supabase.from("oficinas").select("id, numero").in("id", oficinaIds)
          : Promise.resolve({ data: [] as { id: string; numero: string }[] }),
      ]);
      const nombrePaquetePorId: Record<string, string> = {};
      (paqs || []).forEach((p) => {
        nombrePaquetePorId[p.id] = p.nombre;
      });
      const numeroOficinaPorId: Record<string, string> = {};
      (ofs || []).forEach((o) => {
        numeroOficinaPorId[o.id] = o.numero;
      });
      (cots || []).forEach((c) => {
        const partes = [
          c.paquete_id ? `📦 ${nombrePaquetePorId[c.paquete_id] || "Paquete"}` : null,
          c.modalidad_paquete || null,
          c.oficina_id ? `Oficina ${numeroOficinaPorId[c.oficina_id] || ""}` : null,
        ].filter(Boolean);
        labelPorCotizacion[c.id] = partes.join(" · ");
        prospectoPorCotizacion[c.id] = { nombre: c.nombre_contesta_telefono || null, email: c.correo_contesta || null };
      });
    }

    setContratos(
      (conts || []).map((ct) => ({
        ...ct,
        // Sin cuenta todavía: el nombre guardado en el contrato o, si no, el del prospecto de su cotización.
        cliente_nombre: ct.user_id
          ? nombrePorId[ct.user_id]
          : ct.cliente_nombre_historico || (ct.cotizacion_id ? prospectoPorCotizacion[ct.cotizacion_id]?.nombre : null) || null,
        cliente_empresa: ct.user_id ? empresaPorId[ct.user_id] : ct.cliente_empresa_historico,
        cliente_email: ct.user_id
          ? emailPorId[ct.user_id]
          : ct.cliente_email_historico || (ct.cotizacion_id ? prospectoPorCotizacion[ct.cotizacion_id]?.email : null) || undefined,
        cliente_telefono: ct.user_id ? telefonoPorId[ct.user_id] : null,
        plan_nombre: ct.cotizacion_id ? labelPorCotizacion[ct.cotizacion_id] || null : null,
      }))
    );
    setLoading(false);
  }

  // ---- Aprobación de contratos pre_aprobado ----
  const [contratoEditando, setContratoEditando] = useState<Contrato | null>(null);
  const [procesandoAprobacion, setProcesandoAprobacion] = useState<string | null>(null);
  const [vistaContratos, setVistaContratos] = useState<"pendientes" | "todos" | "por_renovar">("pendientes");

  // Casilla "Confirmo que el documento cargado es la versión firmada" por
  // tarjeta de contrato pendiente — el botón "✓ Aprobar" no se habilita
  // solo con el archivo cargado, también hace falta esta confirmación.

  // Búsqueda por nombre, empresa, teléfono, correo o folio (id del
  // contrato) — aplica tanto a "Pendientes de aprobación" como a "Todos".
  const [busquedaContratos, setBusquedaContratos] = useState("");
  function coincideBusquedaContrato(c: Contrato) {
    const q = busquedaContratos.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.cliente_nombre || "").toLowerCase().includes(q) ||
      (c.cliente_empresa || "").toLowerCase().includes(q) ||
      (c.cliente_telefono || "").toLowerCase().includes(q) ||
      (c.cliente_email || "").toLowerCase().includes(q) ||
      (c.folio || "").toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q)
    );
  }
  const contratosPendientes = contratos.filter((c) => c.estatus === "pre_aprobado" && coincideBusquedaContrato(c));
  // Estado de vencimiento de un contrato VIGENTE: vencido, por vencer (≤30 días) o ok.
  const estadoVencimiento = (c: Contrato): { tipo: "vencido" | "por_vencer" | "ok"; dias: number } | null => {
    if (c.estatus !== "vigente" || !c.fecha_vencimiento) return null;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const fin = new Date(String(c.fecha_vencimiento).slice(0, 10) + "T00:00:00");
    const dias = Math.round((fin.getTime() - hoy.getTime()) / 86400000);
    if (dias < 0) return { tipo: "vencido", dias };
    if (dias <= 30) return { tipo: "por_vencer", dias };
    return { tipo: "ok", dias };
  };
  const contratosFiltrados = contratos.filter(coincideBusquedaContrato);
  // Contratos vigentes que hay que renovar: ya vencidos o por vencer (≤30 días).
  const contratosPorRenovar = contratosFiltrados.filter((c) => {
    const e = estadoVencimiento(c);
    return !!e && e.tipo !== "ok";
  });
  const listaContratos = vistaContratos === "por_renovar" ? contratosPorRenovar : contratosFiltrados;

  // Duplica exactamente la misma lógica de pagos que ContratoModal.tsx →
  // aprobar() — es indispensable no dejar esta vía sin la lógica, porque es
  // el camino más directo que usa el staff desde la lista de pendientes
  // (regla de negocio #3 de DOCUMENTACION_COTIZAR.md).
  async function aprobarContrato(c: Contrato) {
    if (!c.archivo_firmado_url) return;
    setProcesandoAprobacion(c.id);
    await supabase.from("contratos").update({ estatus: "vigente", firmado: true }).eq("id", c.id);

    const renta = Number(c.renta_mensual) || 0;
    if (c.user_id && renta > 0) {
      try {
        await fetch("/api/pagos/crear", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clienteId: c.user_id,
            monto: renta,
            concepto: c.plan_nombre || "Contrato",
            contratoId: c.id,
            centro: c.centro,
          }),
        });
      } catch {
        // no crítico
      }
    }

    // Se cobra depósito + IVA (16%), igual que la renta y los adicionales
    // (ver el mismo fix en ContratoModal.tsx → aprobar()).
    const deposito = Number(c.deposito_garantia) || 0;
    const depositoConIva = Math.round(deposito * 1.16 * 100) / 100;
    if (c.user_id && deposito > 0) {
      try {
        await fetch("/api/pagos/crear", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clienteId: c.user_id,
            monto: depositoConIva,
            concepto: "Depósito en garantía (incl. IVA)",
            contratoId: c.id,
            centro: c.centro,
          }),
        });
      } catch {
        // no crítico
      }
    }

    if (c.user_id) {
      const { data: adicionales } = await supabase
        .from("contrato_adicionales")
        .select("concepto, monto")
        .eq("contrato_id", c.id);
      for (const a of adicionales || []) {
        if (Number(a.monto) > 0) {
          try {
            await fetch("/api/pagos/crear", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                clienteId: c.user_id,
                monto: conIva(a.concepto, Number(a.monto)),
                concepto: `Adicional: ${a.concepto}`,
                contratoId: c.id,
                centro: c.centro,
              }),
            });
          } catch {
            // no crítico
          }
        }
      }
    }

    setProcesandoAprobacion(null);
    if (centro) fetchTodo(centro);

    // Cliente nuevo (sin cuenta todavía) → seguir directo a Alta de
    // cliente con este contrato ya ligado, igual que en ContratoModal.tsx
    // → aprobar(). Si ya tenía cuenta, no hay a dónde más llevarlo — se
    // confirma con una pantalla de éxito en vez de dejarlo sin avisar nada.
    if (!c.user_id) {
      router.push(`/alta-cliente?contratoId=${c.id}`);
    } else {
      setAprobacionExitoNombre(c.cliente_nombre || "el cliente");
    }
  }

  async function rechazarContrato(c: Contrato) {
    setConfirmandoRechazo(null);
    setProcesandoAprobacion(c.id);
    await supabase.from("contratos").update({ estatus: "rechazado" }).eq("id", c.id);
    setProcesandoAprobacion(null);
    if (centro) fetchTodo(centro);
  }

  // ---- Renovación de contrato ----
  // Cuando un contrato vigente llega (o está por llegar) a su
  // fecha_vencimiento: captura la nueva fecha y, si aplica, el % de
  // incremento sobre la renta actual (mismo concepto que "esRenovacion"
  // en CotizarForm.tsx) — actualiza el contrato existente, no crea uno
  // nuevo desde cero.
  const [renovandoId, setRenovandoId] = useState<string | null>(null);
  const [formRenovacion, setFormRenovacion] = useState({ fecha_vencimiento: "", porcentaje_incremento: "" });
  // Contrato nuevo (firmado) que se sube al renovar: reemplaza el PDF viejo para que quede ligado a la info nueva.
  const [archivoRenovacion, setArchivoRenovacion] = useState<File[]>([]);
  const [guardandoRenovacion, setGuardandoRenovacion] = useState(false);
  const [errorRenovacion, setErrorRenovacion] = useState("");

  function abrirRenovacion(c: Contrato) {
    setRenovandoId(c.id);
    setFormRenovacion({ fecha_vencimiento: "", porcentaje_incremento: "" });
    setArchivoRenovacion([]);
    setErrorRenovacion("");
  }

  function cerrarRenovacion() {
    setRenovandoId(null);
    setArchivoRenovacion([]);
    setErrorRenovacion("");
  }

  async function guardarRenovacion(c: Contrato) {
    setErrorRenovacion("");
    if (!formRenovacion.fecha_vencimiento) {
      setErrorRenovacion("Captura la nueva fecha de vencimiento");
      return;
    }
    const archivo = archivoRenovacion[0];
    if (!archivo) {
      setErrorRenovacion("Sube el contrato nuevo (PDF o Word) para la renovación");
      return;
    }
    setGuardandoRenovacion(true);
    const incremento = Number(formRenovacion.porcentaje_incremento) || 0;
    const nuevaRenta = incremento > 0 ? Math.round(c.renta_mensual * (1 + incremento / 100) * 100) / 100 : c.renta_mensual;

    // Sube el contrato nuevo al bucket "contratos" (mismo patrón que el detalle) y lo deja como el archivo operativo.
    const fileName = `${c.user_id || c.id}-renovacion-${Date.now()}.${archivo.name.split(".").pop() || "pdf"}`;
    const { error: uploadError } = await supabase.storage.from("contratos").upload(fileName, archivo, { contentType: archivo.type, upsert: true });
    if (uploadError) {
      setGuardandoRenovacion(false);
      setErrorRenovacion("No se pudo subir el contrato: " + uploadError.message);
      return;
    }
    const archivoUrl = supabase.storage.from("contratos").getPublicUrl(fileName).data.publicUrl;
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const { error } = await supabase
      .from("contratos")
      .update({ fecha_vencimiento: formRenovacion.fecha_vencimiento, renta_mensual: nuevaRenta, archivo_url: archivoUrl })
      .eq("id", c.id);

    if (error) {
      setGuardandoRenovacion(false);
      setErrorRenovacion("No se pudo renovar el contrato. Intenta de nuevo.");
      return;
    }
    // Deja el contrato nuevo también en el historial de versiones del detalle.
    await supabase.from("contrato_versiones").insert({ contrato_id: c.id, archivo_url: archivoUrl, nombre_archivo: archivo.name, subido_por: user?.id });

    setGuardandoRenovacion(false);
    setRenovandoId(null);
    setArchivoRenovacion([]);
    if (centro) fetchTodo(centro);
  }

  // ---- Formulario Contrato ----
  // Siempre se crea para un PROSPECTO (nunca para un cliente ya existente):
  // la cuenta se da de alta después, en /alta-cliente, ligando este mismo
  // contrato — así es como pidió Charly que funcionara el proceso completo.
  const [formContrato, setFormContrato] = useState({
    fecha_inicio: new Date().toISOString().split("T")[0],
    fecha_vencimiento: "",
    renta_mensual: "",
    deposito_garantia: "",
    horas_sala_juntas: "",
    dia_pago: "",
  });
  // La renta se captura + IVA; si viene de una cotización se guarda su total con IVA tal cual (ver totalDesdeSubtotal).
  const [rentaCotizada, setRentaCotizada] = useState<number | null>(null);
  const rentaContratoConIva = totalDesdeSubtotal(formContrato.renta_mensual, rentaCotizada);
  const [archivoContrato, setArchivoContrato] = useState<File | null>(null);
  const [mostrarFormContrato, setMostrarFormContrato] = useState(false);
  const [guardandoContrato, setGuardandoContrato] = useState(false);
  const [contratoEnviado, setContratoEnviado] = useState(false);
  const [contratoExitoVisible, setContratoExitoVisible] = useState(false);
  const [aprobacionExitoNombre, setAprobacionExitoNombre] = useState<string | null>(null);
  const [confirmandoRechazo, setConfirmandoRechazo] = useState<Contrato | null>(null);
  const [errorContrato, setErrorContrato] = useState("");

  // Prospecto al que se le va a crear el contrato.
  const [busquedaProspectoContrato, setBusquedaProspectoContrato] = useState("");
  const [prospectoContrato, setProspectoContrato] = useState<ProspectoBusqueda | null>(null);
  const [mostrarListaProspectosContrato, setMostrarListaProspectosContrato] = useState(false);
  const prospectosContratoFiltrados = prospectosBusqueda.filter((p) => {
    if (!busquedaProspectoContrato.trim()) return true;
    const q = busquedaProspectoContrato.toLowerCase();
    return (
      p.nombre.toLowerCase().includes(q) ||
      (p.telefono || "").toLowerCase().includes(q) ||
      (p.email || "").toLowerCase().includes(q)
    );
  });

  // Cotizaciones ya trabajadas con ese prospecto (si las hay) — se ofrecen
  // para jalar sus datos al contrato en vez de volver a capturarlos.
  const [cotizacionesCandidatas, setCotizacionesCandidatas] = useState<CotizacionCandidata[]>([]);
  const [cotizacionSeleccionadaId, setCotizacionSeleccionadaId] = useState("");
  const [oficinaSeleccionadaId, setOficinaSeleccionadaId] = useState("");
  // Coworking no lleva depósito en garantía; Oficina Privada y Working Desk sí
  // (ver lib/contratoDocx.ts: Working Desk reutiliza la plantilla de Oficina
  // Privada, "siempre con depósito"). Sin oficina asignada tampoco lleva.
  const oficinaSelTipo = oficinasDisponibles.find((o) => o.id === oficinaSeleccionadaId)?.tipo;
  const llevaDeposito = !!oficinaSeleccionadaId && oficinaSelTipo !== "Coworking";

  async function seleccionarProspectoContrato(p: ProspectoBusqueda) {
    setProspectoContrato(p);
    setBusquedaProspectoContrato(p.nombre);
    setMostrarListaProspectosContrato(false);
    setFormContrato((prev) => ({ ...prev, dia_pago: p.dia_pago != null ? String(p.dia_pago) : prev.dia_pago }));

    if (!centro) return;
    // .or() de Supabase separa condiciones por coma — se limpia el nombre de
    // comas/paréntesis para no romper el filtro si el prospecto trae algo así.
    const nombreLimpio = p.nombre.replace(/[,()]/g, " ").trim();
    const filtros = [
      nombreLimpio ? `nombre_contesta_telefono.ilike.%${nombreLimpio}%` : null,
      p.telefono ? `telefono_contesta.eq.${p.telefono}` : null,
      p.email ? `correo_contesta.eq.${p.email}` : null,
    ]
      .filter(Boolean)
      .join(",");
    if (!filtros) return;
    const { data: cots } = await supabase
      .from("cotizaciones_comerciales")
      .select("id, fecha_inicio, fecha_fin, precio_neto, deposito_garantia, oficina_id, paquete_id, tipo_espacio")
      .eq("centro", centro)
      .or(filtros)
      .order("created_at", { ascending: false })
      .limit(5);
    setCotizacionesCandidatas(cots || []);
  }

  function limpiarProspectoContrato() {
    setProspectoContrato(null);
    setBusquedaProspectoContrato("");
    setMostrarListaProspectosContrato(false);
    setCotizacionesCandidatas([]);
    setCotizacionSeleccionadaId("");
    setOficinaSeleccionadaId("");
  }

  async function seleccionarCotizacionCandidata(cot: CotizacionCandidata) {
    setCotizacionSeleccionadaId(cot.id);
    setOficinaSeleccionadaId(cot.oficina_id || "");
    setRentaCotizada(cot.precio_neto != null ? Number(cot.precio_neto) : null);
    let horasSala = 0;
    if (cot.paquete_id) {
      const { data: paq } = await supabase
        .from("paquetes")
        .select("incluye_horas_sala_juntas")
        .eq("id", cot.paquete_id)
        .maybeSingle();
      horasSala = paq?.incluye_horas_sala_juntas || 0;
    }
    setFormContrato((prev) => ({
      ...prev,
      fecha_inicio: cot.fecha_inicio || prev.fecha_inicio,
      fecha_vencimiento: cot.fecha_fin || prev.fecha_vencimiento,
      renta_mensual: cot.precio_neto != null ? String(quitarIva(Number(cot.precio_neto))) : prev.renta_mensual,
      deposito_garantia: cot.deposito_garantia != null ? String(cot.deposito_garantia) : prev.deposito_garantia,
      horas_sala_juntas: horasSala ? String(horasSala) : prev.horas_sala_juntas,
    }));
  }

  async function agregarContrato(e: React.FormEvent) {
    e.preventDefault();
    setErrorContrato("");
    if (!prospectoContrato || !formContrato.fecha_vencimiento || !formContrato.renta_mensual) {
      setErrorContrato("Completa el prospecto, la fecha de vencimiento y la renta mensual");
      return;
    }
    setGuardandoContrato(true);

    let archivoUrl: string | null = null;
    if (archivoContrato) {
      const fileName = `${prospectoContrato.id}-${Date.now()}.${archivoContrato.name.split(".").pop() || "pdf"}`;
      const { error: uploadError } = await supabase.storage
        .from("contratos")
        .upload(fileName, archivoContrato, { contentType: archivoContrato.type, upsert: true });
      if (uploadError) {
        setErrorContrato("No se pudo subir el PDF: " + uploadError.message);
        setGuardandoContrato(false);
        return;
      }
      const { data: urlData } = supabase.storage.from("contratos").getPublicUrl(fileName);
      archivoUrl = urlData.publicUrl;
    }

    const { error: insertError } = await supabase.from("contratos").insert({
      // Sin cliente todavía — se liga hasta que se dé de alta la cuenta en
      // /alta-cliente. Mientras tanto, el nombre/correo del prospecto se
      // guardan en los mismos campos "historico" que ya usa el contrato
      // para mostrar el nombre cuando no hay user_id (ver fetchTodo arriba).
      user_id: null,
      cliente_nombre_historico: prospectoContrato.nombre,
      cliente_email_historico: prospectoContrato.email || null,
      cliente_empresa_historico: prospectoContrato.empresa || null,
      cotizacion_id: cotizacionSeleccionadaId || null,
      oficina_id: oficinaSeleccionadaId || null,
      centro,
      fecha_inicio: formContrato.fecha_inicio,
      fecha_vencimiento: formContrato.fecha_vencimiento,
      renta_mensual: rentaContratoConIva,
      deposito_garantia: llevaDeposito ? Number(formContrato.deposito_garantia) || 0 : 0,
      horas_sala_juntas: Number(formContrato.horas_sala_juntas) || 0,
      dia_pago: formContrato.dia_pago ? Number(formContrato.dia_pago) : null,
      // Igual que todo contrato creado desde Cotizar: entra "pre_aprobado" y
      // pasa por la lista de arriba (subir el PDF firmado y Aprobar), que es
      // donde se generan sus cobros — nunca se crea "vigente" directo.
      estatus: "pre_aprobado",
      archivo_url: archivoUrl,
    });

    setGuardandoContrato(false);
    if (insertError) {
      setErrorContrato("No se pudo guardar el contrato. Intenta de nuevo.");
      return;
    }

    setFormContrato({
      fecha_inicio: new Date().toISOString().split("T")[0],
      fecha_vencimiento: "",
      renta_mensual: "",
      deposito_garantia: "",
      horas_sala_juntas: "",
      dia_pago: "",
    });
    setRentaCotizada(null);
    setArchivoContrato(null);
    limpiarProspectoContrato();
    setMostrarFormContrato(false);
    setContratoEnviado(true);
    setTimeout(() => setContratoEnviado(false), 1800);
    setContratoExitoVisible(true);
    if (centro) fetchTodo(centro);
  }

  return (
    <div className="panel">
      <div className="rep-header">
        <Link className="rep-back" href="/dashboard">
          ← Regresar
        </Link>
        <p className="rep-title">Contratos</p>
        {miRol !== "ventas" && <p className="rep-sub">{centro || "Selecciona un centro"}</p>}
        {centrosDisponibles.length > 1 && (
          <div className="centro-selector">
            <select value={centro || ""} onChange={(e) => setCentro(e.target.value)}>
              {centrosDisponibles.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="rep-content">
        {miRol === "ejecutiva_ventas" && (
          <>
            <ContratosVentas contratoIdInicial={contratoIdDesdeUrl} soloPropios onCambio={() => centro && fetchTodo(centro)} />
            <p className="panel-section-label" style={{ marginTop: 12 }}>
              Todos los contratos de {centro} (solo consulta)
            </p>
          </>
        )}
        {miRol === "ventas" ? (
          // Ventas: lleva los contratos de sus propias cotizaciones y firma los que le manda la administradora.
          <ContratosVentas contratoIdInicial={contratoIdDesdeUrl} />
        ) : !centro ? (
          <div className="empty-card">Tu cuenta no tiene un centro asignado</div>
        ) : loading ? (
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
            {!soloConsulta && (
            <div style={{ display: "flex", gap: 8 }}>
              <button
                className={"centro-tab" + (vistaContratos === "pendientes" ? " active" : "")}
                onClick={() => setVistaContratos("pendientes")}
              >
                ⏳ Pendientes de aprobación ({contratosPendientes.length})
              </button>
              <button
                className={"centro-tab" + (vistaContratos === "todos" ? " active" : "")}
                onClick={() => setVistaContratos("todos")}
              >
                📄 Todos los contratos ({contratosFiltrados.length})
              </button>
              <button
                className={"centro-tab" + (vistaContratos === "por_renovar" ? " active" : "")}
                onClick={() => setVistaContratos("por_renovar")}
              >
                🔄 Por renovar ({contratosPorRenovar.length})
              </button>
            </div>
            )}

            <input
              placeholder="Buscar por nombre, empresa, teléfono, correo o folio..."
              value={busquedaContratos}
              onChange={(e) => setBusquedaContratos(e.target.value)}
              style={{ border: "1px solid #eee", borderRadius: 10, padding: "10px 12px", width: "100%" }}
            />

            {vistaContratos === "pendientes" && (
              <div className="rep-ocupacion-card">
                {contratosPendientes.length === 0 ? (
                  <p style={{ fontSize: 13, color: "#888", margin: 0 }}>Sin contratos pendientes de aprobación</p>
                ) : (
                  contratosPendientes.map((c) => (
                  <div className="contrato-card-admin" key={c.id}>
                    <div className="contrato-card-top">
                      <div>
                        <p className="contrato-cliente-nombre">
                          {c.cliente_nombre || "Cliente"} {c.cliente_empresa ? `· ${c.cliente_empresa}` : ""}
                        </p>
                        {c.folio && <p className="contrato-detalle" style={{ fontWeight: 600 }}>Folio {c.folio}</p>}
                        <p className="contrato-detalle">{c.cliente_email}</p>
                        <p className="contrato-detalle">
                          ${c.renta_mensual.toLocaleString("es-MX")}/mes {c.plan_nombre ? `· ${c.plan_nombre}` : ""}
                          {etiquetaFormaPago(c.forma_pago) ? ` · ${etiquetaFormaPago(c.forma_pago)}` : ""}
                        </p>
                      </div>
                      <span className="factura-badge" style={{ background: ESTATUS_LABEL.pre_aprobado.bg }}>
                        <span className="factura-badge-text" style={{ color: ESTATUS_LABEL.pre_aprobado.color }}>
                          {ETAPA_LABEL[etapaContrato(c)]}
                        </span>
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                      <button
                        className="btn-aceptar"
                        onClick={() => aprobarContrato(c)}
                        disabled={procesandoAprobacion === c.id || !c.archivo_firmado_url}
                      >
                        ✓ Aprobar
                      </button>
                      <button
                        className="btn-rechazar"
                        onClick={() => setConfirmandoRechazo(c)}
                        disabled={procesandoAprobacion === c.id}
                      >
                        ✗ Rechazar
                      </button>
                      {!c.archivo_firmado_url && (
                        <p style={{ fontSize: 12, color: "#a3701f", width: "100%", margin: "6px 0 0" }}>
                          ⚠️ Para aprobar falta la versión firmada: abre "Editar" y sigue los pasos.
                        </p>
                      )}
                      <button
                        className="tel-borrar-btn"
                        style={{ color: "#0d1b3e", fontWeight: 600 }}
                        onClick={() => setContratoEditando(c)}
                      >
                        ✎ Editar
                      </button>
                    </div>
                  </div>
                  ))
                )}
              </div>
            )}

            {(vistaContratos === "todos" || vistaContratos === "por_renovar") && (
            <div className="rep-ocupacion-card">
            <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center" }}>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn-exportar"
                  onClick={() =>
                    exportarExcel(
                      `contratos-${centro}`,
                      contratos.map((c) => ({
                        Cliente: c.cliente_nombre || "",
                        Correo: c.cliente_email || "",
                        Empresa: c.cliente_empresa || "",
                        Inicio: c.fecha_inicio,
                        "Fin (vencimiento o baja)": c.fecha_baja || c.fecha_vencimiento,
                        "Renta mensual": c.renta_mensual,
                        "Horas sala de juntas": c.horas_sala_juntas || 0,
                        Estatus: c.estatus || "",
                        "Monto adeudado": c.monto_adeudado || 0,
                      }))
                    )
                  }
                >
                  📥 Excel
                </button>
                {!soloConsulta && (
                <button
                  className="tel-borrar-btn"
                  style={{ color: "#0d1b3e", fontWeight: 600 }}
                  onClick={() => setMostrarFormContrato((v) => !v)}
                >
                  {mostrarFormContrato ? "Cancelar" : "+ Nuevo contrato"}
                </button>
                )}
              </div>
            </div>

            {mostrarFormContrato && (
              <form className="form-card" onSubmit={agregarContrato}>
                <p className="sub-label">Prospecto</p>
                {prospectoContrato ? (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      border: "1px solid #eee",
                      borderRadius: 8,
                      padding: "8px 10px",
                    }}
                  >
                    <span style={{ fontSize: 14 }}>
                      {prospectoContrato.nombre}
                      {prospectoContrato.telefono ? ` · ${prospectoContrato.telefono}` : ""}
                      {prospectoContrato.email ? ` · ${prospectoContrato.email}` : ""}
                    </span>
                    <button type="button" className="tel-borrar-btn" onClick={limpiarProspectoContrato}>
                      Cambiar
                    </button>
                  </div>
                ) : (
                  <div style={{ position: "relative" }}>
                    <input
                      placeholder="Buscar prospecto por nombre, teléfono o correo..."
                      value={busquedaProspectoContrato}
                      onChange={(e) => {
                        setBusquedaProspectoContrato(e.target.value);
                        setMostrarListaProspectosContrato(true);
                      }}
                      onFocus={() => setMostrarListaProspectosContrato(true)}
                      onBlur={() => setTimeout(() => setMostrarListaProspectosContrato(false), 150)}
                      style={{ border: "1px solid #eee", borderRadius: 10, padding: "10px 12px", width: "100%" }}
                    />
                    {mostrarListaProspectosContrato && (
                      <div
                        style={{
                          position: "absolute",
                          zIndex: 10,
                          top: "100%",
                          left: 0,
                          right: 0,
                          marginTop: 4,
                          background: "#fff",
                          border: "1px solid #eee",
                          borderRadius: 10,
                          maxHeight: 260,
                          overflowY: "auto",
                          boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                        }}
                      >
                        {prospectosContratoFiltrados.length === 0 ? (
                          <p style={{ fontSize: 12, color: "#aaa", margin: 0, padding: "10px 12px" }}>
                            Sin prospectos que coincidan. Regístralo primero en Prospectos (pestaña Centro).
                          </p>
                        ) : (
                          prospectosContratoFiltrados.map((p) => (
                            <button
                              type="button"
                              key={p.id}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => seleccionarProspectoContrato(p)}
                              style={{
                                display: "block",
                                width: "100%",
                                textAlign: "left",
                                padding: "10px 12px",
                                fontSize: 13,
                                background: "none",
                                border: "none",
                                borderBottom: "1px solid #f2f2f2",
                                cursor: "pointer",
                              }}
                            >
                              <span style={{ fontWeight: 600, color: "#1a1a1a", display: "block" }}>{p.nombre}</span>
                              <span style={{ display: "block", fontSize: 11, color: "#888" }}>
                                {p.telefono || "Sin teléfono"} {p.email ? `· ${p.email}` : ""}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}

                {prospectoContrato && cotizacionesCandidatas.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <p className="sub-label">Cotización de este prospecto (opcional, jala sus datos)</p>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {cotizacionesCandidatas.map((cot) => (
                        <button
                          type="button"
                          key={cot.id}
                          className="tel-borrar-btn"
                          style={{
                            textAlign: "left",
                            border: cotizacionSeleccionadaId === cot.id ? "2px solid #0d1b3e" : "1px solid #eee",
                            borderRadius: 8,
                            padding: "8px 10px",
                            color: "#0d1b3e",
                          }}
                          onClick={() => seleccionarCotizacionCandidata(cot)}
                        >
                          {cot.tipo_espacio || "Cotización"} · $
                          {(cot.precio_neto || 0).toLocaleString("es-MX")}/mes
                          {cot.fecha_inicio ? ` · desde ${cot.fecha_inicio}` : ""}
                          {cotizacionSeleccionadaId === cot.id ? " ✓" : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="tel-form-grid" style={{ marginTop: 10 }}>
                  <div>
                    <p className="sub-label">Fecha inicio</p>
                    <input
                      type="date"
                      value={formContrato.fecha_inicio}
                      onChange={(e) => setFormContrato({ ...formContrato, fecha_inicio: e.target.value })}
                    />
                  </div>
                  <div>
                    <p className="sub-label">Fecha vencimiento</p>
                    <input
                      type="date"
                      value={formContrato.fecha_vencimiento}
                      onChange={(e) => setFormContrato({ ...formContrato, fecha_vencimiento: e.target.value })}
                    />
                  </div>
                  <div>
                    <p className="sub-label">Renta mensual + IVA</p>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Sin IVA"
                      value={formContrato.renta_mensual}
                      onChange={(e) => setFormContrato({ ...formContrato, renta_mensual: e.target.value })}
                    />
                    {rentaContratoConIva > 0 && (
                      <p style={{ fontSize: 11, color: "#aaa", margin: "4px 0 0" }}>Con IVA: ${rentaContratoConIva.toLocaleString("es-MX")} al mes</p>
                    )}
                  </div>
                  {llevaDeposito && (
                    <div>
                      <p className="sub-label">Depósito en garantía</p>
                      <input
                        type="number"
                        step="0.01"
                        value={formContrato.deposito_garantia}
                        onChange={(e) => setFormContrato({ ...formContrato, deposito_garantia: e.target.value })}
                      />
                      <p style={{ fontSize: 11, color: "#aaa", margin: "4px 0 0" }}>
                        Se cobra + 16% de IVA al aprobar el contrato.
                      </p>
                    </div>
                  )}
                  <div>
                    <p className="sub-label">Oficina (si es privada)</p>
                    <select value={oficinaSeleccionadaId} onChange={(e) => setOficinaSeleccionadaId(e.target.value)}>
                      <option value="">Sin oficina asignada</option>
                      {oficinasDisponibles.map((o) => (
                        <option key={o.id} value={o.id}>
                          Oficina {o.numero} ({o.tipo}){o.estado === "ocupada" ? " — ocupada" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <p className="sub-label">Horas sala de juntas</p>
                    <input
                      type="number"
                      value={formContrato.horas_sala_juntas}
                      onChange={(e) => setFormContrato({ ...formContrato, horas_sala_juntas: e.target.value })}
                    />
                  </div>
                </div>

                <p className="sub-label">Subir contrato (PDF, opcional)</p>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  onChange={(e) => setArchivoContrato(e.target.files?.[0] || null)}
                />

                {errorContrato && <p style={{ color: "#A32D2D", fontSize: 13 }}>{errorContrato}</p>}

                <button
                  className={"btn-enviar" + (guardandoContrato ? " sending" : "") + (contratoEnviado ? " sent" : "")}
                  type="submit"
                  disabled={guardandoContrato}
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
                  <span className="btn-enviar-text">+ Guardar contrato</span>
                </button>
              </form>
            )}

            {listaContratos.length === 0 ? (
              <div className="empty-card">
                {vistaContratos === "por_renovar"
                  ? "No hay contratos por vencer ni vencidos 🎉"
                  : busquedaContratos
                  ? "Sin contratos que coincidan con la búsqueda"
                  : `Sin contratos registrados en ${centro}`}
              </div>
            ) : (
              listaContratos.map((c) => {
                const esInactivoDebe = c.estatus === "inactivo_debe";
                const venc = estadoVencimiento(c);
                const badge = ESTATUS_LABEL[c.estatus || ""] || { label: c.estatus || "—", bg: "#F0F0F0", color: "#555" };
                const etiqueta = esInactivoDebe
                  ? `⚠️ Inactivo · debe $${Number(c.monto_adeudado || 0).toLocaleString("es-MX")}`
                  : badge.label;
                const fechaFin = c.fecha_baja || c.fecha_vencimiento;

                return (
                  <div className="contrato-card-admin" key={c.id}>
                    <div className="contrato-card-top">
                      <div>
                        <p className="contrato-cliente-nombre">
                          {c.cliente_nombre || "Cliente"} {c.cliente_empresa ? `· ${c.cliente_empresa}` : ""}
                        </p>
                        {c.folio && <p className="contrato-detalle" style={{ fontWeight: 600 }}>Folio {c.folio}</p>}
                        <p className="contrato-detalle">{c.cliente_email}</p>
                        <p className="contrato-detalle">
                          Ocupó del {c.fecha_inicio} al {fechaFin}
                          {c.fecha_baja && c.fecha_baja !== c.fecha_vencimiento
                            ? " (salió antes de lo previsto)"
                            : ""}
                        </p>
                        <p className="contrato-detalle">
                          ${c.renta_mensual.toLocaleString("es-MX")}/mes
                          {c.horas_sala_juntas ? ` · ${c.horas_sala_juntas}h sala de juntas` : ""}
                          {c.horas_bolsa ? ` · ${c.horas_bolsa}h Cowork` : ""}
                          {c.dia_pago ? ` · paga el día ${c.dia_pago}` : ""}
                        </p>
                        {c.plan_nombre && <p className="contrato-detalle">{c.plan_nombre}</p>}
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                        <span className="factura-badge" style={{ background: badge.bg }}>
                          <span className="factura-badge-text" style={{ color: badge.color }}>
                            {etiqueta}
                          </span>
                        </span>
                        {venc && venc.tipo !== "ok" && (
                          <span className="factura-badge" style={{ background: venc.tipo === "vencido" ? "#fde8e8" : "#fff4e5" }}>
                            <span className="factura-badge-text" style={{ color: venc.tipo === "vencido" ? "#A32D2D" : "#9a5a00" }}>
                              {venc.tipo === "vencido"
                                ? `🔴 Vencido hace ${Math.abs(venc.dias)} día${Math.abs(venc.dias) === 1 ? "" : "s"}`
                                : venc.dias === 0
                                ? "🟠 Vence hoy"
                                : `🟠 Vence en ${venc.dias} día${venc.dias === 1 ? "" : "s"}`}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                    {c.archivo_url ? (
                      <button
                        type="button"
                        className="ver-pdf-btn"
                        onClick={() => abrirArchivoContrato(c.id, c.archivo_url!)}
                        disabled={abriendoArchivoId === c.id}
                      >
                        {abriendoArchivoId === c.id ? "Abriendo…" : "📥 Ver y descargar contrato"}
                      </button>
                    ) : (
                      <p style={{ fontSize: 12, color: "#aaa", margin: 0 }}>Sin contrato PDF adjunto</p>
                    )}
                    {!soloConsulta && !c.user_id && c.estatus !== "rechazado" && (
                      <a className="ver-pdf-btn" href={`/alta-cliente?contratoId=${c.id}`}>
                        Continuar en Alta de cliente →
                      </a>
                    )}
                    {!soloConsulta && (
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                      <button
                        className="tel-borrar-btn"
                        style={{ color: "#0d1b3e", fontWeight: 600 }}
                        onClick={() => setContratoEditando(c)}
                      >
                        ✎ Editar
                      </button>
                      {c.estatus === "vigente" && (
                        <button
                          className="tel-borrar-btn"
                          style={{ color: "#0d1b3e", fontWeight: 600 }}
                          onClick={() => (renovandoId === c.id ? cerrarRenovacion() : abrirRenovacion(c))}
                        >
                          {renovandoId === c.id ? "Cancelar renovación" : "🔄 Renovar"}
                        </button>
                      )}
                    </div>
                    )}

                    {renovandoId === c.id && (
                      <div style={{ border: "1px solid #eee", borderRadius: 10, padding: 10, marginTop: 8 }}>
                        <p className="sub-label">Renta actual: ${c.renta_mensual.toLocaleString("es-MX")}/mes</p>
                        <div className="tel-form-grid">
                          <div>
                            <p className="sub-label">Nueva fecha de vencimiento</p>
                            <input
                              type="date"
                              value={formRenovacion.fecha_vencimiento}
                              onChange={(e) => setFormRenovacion({ ...formRenovacion, fecha_vencimiento: e.target.value })}
                            />
                          </div>
                          <div>
                            <p className="sub-label">% de incremento (opcional)</p>
                            <input
                              type="number"
                              step="0.01"
                              value={formRenovacion.porcentaje_incremento}
                              onChange={(e) => setFormRenovacion({ ...formRenovacion, porcentaje_incremento: e.target.value })}
                            />
                          </div>
                        </div>
                        {Number(formRenovacion.porcentaje_incremento) > 0 && (
                          <p style={{ fontSize: 12, color: "#555", margin: "6px 0 0" }}>
                            Nueva renta: $
                            {(
                              Math.round(c.renta_mensual * (1 + Number(formRenovacion.porcentaje_incremento) / 100) * 100) / 100
                            ).toLocaleString("es-MX")}
                            /mes
                          </p>
                        )}
                        <p className="sub-label" style={{ marginTop: 10 }}>Contrato nuevo (obligatorio)</p>
                        <FileDropzone files={archivoRenovacion} onChange={setArchivoRenovacion} maxFiles={1} accept="application/pdf,.doc,.docx,image/*" />
                        <p style={{ fontSize: 11, color: "#888", margin: "2px 0 0" }}>
                          Reemplaza el contrato anterior. Sube el contrato nuevo (firmado) para que quede ligado a esta renovación.
                        </p>
                        {errorRenovacion && <p style={{ color: "#A32D2D", fontSize: 12, marginTop: 6 }}>{errorRenovacion}</p>}
                        <button
                          className="btn-aceptar"
                          style={{ marginTop: 8 }}
                          onClick={() => guardarRenovacion(c)}
                          disabled={guardandoRenovacion}
                        >
                          {guardandoRenovacion ? "Renovando…" : "✓ Confirmar renovación"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
            </div>
            )}
          </>
        )}
      </div>

      {contratoExitoVisible && (
        <div className="modal-overlay" onClick={() => setContratoExitoVisible(false)}>
          <div className="invitado-exito-card" onClick={(e) => e.stopPropagation()}>
            <div className="invitado-exito-icono">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </div>
            <p className="invitado-exito-titulo">¡Se agregó con éxito!</p>
            <p className="invitado-exito-mensaje">El contrato se guardó como pre-aprobado.</p>
            <button className="invitado-exito-btn" onClick={() => setContratoExitoVisible(false)}>
              Entendido
            </button>
          </div>
        </div>
      )}

      {aprobacionExitoNombre && (
        <div className="modal-overlay" onClick={() => setAprobacionExitoNombre(null)}>
          <div className="invitado-exito-card" onClick={(e) => e.stopPropagation()}>
            <div className="invitado-exito-icono">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </div>
            <p className="invitado-exito-titulo">¡Se agregó con éxito!</p>
            <p className="invitado-exito-mensaje">El contrato de {aprobacionExitoNombre} ya está vigente.</p>
            <button className="invitado-exito-btn" onClick={() => setAprobacionExitoNombre(null)}>
              Entendido
            </button>
          </div>
        </div>
      )}

      {confirmandoRechazo && (
        <div className="modal-overlay" onClick={() => setConfirmandoRechazo(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">Rechazar contrato</p>
            <p className="sub-label" style={{ marginTop: 8 }}>
              ¿Rechazar este contrato? El cliente no quedará activo con este plan.
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button className="tel-borrar-btn" onClick={() => setConfirmandoRechazo(null)}>
                Cancelar
              </button>
              <button className="btn-rechazar" onClick={() => rechazarContrato(confirmandoRechazo)}>
                ✗ Rechazar
              </button>
            </div>
          </div>
        </div>
      )}

      {contratoEditando && !soloConsulta && (
        <ContratoModal
          contrato={contratoEditando}
          onClose={() => setContratoEditando(null)}
          onGuardado={() => {
            setContratoEditando(null);
            if (centro) fetchTodo(centro);
          }}
          onRefrescar={() => {
            if (centro) fetchTodo(centro);
          }}
        />
      )}
    </div>
  );
}
