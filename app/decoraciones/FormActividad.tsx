"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import FileDropzone from "@/app/soporte/FileDropzone";
import ImagenPrivada from "@/app/components/ImagenPrivada";
import { CENTROS } from "@/lib/useCentroAdmin";
import { subirArchivos, type Actividad } from "@/lib/actividadesCentro";
import s from "./decoraciones.module.css";

const ACTIVIDADES_SUGERIDAS = [
  "Cumpleaños de ",
  "Año Nuevo",
  "Día de Reyes",
  "San Valentín",
  "Día de la Mujer",
  "Semana Santa",
  "Día del Niño",
  "Día de la Madre",
  "Día del Padre",
  "Fiestas Patrias",
  "Halloween",
  "Día de Muertos",
  "Buen Fin",
  "Navidad",
];

// Atención al Cliente publica o corrige la guía de una actividad: una festividad, un cumpleaños o un evento.
export default function FormActividad({
  actividad,
  userId,
  nombre,
  onCancelar,
  onGuardada,
}: {
  actividad: Actividad | null;
  userId: string | null;
  nombre: string;
  onCancelar: () => void;
  onGuardada: (aviso: string) => void;
}) {
  const supabase = createClient();
  const [f, setF] = useState({
    titulo: actividad?.titulo || "",
    fecha_limite: actividad?.fecha_limite || "",
    decoracion: actividad?.decoracion || "",
    comida: actividad?.comida || "",
    notas: actividad?.notas || "",
  });
  const [centros, setCentros] = useState<string[]>(actividad?.centros || CENTROS);
  const [fotosActuales, setFotosActuales] = useState<string[]>(actividad?.fotos_urls || []);
  const [fotosNuevas, setFotosNuevas] = useState<File[]>([]);
  const [manualActual, setManualActual] = useState(
    actividad?.manual_url ? { url: actividad.manual_url, nombre: actividad.manual_nombre || "Manual" } : null
  );
  const [manualNuevo, setManualNuevo] = useState<File[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const todos = centros.length === CENTROS.length;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (guardando) return;
    setError("");
    if (!f.titulo.trim() || !f.fecha_limite) return setError("Escribe la actividad y la fecha límite.");
    if (centros.length === 0) return setError("Elige al menos un centro.");
    if (!f.decoracion.trim() && !f.comida.trim() && !manualActual && manualNuevo.length === 0) {
      return setError("Escribe qué decoración o comida va, o sube el manual.");
    }
    setGuardando(true);
    const fallo = (m: string) => {
      setGuardando(false);
      setError(m);
    };
    const fotos = await subirArchivos(supabase, "guias", fotosNuevas);
    if (fotos.error) return fallo("No se pudieron subir las fotos. Lo que escribiste sigue aquí, intenta de nuevo.");
    const manual = await subirArchivos(supabase, "guias", manualNuevo);
    if (manual.error) return fallo("No se pudo subir el manual. Lo que escribiste sigue aquí, intenta de nuevo.");

    const datos = {
      titulo: f.titulo.trim(),
      fecha_limite: f.fecha_limite,
      decoracion: f.decoracion.trim() || null,
      comida: f.comida.trim() || null,
      notas: f.notas.trim() || null,
      // En el orden de siempre, para que el tablero no cambie según cómo se marcaron.
      centros: CENTROS.filter((c) => centros.includes(c)),
      fotos_urls: [...fotosActuales, ...fotos.urls],
      manual_url: manual.urls[0] || manualActual?.url || null,
      manual_nombre: manualNuevo[0]?.name || manualActual?.nombre || null,
    };
    const { data, error: dbError } = actividad
      ? await supabase.from("actividades_centro").update({ ...datos, updated_at: new Date().toISOString() }).eq("id", actividad.id).select("id")
      : await supabase.from("actividades_centro").insert({ ...datos, creado_por: userId, creado_por_nombre: nombre || null }).select("id");
    if (dbError || !data?.length) return fallo("No se pudo guardar. Lo que escribiste sigue aquí, intenta de nuevo.");
    setGuardando(false);
    onGuardada(actividad ? `"${datos.titulo}" se actualizó.` : `"${datos.titulo}" ya les aparece a ${todos ? "todos los centros" : "los centros elegidos"}.`);
  }

  return (
    <form className="form-card" onSubmit={guardar}>
      <p className="panel-section-label" style={{ margin: 0 }}>
        {actividad ? "Editar actividad" : "Nueva actividad"}
      </p>
      <div className="tel-form-grid">
        <label className="sub-label">
          Actividad
          <input
            list="actividades-sugeridas"
            placeholder="Ej. San Valentín o Cumpleaños de Juan"
            value={f.titulo}
            onChange={(e) => setF({ ...f, titulo: e.target.value })}
          />
        </label>
        <datalist id="actividades-sugeridas">
          {ACTIVIDADES_SUGERIDAS.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <label className="sub-label">
          Debe quedar lista el
          <input type="date" value={f.fecha_limite} onChange={(e) => setF({ ...f, fecha_limite: e.target.value })} />
        </label>
      </div>
      <label className="sub-label">
        Qué decoración va
        <textarea
          placeholder="Ej. Globos rojos en recepción, corazones en los ventanales…"
          value={f.decoracion}
          onChange={(e) => setF({ ...f, decoracion: e.target.value })}
        />
      </label>
      <label className="sub-label">
        Qué comida va
        <textarea
          placeholder="Ej. Galletas y chocolates en la barra de café"
          style={{ minHeight: 70 }}
          value={f.comida}
          onChange={(e) => setF({ ...f, comida: e.target.value })}
        />
      </label>
      <label className="sub-label">
        Notas (opcional)
        <textarea style={{ minHeight: 60 }} value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} />
      </label>

      <p className="sub-label">Fotos de ejemplo (opcional)</p>
      {fotosActuales.length > 0 && (
        <div className={s.fotos}>
          {fotosActuales.map((u) => (
            <div key={u}>
              <ImagenPrivada src={u} alt="Foto de ejemplo" className={s.foto} />
              <button type="button" className="tel-borrar-btn" onClick={() => setFotosActuales((p) => p.filter((x) => x !== u))}>
                Quitar
              </button>
            </div>
          ))}
        </div>
      )}
      <FileDropzone files={fotosNuevas} onChange={setFotosNuevas} maxFiles={6} maxSizeMB={20} accept="image/*" etiquetaTipos="Fotos" />

      <p className="sub-label">Manual (opcional)</p>
      {manualActual && (
        <p className="item-card-sub">
          📄 {manualActual.nombre}{" "}
          <button type="button" className="tel-borrar-btn" onClick={() => setManualActual(null)}>
            Quitar
          </button>
        </p>
      )}
      <FileDropzone files={manualNuevo} onChange={setManualNuevo} maxFiles={1} maxSizeMB={20} accept="application/pdf,.pdf" etiquetaTipos="PDF" compacto />

      <p className="sub-label">¿A qué centros les toca?</p>
      <div className={s.centros}>
        <label>
          <input type="checkbox" checked={todos} onChange={() => setCentros(todos ? [] : CENTROS)} />
          <b>Todos</b>
        </label>
        {CENTROS.map((c) => (
          <label key={c}>
            <input
              type="checkbox"
              checked={centros.includes(c)}
              onChange={() => setCentros((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]))}
            />
            {c}
          </label>
        ))}
      </div>

      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="tel-borrar-btn" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </button>
        <button type="submit" className="btn-enviar" style={{ flex: 1 }} disabled={guardando}>
          {guardando ? "Guardando…" : actividad ? "Guardar cambios" : "Publicar"}
        </button>
      </div>
    </form>
  );
}
