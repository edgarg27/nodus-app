import { calcularOcupacionPorCentro } from "@/lib/ocupacion";
import { conOficinasAdicionales, leerOficinasAdicionales } from "@/lib/oficinasAdicionales";
import ProspectosPorMedio from "@/app/components/ProspectosPorMedio";
import EstatusProspectosCentro from "@/app/components/EstatusProspectosCentro";
import VentasPorCentro from "@/app/components/VentasPorCentro";
import SeguimientoEquipo from "@/app/components/SeguimientoEquipo";
import HistorialFacturas from "@/app/components/HistorialFacturas";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";

export default async function ReportesPage() {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("rol, centro")
    .eq("id", session.user.id)
    .single();

  if (profile?.rol === "cliente") redirect("/dashboard-cliente");

  // Diseño (marketing): solo los reportes de prospectos (por medio de contacto y estatus por centro), de todos los centros.
  if (profile?.rol === "diseno") {
    return (
      <div className="panel">
        <div className="rep-header">
          <Link className="rep-back" href="/dashboard">
            ← Regresar
          </Link>
          <p className="rep-title">Reportes</p>
          <p className="rep-sub">Prospectos y ventas de todos los centros</p>
        </div>
        <div className="rep-content">
          <p className="rep-section-label">📣 Prospectos y ventas por medio</p>
          <ProspectosPorMedio esGlobal />

          <p className="rep-section-label">🎯 Estatus de prospectos por centro</p>
          <EstatusProspectosCentro esGlobal />
        </div>
      </div>
    );
  }

  const ROLES_GLOBALES = ["sistemas", "superadmin", "gerente", "gerente_ventas"];
  const esGlobal = ROLES_GLOBALES.includes(profile?.rol || "");
  const miCentro = profile?.centro || null;

  let oficinasQuery = supabase.from("oficinas").select("id, centro, tipo").limit(5000);
  // Ocupación real: se cruza contra contratos vigentes con cliente de
  // verdad (user_id no nulo), en vez de confiar en oficinas.estado — nada
  // en el código lo libera cuando un contrato se rechaza/vence, así que se
  // queda "ocupada" para siempre y desincroniza el reporte (ver
  // migracion_liberar_oficinas_huerfanas.sql).
  let contratosOcupacionQuery = supabase
    .from("contratos")
    .select("id, centro, oficina_id")
    .eq("estatus", "vigente")
    .not("user_id", "is", null);
  let ticketsAbiertosQuery = supabase
    .from("tickets")
    .select("*", { count: "exact", head: true })
    .eq("estado", "abierto");
  let ticketsEnProcesoQuery = supabase
    .from("tickets")
    .select("*", { count: "exact", head: true })
    .eq("estado", "en_proceso");
  let ticketsCerradosQuery = supabase
    .from("tickets")
    .select("*", { count: "exact", head: true })
    .eq("estado", "cerrado");
  let resPendientesQuery = supabase
    .from("reservaciones")
    .select("*", { count: "exact", head: true })
    .eq("estado", "pendiente");
  let resConfirmadasQuery = supabase
    .from("reservaciones")
    .select("*", { count: "exact", head: true })
    .eq("estado", "confirmada");
  let resCanceladasQuery = supabase
    .from("reservaciones")
    .select("*", { count: "exact", head: true })
    .eq("estado", "cancelada");
  // Solo clientes con acceso real y activo — igual criterio que Ingresos
  // por Centro, para que ambos reportes concuerden.
  let clientesQuery = supabase
    .from("profiles")
    .select("centro")
    .eq("rol", "cliente")
    .eq("activo", true)
    .eq("suspendido", false);

  if (!esGlobal && miCentro) {
    oficinasQuery = oficinasQuery.eq("centro", miCentro);
    contratosOcupacionQuery = contratosOcupacionQuery.eq("centro", miCentro);
    ticketsAbiertosQuery = ticketsAbiertosQuery.eq("centro", miCentro);
    ticketsEnProcesoQuery = ticketsEnProcesoQuery.eq("centro", miCentro);
    ticketsCerradosQuery = ticketsCerradosQuery.eq("centro", miCentro);
    resPendientesQuery = resPendientesQuery.eq("centro", miCentro);
    resConfirmadasQuery = resConfirmadasQuery.eq("centro", miCentro);
    resCanceladasQuery = resCanceladasQuery.eq("centro", miCentro);
    clientesQuery = clientesQuery.eq("centro", miCentro);
  }

  const [
    { data: oficinasRaw },
    { data: contratosOcupacionRaw },
    { count: ticketsAbiertos },
    { count: ticketsEnProceso },
    { count: ticketsCerrados },
    { count: resPendientes },
    { count: resConfirmadas },
    { count: resCanceladas },
    { data: clientesRaw },
  ] = await Promise.all([
    oficinasQuery,
    contratosOcupacionQuery,
    ticketsAbiertosQuery,
    ticketsEnProcesoQuery,
    ticketsCerradosQuery,
    resPendientesQuery,
    resConfirmadasQuery,
    resCanceladasQuery,
    clientesQuery,
  ]);

  // Ocupación por centro (todo el coworking de un centro cuenta como un solo
  // espacio; ver lib/ocupacion.ts — mismo cálculo que el dashboard).
  const centrosMap = calcularOcupacionPorCentro(
    oficinasRaw || [],
    conOficinasAdicionales(contratosOcupacionRaw || [], await leerOficinasAdicionales(supabase))
  );
  const ocupacion = Object.entries(centrosMap).map(([centro, d]) => ({
    centro,
    ...d,
    porcentaje: d.total ? Math.round((d.ocupadas / d.total) * 100) : 0,
  }));

  // Clientes por centro
  const clientesCentroMap: Record<string, number> = {};
  (clientesRaw || []).forEach((c) => {
    const centro = c.centro || "Sin centro";
    clientesCentroMap[centro] = (clientesCentroMap[centro] || 0) + 1;
  });
  const clientesPorCentro = Object.entries(clientesCentroMap)
    .map(([centro, count]) => ({ centro, count }))
    .sort((a, b) => b.count - a.count);

  const tickets = {
    abiertos: ticketsAbiertos || 0,
    enProceso: ticketsEnProceso || 0,
    cerrados: ticketsCerrados || 0,
    total: (ticketsAbiertos || 0) + (ticketsEnProceso || 0) + (ticketsCerrados || 0),
  };
  const reservaciones = {
    pendientes: resPendientes || 0,
    confirmadas: resConfirmadas || 0,
    canceladas: resCanceladas || 0,
    total: (resPendientes || 0) + (resConfirmadas || 0) + (resCanceladas || 0),
  };

  return (
    <div className="panel">
      <div className="rep-header">
        <Link className="rep-back" href="/dashboard">
          ← Regresar
        </Link>
        <p className="rep-title">Reportes</p>
        <p className="rep-sub">
          {esGlobal ? "Estadísticas de todos los centros" : `Estadísticas de ${miCentro || "tu centro"}`}
        </p>
      </div>

      <div className="rep-content">
        <p className="rep-section-label">💼 Ventas por centro</p>
        <VentasPorCentro esGlobal={esGlobal} centroFijo={miCentro} />

        <p className="rep-section-label">📣 Prospectos y ventas por medio</p>
        <ProspectosPorMedio esGlobal={esGlobal} centroFijo={miCentro} />

        <p className="rep-section-label">🎯 Estatus de prospectos por centro</p>
        <EstatusProspectosCentro esGlobal={esGlobal} centroFijo={miCentro} />

        <p className="rep-section-label">📋 Seguimiento de prospectos del equipo</p>
        <SeguimientoEquipo esGlobal={esGlobal} centroFijo={miCentro} />

        <p className="rep-section-label">🧾 Historial de facturas</p>
        <HistorialFacturas esGlobal={esGlobal} centroFijo={miCentro} />

        <p className="rep-section-label">🏢 Ocupación por centro</p>
        {ocupacion.length === 0 ? (
          <div className="empty-card">Sin oficinas registradas</div>
        ) : (
          ocupacion.map((c) => (
            <div className="rep-ocupacion-card" key={c.centro}>
              <div className="rep-ocupacion-header">
                <span className="rep-ocupacion-centro">{c.centro}</span>
                <span className="rep-ocupacion-porcentaje">{c.porcentaje}%</span>
              </div>
              <div className="rep-progress-bar">
                <div
                  className="rep-progress-fill"
                  style={{
                    width: `${c.porcentaje}%`,
                    background:
                      c.porcentaje >= 80 ? "#A32D2D" : c.porcentaje >= 50 ? "#F07E3A" : "#0F6E56",
                  }}
                />
              </div>
              <div className="rep-ocupacion-detalle">
                <span>🔴 {c.ocupadas} ocupadas</span>
                <span>✅ {c.disponibles} disponibles</span>
                <span>📊 {c.total} total</span>
              </div>
            </div>
          ))
        )}

        <p className="rep-section-label">👥 Clientes registrados ({clientesRaw?.length || 0})</p>
        <div className="rep-card">
          {clientesPorCentro.length === 0 ? (
            <span style={{ color: "#888", fontSize: 13 }}>Sin clientes registrados</span>
          ) : (
            clientesPorCentro.map((c) => (
              <div className="rep-cliente-row" key={c.centro}>
                <span className="rep-cliente-centro">🏢 {c.centro}</span>
                <span className="rep-cliente-count-badge">{c.count}</span>
              </div>
            ))
          )}
        </div>

        <p className="rep-section-label">🎫 Tickets de soporte ({tickets.total})</p>
        <div className="rep-stats-row">
          <div className="rep-stat-card" style={{ borderLeftColor: "#185FA5" }}>
            <p className="rep-stat-num">{tickets.abiertos}</p>
            <p className="rep-stat-lbl">Abiertos</p>
          </div>
          <div className="rep-stat-card" style={{ borderLeftColor: "#854F0B" }}>
            <p className="rep-stat-num">{tickets.enProceso}</p>
            <p className="rep-stat-lbl">En proceso</p>
          </div>
          <div className="rep-stat-card" style={{ borderLeftColor: "#0F6E56" }}>
            <p className="rep-stat-num">{tickets.cerrados}</p>
            <p className="rep-stat-lbl">Resueltos</p>
          </div>
        </div>
        {tickets.total > 0 && (
          <div className="rep-barra-horizontal">
            <div
              className="rep-barra-segmento"
              style={{ flex: tickets.abiertos || 0.1, background: "#185FA5" }}
            />
            <div
              className="rep-barra-segmento"
              style={{ flex: tickets.enProceso || 0.1, background: "#854F0B" }}
            />
            <div
              className="rep-barra-segmento"
              style={{ flex: tickets.cerrados || 0.1, background: "#0F6E56" }}
            />
          </div>
        )}

        <p className="rep-section-label">📅 Reservaciones ({reservaciones.total})</p>
        <div className="rep-stats-row">
          <div className="rep-stat-card" style={{ borderLeftColor: "#854F0B" }}>
            <p className="rep-stat-num">{reservaciones.pendientes}</p>
            <p className="rep-stat-lbl">Pendientes</p>
          </div>
          <div className="rep-stat-card" style={{ borderLeftColor: "#0F6E56" }}>
            <p className="rep-stat-num">{reservaciones.confirmadas}</p>
            <p className="rep-stat-lbl">Confirmadas</p>
          </div>
          <div className="rep-stat-card" style={{ borderLeftColor: "#A32D2D" }}>
            <p className="rep-stat-num">{reservaciones.canceladas}</p>
            <p className="rep-stat-lbl">Canceladas</p>
          </div>
        </div>
        {reservaciones.total > 0 && (
          <div className="rep-barra-horizontal">
            <div
              className="rep-barra-segmento"
              style={{ flex: reservaciones.pendientes || 0.1, background: "#854F0B" }}
            />
            <div
              className="rep-barra-segmento"
              style={{ flex: reservaciones.confirmadas || 0.1, background: "#0F6E56" }}
            />
            <div
              className="rep-barra-segmento"
              style={{ flex: reservaciones.canceladas || 0.1, background: "#A32D2D" }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
