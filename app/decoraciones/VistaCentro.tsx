"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import FileDropzone from "@/app/soporte/FileDropzone";
import { estadoDe, fechaLarga, movimientosDe, subirArchivos, type Actividad, type Movimiento } from "@/lib/actividadesCentro";
import { EstadoChip, Guia, Historial } from "./PartesActividad";
import s from "./decoraciones.module.css";

// Lo que ve cada centro (administración y recepción): la guía de cada actividad y dónde subir sus fotos.
export default function VistaCentro({
  centro,
  userId,
  nombre,
  actividades,
  movimientos,
  onCambio,
}: {
  centro: string;
  userId: string | null;
  nombre: string;
  actividades: Actividad[];
  movimientos: Movimiento[];
  onCambio: (aviso: string) => void;
}) {
  const [verTerminadas, setVerTerminadas] = useState(false);
  const conEstado = actividades.map((a) => ({ a, estado: estadoDe(movimientos, a, centro) }));
  // Primero lo que toca hacer antes.
  const porFecha = (x: { a: Actividad }, y: { a: Actividad }) => x.a.fecha_limite.localeCompare(y.a.fecha_limite);
  const abiertas = conEstado.filter((x) => ["pendiente", "atrasado", "corregir"].includes(x.estado)).sort(porFecha);
  const enRevision = conEstado.filter((x) => x.estado === "por_revisar").sort(porFecha);
  const terminadas = conEstado.filter((x) => x.estado === "aprobado");

  return (
    <>
      <p className="panel-section-label">Por hacer ({abiertas.length})</p>
      {abiertas.length === 0 && <div className="empty-card">No tienes decoraciones pendientes 🎉</div>}
      {abiertas.map(({ a }) => (
        <TarjetaCentro key={a.id} {...{ a, centro, userId, nombre, movimientos, onCambio }} />
      ))}

      {enRevision.length > 0 && (
        <>
          <p className="panel-section-label">En revisión ({enRevision.length})</p>
          {enRevision.map(({ a }) => (
            <TarjetaCentro key={a.id} {...{ a, centro, userId, nombre, movimientos, onCambio }} />
          ))}
        </>
      )}

      {terminadas.length > 0 && (
        <>
          <button className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }} onClick={() => setVerTerminadas((v) => !v)}>
            {verTerminadas ? "Ocultar aprobadas" : `Ver aprobadas (${terminadas.length})`}
          </button>
          {verTerminadas &&
            terminadas.map(({ a }) => <TarjetaCentro key={a.id} {...{ a, centro, userId, nombre, movimientos, onCambio }} />)}
        </>
      )}
    </>
  );
}

function TarjetaCentro({
  a,
  centro,
  userId,
  nombre,
  movimientos,
  onCambio,
}: {
  a: Actividad;
  centro: string;
  userId: string | null;
  nombre: string;
  movimientos: Movimiento[];
  onCambio: (aviso: string) => void;
}) {
  const supabase = createClient();
  const [fotos, setFotos] = useState<File[]>([]);
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const estado = estadoDe(movimientos, a, centro);
  const historial = movimientosDe(movimientos, a.id, centro);

  async function enviar() {
    setError("");
    if (fotos.length === 0) {
      setError("Agrega al menos una foto de cómo quedó.");
      return;
    }
    setGuardando(true);
    const subida = await subirArchivos(supabase, "evidencias", fotos);
    if (subida.error) {
      setGuardando(false);
      setError("No se pudieron subir las fotos. Siguen aquí, intenta de nuevo.");
      return;
    }
    const { error: insError } = await supabase.from("actividades_centro_movimientos").insert({
      actividad_id: a.id,
      centro,
      tipo: "evidencia",
      comentario: nota.trim() || null,
      fotos_urls: subida.urls,
      creado_por: userId,
      creado_por_nombre: nombre || null,
    });
    setGuardando(false);
    if (insError) {
      setError("No se pudo guardar. Tus fotos y tu nota siguen aquí, intenta de nuevo.");
      return;
    }
    setFotos([]);
    setNota("");
    onCambio(`Las fotos de "${a.titulo}" ya se enviaron a revisión.`);
  }

  return (
    <div className={s.tarjeta}>
      <div className={s.cabecera}>
        <div>
          <p className="item-card-titulo">{a.titulo}</p>
          <p className="item-card-sub">Lista a más tardar el {fechaLarga(a.fecha_limite)}</p>
        </div>
        <EstadoChip estado={estado} />
      </div>
      <Guia actividad={a} />
      {historial.length > 0 && (
        <>
          <p className="sub-label">Seguimiento</p>
          <Historial movimientos={historial} />
        </>
      )}
      {estado !== "aprobado" && (
        <>
          <p className="sub-label">
            {estado === "corregir" ? "Sube las fotos ya corregido" : estado === "por_revisar" ? "¿Falta alguna foto? Agrégala" : "Sube fotos de cómo quedó"}
          </p>
          <FileDropzone files={fotos} onChange={setFotos} maxFiles={6} maxSizeMB={20} accept="image/*" etiquetaTipos="Fotos" />
          {fotos.length > 0 && (
            <textarea
              className="modal-textarea"
              placeholder="Nota (opcional)"
              style={{ minHeight: 60 }}
              value={nota}
              onChange={(e) => setNota(e.target.value)}
            />
          )}
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}
          {(fotos.length > 0 || error) && (
            <button className="btn-enviar" onClick={enviar} disabled={guardando}>
              {guardando ? "Enviando…" : "Enviar a revisión"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
