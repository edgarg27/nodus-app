"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useCentroAdmin } from "@/lib/useCentroAdmin";
import AvisoExito from "@/app/components/AvisoExito";
import { cargarActividades, revisaActividades, type Actividad, type Movimiento } from "@/lib/actividadesCentro";
import VistaCentro from "./VistaCentro";
import VistaRevision from "./VistaRevision";

// Decoraciones y festividades (ver migracion_actividades_centro.sql). Atención al Cliente publica la guía y revisa;
// administración y recepción de cada centro suben las fotos de cómo quedó.
export default function DecoracionesPage() {
  const supabase = createClient();
  const { cargando, rol, nombre, userId, centro, permitido } = useCentroAdmin(["atencion_cliente"], ["atencion_cliente"]);
  const [actividades, setActividades] = useState<Actividad[]>([]);
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [listo, setListo] = useState(false);
  const [error, setError] = useState(false);
  const [aviso, setAviso] = useState("");
  const revisa = revisaActividades(rol);

  useEffect(() => {
    if (!cargando && permitido) cargar();
    else if (!cargando) setListo(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargando, permitido, centro]);

  async function cargar() {
    if (!revisa && !centro) {
      setListo(true);
      return;
    }
    const r = await cargarActividades(supabase, revisa ? null : centro);
    setError(!!r.error);
    if (!r.error) {
      setActividades(r.actividades);
      setMovimientos(r.movimientos);
    }
    setListo(true);
  }

  function alCambiar(mensaje: string) {
    setAviso(mensaje);
    cargar();
  }

  return (
    <div className="panel">
      <div className="rep-header">
        <Link className="rep-back" href="/dashboard">
          ← Regresar
        </Link>
        <p className="rep-title">Decoraciones y festividades</p>
        <p className="rep-sub">{revisa ? "Todos los centros" : centro || ""}</p>
      </div>

      <div className="rep-content" style={revisa ? { maxWidth: 1080 } : undefined}>
        {!listo ? (
          <div className="nodus-inline-loading">
            <div className="nodus-spinner nodus-spinner-sm">
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
              <span className="nodus-spinner-petal"></span>
            </div>
            <p style={{ color: "#888", fontSize: 13, margin: 0 }}>Cargando...</p>
          </div>
        ) : !permitido ? (
          <div className="empty-card">No tienes permiso para ver este módulo</div>
        ) : error ? (
          <div className="empty-card">No se pudieron cargar las actividades. Revisa tu conexión y vuelve a entrar.</div>
        ) : revisa ? (
          <VistaRevision {...{ userId, nombre, actividades, movimientos }} onCambio={alCambiar} />
        ) : !centro ? (
          <div className="empty-card">Tu cuenta no tiene un centro asignado</div>
        ) : (
          <VistaCentro {...{ centro, userId, nombre, actividades, movimientos }} onCambio={alCambiar} />
        )}
      </div>

      {aviso && <AvisoExito titulo="¡Listo!" mensaje={aviso} onCerrar={() => setAviso("")} />}
    </div>
  );
}
