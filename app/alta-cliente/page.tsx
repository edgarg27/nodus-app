"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { conIva } from "@/lib/adicionales";
import {
  CAMPOS_DOMICILIO_FISCAL,
  DOMICILIO_FISCAL_VACIO,
  REGIMENES_FISCALES,
  USO_CFDI_DEFAULT,
  avisosDatosFiscales,
  normalizarRfc,
  usosParaTipo,
  validarDatosFiscales,
} from "@/lib/datosFiscales";
import AnexosZora, { ANEXOS_VACIOS, guardarAnexos, hayAnexos, validarAnexos, type Anexos, type Oficina, type ResultadoAnexos } from "./AnexosZora";
import Link from "next/link";

import { CENTROS_POR_ROL, esVendedora } from "@/lib/roles";

const ROLES_GLOBALES = ["sistemas", "superadmin", "gerente", "gerente_ventas"];
const CENTROS_SUGERIDOS = ["Bosques", "Punto 45", "San Telmo", "Puerta Bajío Piso 2", "Puerta Bajío Piso 8", "Stadium", "ILEVA"];
const FISCAL_VACIO = { nombre_fiscal: "", regimen_fiscal: "", cp_fiscal: "", uso_cfdi: USO_CFDI_DEFAULT };

// Lead registrado en la pestaña Prospectos de Centro — no tiene cuenta
// (profiles.id), así que elegirlo aquí solo precarga los campos del
// formulario, nunca crea la cuenta por sí solo.
type ProspectoBusqueda = {
  id: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  empresa: string | null;
  rfc: string | null;
  dia_pago: number | null;
};

// Contrato creado desde Cotizar sin cliente ligado todavía (cliente_id
// null) — pendiente de conectarse a una cuenta real. nombreContesta/
// telefono/correo/tipoEspacio vienen de su cotizacion_id (cotizaciones_
// comerciales), que es la única referencia de contacto que tiene mientras
// no hay cuenta.
type ContratoPendiente = {
  id: string;
  dia_pago?: number | null;
  fecha_inicio: string;
  fecha_vencimiento: string;
  renta_mensual: number;
  forma_pago: string | null;
  horas_sala_juntas: number | null;
  deposito_garantia: number | null;
  estatus: string | null;
  cotizacion_id: string | null;
  oficina_id: string | null;
  rfc: string | null;
  nombre_fiscal?: string | null;
  regimen_fiscal?: string | null;
  cp_fiscal?: string | null;
  uso_cfdi?: string | null;
  nombreContesta: string | null;
  telefono: string | null;
  correo: string | null;
  razonSocial: string | null;
  empresaHistorica: string | null;
  tipoEspacio: string | null;
};

// Cliente que ya tiene cuenta en el centro: se le liga otro contrato (ej. tiene su oficina privada y ahora renta
// Working Desk) sin crear otra cuenta con el mismo correo.
type ClienteExistente = {
  id: string;
  nombre: string | null;
  email: string | null;
  empresa: string | null;
  numero_usuario: string | null;
  dia_pago: number | null;
};

// Para comparar al buscar clientes repetidos: sin acentos, mayúsculas ni espacios de más.
function normalizarTexto(v: string | null | undefined) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Los últimos 10 dígitos (quita lada +52, espacios y guiones). Menos de 10 no cuenta.
function normalizarTelefono(v: string | null | undefined) {
  const d = String(v || "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
}

// RFC genéricos (público en general / extranjero): los comparten muchos clientes, no indican que sea el mismo.
const RFC_GENERICOS_DUPLICADO = ["XAXX010101000", "XEXX010101000"];

type PosibleDuplicado = {
  id: string;
  nombre: string | null;
  empresa: string | null;
  numero_usuario: string | null;
  activo: boolean | null;
  motivos: string[];
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function AltaClienteInner() {
  const supabase = createClient();
  const searchParams = useSearchParams();
  // Handoff desde la pestaña Prospectos de Centro (botón "👤 Nuevo cliente"
  // en cada tarjeta) — precarga nombre/correo/teléfono y, si el registro
  // se completa, marca ese prospecto como "convertido".
  const nombreDesdeUrl = searchParams.get("nombre") || "";
  const emailDesdeUrl = searchParams.get("email") || "";
  const telefonoDesdeUrl = searchParams.get("telefono") || "";
  const empresaDesdeUrl = searchParams.get("empresa") || "";
  const rfcDesdeUrl = searchParams.get("rfc") || "";
  const diaPagoDesdeUrl = searchParams.get("diaPago") || "";
  const prospectoIdDesdeUrl = searchParams.get("prospectoId") || "";
  // Handoff desde "Continuar en Alta de cliente →" en /contratos — preselecciona
  // el contrato ya aprobado en vez de obligar a buscarlo de nuevo en la lista.
  const contratoIdDesdeUrl = searchParams.get("contratoId") || "";
  const [loading, setLoading] = useState(true);
  const [miRol, setMiRol] = useState("");
  const [centro, setCentro] = useState<string | null>(null);
  const [centrosDisponibles, setCentrosDisponibles] = useState<string[]>([]);

  const esGlobal = ROLES_GLOBALES.includes(miRol);
  // Asesora y Ejecutiva de Ventas: dan de alta a los clientes de sus propias cotizaciones, en cualquiera de sus centros.
  const esVentas = esVendedora(miRol);
  const [miId, setMiId] = useState("");

  useEffect(() => {
    init();
  }, []);

  // ---------- Prospecto (opcional) ----------
  // Buscador de leads ya registrados en la pestaña Prospectos — igual que
  // en Cotizar, elegir uno solo precarga los campos de abajo, no liga
  // ninguna cuenta. Al registrar el cliente, ese prospecto se marca como
  // "convertido" (lo mismo que ya pasaba al venir del botón "👤 Nuevo
  // cliente" de esa pestaña, vía prospectoIdDesdeUrl).
  const [prospectosBusqueda, setProspectosBusqueda] = useState<ProspectoBusqueda[]>([]);
  const [busquedaProspecto, setBusquedaProspecto] = useState("");
  const [prospectoSeleccionadoId, setProspectoSeleccionadoId] = useState("");
  const [mostrarListaProspectos, setMostrarListaProspectos] = useState(false);

  useEffect(() => {
    if (centro) cargarProspectos(centro);
  }, [centro]);

  async function cargarProspectos(c: string) {
    const { data } = await supabase
      .from("prospectos")
      .select("id, nombre, telefono, email, empresa, rfc, dia_pago")
      .eq("centro", c)
      .order("created_at", { ascending: false });
    setProspectosBusqueda(data || []);
  }

  const prospectosFiltrados = useMemo(() => {
    if (!busquedaProspecto.trim()) return prospectosBusqueda;
    const q = busquedaProspecto.toLowerCase();
    return prospectosBusqueda.filter(
      (p) =>
        p.nombre?.toLowerCase().includes(q) ||
        p.email?.toLowerCase().includes(q) ||
        p.telefono?.toLowerCase().includes(q)
    );
  }, [busquedaProspecto, prospectosBusqueda]);

  function seleccionarProspecto(p: ProspectoBusqueda) {
    setProspectoSeleccionadoId(p.id);
    setBusquedaProspecto(p.nombre);
    setMostrarListaProspectos(false);
    setFormCliente((prev) => ({
      ...prev,
      nombre: p.nombre,
      email: p.email || prev.email,
      empresa: p.empresa || prev.empresa,
      rfc: p.rfc || prev.rfc,
      telefono: p.telefono || prev.telefono,
      diaPago: p.dia_pago != null ? String(p.dia_pago) : prev.diaPago,
    }));
  }

  function limpiarProspecto() {
    setProspectoSeleccionadoId("");
    setBusquedaProspecto("");
    setMostrarListaProspectos(false);
  }

  // ---------- Contrato a ligar (obligatorio) ----------
  // El proceso real es Prospecto → Cotizar (el contrato nace ahí, sin
  // cliente ligado todavía: cliente_id null) → se sube y aprueba el
  // contrato → HASTA ENTONCES se da de alta la cuenta. Así que aquí no se
  // crea un contrato nuevo — se busca uno YA existente sin cliente y se
  // liga a la cuenta que se acaba de crear. Si ese contrato ya estaba
  // "Aprobado/Vigente" (se aprobó sin cliente, así que sus cobros de
  // renta/depósito+adicionales nunca se generaron), se generan justo al
  // ligarlo.
  const [contratosPendientes, setContratosPendientes] = useState<ContratoPendiente[]>([]);
  const [busquedaContrato, setBusquedaContrato] = useState("");
  const [contratoSeleccionadoId, setContratoSeleccionadoId] = useState("");
  const [mostrarListaContratos, setMostrarListaContratos] = useState(false);
  const [errorContrato, setErrorContrato] = useState("");
  // Cómo llega el contrato: uno que ya está en Contratos, uno de ZORA que se captura aquí, o ninguno (quien solo
  // renta una sala de juntas o un day pass).
  const [modoContrato, setModoContrato] = useState<"ligar" | "anexar" | "ninguno">("ligar");
  // Acceso: por omisión se le manda el correo para que ponga su contraseña; si no se puede (no tiene correo, no le
  // interesa la cuenta, migración), se crea con una contraseña generada y sin mandarle nada.
  const [sinCorreo, setSinCorreo] = useState(false);
  const [anexos, setAnexos] = useState<Anexos>(ANEXOS_VACIOS);
  const [verAnexos, setVerAnexos] = useState(false);
  const [oficinas, setOficinas] = useState<Oficina[]>([]);

  useEffect(() => {
    if (centro) cargarContratosPendientes(centro);
    if (centro)
      supabase
        .from("oficinas")
        .select("id, numero, tipo, estado, compartida")
        .eq("centro", centro)
        .then(({ data }) =>
          setOficinas(
            ((data as Oficina[]) || []).sort((a, b) => (a.numero || "").localeCompare(b.numero || "", "es", { numeric: true }))
          )
        );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centro]);

  // Una vez que llega la lista, si venimos de "Continuar en Alta de
  // cliente →" (contratoId por URL) se preselecciona ese contrato.
  useEffect(() => {
    if (!contratoIdDesdeUrl || contratoSeleccionadoId) return;
    const c = contratosPendientes.find((ct) => ct.id === contratoIdDesdeUrl);
    if (c) seleccionarContrato(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contratosPendientes, contratoIdDesdeUrl]);

  async function cargarContratosPendientes(c: string) {
    const { data: conts } = await supabase
      .from("contratos")
      .select(
        "id, dia_pago, fecha_inicio, fecha_vencimiento, renta_mensual, forma_pago, horas_sala_juntas, deposito_garantia, estatus, cotizacion_id, oficina_id, rfc, nombre_fiscal, regimen_fiscal, cp_fiscal, uso_cfdi, cliente_empresa_historico"
      )
      .is("user_id", null)
      .eq("centro", c)
      .order("fecha_inicio", { ascending: false });

    const cotizacionIds = Array.from(
      new Set((conts || []).map((ct) => ct.cotizacion_id).filter((id): id is string => !!id))
    );
    const cotPorId: Record<
      string,
      {
        nombre_contesta_telefono: string | null;
        telefono_contesta: string | null;
        correo_contesta: string | null;
        tipo_espacio: string | null;
        razon_social: string | null;
        created_by: string | null;
      }
    > = {};
    if (cotizacionIds.length > 0) {
      const { data: cots } = await supabase
        .from("cotizaciones_comerciales")
        .select("id, nombre_contesta_telefono, telefono_contesta, correo_contesta, tipo_espacio, razon_social, created_by")
        .in("id", cotizacionIds);
      (cots || []).forEach((c2) => {
        cotPorId[c2.id] = c2;
      });
    }

    const visibles = (conts || []).filter((ct) => !esVentas || (!!ct.cotizacion_id && cotPorId[ct.cotizacion_id]?.created_by === miId));
    setContratosPendientes(
      visibles.map((ct) => {
        const cot = ct.cotizacion_id ? cotPorId[ct.cotizacion_id] : null;
        return {
          ...ct,
          nombreContesta: cot?.nombre_contesta_telefono || null,
          telefono: cot?.telefono_contesta || null,
          correo: cot?.correo_contesta || null,
          razonSocial: cot?.razon_social || null,
          empresaHistorica: ct.cliente_empresa_historico || null,
          tipoEspacio: cot?.tipo_espacio || null,
        };
      })
    );
  }

  const contratosFiltrados = useMemo(() => {
    if (!busquedaContrato.trim()) return contratosPendientes;
    const q = busquedaContrato.toLowerCase();
    return contratosPendientes.filter(
      (c) =>
        c.nombreContesta?.toLowerCase().includes(q) ||
        c.correo?.toLowerCase().includes(q) ||
        c.telefono?.toLowerCase().includes(q) ||
        c.tipoEspacio?.toLowerCase().includes(q)
    );
  }, [busquedaContrato, contratosPendientes]);

  function seleccionarContrato(c: ContratoPendiente) {
    setContratoSeleccionadoId(c.id);
    // Datos fiscales que se capturaron al aceptar la cotización: se precargan y se pueden corregir.
    if (c.regimen_fiscal || c.cp_fiscal || c.nombre_fiscal) {
      setFiscal({
        nombre_fiscal: c.nombre_fiscal || "",
        regimen_fiscal: c.regimen_fiscal || "",
        cp_fiscal: c.cp_fiscal || "",
        uso_cfdi: c.uso_cfdi || USO_CFDI_DEFAULT,
      });
    }
    setBusquedaContrato(c.nombreContesta || c.tipoEspacio || "Contrato");
    setMostrarListaContratos(false);
    if (c.nombreContesta || c.telefono || c.correo || c.rfc || c.razonSocial || c.empresaHistorica) {
      setFormCliente((prev) => ({
        ...prev,
        nombre: prev.nombre || c.nombreContesta || "",
        telefono: prev.telefono || c.telefono || "",
        email: prev.email || c.correo || "",
        rfc: prev.rfc || c.rfc || "",
        empresa: prev.empresa || c.empresaHistorica || c.razonSocial || "",
      }));
    }
  }

  function limpiarContrato() {
    setContratoSeleccionadoId("");
    setBusquedaContrato("");
    setMostrarListaContratos(false);
    setErrorContrato("");
  }

  // Mismos 3 cobros que genera ContratoModal.tsx → aprobar() (renta,
  // depósito +16% IVA, adicionales) — se disparan aquí en vez de ahí porque
  // este contrato ya estaba "vigente" sin cliente, así que nunca se
  // generaron.
  async function generarCobrosPendientes(contratoId: string, clienteId: string, renta: number, deposito: number) {
    if (!centro) return;
    if (renta > 0) {
      try {
        await fetch("/api/pagos/crear", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clienteId, monto: renta, concepto: "Contrato", contratoId, centro }),
        });
      } catch {
        // no crítico
      }
    }
    if (deposito > 0) {
      const depositoConIva = round2(deposito * 1.16);
      try {
        await fetch("/api/pagos/crear", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clienteId,
            monto: depositoConIva,
            concepto: "Depósito en garantía (incl. IVA)",
            contratoId,
            centro,
          }),
        });
      } catch {
        // no crítico
      }
    }
    const { data: adicionales } = await supabase.from("contrato_adicionales").select("concepto, monto").eq("contrato_id", contratoId);
    for (const a of adicionales || []) {
      if (Number(a.monto) > 0) {
        try {
          await fetch("/api/pagos/crear", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              clienteId,
              monto: conIva(a.concepto, Number(a.monto)),
              concepto: `Adicional: ${a.concepto}`,
              contratoId,
              centro,
            }),
          });
        } catch {
          // no crítico
        }
      }
    }
  }

  // Liga un contrato sin cliente a una cuenta (nueva o que ya existía). Si ya estaba "vigente" (se aprobó sin
  // cliente, sus cobros nunca se generaron) los genera ahora, y marca ocupada su oficina.
  async function ligarContrato(contratoId: string, clienteId: string, diaPago: number): Promise<{ ligado: boolean; aviso: string }> {
    const contrato = contratosPendientes.find((c) => c.id === contratoId);
    const { data: ligados, error: updateError } = await supabase
      .from("contratos")
      .update({ user_id: clienteId, dia_pago: diaPago || null, ultimo_mes_gratis: tienePromocion })
      .eq("id", contratoId)
      // Que nadie más lo haya ligado mientras tanto.
      .is("user_id", null)
      .select("id");
    if (updateError || !ligados?.length) {
      return { ligado: false, aviso: "no se pudo ligar el contrato. Puedes ligarlo desde Contratos." };
    }
    if (contrato?.estatus === "vigente") {
      await generarCobrosPendientes(contratoId, clienteId, Number(contrato.renta_mensual) || 0, Number(contrato.deposito_garantia) || 0);
    }
    // Si el contrato es de una oficina privada (tiene oficina_id), esa
    // oficina se queda "disponible" en la tabla hasta este momento,
    // porque Cotizar solo la marca "ocupada" cuando ya hay un cliente
    // real (ver CotizarForm.tsx) — aquí, al fin, ya lo hay.
    if (contrato?.oficina_id) {
      const { error: oficinaError } = await supabase
        .from("oficinas")
        .update({ cliente_id: clienteId, estado: "ocupada" })
        .eq("id", contrato.oficina_id)
        // Un lugar compartido (Coworking C3–C11) nunca se marca ocupado.
        .eq("compartida", false);
      if (oficinaError) return { ligado: true, aviso: "el contrato quedó ligado y no se pudo marcar la oficina como ocupada." };
    }
    return { ligado: true, aviso: "" };
  }

  // ---------- Cliente que ya tiene cuenta ----------
  const [tipoAlta, setTipoAlta] = useState<"nuevo" | "existente">("nuevo");
  const [clientesExistentes, setClientesExistentes] = useState<ClienteExistente[]>([]);
  const [busquedaCliente, setBusquedaCliente] = useState("");
  const [clienteExistenteId, setClienteExistenteId] = useState("");
  const [mostrarListaClientes, setMostrarListaClientes] = useState(false);
  const [ligandoExistente, setLigandoExistente] = useState(false);
  // Resultado para el aviso final: a quién se le ligó y si hubo algo que revisar.
  const [ligadoAExistente, setLigadoAExistente] = useState<{ nombre: string; numero: string | null; aviso: string } | null>(null);

  useEffect(() => {
    if (!centro || tipoAlta !== "existente") return;
    supabase
      .from("profiles")
      .select("id, nombre, email, empresa, numero_usuario, dia_pago")
      .eq("rol", "cliente")
      .eq("centro", centro)
      .eq("activo", true)
      .order("nombre")
      .then(({ data }) => setClientesExistentes((data as ClienteExistente[]) || []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centro, tipoAlta]);

  const clientesFiltrados = useMemo(() => {
    const q = busquedaCliente.trim().toLowerCase();
    if (!q) return clientesExistentes;
    return clientesExistentes.filter((c) =>
      [c.nombre, c.email, c.empresa, c.numero_usuario].some((v) => (v || "").toLowerCase().includes(q))
    );
  }, [busquedaCliente, clientesExistentes]);

  const clienteExistente = clientesExistentes.find((c) => c.id === clienteExistenteId) || null;
  const contratoSeleccionado = contratosPendientes.find((c) => c.id === contratoSeleccionadoId) || null;

  function limpiarClienteExistente() {
    setClienteExistenteId("");
    setBusquedaCliente("");
    setMostrarListaClientes(false);
  }

  async function ligarAClienteExistente(e: React.FormEvent) {
    e.preventDefault();
    setErrorCliente("");
    setErrorContrato("");
    if (!clienteExistente) {
      setErrorCliente("Elige al cliente que ya tiene cuenta.");
      return;
    }
    if (!contratoSeleccionado) {
      setErrorContrato("Elige el contrato nuevo que se le va a ligar.");
      return;
    }
    // Contrato mes a mes: paga del 1 al 10. Si no, el día que trae el contrato o, si no trae, el del cliente.
    const diaPago =
      contratoSeleccionado.forma_pago === "mensual" ? 1 : Number(contratoSeleccionado.dia_pago || clienteExistente.dia_pago || 0);
    setLigandoExistente(true);
    const r = await ligarContrato(contratoSeleccionado.id, clienteExistente.id, diaPago);
    setLigandoExistente(false);
    if (!r.ligado) {
      setErrorContrato("No se pudo ligar el contrato. Revisa que siga pendiente en Contratos e intenta de nuevo.");
      return;
    }
    setLigadoAExistente({ nombre: clienteExistente.nombre || "el cliente", numero: clienteExistente.numero_usuario, aviso: r.aviso });
    setTienePromocion(false);
    setPromocionDetalle("");
    limpiarContrato();
    limpiarClienteExistente();
    if (centro) cargarContratosPendientes(centro);
  }

  async function init() {
    setLoading(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data: profile } = await supabase.from("profiles").select("rol, centro").eq("id", user.id).single();
    const rol = profile?.rol || "";
    setMiRol(rol);
    setMiId(user.id);
    if (ROLES_GLOBALES.includes(rol)) {
      setCentrosDisponibles(CENTROS_SUGERIDOS);
      setCentro(profile?.centro || CENTROS_SUGERIDOS[0]);
    } else if (esVendedora(rol)) {
      const [{ data: permitidos }, { data: contrato }] = await Promise.all([
        CENTROS_POR_ROL[rol]
          ? Promise.resolve({ data: CENTROS_POR_ROL[rol].map((centro) => ({ centro })) })
          : supabase.from("centros_permitidos").select("centro").eq("user_id", user.id),
        // Si viene de aprobar un contrato, se abre en el centro de ese contrato.
        contratoIdDesdeUrl
          ? supabase.from("contratos").select("centro").eq("id", contratoIdDesdeUrl).maybeSingle()
          : Promise.resolve({ data: null as { centro: string } | null }),
      ]);
      const lista = (permitidos || []).map((p) => p.centro as string);
      const misCentros = CENTROS_SUGERIDOS.filter((c) => lista.includes(c));
      setCentrosDisponibles(misCentros);
      setCentro(contrato?.centro && misCentros.includes(contrato.centro) ? contrato.centro : profile?.centro || misCentros[0] || null);
    } else {
      setCentro(profile?.centro || null);
    }
    setLoading(false);
  }

  const [formCliente, setFormCliente] = useState({
    nombre: nombreDesdeUrl,
    email: emailDesdeUrl,
    empresa: empresaDesdeUrl,
    rfc: rfcDesdeUrl,
    telefono: telefonoDesdeUrl,
    diaPago: diaPagoDesdeUrl,
    notas: "",
  });
  // Promoción / cortesía del cliente (ej. primer mes gratis). Se guarda dentro de las notas con una marca 🎁.
  const [tienePromocion, setTienePromocion] = useState(false);
  const [promocionDetalle, setPromocionDetalle] = useState("");
  // Con qué datos se le factura. Opcional al crear la cuenta: si faltan, Finanzas lo ve como "Faltan datos" en
  // Configuración fiscal y se pueden completar ahí.
  const [fiscal, setFiscal] = useState(FISCAL_VACIO);
  const [domicilioFiscal, setDomicilioFiscal] = useState(DOMICILIO_FISCAL_VACIO);
  const rfcFiscal = normalizarRfc(formCliente.rfc);
  const tipoFiscal = rfcFiscal.length === 12 ? "moral" : "fisica";
  const hayFiscal = !!(fiscal.nombre_fiscal.trim() || fiscal.regimen_fiscal || fiscal.cp_fiscal.trim());
  const avisosFiscal = avisosDatosFiscales({ rfc: rfcFiscal, nombre_fiscal: fiscal.nombre_fiscal, regimen_fiscal: fiscal.regimen_fiscal });
  const [guardandoCliente, setGuardandoCliente] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [errorCliente, setErrorCliente] = useState("");
  const [clienteCreado, setClienteCreado] = useState<string | null>(null);
  // Aviso que se muestra junto a "¡Felicidades!" cuando el cliente se creó
  // bien pero algo del contrato (ligarlo, generar sus cobros) falló — no
  // bloquea el alta, que ya quedó hecha.
  const [avisoContrato, setAvisoContrato] = useState("");
  const [contratoLigado, setContratoLigado] = useState(false);
  // Resultado del alta para el aviso final: contraseña generada (si fue sin correo) y lo anexado.
  const [contrasenaCreada, setContrasenaCreada] = useState<string | null>(null);
  const [resultadoAnexos, setResultadoAnexos] = useState<ResultadoAnexos | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [sinCorreoReal, setSinCorreoReal] = useState(false);

  // Aviso de cliente posiblemente repetido: antes de crear la cuenta se buscan en el centro clientes con el mismo
  // nombre, RFC, teléfono o correo. Solo avisa: si es otra persona, se crea de todos modos.
  const [posiblesDuplicados, setPosiblesDuplicados] = useState<PosibleDuplicado[]>([]);
  const [avisoMismoCliente, setAvisoMismoCliente] = useState("");

  async function buscarPosiblesDuplicados(): Promise<PosibleDuplicado[]> {
    if (!centro) return [];
    const { data } = await supabase
      .from("profiles")
      .select("id, nombre, email, empresa, rfc, telefono, numero_usuario, activo")
      .eq("rol", "cliente")
      .eq("centro", centro);
    const nombre = normalizarTexto(formCliente.nombre);
    const rfc = normalizarRfc(formCliente.rfc);
    const rfcCuenta = rfc && !RFC_GENERICOS_DUPLICADO.includes(rfc) ? rfc : "";
    const telefono = normalizarTelefono(formCliente.telefono);
    const correo = formCliente.email.trim().toLowerCase();
    const encontrados: PosibleDuplicado[] = [];
    for (const c of data || []) {
      const motivos: string[] = [];
      if (nombre && normalizarTexto(c.nombre) === nombre) motivos.push("mismo nombre");
      if (rfcCuenta && normalizarRfc(c.rfc) === rfcCuenta) motivos.push("mismo RFC");
      if (telefono && normalizarTelefono(c.telefono) === telefono) motivos.push("mismo teléfono");
      if (correo && (c.email || "").trim().toLowerCase() === correo) motivos.push("mismo correo");
      if (motivos.length > 0) {
        encontrados.push({ id: c.id, nombre: c.nombre, empresa: c.empresa, numero_usuario: c.numero_usuario, activo: c.activo, motivos });
      }
    }
    // Primero los activos y los que coinciden en más datos.
    return encontrados.sort((a, b) => Number(b.activo !== false) - Number(a.activo !== false) || b.motivos.length - a.motivos.length);
  }

  // "Es el mismo cliente": si trae contrato para ligar, se pasa a "Ya tiene cuenta" con el cliente y el contrato
  // ya elegidos; si no, no se crea nada y se le dice qué cuenta usar.
  function usarClienteExistente(d: PosibleDuplicado) {
    setPosiblesDuplicados([]);
    if (d.activo !== false && modoContrato === "ligar" && contratoSeleccionadoId) {
      setTipoAlta("existente");
      setClienteExistenteId(d.id);
      setBusquedaCliente(d.nombre || "");
      setErrorCliente("");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setAvisoMismoCliente(
      d.activo === false
        ? `No se creó otra cuenta. ${d.nombre || "Ese cliente"} (${d.numero_usuario || "sin número"}) está dado de baja: si regresa, se reactiva desde su ficha.`
        : `No se creó otra cuenta. Usa la de ${d.nombre || "ese cliente"} (${d.numero_usuario || "sin número"}): sus cobros y reservaciones van en esa misma cuenta.`
    );
  }

  async function registrarCliente(e?: React.FormEvent, ignorarDuplicados = false) {
    e?.preventDefault();
    setAvisoMismoCliente("");
    setErrorCliente("");
    setErrorContrato("");
    if (!formCliente.nombre.trim() || (!sinCorreo && !formCliente.email.trim())) {
      setErrorCliente(sinCorreo ? "El nombre es obligatorio" : "Nombre y correo son obligatorios");
      return;
    }
    // Contrato de Oficina Privada mes a mes: siempre se paga del 1 al 10, no
    // se captura un día personalizado.
    const esMensualLigado =
      modoContrato === "ligar" && contratosPendientes.find((c) => c.id === contratoSeleccionadoId)?.forma_pago === "mensual";
    const diaPagoEfectivo = esMensualLigado ? "1" : formCliente.diaPago;
    // La promoción se antepone a las notas con una marca, para que resalte en Cobranza.
    const notasFinal = [tienePromocion && promocionDetalle.trim() ? `🎁 Promoción: ${promocionDetalle.trim()}` : null, formCliente.notas.trim() || null]
      .filter(Boolean)
      .join("\n");
    // Sin contrato (solo sala de juntas, day pass) no hay día de pago fijo.
    if (modoContrato !== "ninguno" && !diaPagoEfectivo.trim()) {
      setErrorCliente("El día del mes que paga es obligatorio");
      return;
    }
    // Con contrato: o se liga uno que ya está en Contratos (lo normal: prospecto → cotiza → se aprueba el contrato →
    // se crea la cuenta) o se anexa el de ZORA aquí mismo.
    if (modoContrato === "ligar" && !contratoSeleccionadoId) {
      setErrorContrato("Selecciona el contrato que este cliente ya tiene en Contratos antes de crear la cuenta.");
      return;
    }
    const conContratoZora = modoContrato === "anexar";
    const errorAnexos = validarAnexos(anexos, conContratoZora);
    if (errorAnexos && (conContratoZora || hayAnexos(anexos))) {
      setVerAnexos(true);
      setErrorCliente(errorAnexos);
      return;
    }
    if (hayFiscal) {
      const errorFiscal = validarDatosFiscales({ ...fiscal, rfc: rfcFiscal }, tipoFiscal);
      if (errorFiscal) {
        setErrorCliente("Datos fiscales: " + errorFiscal);
        return;
      }
    }
    if (!centro) return;
    setGuardandoCliente(true);

    if (!ignorarDuplicados) {
      const duplicados = await buscarPosiblesDuplicados();
      if (duplicados.length > 0) {
        setPosiblesDuplicados(duplicados);
        setGuardandoCliente(false);
        return;
      }
    }

    try {
      const res = await fetch("/api/crear-cliente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: formCliente.nombre,
          email: formCliente.email,
          empresa: formCliente.empresa,
          rfc: rfcFiscal,
          ...(hayFiscal ? fiscal : {}),
          ...domicilioFiscal,
          telefono: formCliente.telefono,
          diaPago: diaPagoEfectivo,
          notas: notasFinal,
          centro,
          sinCorreo,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorCliente(data.error || "No se pudo registrar el cliente");
        setGuardandoCliente(false);
        return;
      }

      const nuevoClienteId: string | undefined = data.id;
      let aviso = "";
      let ligadoOk = false;

      // El contrato ya existía (se creó desde Cotizar sin cliente) — aquí
      // solo se liga el user_id a la cuenta recién creada. Si ese contrato
      // ya estaba "vigente" (se aprobó sin cliente, sus cobros nunca se
      // generaron), se generan justo ahora.
      if (modoContrato === "ligar" && contratoSeleccionadoId && nuevoClienteId) {
        // Mismo día de pago que se acaba de mandar a /api/crear-cliente
        // (queda en profiles.dia_pago) — se refleja aquí también en el
        // contrato para que no queden desincronizados.
        const r = await ligarContrato(contratoSeleccionadoId, nuevoClienteId, Number(diaPagoEfectivo));
        ligadoOk = r.ligado;
        if (r.aviso) aviso = "El cliente se registró, pero " + r.aviso;
      }

      // Contrato de ZORA, pagos y facturas anexados (la cuenta ya existe: si algo falla aquí, se avisa y se puede
      // completar después desde Contratos, Cobranza o Importar CFDI).
      let anexado: ResultadoAnexos | null = null;
      if (nuevoClienteId && (conContratoZora || hayAnexos(anexos))) {
        const r = await guardarAnexos(supabase, nuevoClienteId, anexos, conContratoZora, diaPagoEfectivo);
        if ("resultado" in r) {
          anexado = r.resultado;
          ligadoOk = ligadoOk || (conContratoZora && !!r.resultado.folioContrato);
        } else aviso = [aviso, "La cuenta se creó, pero no se pudo anexar el historial: " + r.error].filter(Boolean).join(" ");
      }

      setClienteCreado(data.numeroUsuario);
      setContrasenaCreada(data.contrasena || null);
      setSinCorreoReal(!!data.sinCorreo);
      setResultadoAnexos(anexado);
      setCopiado(false);
      setAvisoContrato(aviso);
      setContratoLigado(ligadoOk);
      setFormCliente({
        nombre: "",
        email: "",
        empresa: "",
        rfc: "",
        telefono: "",
        diaPago: "",
        notas: "",
      });
      setTienePromocion(false);
      setPromocionDetalle("");
      setFiscal(FISCAL_VACIO);
      setDomicilioFiscal(DOMICILIO_FISCAL_VACIO);
      limpiarProspecto();
      limpiarContrato();
      setAnexos(ANEXOS_VACIOS);
      setVerAnexos(false);
      if (centro) cargarContratosPendientes(centro);
      // Si venimos del botón "👤 Nuevo cliente" de un prospecto (por URL)
      // o se eligió uno en el buscador de arriba, ese prospecto ya se
      // convirtió en cliente — se refleja en su estado (no es crítico: si
      // falla, no bloquea el alta ya completada).
      const prospectoIdEfectivo = prospectoIdDesdeUrl || prospectoSeleccionadoId;
      if (prospectoIdEfectivo) {
        await supabase.from("prospectos").update({ estado: "convertido" }).eq("id", prospectoIdEfectivo);
      }
      setEnviado(true);
      setTimeout(() => setEnviado(false), 1800);
    } catch {
      setErrorCliente("No se pudo conectar. Intenta de nuevo.");
    }
    setGuardandoCliente(false);
  }

  // Buscador del contrato sin cliente (se usa en las dos opciones: cliente nuevo o que ya tiene cuenta).
  const selectorContrato = (
    <>
            <div style={{ position: "relative" }}>
              <input
                placeholder="Buscar contrato por nombre, teléfono o correo..."
                value={busquedaContrato}
                onChange={(e) => {
                  setBusquedaContrato(e.target.value);
                  if (contratoSeleccionadoId) setContratoSeleccionadoId("");
                  setMostrarListaContratos(true);
                }}
                onFocus={() => setMostrarListaContratos(true)}
                onBlur={() => setTimeout(() => setMostrarListaContratos(false), 150)}
                style={{ border: "1px solid #eee", borderRadius: 10, padding: "10px 12px", width: "100%" }}
              />
              {contratoSeleccionadoId && (
                <button
                  type="button"
                  className="tel-borrar-btn"
                  style={{ position: "absolute", right: 8, top: 8, color: "#888" }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={limpiarContrato}
                  aria-label="Quitar contrato seleccionado"
                >
                  ✕
                </button>
              )}
              {mostrarListaContratos && (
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
                  {contratosFiltrados.length === 0 ? (
                    <p style={{ fontSize: 12, color: "#aaa", margin: 0, padding: "10px 12px" }}>
                      Sin contratos pendientes de ligar en {centro}.
                    </p>
                  ) : (
                    contratosFiltrados.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => seleccionarContrato(c)}
                        style={{
                          display: "block",
                          width: "100%",
                          textAlign: "left",
                          padding: "10px 12px",
                          fontSize: 13,
                          background: c.id === contratoSeleccionadoId ? "#F0F4FA" : "none",
                          border: "none",
                          borderBottom: "1px solid #f2f2f2",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ fontWeight: 600, color: "#1a1a1a" }}>
                          {c.nombreContesta || "Sin nombre"} {c.tipoEspacio ? `· ${c.tipoEspacio}` : ""}
                        </span>
                        <span style={{ display: "block", fontSize: 11, color: "#888" }}>
                          {c.telefono || ""} {c.correo ? `· ${c.correo}` : ""} · $
                          {Number(c.renta_mensual).toLocaleString("es-MX")}/mes ·{" "}
                          {c.estatus === "vigente" ? "✓ Aprobado" : "⏳ Pre-aprobado"}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {contratoSeleccionadoId &&
              (() => {
                const c = contratosPendientes.find((ct) => ct.id === contratoSeleccionadoId);
                if (!c) return null;
                return (
                  <div className="empty-card" style={{ textAlign: "left", marginTop: 8 }}>
                    <p style={{ margin: 0, fontSize: 13 }}>
                      {c.fecha_inicio} → {c.fecha_vencimiento} · ${Number(c.renta_mensual).toLocaleString("es-MX")}/mes
                    </p>
                    <p style={{ margin: "2px 0 0", fontSize: 12, color: "#888" }}>
                      Depósito: ${Number(c.deposito_garantia || 0).toLocaleString("es-MX")} · Horas sala de juntas:{" "}
                      {c.horas_sala_juntas || 0} · Estatus: {c.estatus === "vigente" ? "✓ Aprobado" : "⏳ Pre-aprobado"}
                    </p>
                  </div>
                );
              })()}
    </>
  );

  return (
    <div className="panel">
      <div className="rep-header">
        <Link className="rep-back" href="/dashboard">
          ← Regresar
        </Link>
        <p className="rep-title">Nuevo cliente</p>
        <p className="rep-sub">{centro || "Selecciona un centro"}</p>
        {(esGlobal || esVentas) && centrosDisponibles.length > 1 && (
          <div className="centro-selector">
            <select
              value={centro || ""}
              onChange={(e) => {
                // Lo elegido es del centro anterior.
                limpiarContrato();
                limpiarClienteExistente();
                setCentro(e.target.value);
              }}
            >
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
        {!centro ? (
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
          <div className="form-card" style={{ marginBottom: 12 }}>
            <p className="panel-section-label" style={{ marginTop: 4 }}>
              ¿Quién es?
            </p>
            <div className="alta-opciones">
              <label className={tipoAlta === "nuevo" ? "activa" : ""}>
                <input type="radio" name="tipoAlta" checked={tipoAlta === "nuevo"} onChange={() => setTipoAlta("nuevo")} />
                <span>
                  <b>Cliente nuevo</b>
                  <small>Se le crea su cuenta y se liga su contrato.</small>
                </span>
              </label>
              <label className={tipoAlta === "existente" ? "activa" : ""}>
                <input
                  type="radio"
                  name="tipoAlta"
                  checked={tipoAlta === "existente"}
                  onChange={() => {
                    setTipoAlta("existente");
                    setModoContrato("ligar");
                    setErrorCliente("");
                  }}
                />
                <span>
                  <b>Ya tiene cuenta</b>
                  <small>Ya es cliente y contrata otro servicio (ej. tiene oficina y ahora renta Working Desk). Se le liga el contrato nuevo a su misma cuenta, sin repetir el correo.</small>
                </span>
              </label>
            </div>
          </div>

          {tipoAlta === "existente" ? (
            <form className="form-card" onSubmit={ligarAClienteExistente}>
              <p className="panel-section-label" style={{ marginTop: 14 }}>
                Cliente
              </p>
              <div style={{ position: "relative" }}>
                <input
                  placeholder="Buscar cliente por nombre, empresa, correo o número N-..."
                  value={busquedaCliente}
                  onChange={(e) => {
                    setBusquedaCliente(e.target.value);
                    if (clienteExistenteId) setClienteExistenteId("");
                    setMostrarListaClientes(true);
                  }}
                  onFocus={() => setMostrarListaClientes(true)}
                  onBlur={() => setTimeout(() => setMostrarListaClientes(false), 150)}
                  style={{ border: "1px solid #eee", borderRadius: 10, padding: "10px 12px", width: "100%" }}
                />
                {clienteExistenteId && (
                  <button
                    type="button"
                    className="tel-borrar-btn"
                    style={{ position: "absolute", right: 8, top: 8, color: "#888" }}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={limpiarClienteExistente}
                    aria-label="Quitar cliente seleccionado"
                  >
                    ✕
                  </button>
                )}
                {mostrarListaClientes && (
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
                    {clientesFiltrados.length === 0 ? (
                      <p style={{ fontSize: 12, color: "#aaa", margin: 0, padding: "10px 12px" }}>Sin clientes en {centro}.</p>
                    ) : (
                      clientesFiltrados.map((c) => (
                        <button
                          type="button"
                          key={c.id}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setClienteExistenteId(c.id);
                            setBusquedaCliente(c.nombre || c.email || "");
                            setMostrarListaClientes(false);
                          }}
                          style={{
                            display: "block",
                            width: "100%",
                            textAlign: "left",
                            padding: "10px 12px",
                            fontSize: 13,
                            background: c.id === clienteExistenteId ? "#F0F4FA" : "none",
                            border: "none",
                            borderBottom: "1px solid #f2f2f2",
                            cursor: "pointer",
                          }}
                        >
                          <span style={{ fontWeight: 600, color: "#1a1a1a" }}>
                            {c.nombre || "Sin nombre"} {c.empresa ? `· ${c.empresa}` : ""}
                          </span>
                          <span style={{ display: "block", fontSize: 11, color: "#888" }}>
                            {c.numero_usuario || ""} {c.email ? `· ${c.email}` : ""}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <p className="panel-section-label" style={{ marginTop: 14 }}>
                Contrato nuevo
              </p>
              <p style={{ fontSize: 12, color: "#888", margin: "4px 0 8px" }}>
                El que ya está en Contratos sin cliente (armado en Cotizar o Contratos). Si ya estaba &quot;Aprobado&quot;, sus cobros
                (renta, depósito +IVA, adicionales) se generan al ligarlo; si está &quot;Pre-aprobado&quot;, se generan cuando se apruebe.
              </p>
              {selectorContrato}
              {contratoSeleccionado && clienteExistente && (
                <p style={{ fontSize: 12, color: "#888", margin: "6px 0 0" }}>
                  Día de pago:{" "}
                  {contratoSeleccionado.forma_pago === "mensual"
                    ? "del 1 al 10 (contrato mes a mes)"
                    : contratoSeleccionado.dia_pago || clienteExistente.dia_pago
                      ? `día ${contratoSeleccionado.dia_pago || clienteExistente.dia_pago}`
                      : "sin día fijo"}
                </p>
              )}

              <div style={{ marginTop: 12 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "#333", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={tienePromocion}
                    onChange={(e) => setTienePromocion(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  ¿Este contrato tiene promoción (último mes de cortesía)?
                </label>
              </div>

              {errorContrato && <p style={{ color: "#A32D2D", fontSize: 13, marginTop: 8 }}>{errorContrato}</p>}
              {errorCliente && <p style={{ color: "#A32D2D", fontSize: 13 }}>{errorCliente}</p>}

              <button className="reservar-btn" type="submit" disabled={ligandoExistente} style={{ marginTop: 14, width: "100%" }}>
                {ligandoExistente ? "Ligando..." : "Ligar contrato a su cuenta"}
              </button>
            </form>
          ) : (
          <form className="form-card" onSubmit={registrarCliente}>
            <p className="panel-section-label" style={{ marginTop: 14 }}>
              Prospecto (opcional)
            </p>
            <div style={{ position: "relative" }}>
              <input
                placeholder="Buscar prospecto por nombre, teléfono o correo... (opcional)"
                value={busquedaProspecto}
                onChange={(e) => {
                  setBusquedaProspecto(e.target.value);
                  if (prospectoSeleccionadoId) setProspectoSeleccionadoId("");
                  setMostrarListaProspectos(true);
                }}
                onFocus={() => setMostrarListaProspectos(true)}
                onBlur={() => setTimeout(() => setMostrarListaProspectos(false), 150)}
                style={{ border: "1px solid #eee", borderRadius: 10, padding: "10px 12px", width: "100%" }}
              />
              {prospectoSeleccionadoId && (
                <button
                  type="button"
                  className="tel-borrar-btn"
                  style={{ position: "absolute", right: 8, top: 8, color: "#888" }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={limpiarProspecto}
                  aria-label="Quitar prospecto seleccionado"
                >
                  ✕
                </button>
              )}
              {mostrarListaProspectos && (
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
                    maxHeight: 220,
                    overflowY: "auto",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                  }}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={limpiarProspecto}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 12px",
                      fontSize: 13,
                      color: "#888",
                      background: "none",
                      border: "none",
                      borderBottom: "1px solid #f2f2f2",
                      cursor: "pointer",
                    }}
                  >
                    Sin prospecto
                  </button>
                  {prospectosFiltrados.length === 0 ? (
                    <p style={{ fontSize: 12, color: "#aaa", margin: 0, padding: "10px 12px" }}>Sin resultados.</p>
                  ) : (
                    prospectosFiltrados.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => seleccionarProspecto(p)}
                        style={{
                          display: "block",
                          width: "100%",
                          textAlign: "left",
                          padding: "10px 12px",
                          fontSize: 13,
                          background: p.id === prospectoSeleccionadoId ? "#F0F4FA" : "none",
                          border: "none",
                          borderBottom: "1px solid #f2f2f2",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ fontWeight: 600, color: "#1a1a1a" }}>{p.nombre}</span>
                        <span style={{ display: "block", fontSize: 11, color: "#888" }}>
                          {p.telefono || ""} {p.email ? `· ${p.email}` : ""}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <p className="panel-section-label" style={{ marginTop: 14 }}>
              Datos del cliente
            </p>
            <div className="tel-form-grid">
              <div>
                <p className="sub-label">Nombre de la persona</p>
                <input
                  value={formCliente.nombre}
                  onChange={(e) => setFormCliente({ ...formCliente, nombre: e.target.value })}
                />
              </div>
              <div>
                <p className="sub-label">Correo{sinCorreo ? " (opcional)" : ""}</p>
                <input
                  type="email"
                  placeholder={sinCorreo ? "Si no tiene, entra con su número N-" : ""}
                  value={formCliente.email}
                  onChange={(e) => setFormCliente({ ...formCliente, email: e.target.value })}
                />
              </div>
              <div>
                <p className="sub-label">Empresa</p>
                <input
                  value={formCliente.empresa}
                  onChange={(e) => setFormCliente({ ...formCliente, empresa: e.target.value })}
                />
              </div>
              <div>
                <p className="sub-label">RFC</p>
                <input value={formCliente.rfc} onChange={(e) => setFormCliente({ ...formCliente, rfc: e.target.value })} />
              </div>
              <div>
                <p className="sub-label">Número celular</p>
                <input
                  value={formCliente.telefono}
                  onChange={(e) => setFormCliente({ ...formCliente, telefono: e.target.value })}
                />
              </div>
              <div>
                <p className="sub-label">Día del mes que paga{modoContrato === "ninguno" ? " (opcional)" : ""}</p>
                {modoContrato === "ligar" && contratosPendientes.find((c) => c.id === contratoSeleccionadoId)?.forma_pago === "mensual" ? (
                  <>
                    <input value="Del 1 al 10 de cada mes" disabled style={{ background: "#f2f2f2", color: "#555" }} />
                    <p style={{ fontSize: 11, color: "#888", margin: "4px 0 0" }}>
                      Contrato mes a mes: siempre paga del 1 al 10; después del 10 se cobra un recargo del 3%.
                    </p>
                  </>
                ) : (
                  <input
                    type="number"
                    min={1}
                    max={31}
                    placeholder="15"
                    value={formCliente.diaPago}
                    onChange={(e) => setFormCliente({ ...formCliente, diaPago: e.target.value })}
                  />
                )}
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "#333", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={tienePromocion}
                  onChange={(e) => setTienePromocion(e.target.checked)}
                  style={{ width: "auto" }}
                />
                ¿Tiene promoción (último mes de cortesía)?
              </label>
              {tienePromocion && (
                <>
                  <input
                    value={promocionDetalle}
                    onChange={(e) => setPromocionDetalle(e.target.value)}
                    placeholder="¿En qué consiste? Ej. Último mes del contrato gratis por promoción"
                    style={{ marginTop: 6 }}
                  />
                  <p style={{ fontSize: 11, color: "#888", margin: "4px 0 0" }}>
                    El sistema NO cobrará la renta del <b>último mes</b> del contrato (el de su fecha de fin). Solo aplica al contrato que se ligue aquí.
                  </p>
                </>
              )}
            </div>

            <div style={{ marginTop: 12 }}>
              <p className="sub-label">Notas internas (opcional)</p>
              <textarea
                value={formCliente.notas}
                onChange={(e) => setFormCliente({ ...formCliente, notas: e.target.value })}
                placeholder="Ej. Contrato 6 meses, el último no se cobra · Observaciones del cliente"
                rows={2}
                style={{ width: "100%", resize: "vertical" }}
              />
              <p style={{ fontSize: 11, color: "#888", margin: "4px 0 0" }}>Solo lo ve el personal. Aparece en Cobranza para identificar al cliente.</p>
            </div>

            <p className="panel-section-label" style={{ marginTop: 14 }}>
              Datos fiscales
            </p>
            <p style={{ fontSize: 12, color: "#888", margin: "4px 0 8px" }}>
              Escribe primero el RFC de arriba y copia los datos de su Constancia de Situación Fiscal. Si todavía no los tienes, déjalos vacíos: se
              completan después en Facturación → Configuración fiscal.
            </p>
            <div className="tel-form-grid">
              <div>
                <p className="sub-label">Razón social</p>
                <input
                  maxLength={200}
                  placeholder='Como en la Constancia, sin "S.A. DE C.V."'
                  value={fiscal.nombre_fiscal}
                  onChange={(e) => setFiscal({ ...fiscal, nombre_fiscal: e.target.value.toUpperCase() })}
                />
              </div>
              <div>
                <p className="sub-label">Régimen fiscal</p>
                <select value={fiscal.regimen_fiscal} onChange={(e) => setFiscal({ ...fiscal, regimen_fiscal: e.target.value })}>
                  <option value="">Elige el régimen</option>
                  {REGIMENES_FISCALES.filter((r) => r.aplica.includes(tipoFiscal)).map((r) => (
                    <option key={r.clave} value={r.clave}>
                      {r.clave} · {r.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <p className="sub-label">Código postal fiscal</p>
                <input
                  inputMode="numeric"
                  maxLength={5}
                  value={fiscal.cp_fiscal}
                  onChange={(e) => setFiscal({ ...fiscal, cp_fiscal: e.target.value.replace(/\D/g, "") })}
                />
              </div>
              <div>
                <p className="sub-label">Uso del CFDI</p>
                <select value={fiscal.uso_cfdi} onChange={(e) => setFiscal({ ...fiscal, uso_cfdi: e.target.value })}>
                  {usosParaTipo(tipoFiscal).map((u) => (
                    <option key={u.clave} value={u.clave}>
                      {u.clave} · {u.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {avisosFiscal.length > 0 && <p style={{ fontSize: 12, color: "#854F0B", margin: "6px 0 0" }}>{avisosFiscal[0]}</p>}
            <p className="sub-label" style={{ marginTop: 10 }}>
              Domicilio fiscal
            </p>
            <div className="tel-form-grid">
              {CAMPOS_DOMICILIO_FISCAL.map((c) => (
                <div key={c.campo}>
                  <p className="sub-label">{c.label}</p>
                  <input
                    maxLength={200}
                    placeholder={c.placeholder}
                    value={domicilioFiscal[c.campo]}
                    onChange={(e) => setDomicilioFiscal({ ...domicilioFiscal, [c.campo]: e.target.value.toUpperCase() })}
                  />
                </div>
              ))}
            </div>

            <p className="panel-section-label" style={{ marginTop: 14 }}>
              Acceso a su cuenta
            </p>
            <div className="alta-opciones">
              <label className={!sinCorreo ? "activa" : ""}>
                <input type="radio" name="acceso" checked={!sinCorreo} onChange={() => setSinCorreo(false)} />
                <span>
                  <b>Mandarle correo para que cree su contraseña</b> (recomendado)
                  <small>Le llega la invitación y él confirma su cuenta.</small>
                </span>
              </label>
              <label className={sinCorreo ? "activa" : ""}>
                <input type="radio" name="acceso" checked={sinCorreo} onChange={() => setSinCorreo(true)} />
                <span>
                  <b>Crear sin mandarle correo</b>
                  <small>Se le genera una contraseña y no recibe nada. Para quien solo renta una sala de juntas o para migrar de ZORA.</small>
                </span>
              </label>
            </div>

            <p className="panel-section-label" style={{ marginTop: 14 }}>
              Contrato
            </p>
            <div className="alta-opciones">
              <label className={modoContrato === "ligar" ? "activa" : ""}>
                <input type="radio" name="contrato" checked={modoContrato === "ligar"} onChange={() => setModoContrato("ligar")} />
                <span>
                  <b>Ligar un contrato que ya está en Contratos</b>
                  <small>El flujo normal: armado en Cotizar o Contratos.</small>
                </span>
              </label>
              {!esVentas && (
              <label className={modoContrato === "anexar" ? "activa" : ""}>
                <input
                  type="radio"
                  name="contrato"
                  checked={modoContrato === "anexar"}
                  onChange={() => {
                    setModoContrato("anexar");
                    setVerAnexos(true);
                    limpiarContrato();
                  }}
                />
                <span>
                  <b>Anexar contrato de ZORA</b>
                  <small>Se captura abajo, en “Anexar contrato, pagos y facturas”.</small>
                </span>
              </label>
              )}
              <label className={modoContrato === "ninguno" ? "activa" : ""}>
                <input
                  type="radio"
                  name="contrato"
                  checked={modoContrato === "ninguno"}
                  onChange={() => {
                    setModoContrato("ninguno");
                    limpiarContrato();
                  }}
                />
                <span>
                  <b>Sin contrato</b>
                  <small>Solo renta sala de juntas, day pass u otro servicio suelto.</small>
                </span>
              </label>
            </div>

            {modoContrato === "ligar" && (
              <>
            <p style={{ fontSize: 12, color: "#888", margin: "8px 0 8px" }}>
              Si ese contrato ya estaba "Aprobado/Vigente", sus cobros pendientes (renta, depósito +IVA, adicionales) se
              generan justo al ligarlo aquí.
            </p>
            {selectorContrato}
              </>
            )}

            {errorContrato && <p style={{ color: "#A32D2D", fontSize: 13, marginTop: 8 }}>{errorContrato}</p>}

            {!esVentas && (
            <div className={"alta-drop" + (verAnexos ? " abierto" : "")}>
              <button type="button" className="alta-drop-cab" onClick={() => setVerAnexos((v) => !v)}>
                <span>
                  <b>Anexar contrato, pagos y facturas</b>
                  <small>Para migrar clientes de ZORA con todo su historial.</small>
                </span>
                <span className="alta-drop-flecha">{verAnexos ? "▲" : "▼"}</span>
              </button>
              {verAnexos && (
                <AnexosZora
                  valor={anexos}
                  onChange={setAnexos}
                  conContrato={modoContrato === "anexar"}
                  oficinas={oficinas}
                  rfcCliente={formCliente.rfc}
                />
              )}
            </div>
            )}

            {errorCliente && <p style={{ color: "#A32D2D", fontSize: 13 }}>{errorCliente}</p>}
            {avisoMismoCliente && <p style={{ color: "#854F0B", fontSize: 13 }}>{avisoMismoCliente}</p>}

            <button
              className={"btn-enviar" + (guardandoCliente ? " sending" : "") + (enviado ? " sent" : "")}
              type="submit"
              disabled={guardandoCliente}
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
              <span className="btn-enviar-text">Registrar cliente</span>
            </button>
          </form>
          )}
          </>
        )}
      </div>

      {posiblesDuplicados.length > 0 && (
        <div className="modal-overlay" onClick={() => setPosiblesDuplicados([])}>
          <div className="celebracion-card" style={{ textAlign: "left", maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <p className="celebracion-icon" style={{ textAlign: "center" }}>⚠️</p>
            <p className="celebracion-title" style={{ textAlign: "center" }}>Este cliente podría ya existir</p>
            <p className="celebracion-sub" style={{ textAlign: "center" }}>
              Revisa que no esté registrado antes de crear otra cuenta en {centro}.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, margin: "0 0 12px" }}>
              {posiblesDuplicados.slice(0, 5).map((d) => (
                <div key={d.id} style={{ border: "1px solid #eee", borderRadius: 10, padding: "10px 12px" }}>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "#1a1a1a" }}>
                    {d.nombre || "Sin nombre"} {d.numero_usuario ? <span style={{ fontFamily: "monospace", color: "#0d1b3e" }}>· {d.numero_usuario}</span> : null}
                  </p>
                  <p style={{ margin: "2px 0 0", fontSize: 12, color: "#888" }}>
                    {d.empresa ? `${d.empresa} · ` : ""}
                    {d.activo === false ? "Dado de baja" : "Activo"} · Coincide: {d.motivos.join(", ")}
                  </p>
                  <button type="button" className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600, padding: 0, marginTop: 6 }} onClick={() => usarClienteExistente(d)}>
                    Es el mismo cliente →
                  </button>
                </div>
              ))}
            </div>
            <button
              className="reservar-btn"
              style={{ width: "100%" }}
              onClick={() => {
                setPosiblesDuplicados([]);
                registrarCliente(undefined, true);
              }}
            >
              Es otra persona, crear de todos modos
            </button>
            <button
              type="button"
              className="tel-borrar-btn"
              style={{ display: "block", margin: "10px auto 0", color: "#888" }}
              onClick={() => setPosiblesDuplicados([])}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {ligadoAExistente && (
        <div className="modal-overlay" onClick={() => setLigadoAExistente(null)}>
          <div className="celebracion-card" onClick={(e) => e.stopPropagation()}>
            <p className="celebracion-icon">✅</p>
            <p className="celebracion-title">Contrato ligado</p>
            <p className="celebracion-sub">
              El contrato nuevo ya quedó en la cuenta de <b>{ligadoAExistente.nombre}</b>
              {ligadoAExistente.numero ? ` (${ligadoAExistente.numero})` : ""}. Entra con el mismo usuario de siempre.
            </p>
            {ligadoAExistente.aviso && <p style={{ color: "#a3701f", fontSize: 12, margin: "0 0 8px" }}>⚠️ Ojo: {ligadoAExistente.aviso}</p>}
            <button className="reservar-btn" onClick={() => setLigadoAExistente(null)}>
              Entendido
            </button>
          </div>
        </div>
      )}

      {clienteCreado && (
        // Con contraseña generada no se cierra con un clic afuera: solo se muestra esta vez.
        <div className="modal-overlay" onClick={() => !contrasenaCreada && setClienteCreado(null)}>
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
            <p className="celebracion-title">¡Felicidades!</p>
            <p className="celebracion-sub">
              Ya quedó registrado nuestro nuevo cliente.
              <br />
              Su número de usuario es{" "}
              <span style={{ fontFamily: "monospace", fontWeight: 700, color: "#0d1b3e" }}>
                {clienteCreado}
              </span>
              <br />
              {contrasenaCreada ? "No se le mandó correo." : "Le mandamos un correo para que cree su contraseña."}
              {contratoLigado && (
                <>
                  <br />
                  {resultadoAnexos?.folioContrato ? `Su contrato ${resultadoAnexos.folioContrato} ya quedó en su cuenta.` : "Su contrato ya quedó ligado a esta cuenta."}
                </>
              )}
            </p>
            {contrasenaCreada && (
              <div className="alta-contrasena">
                <p>
                  Contraseña para entrar (con su número {clienteCreado}
                  {sinCorreoReal ? "" : " o su correo"}):
                </p>
                <div>
                  <code>{contrasenaCreada}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(`Usuario: ${clienteCreado}\nContraseña: ${contrasenaCreada}`)
                        .then(() => setCopiado(true))
                        .catch(() => {});
                    }}
                  >
                    {copiado ? "¡Copiado!" : "Copiar"}
                  </button>
                </div>
                <small>Solo se muestra esta vez. Compártela con el cliente; puede cambiarla después.</small>
              </div>
            )}
            {resultadoAnexos && (resultadoAnexos.pagos > 0 || resultadoAnexos.facturas > 0) && (
              <p className="celebracion-sub" style={{ marginTop: 0 }}>
                Anexados: {resultadoAnexos.pagos} pago(s) y {resultadoAnexos.facturas} factura(s).
              </p>
            )}
            {resultadoAnexos?.avisos.map((a, i) => (
              <p key={i} style={{ color: "#a3701f", fontSize: 12, margin: "0 0 6px" }}>
                ⚠️ {a}
              </p>
            ))}
            {avisoContrato && (
              <p style={{ color: "#a3701f", fontSize: 12, margin: "0 0 8px" }}>⚠️ {avisoContrato}</p>
            )}
            <button
              className="reservar-btn"
              onClick={() => {
                setClienteCreado(null);
                setAvisoContrato("");
                setContratoLigado(false);
                setContrasenaCreada(null);
                setResultadoAnexos(null);
              }}
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AltaClientePage() {
  return (
    <Suspense fallback={null}>
      <AltaClienteInner />
    </Suspense>
  );
}
