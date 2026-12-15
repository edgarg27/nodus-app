"use client";

import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import MisReservaciones from "../mis-reservaciones/MisReservaciones";
import { HORAS_CALENDARIO as HORAS, SALAS_POR_CENTRO, TEXTO_FUERA_DE_HORARIO, esFueraDeHorario } from "@/lib/horarioSala";
import {
  HORAS_ANTICIPACION_CANCELACION,
  fmtHoras,
  saldoHoras,
  ventanaHoras,
  type SaldoHoras,
  type VentanaHoras,
} from "@/lib/horasCowork";
import Link from "next/link";

const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const COLORES_CONFETTI = ["#f07e3a", "#0d1b3e", "#2bbd7e", "#ffd166", "#5b8dee"];

const ESPACIOS_DEFAULT = [
  { id: "Sala de Juntas A", icono: "🤝" },
  { id: "Sala de Juntas B", icono: "🤝" },
  { id: "Coworking", icono: "💻" },
  { id: "Sala de Capacitación", icono: "📚" },
];

// Los centros con sus salas reales (lib/horarioSala.ts) muestran solo esas, en vez de las 4
// opciones genéricas.
const ESPACIOS_POR_CENTRO: Record<string, { id: string; icono: string }[]> = Object.fromEntries(
  Object.entries(SALAS_POR_CENTRO).map(([c, salas]) => [c, salas.map((id) => ({ id, icono: "🤝" }))])
);

// startsWith en vez de igualdad exacta para poder clasificar también
// oficinas numeradas armadas dinámicamente (ej. "Coworking 1", "Coworking 2")
// en centros sin un espacio genérico de Coworking en el catálogo estático.
function esSalaDeJuntas(espacio: string) {
  return !espacio.startsWith("Coworking") && !espacio.startsWith("Sala de Capacitación");
}

function lunesDeLaSemana(fecha: Date) {
  const d = new Date(fecha);
  const dia = d.getDay();
  const diff = dia === 0 ? -6 : 1 - dia;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatFechaISO(d: Date) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// Formatea una hora decimal (ej. 10.25 = 10:15) a texto de 12h con minutos.
function formatHora(dec: number) {
  const h24 = Math.floor(dec + 1e-9);
  const min = Math.round((dec - h24) * 60);
  const mm = String(min).padStart(2, "0");
  const ampm = h24 < 12 ? "AM" : "PM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${ampm}`;
}

// Hora decimal → "HH:MM" (24h) para guardar en reservaciones.hora_inicio/hora_fin.
function aHHMM(dec: number) {
  const h24 = Math.floor(dec + 1e-9);
  const min = Math.round((dec - h24) * 60);
  return `${String(h24).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

// "HH:MM[:SS]" → hora decimal (ej. "10:15" = 10.25).
function hhmmADecimal(s: string | null | undefined) {
  if (!s) return 0;
  const [h, m] = s.split(":").map(Number);
  return (h || 0) + (m || 0) / 60;
}

const PASO = 0.25; // 15 minutos

// Espacio compartido de Coworking (sin cupo): ver migracion_coworking_sin_cupo.sql.
const ESPACIO_COWORKING = "Coworking";

type Reservacion = {
  id: string;
  user_id?: string | null;
  espacio: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  estado: string;
};

type CoffeeBreakPaquete = {
  id: string;
  numero: number;
  nombre: string;
  precio_persona: number;
  alimentos: string;
  bebidas: string;
  minimo_personas: number;
  activo: boolean;
  promocion_activa: boolean;
  descuento_porcentaje: number;
  promocion_hasta: string | null;
  promocion_texto: string | null;
};

type Seleccion = { fecha: string; horaInicio: number; horaFin: number } | null;
type Categoria = "sala" | "bolsa";

function ReservacionesInner() {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const categoriaDesdeUrl: Categoria = searchParams.get("categoria") === "bolsa" ? "bolsa" : "sala";
  const contratoIdDesdeUrl = searchParams.get("contratoId") || "";

  // Pestañas de arriba: reservar o ver mis reservaciones (antes era otra
  // pantalla, /mis-reservaciones, que ahora redirige aquí con ?tab=mis).
  const [vista, setVista] = useState<"reservar" | "mis">(searchParams.get("tab") === "mis" ? "mis" : "reservar");
  const [categoria, setCategoria] = useState<Categoria>(categoriaDesdeUrl);
  const [espacio, setEspacio] = useState("");
  const [inicioSemana, setInicioSemana] = useState(lunesDeLaSemana(new Date()));
  const [reservas, setReservas] = useState<Reservacion[]>([]);
  const [seleccion, setSeleccion] = useState<Seleccion>(null);
  const [contratoId, setContratoId] = useState("");
  const [horasSalaTotales, setHorasSalaTotales] = useState(0);
  const [horasSalaRestantes, setHorasSalaRestantes] = useState(0);
  const [horasBolsaTotales, setHorasBolsaTotales] = useState(0);
  const [horasBolsaRestantes, setHorasBolsaRestantes] = useState(0);
  // Horas Cowork: desglose (consumidas / apartadas) y ventana de vigencia.
  const [saldoBolsa, setSaldoBolsa] = useState<SaldoHoras | null>(null);
  const [ventanaBolsa, setVentanaBolsa] = useState<VentanaHoras | null>(null);
  const [oficinasBolsaDelCentro, setOficinasBolsaDelCentro] = useState<{ id: string; icono: string }[]>([]);
  const [precioHoraExtra, setPrecioHoraExtra] = useState(150);
  const [miCentro, setMiCentro] = useState<string | null>(null);
  const [miUserId, setMiUserId] = useState<string | null>(null);
  // Horas Cowork se pueden usar en cualquier centro con coworking: espacios de cada centro y el elegido.
  const [bolsaPorCentro, setBolsaPorCentro] = useState<Record<string, { id: string; icono: string }[]>>({});
  const [centroCowork, setCentroCowork] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [enviado, setEnviado] = useState(false);

  const confettiReservacion = useMemo(() => {
    if (!enviado) return [];
    return Array.from({ length: 24 }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      delay: Math.random() * 0.4,
      duracion: 1.8 + Math.random() * 0.9,
      color: COLORES_CONFETTI[i % COLORES_CONFETTI.length],
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enviado]);

  // ---- Coffee Break opcional (modal dentro del flujo de reserva) ----
  const [modalCoffeeAbierto, setModalCoffeeAbierto] = useState(false);
  const [coffeeBreakPaquetes, setCoffeeBreakPaquetes] = useState<CoffeeBreakPaquete[]>([]);
  const [quiereCoffee, setQuiereCoffee] = useState<boolean | null>(null);
  const [paqueteCoffeeId, setPaqueteCoffeeId] = useState<string | null>(null);
  const [personasCoffee, setPersonasCoffee] = useState<number | "">("");

  useEffect(() => {
    supabase
      .from("coffee_break_paquetes")
      .select("*")
      .eq("activo", true)
      .then(({ data }) => setCoffeeBreakPaquetes(data || []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const paqueteCoffee = coffeeBreakPaquetes.find((p) => p.id === paqueteCoffeeId) || null;
  const personasCoffeeNum = Number(personasCoffee) || 0;
  const coffeeBreakFaltaMinimo = !!(
    paqueteCoffee && personasCoffeeNum > 0 && personasCoffeeNum < paqueteCoffee.minimo_personas
  );
  const totalCoffeeBreak = paqueteCoffee
    ? paqueteCoffee.precio_persona * personasCoffeeNum * (paqueteCoffee.promocion_activa ? 1 - paqueteCoffee.descuento_porcentaje / 100 : 1)
    : 0;

  function abrirModalCoffee() {
    if (!seleccion) return;
    // Horas Cowork no lleva Coffee Break: se reserva directo.
    if (categoria === "bolsa") {
      setQuiereCoffee(null);
      setPaqueteCoffeeId(null);
      confirmarReserva();
      return;
    }
    setQuiereCoffee(null);
    setPaqueteCoffeeId(null);
    setPersonasCoffee("");
    setError("");
    setModalCoffeeAbierto(true);
  }

  function continuarConReserva() {
    setError("");
    if (quiereCoffee) {
      if (!paqueteCoffeeId) {
        setError("Elige un paquete de coffee break");
        return;
      }
      if (!personasCoffeeNum || coffeeBreakFaltaMinimo) {
        setError(`Ese paquete requiere un mínimo de ${paqueteCoffee?.minimo_personas} persona(s)`);
        return;
      }
    }
    setModalCoffeeAbierto(false);
    confirmarReserva();
  }

  const espaciosDelCentro = (miCentro && ESPACIOS_POR_CENTRO[miCentro]) || ESPACIOS_DEFAULT;
  const salaEspacios = useMemo(() => espaciosDelCentro.filter((e) => esSalaDeJuntas(e.id)), [espaciosDelCentro]);
  // Si el catálogo estático no trae ningún espacio de bolsa para este centro
  // (caso Bosques: solo tiene "Sala de 10 personas"), se arma dinámicamente
  // desde oficinas reales de tipo Coworking/Sala de Capacitación.
  const bolsaEspaciosEstaticos = useMemo(() => espaciosDelCentro.filter((e) => !esSalaDeJuntas(e.id)), [espaciosDelCentro]);
  const centrosConCowork = Object.keys(bolsaPorCentro).sort();
  const bolsaEspacios =
    bolsaEspaciosEstaticos.length > 0 ? bolsaEspaciosEstaticos : (centroCowork && bolsaPorCentro[centroCowork]) || oficinasBolsaDelCentro;
  // Centro donde se ve y se guarda la reservación: Horas Cowork, el elegido; Sala de Juntas, el suyo.
  const centroDeLaVista = categoria === "bolsa" ? centroCowork || miCentro : miCentro;
  const espaciosDeLaCategoria = categoria === "sala" ? salaEspacios : bolsaEspacios;

  const sinHorasDefinidas = horasSalaTotales === 0 && horasBolsaTotales === 0;
  const puedeMostrarSala = salaEspacios.length > 0 && (horasSalaTotales > 0 || sinHorasDefinidas);
  const puedeMostrarBolsa = bolsaEspacios.length > 0 && (horasBolsaTotales > 0 || sinHorasDefinidas);
  const categoriaNoDisponible = categoria === "sala" ? !puedeMostrarSala : !puedeMostrarBolsa;

  const diasSemana = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(inicioSemana);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [inicioSemana]);

  useEffect(() => {
    cargarHorasYCentro();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cuando cambia la lista de espacios de la categoría activa (por cambio de
  // categoría o porque ya cargó el centro), asegura que "espacio" apunte a
  // uno válido de esa categoría.
  useEffect(() => {
    if (espaciosDeLaCategoria.length === 0) {
      setEspacio("");
      return;
    }
    if (!espaciosDeLaCategoria.some((e) => e.id === espacio)) {
      setEspacio(espaciosDeLaCategoria[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoria, espaciosDeLaCategoria]);

  useEffect(() => {
    if (!espacio) return;
    cargarReservasSemana();
    setSeleccion(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [espacio, inicioSemana, centroDeLaVista]);

  // Tiempo real: si otro cliente reserva/cancela algo mientras tienes el
  // calendario abierto, se actualiza solo sin tener que recargar la página.
  useEffect(() => {
    if (!espacio) return;
    const canal = supabase
      .channel(`reservaciones-${espacio}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "reservaciones", filter: `espacio=eq.${espacio}` },
        () => {
          cargarReservasSemana();
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(canal);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [espacio]);

  async function cargarHorasYCentro() {
    setLoading(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    setMiUserId(user.id);
    const { data: profile } = await supabase.from("profiles").select("centro").eq("id", user.id).single();
    const c = profile?.centro || null;
    setMiCentro(c);

    // Si el catálogo estático no tiene ningún espacio de bolsa para este
    // centro, se arma desde las oficinas reales (ver sección 6.10.1 de
    // DOCUMENTACION_COTIZAR.md).
    const espaciosDelCentroLocal = (c && ESPACIOS_POR_CENTRO[c]) || ESPACIOS_DEFAULT;
    const tieneBolsaEstatica = espaciosDelCentroLocal.some((e) => !esSalaDeJuntas(e.id));
    if (c && !tieneBolsaEstatica) {
      // Coworking y salas de capacitación de TODOS los centros: las Horas Cowork se pueden usar en cualquiera.
      const { data: oficinasData } = await supabase
        .from("oficinas")
        .select("centro, numero, tipo")
        .or("tipo.ilike.Coworking%,tipo.ilike.Sala de Capacitación%")
        .order("numero");
      // Los lugares de Coworking (C3, C4… compartidos) se reservan como UN solo espacio "Coworking" sin cupo:
      // varios clientes pueden apartar la misma hora (migracion_coworking_sin_cupo.sql). Las salas de capacitación
      // sí se reservan una por una.
      const porCentro: Record<string, { id: string; icono: string }[]> = {};
      for (const centroOf of Array.from(new Set((oficinasData || []).map((o) => o.centro).filter(Boolean))) as string[]) {
        const filas = (oficinasData || []).filter((o) => o.centro === centroOf && o.tipo && !esSalaDeJuntas(o.tipo));
        porCentro[centroOf] = [
          ...(filas.some((o) => String(o.tipo).startsWith("Coworking")) ? [{ id: ESPACIO_COWORKING, icono: "💻" }] : []),
          ...filas.filter((o) => !String(o.tipo).startsWith("Coworking")).map((o) => ({ id: `${o.tipo} ${o.numero}`, icono: "💻" })),
        ];
      }
      setBolsaPorCentro(porCentro);
      setCentroCowork(porCentro[c] ? c : Object.keys(porCentro).sort()[0] || c);
      setOficinasBolsaDelCentro(porCentro[c] || []);
    }

    // Resuelve el contrato: el de la URL si es vigente y del cliente, si no
    // el más reciente vigente como respaldo.
    const { data: contratosVigentes } = await supabase
      .from("contratos")
      .select("id, horas_sala_juntas, horas_bolsa, fecha_inicio, fecha_vencimiento")
      .eq("user_id", user.id)
      .eq("estatus", "vigente")
      .order("created_at", { ascending: false });

    const contratoValido =
      (contratoIdDesdeUrl && (contratosVigentes || []).find((ct) => ct.id === contratoIdDesdeUrl)) ||
      (contratosVigentes || [])[0] ||
      null;

    const idContrato = contratoValido?.id || "";
    setContratoId(idContrato);
    const salaTotales = Number(contratoValido?.horas_sala_juntas || 0);
    const bolsaTotales = Number(contratoValido?.horas_bolsa || 0);
    setHorasSalaTotales(salaTotales);
    setHorasBolsaTotales(bolsaTotales);

    // Sala de Juntas: las horas se cuentan solo dentro del mes calendario
    // actual — al empezar un mes nuevo, se renuevan automáticamente.
    // Horas Cowork: si el contrato es de término fijo (paquete de 30 horas)
    // el banco es único y vale toda su vigencia; si no, también es mensual
    // (ver lib/horasCowork.ts). Scopeado al contrato elegido (un cliente
    // puede tener más de uno vigente).
    const ventMes = ventanaHoras({});
    const ventBolsa = ventanaHoras(contratoValido || {});
    setVentanaBolsa(ventBolsa);

    let salaUsadas = 0;
    let reservasBolsa: {
      hora_inicio: string | null;
      hora_fin: string | null;
      estado: string;
      horas_cobradas: number | null;
      asistencia: string | null;
    }[] = [];
    if (idContrato) {
      const { data: usadas } = await supabase
        .from("reservaciones")
        .select("hora_inicio, hora_fin, espacio, fecha, estado, horas_cobradas, asistencia")
        // Por contrato (no por user_id): así cuentan también las que le
        // aparta su centro desde el panel, que van a nombre de la admin.
        .eq("contrato_id", idContrato)
        .in("estado", ["pendiente", "confirmada", "cancelada"])
        .gte("fecha", ventMes.desde < ventBolsa.desde ? ventMes.desde : ventBolsa.desde)
        .lte("fecha", ventMes.hasta > ventBolsa.hasta ? ventMes.hasta : ventBolsa.hasta);

      (usadas || []).forEach((r) => {
        if (!r.espacio || !r.hora_inicio || !r.hora_fin) return;
        if (esSalaDeJuntas(r.espacio)) {
          if (r.estado === "cancelada" || r.fecha < ventMes.desde || r.fecha > ventMes.hasta) return;
          salaUsadas += Math.ceil(hhmmADecimal(r.hora_fin) - hhmmADecimal(r.hora_inicio) - 1e-9);
        } else if (r.fecha >= ventBolsa.desde && r.fecha <= ventBolsa.hasta) {
          reservasBolsa.push(r);
        }
      });
    }
    const saldo = saldoHoras(bolsaTotales, reservasBolsa);
    setSaldoBolsa(saldo);
    setHorasSalaRestantes(salaTotales - salaUsadas);
    setHorasBolsaRestantes(saldo.disponibles);

    if (c) {
      const { data: precio } = await supabase
        .from("precios_sala_juntas")
        .select("precio_hora")
        .eq("centro", c)
        .maybeSingle();
      setPrecioHoraExtra(Number(precio?.precio_hora ?? 150));
    }

    setLoading(false);
  }

  async function cargarReservasSemana() {
    const desde = formatFechaISO(diasSemanaRef());
    const hasta = formatFechaISO(new Date(inicioSemana.getTime() + 6 * 86400000));
    const { data } = await supabase
      .from("reservaciones")
      .select("id, user_id, espacio, fecha, hora_inicio, hora_fin, estado")
      .eq("espacio", espacio)
      // El mismo nombre de espacio ("Coworking") existe en varios centros: solo los del centro que se está viendo.
      .eq("centro", centroDeLaVista || "")
      .gte("fecha", desde)
      .lte("fecha", hasta)
      .in("estado", ["pendiente", "confirmada"]);
    setReservas(data || []);
  }

  function diasSemanaRef() {
    return inicioSemana;
  }

  // ¿Alguna reservación se traslapa con el rango [desde, hasta)? (horas decimales, precisión de minutos)
  function reservaTraslapa(fechaISO: string, desde: number, hasta: number) {
    return reservas.some((r) => {
      if (r.fecha !== fechaISO || !r.hora_inicio || !r.hora_fin) return false;
      // Coworking no tiene cupo: solo cuenta lo que ya apartó el propio cliente.
      if (espacio === ESPACIO_COWORKING && r.user_id !== miUserId) return false;
      const ri = hhmmADecimal(r.hora_inicio);
      const rf = hhmmADecimal(r.hora_fin);
      return desde < rf - 1e-9 && hasta > ri + 1e-9;
    });
  }

  // Para la cuadrícula (una hora entera): ¿ocupada en algún momento de [h, h+1)?
  function estaOcupado(fechaISO: string, hora: number) {
    return reservaTraslapa(fechaISO, hora, hora + 1);
  }

  function esPasado(fechaISO: string, hora: number) {
    const ahora = new Date();
    const [y, m, d] = fechaISO.split("-").map(Number);
    const h = Math.floor(hora + 1e-9);
    const min = Math.round((hora - h) * 60);
    const fechaHora = new Date(y, m - 1, d, h, min);
    return fechaHora < ahora;
  }

  const esBolsaActual = categoria === "bolsa";
  const horasDisponiblesReales = Math.max(esBolsaActual ? horasBolsaRestantes : horasSalaRestantes, 0);

  // Horas Bolsa (a diferencia de Sala de Juntas) no admite "fuera de
  // horario" — esos horarios quedan bloqueados por completo, no
  // seleccionables (regla #17 de DOCUMENTACION_COTIZAR.md).
  function bloqueadoPorHorario(fechaISO: string, hora: number) {
    if (!esBolsaActual) return false;
    // Un paquete de vigencia fija solo se puede usar dentro de sus fechas.
    if (ventanaBolsa?.porVigencia && (fechaISO < ventanaBolsa.desde || fechaISO > ventanaBolsa.hasta)) return true;
    return esFueraDeHorario(fechaISO, hora);
  }

  // ¿El rango [ini, fin) (horas decimales) está libre? Sin traslape, ni pasado, ni horario bloqueado.
  function rangoLibre(fechaISO: string, ini: number, fin: number) {
    if (reservaTraslapa(fechaISO, ini, fin)) return false;
    for (let t = ini; t < fin - 1e-9; t += PASO) {
      if (esPasado(fechaISO, t) || bloqueadoPorHorario(fechaISO, Math.floor(t + 1e-9))) return false;
    }
    return true;
  }

  // Clic en la cuadrícula: elige la HORA de inicio (1 hora por defecto). Los minutos exactos de inicio y fin
  // se ajustan después con los selectores de cuarto de hora (abajo del calendario).
  function clickSlot(fechaISO: string, hora: number) {
    if (estaOcupado(fechaISO, hora) || esPasado(fechaISO, hora) || bloqueadoPorHorario(fechaISO, hora)) return;
    // Clic en la hora ya elegida: desmarca.
    if (seleccion && seleccion.fecha === fechaISO && Math.floor(seleccion.horaInicio + 1e-9) === hora) {
      setSeleccion(null);
      return;
    }
    // 1 hora por defecto si está libre; si no, el primer cuarto libre.
    let fin = hora + 1;
    if (!rangoLibre(fechaISO, hora, fin)) fin = hora + PASO;
    if (esBolsaActual && (fin - hora) > horasDisponiblesReales + 1e-9) fin = hora + PASO;
    setSeleccion({ fecha: fechaISO, horaInicio: hora, horaFin: fin });
  }

  // Ajusta el minuto de INICIO (dentro de su hora) desde el selector de cuartos.
  function cambiarInicio(nuevoInicio: number) {
    if (!seleccion) return;
    let fin = seleccion.horaFin;
    if (fin <= nuevoInicio + 1e-9) fin = nuevoInicio + PASO;
    if (!rangoLibre(seleccion.fecha, nuevoInicio, fin)) return;
    setSeleccion({ ...seleccion, horaInicio: nuevoInicio, horaFin: fin });
  }

  // Ajusta la hora/minuto de FIN desde el selector de cuartos.
  function cambiarFin(nuevoFin: number) {
    if (!seleccion || nuevoFin <= seleccion.horaInicio + 1e-9) return;
    if (esBolsaActual && (nuevoFin - seleccion.horaInicio) > horasDisponiblesReales + 1e-9) return;
    if (!rangoLibre(seleccion.fecha, seleccion.horaInicio, nuevoFin)) return;
    setSeleccion({ ...seleccion, horaFin: nuevoFin });
  }

  // Fines válidos (cuartos de hora) desde el inicio actual, hasta el primer choque / fuera del tope.
  function finesValidos(): number[] {
    if (!seleccion) return [];
    const out: number[] = [];
    const tope = Math.min(24, seleccion.horaInicio + 12);
    for (let f = seleccion.horaInicio + PASO; f <= tope + 1e-9; f += PASO) {
      if (!rangoLibre(seleccion.fecha, seleccion.horaInicio, f)) break;
      if (esBolsaActual && (f - seleccion.horaInicio) > horasDisponiblesReales + 1e-9) break;
      out.push(Number(f.toFixed(2)));
    }
    return out;
  }

  // Duración real (puede traer cuartos de hora, ej. 1.5) y horas que se COBRAN: la hora entera, redondeando
  // hacia arriba (1 h 15 → 2 h; 0 h 45 → 1 h). El bloqueo del calendario sí es exacto; el cobro es por hora.
  const duracionSeleccion = seleccion ? seleccion.horaFin - seleccion.horaInicio : 0;
  const horasCobradas = Math.ceil(duracionSeleccion - 1e-9);
  const esRoomDeJuntas = !esBolsaActual;
  // Sala de Juntas cobra/descuenta por hora entera (redondeo arriba). Horas Cowork descuenta la fracción real del banco.
  const horasConsumidas = esRoomDeJuntas ? horasCobradas : duracionSeleccion;
  const horasIncluidas = esRoomDeJuntas ? Math.min(horasCobradas, horasDisponiblesReales) : duracionSeleccion;
  const horasExtra = esRoomDeJuntas ? Math.max(horasCobradas - horasDisponiblesReales, 0) : 0;
  const costoExtra = horasExtra * precioHoraExtra;
  const seleccionFueraHorario = useMemo(() => {
    if (!seleccion || esBolsaActual) return false;
    for (let h = Math.floor(seleccion.horaInicio + 1e-9); h < Math.ceil(seleccion.horaFin - 1e-9); h++) {
      if (esFueraDeHorario(seleccion.fecha, h)) return true;
    }
    return false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seleccion, esBolsaActual]);

  function cambiarCategoria(c: Categoria) {
    setCategoria(c);
    setSeleccion(null);
  }

  async function confirmarReserva() {
    if (!seleccion) return;
    setError("");
    setEnviando(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setError("Sesión expirada, vuelve a iniciar sesión");
      setEnviando(false);
      return;
    }
    const { data: profile } = await supabase
      .from("profiles")
      .select("nombre, email, centro")
      .eq("id", user.id)
      .single();

    // Horas Cowork: en el centro que eligió (se descuentan de su mismo paquete); Sala de Juntas: el suyo.
    const centro = (esBolsaActual && centroCowork) || profile?.centro || "Aguascalientes";
    const horarioTexto = `${formatHora(seleccion.horaInicio)} - ${formatHora(seleccion.horaFin)}`;

    const { data: nuevaReserva, error: insertError } = await supabase
      .from("reservaciones")
      .insert({
        user_id: user.id,
        espacio,
        fecha: seleccion.fecha,
        hora: horarioTexto,
        hora_inicio: aHHMM(seleccion.horaInicio),
        hora_fin: aHHMM(seleccion.horaFin),
        centro,
        estado: "pendiente",
        fuera_horario: seleccionFueraHorario,
        horas_incluidas: horasIncluidas,
        horas_extra: horasExtra,
        costo_extra: costoExtra,
        contrato_id: contratoId || null,
        coffee_break_paquete_id: quiereCoffee && paqueteCoffee ? paqueteCoffee.id : null,
        coffee_break_personas: quiereCoffee && paqueteCoffee ? personasCoffeeNum : null,
        coffee_break_total: quiereCoffee && paqueteCoffee ? totalCoffeeBreak : null,
      })
      .select()
      .single();

    if (insertError || !nuevaReserva) {
      // Código 23P01 = violación de la restricción de exclusión que evita
      // traslapes de horario (ver migracion_no_traslape_reservaciones.sql)
      // — alguien más reservó ese mismo horario primero.
      if (insertError?.code === "23P01") {
        setError("Ese horario ya fue tomado por alguien más justo antes que tú. Elige otro horario.");
        setSeleccion(null);
        cargarReservasSemana();
      } else {
        setError("No se pudo guardar la reservación. Intenta de nuevo.");
      }
      setEnviando(false);
      return;
    }

    const mensaje = seleccionFueraHorario
      ? `⚠️ ${profile?.nombre || "Un cliente"} solicitó ${espacio} el ${seleccion.fecha} (${horarioTexto}) — FUERA DE HORARIO, recepción debe cotizarla antes de confirmar.`
      : `${profile?.nombre || "Un cliente"} solicitó ${espacio} el ${seleccion.fecha} (${horarioTexto})`;
    await supabase.from("notificaciones").insert({
      centro,
      tipo: "nueva_reservacion",
      mensaje,
      reservacion_id: nuevaReserva.id,
    });

    // Correo a las admins del centro (lo arma el servidor: /api/correo/aviso).
    try {
      await fetch("/api/correo/aviso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: "nueva_reservacion", reservacionId: nuevaReserva.id }),
      });
    } catch {
      // no crítico
    }

    setEnviando(false);
    setEnviado(true);
  }

  if (enviado) {
    return (
      <div className="panel">
        <div className="rep-header">
          <p className="rep-title">Reservación enviada</p>
        </div>
        <div className="sub-content">
          <div className="exito-card">
            <div className="confetti">
              {confettiReservacion.map((c) => (
                <span
                  key={c.id}
                  className="confetti-pieza"
                  style={{
                    left: `${c.left}%`,
                    background: c.color,
                    animationDelay: `${c.delay}s`,
                    animationDuration: `${c.duracion}s`,
                  }}
                />
              ))}
            </div>

            <div className="exito-icono">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </div>
            <p className="exito-titulo">Solicitud enviada</p>
            <p className="exito-mensaje">
              Tu solicitud está pendiente. Te avisaremos aquí y por correo en cuanto el centro la confirme.
            </p>
            <button
              className="exito-btn"
              onClick={() => {
                setEnviado(false);
                setVista("mis");
              }}
            >
              Ver mis reservaciones
            </button>
          </div>
        </div>
      </div>
    );
  }

  const tabsVista = (
    <div className="cal-espacio-tabs">
      <button className={"cal-espacio-tab" + (vista === "reservar" ? " active" : "")} onClick={() => setVista("reservar")}>
        Reservar
      </button>
      <button className={"cal-espacio-tab" + (vista === "mis" ? " active" : "")} onClick={() => setVista("mis")}>
        Mis reservaciones
      </button>
    </div>
  );

  if (vista === "mis") {
    return (
      <div className="panel">
        <div className="rep-header">
          <Link className="rep-back" href="/dashboard-cliente">
            ← Regresar
          </Link>
          <p className="rep-title">Sala de Juntas</p>
          <p className="rep-sub">{miCentro || "Mis reservaciones"}</p>
        </div>
        <div className="sub-content">
          {tabsVista}
          <MisReservaciones onHacerReservacion={() => setVista("reservar")} />
        </div>
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="rep-header">
        <Link className="rep-back" href="/dashboard-cliente">
          ← Regresar
        </Link>
        <p className="rep-title">Reservar espacio</p>
        <p className="rep-sub">{centroDeLaVista || "Selecciona tu horario"}</p>
      </div>

      <div className="sub-content">
        {tabsVista}
        {/* Hasta saber su centro y las horas de su contrato no se muestran pestañas ni calendario: antes salían las dos
            pestañas (Sala de Juntas y Horas Cowork) un momento y luego desaparecía la que no tiene. */}
        {!loading && puedeMostrarSala && puedeMostrarBolsa && (
          <div className="cal-espacio-tabs">
            <button
              className={"cal-espacio-tab" + (categoria === "sala" ? " active" : "")}
              onClick={() => cambiarCategoria("sala")}
            >
              🤝 Sala de Juntas
            </button>
            <button
              className={"cal-espacio-tab" + (categoria === "bolsa" ? " active" : "")}
              onClick={() => cambiarCategoria("bolsa")}
            >
              🎟️ Horas Cowork
            </button>
          </div>
        )}

        {!loading && categoria === "bolsa" && centrosConCowork.length > 1 && (
          <div className="form-card" style={{ padding: "12px 16px", marginBottom: 10 }}>
            <p className="sub-label" style={{ margin: "0 0 6px" }}>
              ¿En qué centro vas a usar tus horas?
            </p>
            <select
              value={centroCowork || ""}
              onChange={(e) => {
                setCentroCowork(e.target.value);
                setSeleccion(null);
              }}
            >
              {centrosConCowork.map((c) => (
                <option key={c} value={c}>
                  {c}
                  {c === miCentro ? " (tu centro)" : ""}
                </option>
              ))}
            </select>
            <p style={{ fontSize: 12, color: "#888", margin: "6px 0 0" }}>Tus Horas Cowork valen en cualquier centro: se descuentan del mismo paquete.</p>
          </div>
        )}

        {loading ? (
          <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
          </div>
        ) : categoriaNoDisponible ? (
          <div className="empty-card">
            {categoria === "sala"
              ? "Tu contrato no incluye horas de Sala de Juntas en este centro."
              : "Tu contrato no incluye Horas Cowork (Coworking / Sala de Capacitación) en este centro."}
          </div>
        ) : (
          <>
            {!loading && (categoria === "sala" ? horasSalaTotales > 0 : horasBolsaTotales > 0) && (
              <div className="horas-banco-card">
                <div>
                  <p className="horas-banco-num">{Math.max(horasDisponiblesReales, 0)}</p>
                  <p className="horas-banco-lbl">{categoria === "sala" ? "horas de sala de juntas" : "horas Cowork"}</p>
                </div>
                <div className="horas-banco-bar-wrap">
                  <div className="horas-banco-bar">
                    <div
                      className="horas-banco-bar-fill"
                      style={{
                        width: `${
                          (categoria === "sala" ? horasSalaTotales : horasBolsaTotales)
                            ? Math.min(
                                (horasDisponiblesReales / (categoria === "sala" ? horasSalaTotales : horasBolsaTotales)) * 100,
                                100
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  <p className="horas-banco-detalle">
                    {fmtHoras(horasDisponiblesReales)} de {categoria === "sala" ? horasSalaTotales : horasBolsaTotales} horas disponibles
                  </p>
                  {categoria === "bolsa" && saldoBolsa && (
                    <>
                      <p className="horas-banco-detalle">
                        Consumidas: {fmtHoras(saldoBolsa.consumidas)} · Apartadas: {fmtHoras(saldoBolsa.apartadas)}
                      </p>
                      {ventanaBolsa?.porVigencia && (
                        <p className="horas-banco-detalle">
                          Puedes usarlas del {ventanaBolsa.desde} al {ventanaBolsa.hasta}. Las horas que no uses en ese
                          periodo se pierden.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {espaciosDeLaCategoria.length > 1 && (
              <div className="cal-espacio-tabs">
                {espaciosDeLaCategoria.map((e) => (
                  <button
                    key={e.id}
                    className={"cal-espacio-tab" + (espacio === e.id ? " active" : "")}
                    onClick={() => setEspacio(e.id)}
                  >
                    {e.icono} {e.id}
                  </button>
                ))}
              </div>
            )}

            <div className="cal-semana-nav">
              <button onClick={() => setInicioSemana(new Date(inicioSemana.getTime() - 7 * 86400000))}>
                ‹
              </button>
              <span className="cal-semana-label">
                {diasSemana[0].toLocaleDateString("es-MX", { day: "numeric", month: "short" })} –{" "}
                {diasSemana[6].toLocaleDateString("es-MX", { day: "numeric", month: "short" })}
              </span>
              <button onClick={() => setInicioSemana(new Date(inicioSemana.getTime() + 7 * 86400000))}>
                ›
              </button>
            </div>

            <div className="cal-grid-wrap">
              <div className="cal-grid">
                <div className="cal-head-cell"></div>
                {diasSemana.map((d) => (
                  <div className="cal-head-cell" key={d.toISOString()}>
                    {DIAS_CORTOS[d.getDay()]}
                    <span className="num">{d.getDate()}</span>
                  </div>
                ))}

                {HORAS.map((h) => (
                  <Fragment key={`row-${h}`}>
                    <div className="cal-hour-cell" key={`h-${h}`}>
                      {h}:00
                    </div>
                    {diasSemana.map((d) => {
                      const fechaISO = formatFechaISO(d);
                      const ocupado = estaOcupado(fechaISO, h);
                      const pasado = esPasado(fechaISO, h);
                      const bloqueado = !ocupado && !pasado && bloqueadoPorHorario(fechaISO, h);
                      const fueraHorario = !ocupado && !pasado && !esBolsaActual && esFueraDeHorario(fechaISO, h);
                      const sel =
                        seleccion &&
                        seleccion.fecha === fechaISO &&
                        h >= Math.floor(seleccion.horaInicio + 1e-9) &&
                        h < seleccion.horaFin;
                      return (
                        <div
                          key={`${fechaISO}-${h}`}
                          className={
                            "cal-slot" +
                            (sel
                              ? " seleccionado"
                              : ocupado
                              ? " ocupado"
                              : pasado || bloqueado
                              ? " pasado"
                              : fueraHorario
                              ? " fuera-horario"
                              : "")
                          }
                          title={
                            ocupado
                              ? "Ocupado"
                              : pasado
                              ? "Ya pasó"
                              : bloqueado
                              ? "No disponible para Horas Cowork (fuera de horario o de la vigencia de tu paquete)"
                              : fueraHorario
                              ? "Fuera de horario normal — se cobra extra, sujeto a cotización de recepción"
                              : `${formatHora(h)}`
                          }
                          onClick={() => clickSlot(fechaISO, h)}
                        />
                      );
                    })}
                  </Fragment>
                ))}
              </div>
            </div>

            <div className="cal-leyenda">
              <span className="cal-leyenda-item">
                <span className="cal-leyenda-dot" style={{ background: "#8fe0b3" }} /> Libre
              </span>
              <span className="cal-leyenda-item">
                <span className="cal-leyenda-dot" style={{ background: "#f29494" }} /> Ocupado
              </span>
              {esBolsaActual ? (
                <span className="cal-leyenda-item">
                  <span className="cal-leyenda-dot" style={{ background: "#d8d8d8" }} /> No disponible (fuera de horario o vigencia)
                </span>
              ) : (
                <span className="cal-leyenda-item">
                  <span className="cal-leyenda-dot" style={{ background: "#ffc766" }} /> Fuera de horario (extra)
                </span>
              )}
              <span className="cal-leyenda-item">
                <span className="cal-leyenda-dot" style={{ background: "#f07e3a" }} /> Tu selección
              </span>
              <span className="cal-leyenda-item">
                <span className="cal-leyenda-dot" style={{ background: "#d8d8d8" }} /> Ya pasó
              </span>
            </div>

            {seleccion && (
              <div className="resumen-reserva-card">
                <p className="resumen-reserva-title">Resumen de reservación</p>
                <div className="resumen-reserva-row">
                  <span className="resumen-reserva-label">Espacio</span>
                  <span className="resumen-reserva-val">{espacio}</span>
                </div>
                <div className="resumen-reserva-row">
                  <span className="resumen-reserva-label">Fecha</span>
                  <span className="resumen-reserva-val">{seleccion.fecha}</span>
                </div>
                <div className="resumen-reserva-row">
                  <span className="resumen-reserva-label">Horario</span>
                  <span className="resumen-reserva-val">
                    {formatHora(seleccion.horaInicio)} - {formatHora(seleccion.horaFin)}
                  </span>
                </div>
                <div className="resumen-reserva-row" style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                  <label style={{ flex: 1, minWidth: 110 }}>
                    <span className="resumen-reserva-label" style={{ display: "block" }}>Inicio</span>
                    <select className="resumen-reserva-select" value={seleccion.horaInicio} onChange={(e) => cambiarInicio(Number(e.target.value))}>
                      {[0, 0.25, 0.5, 0.75].map((q) => {
                        const v = Math.floor(seleccion.horaInicio + 1e-9) + q;
                        return (
                          <option key={v} value={v}>
                            {formatHora(v)}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  <label style={{ flex: 1, minWidth: 110 }}>
                    <span className="resumen-reserva-label" style={{ display: "block" }}>Termina</span>
                    <select className="resumen-reserva-select" value={seleccion.horaFin} onChange={(e) => cambiarFin(Number(e.target.value))}>
                      {finesValidos().map((f) => (
                        <option key={f} value={f}>
                          {formatHora(f)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="resumen-reserva-row">
                  <span className="resumen-reserva-label">Duración</span>
                  <span className="resumen-reserva-val">
                    {duracionSeleccion} h{esRoomDeJuntas && horasCobradas !== duracionSeleccion ? ` · se cobran ${horasCobradas} h` : ""}
                  </span>
                </div>
                {esRoomDeJuntas ? (
                  <div className="nota-info">
                    {horasExtra > 0 ? (
                      <>
                        ✅ {horasIncluidas} hora(s) cubiertas por tu contrato.
                        <br />
                        💲 {horasExtra} hora(s) extra a ${precioHoraExtra}/hora ={" "}
                        <b>${costoExtra.toLocaleString("es-MX")}</b> — se le cobrarán aparte.
                      </>
                    ) : (
                      `Te quedarán ${horasDisponiblesReales - horasConsumidas} hora(s) del mes después de esta reserva`
                    )}
                  </div>
                ) : (
                  <>
                    <div className="nota-info">
                      Te quedarán {fmtHoras(horasDisponiblesReales - horasConsumidas)} hora(s) Cowork
                      {ventanaBolsa?.porVigencia ? " de tu paquete" : " del mes"} después de esta reserva
                    </div>
                    <div className="nota-info">
                      📍 Al llegar al centro, preséntate en recepción: ahí se registra tu llegada y se descuentan tus
                      horas. Si necesitas cancelar, hazlo con al menos {HORAS_ANTICIPACION_CANCELACION} horas de
                      anticipación para que se te devuelvan; si no, esas horas se cobran.
                    </div>
                  </>
                )}
                {seleccionFueraHorario && (
                  <div className="nota-info" style={{ background: "rgba(255, 199, 102, 0.2)", color: "#a3701f" }}>
                    ⚠️ Este horario está fuera del horario normal ({TEXTO_FUERA_DE_HORARIO}). Se cobra
                    extra y está sujeto a que recepción te mande la cotización antes de confirmarse.
                  </div>
                )}
                <div className="nota-info">⏳ Tu reservación quedará pendiente hasta que el centro la confirme.</div>
              </div>
            )}

            {error && <p style={{ color: "#A32D2D", fontSize: 13 }}>{error}</p>}

            <p style={{ fontSize: 12, color: "#888", margin: "8px 0" }}>
              Al solicitar aceptas la{" "}
              <a href="/politica-cancelacion" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>
                política de cancelación y reembolsos
              </a>
              .
            </p>

            <button
              className="reservar-btn"
              onClick={abrirModalCoffee}
              disabled={!seleccion || enviando}
            >
              {enviando ? "Enviando..." : "Solicitar reservación"}
            </button>
          </>
        )}
      </div>

      {modalCoffeeAbierto && (
        <div className="modal-overlay" onClick={() => !enviando && setModalCoffeeAbierto(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">¿Quieres agregar Coffee Break?</p>

            {quiereCoffee === null && (
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }} onClick={() => setQuiereCoffee(true)}>
                  Sí, agregar
                </button>
                <button className="tel-borrar-btn" onClick={() => setQuiereCoffee(false)}>
                  No, gracias
                </button>
              </div>
            )}

            {quiereCoffee === true && (
              <>
                {coffeeBreakPaquetes.length === 0 ? (
                  <p style={{ fontSize: 13, color: "#999", marginTop: 8 }}>
                    No hay paquetes de coffee break disponibles en este momento.
                  </p>
                ) : (
                  <>
                    <p className="sub-label" style={{ marginTop: 8 }}>
                      Paquete
                    </p>
                    <select value={paqueteCoffeeId || ""} onChange={(e) => setPaqueteCoffeeId(e.target.value || null)}>
                      <option value="">Selecciona un paquete</option>
                      {coffeeBreakPaquetes.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre} · ${Number(p.precio_persona).toLocaleString("es-MX")}/persona · mínimo {p.minimo_personas}
                        </option>
                      ))}
                    </select>
                    {paqueteCoffee && (
                      <>
                        <p className="sub-label" style={{ marginTop: 8 }}>
                          Número de personas
                        </p>
                        <input
                          type="number"
                          min={1}
                          value={personasCoffee}
                          onChange={(e) => setPersonasCoffee(e.target.value ? Number(e.target.value) : "")}
                        />
                        {coffeeBreakFaltaMinimo && (
                          <p style={{ fontSize: 12, color: "#A32D2D", margin: "4px 0 0" }}>
                            Ese paquete requiere un mínimo de {paqueteCoffee.minimo_personas} persona(s)
                          </p>
                        )}
                        {personasCoffeeNum > 0 && !coffeeBreakFaltaMinimo && (
                          <p style={{ fontSize: 12, color: "#0F6E56", margin: "6px 0 0" }}>
                            Total estimado: ${totalCoffeeBreak.toLocaleString("es-MX")}
                          </p>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}

            {error && <p style={{ color: "#A32D2D", fontSize: 13, marginTop: 8 }}>{error}</p>}

            {quiereCoffee !== null && (
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button className="tel-borrar-btn" onClick={() => setQuiereCoffee(null)} disabled={enviando}>
                  Atrás
                </button>
                <button
                  className="reservar-btn"
                  onClick={continuarConReserva}
                  disabled={enviando || (quiereCoffee === true && (!paqueteCoffeeId || !personasCoffeeNum || coffeeBreakFaltaMinimo))}
                >
                  {enviando ? "Enviando..." : "Confirmar reservación"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ReservacionesPage() {
  return (
    <Suspense fallback={null}>
      <ReservacionesInner />
    </Suspense>
  );
}
