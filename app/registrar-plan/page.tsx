"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import CotizarForm from "@/app/centro/CotizarForm";

import { CENTROS_POR_ROL } from "@/lib/roles";
import Link from "next/link";

const ROLES_GLOBALES = ["sistemas", "superadmin", "gerente", "gerente_ventas"];
const CENTROS_SUGERIDOS = ["Bosques", "Punto 45", "San Telmo", "Puerta Bajío Piso 2", "Puerta Bajío Piso 8", "Stadium", "ILEVA"];

function RegistrarPlanInner() {
  const supabase = createClient();
  const searchParams = useSearchParams();
  const clienteIdPreseleccionado = searchParams.get("clienteId") || undefined;
  const centroDesdeUrl = searchParams.get("centro") || "";
  // Handoff desde /mapa-oficinas tras verificar disponibilidad — precarga
  // el tipo de espacio, oficina, paquete y fecha ya elegidos allá.
  const tipoEspacioDesdeUrl = searchParams.get("tipoEspacio") || undefined;
  const oficinaIdDesdeUrl = searchParams.get("oficinaId") || undefined;
  const paqueteIdDesdeUrl = searchParams.get("paqueteId") || undefined;
  const fechaInicioDesdeUrl = searchParams.get("fechaInicio") || undefined;
  const modalidadDesdeUrl = searchParams.get("modalidad") || undefined;
  const cantidadDesdeUrl = searchParams.get("cantidad") || undefined;
  // Handoff desde la pestaña Prospectos de Centro (botón "🧾 Cotizar" en
  // cada tarjeta) — sin cliente todavía, solo precarga el contexto del lead.
  const prospectoIdDesdeUrl = searchParams.get("prospectoId") || undefined;
  const prospectoNombreDesdeUrl = searchParams.get("prospectoNombre") || undefined;
  const prospectoTelefonoDesdeUrl = searchParams.get("prospectoTelefono") || undefined;
  const prospectoEmailDesdeUrl = searchParams.get("prospectoEmail") || undefined;
  const prospectoInteresDesdeUrl = searchParams.get("prospectoInteres") || undefined;
  const prospectoRfcDesdeUrl = searchParams.get("prospectoRfc") || undefined;

  const [loading, setLoading] = useState(true);
  const [centro, setCentro] = useState<string | null>(null);
  const [centrosDisponibles, setCentrosDisponibles] = useState<string[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [miRol, setMiRol] = useState("");

  const esGlobal = centrosDisponibles.length > 1;

  useEffect(() => {
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function init() {
    setLoading(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    const { data: profile } = await supabase.from("profiles").select("rol, centro").eq("id", user.id).single();
    const rol = profile?.rol || "";
    setMiRol(rol);
    let centrosRol: string[] | undefined = CENTROS_POR_ROL[rol];
    // Asesora de ventas que vende para varios centros (p. ej. ventas en línea): cotiza en los de
    // su lista de centros_permitidos (ver migracion_ventas_prospectos_varios_centros.sql).
    if (!centrosRol && rol === "ventas") {
      const { data: permitidos } = await supabase.from("centros_permitidos").select("centro").eq("user_id", user.id);
      const lista = (permitidos || []).map((c) => c.centro as string);
      if (lista.length > 0) centrosRol = CENTROS_SUGERIDOS.filter((c) => lista.includes(c));
    }
    if (ROLES_GLOBALES.includes(rol)) {
      setCentrosDisponibles(CENTROS_SUGERIDOS);
      setCentro(centroDesdeUrl || profile?.centro || CENTROS_SUGERIDOS[0]);
    } else if (centrosRol) {
      // Ejecutiva de Ventas: cotiza solo en los centros de León. Asesora de varios centros: los suyos.
      setCentrosDisponibles(centrosRol);
      const preferido = centroDesdeUrl || (rol === "ventas" ? profile?.centro || "" : "");
      setCentro(centrosRol.includes(preferido) ? preferido : centrosRol[0]);
    } else {
      setCentro(profile?.centro || null);
    }
    setLoading(false);
  }

  return (
    <div className="panel">
      <div className="rep-header">
        <Link className="rep-back" href="/dashboard">
          ← Regresar
        </Link>
        <p className="rep-title">Cotizar</p>
        <p className="rep-sub">{centro || "Selecciona un centro"}</p>
        {esGlobal && centrosDisponibles.length > 1 && (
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
          <CotizarForm
            key={refreshKey}
            centro={centro}
            clientePreseleccionadoId={clienteIdPreseleccionado}
            onRegistrado={() => setRefreshKey((k) => k + 1)}
            // Contratos es solo consulta para la Ejecutiva de Ventas: no renueva.
            permiteRenovacion={miRol !== "ejecutiva_ventas"}
            tipoEspacioPreseleccionado={tipoEspacioDesdeUrl}
            oficinaPreseleccionadaId={oficinaIdDesdeUrl}
            paquetePreseleccionadoId={paqueteIdDesdeUrl}
            fechaInicioPreseleccionada={fechaInicioDesdeUrl}
            modalidadPreseleccionada={modalidadDesdeUrl}
            cantidadPreseleccionada={cantidadDesdeUrl}
            prospectoIdPreseleccionado={prospectoIdDesdeUrl}
            prospectoNombrePreseleccionado={prospectoNombreDesdeUrl}
            prospectoTelefonoPreseleccionado={prospectoTelefonoDesdeUrl}
            prospectoEmailPreseleccionado={prospectoEmailDesdeUrl}
            prospectoInteresPreseleccionado={prospectoInteresDesdeUrl}
            prospectoRfcPreseleccionado={prospectoRfcDesdeUrl}
          />
        )}
      </div>
    </div>
  );
}

export default function RegistrarPlanPage() {
  return (
    <Suspense fallback={null}>
      <RegistrarPlanInner />
    </Suspense>
  );
}
