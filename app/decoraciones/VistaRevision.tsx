"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CENTROS } from "@/lib/useCentroAdmin";
import { hoyMexicoISO } from "@/lib/fechaMexico";
import { BUCKET_ACTIVIDADES, estadoDe, fechaLarga, movimientosDe, type Actividad, type Movimiento } from "@/lib/actividadesCentro";
import { parseStorageUrl } from "@/lib/storage";
import FormActividad from "./FormActividad";
import { EstadoChip, Guia, Historial } from "./PartesActividad";
import s from "./decoraciones.module.css";

// Atención al Cliente (y gerencia): publica las guías, ve cómo va cada centro y revisa sus fotos.
export default function VistaRevision({
  userId,
  nombre,
  actividades,
  movimientos,
  onCambio,
}: {
  userId: string | null;
  nombre: string;
  actividades: Actividad[];
  movimientos: Movimiento[];
  onCambio: (aviso: string) => void;
}) {
  const supabase = createClient();
  const [editando, setEditando] = useState<Actividad | "nueva" | null>(null);
  const [guia, setGuia] = useState<Actividad | null>(null);
  const [revisando, setRevisando] = useState<{ actividad: Actividad; centro: string } | null>(null);
  const [comentario, setComentario] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [borrando, setBorrando] = useState<Actividad | null>(null);
  const [verAnteriores, setVerAnteriores] = useState(false);

  // "Anteriores": ya pasó su fecha y todos los centros quedaron aprobados.
  const terminada = (a: Actividad) => a.fecha_limite < hoyMexicoISO() && a.centros.every((c) => estadoDe(movimientos, a, c) === "aprobado");
  const vigentes = actividades.filter((a) => !terminada(a)).sort((x, y) => x.fecha_limite.localeCompare(y.fecha_limite));
  const anteriores = actividades.filter(terminada);
  const porRevisar = vigentes.reduce((n, a) => n + a.centros.filter((c) => estadoDe(movimientos, a, c) === "por_revisar").length, 0);

  function abrirRevision(actividad: Actividad, centro: string) {
    setComentario("");
    setError("");
    setRevisando({ actividad, centro });
  }

  async function responder(tipo: "aprobado" | "corregir") {
    if (!revisando || guardando) return;
    if (tipo === "corregir" && !comentario.trim()) {
      setError("Escribe qué tiene que corregir.");
      return;
    }
    setGuardando(true);
    setError("");
    const { error: dbError } = await supabase.from("actividades_centro_movimientos").insert({
      actividad_id: revisando.actividad.id,
      centro: revisando.centro,
      tipo,
      comentario: comentario.trim() || null,
      creado_por: userId,
      creado_por_nombre: nombre || null,
    });
    setGuardando(false);
    if (dbError) {
      setError("No se pudo guardar. Tu comentario sigue aquí, intenta de nuevo.");
      return;
    }
    const { actividad, centro } = revisando;
    setRevisando(null);
    onCambio(tipo === "aprobado" ? `"${actividad.titulo}" de ${centro} quedó aprobada.` : `${centro} ya ve qué tiene que corregir en "${actividad.titulo}".`);
  }

  async function borrar() {
    if (!borrando || guardando) return;
    setGuardando(true);
    setError("");
    const { data, error: dbError } = await supabase.from("actividades_centro").delete().eq("id", borrando.id).select("id");
    if (dbError || !data?.length) {
      setGuardando(false);
      setError("No se pudo eliminar. Intenta de nuevo.");
      return;
    }
    const urls = [
      ...borrando.fotos_urls,
      ...(borrando.manual_url ? [borrando.manual_url] : []),
      ...movimientos.filter((m) => m.actividad_id === borrando.id).flatMap((m) => m.fotos_urls),
    ];
    const rutas = urls.map((u) => parseStorageUrl(u)?.path).filter((r): r is string => !!r);
    if (rutas.length > 0) await supabase.storage.from(BUCKET_ACTIVIDADES).remove(rutas);
    setGuardando(false);
    const titulo = borrando.titulo;
    setBorrando(null);
    onCambio(`"${titulo}" se eliminó.`);
  }

  if (editando) {
    return (
      <FormActividad
        actividad={editando === "nueva" ? null : editando}
        userId={userId}
        nombre={nombre}
        onCancelar={() => setEditando(null)}
        onGuardada={(aviso) => {
          setEditando(null);
          onCambio(aviso);
        }}
      />
    );
  }

  const tablero = (lista: Actividad[]) => (
    <div className={s.tableroWrap}>
      <table className={s.tablero}>
        <thead>
          <tr>
            <th>Actividad</th>
            {CENTROS.map((c) => (
              <th key={c}>{c.replace("Puerta Bajío", "P. Bajío")}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lista.map((a) => (
            <tr key={a.id}>
              <td>
                <button className={s.titulo} onClick={() => setGuia(a)}>
                  {a.titulo}
                </button>
                <span className={s.fecha}>{fechaLarga(a.fecha_limite)}</span>
              </td>
              {CENTROS.map((c) => (
                <td key={c}>
                  {a.centros.includes(c) ? (
                    <button
                      style={{ background: "none", border: "none", padding: 0, cursor: "pointer" }}
                      onClick={() => abrirRevision(a, c)}
                      aria-label={`${a.titulo} en ${c}`}
                    >
                      <EstadoChip estado={estadoDe(movimientos, a, c)} />
                    </button>
                  ) : (
                    <span className={s.noAplica}>—</span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const estadoRevisando = revisando ? estadoDe(movimientos, revisando.actividad, revisando.centro) : null;

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <p className="panel-section-label" style={{ margin: 0 }}>
          {porRevisar > 0 ? `Tienes ${porRevisar} por revisar` : "Cómo va cada centro"}
        </p>
        <button className="btn-exportar" style={{ background: "#f07e3a" }} onClick={() => setEditando("nueva")}>
          + Nueva actividad
        </button>
      </div>

      {vigentes.length === 0 ? (
        <div className="empty-card">Todavía no hay actividades. Publica la primera con &quot;+ Nueva actividad&quot;.</div>
      ) : (
        <>
          {tablero(vigentes)}
          <p className="item-card-sub">Toca el nombre para ver o editar la guía, y el estado de un centro para ver sus fotos.</p>
        </>
      )}

      {anteriores.length > 0 && (
        <>
          <button className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600 }} onClick={() => setVerAnteriores((v) => !v)}>
            {verAnteriores ? "Ocultar anteriores" : `Ver anteriores (${anteriores.length})`}
          </button>
          {verAnteriores && tablero(anteriores)}
        </>
      )}

      {guia && (
        <div className="modal-overlay" onClick={() => setGuia(null)}>
          <div className={`modal-card ${s.modalAncho}`} onClick={(e) => e.stopPropagation()}>
            <div className={s.cabecera}>
              <div>
                <p className="modal-nombre">{guia.titulo}</p>
                <p className="modal-email">Lista a más tardar el {fechaLarga(guia.fecha_limite)}</p>
              </div>
              <button className="modal-cerrar" onClick={() => setGuia(null)} aria-label="Cerrar">
                ✕
              </button>
            </div>
            <Guia actividad={guia} />
            <div style={{ display: "flex", gap: 8 }}>
              <button
                className="tel-borrar-btn"
                onClick={() => {
                  setError("");
                  setBorrando(guia);
                  setGuia(null);
                }}
              >
                🗑 Eliminar
              </button>
              <button
                className="btn-aceptar"
                onClick={() => {
                  setEditando(guia);
                  setGuia(null);
                }}
              >
                ✎ Editar guía
              </button>
            </div>
          </div>
        </div>
      )}

      {/* No se cierra al tocar fuera, para no perder el comentario. */}
      {revisando && estadoRevisando && (
        <div className="modal-overlay">
          <div className={`modal-card ${s.modalAncho}`}>
            <div className={s.cabecera}>
              <div>
                <p className="modal-nombre">
                  {revisando.actividad.titulo} · {revisando.centro}
                </p>
                <p className="modal-email" style={{ marginTop: 6 }}>
                  <EstadoChip estado={estadoRevisando} />
                </p>
              </div>
              <button className="modal-cerrar" onClick={() => setRevisando(null)} aria-label="Cerrar">
                ✕
              </button>
            </div>
            {movimientosDe(movimientos, revisando.actividad.id, revisando.centro).length === 0 ? (
              <div className="empty-card">Este centro todavía no sube fotos.</div>
            ) : (
              <Historial movimientos={movimientosDe(movimientos, revisando.actividad.id, revisando.centro)} />
            )}
            {(estadoRevisando === "por_revisar" || estadoRevisando === "aprobado") && (
              <>
                <textarea
                  className="modal-textarea"
                  placeholder={estadoRevisando === "aprobado" ? "Si hay que corregir algo, escribe qué" : "Comentario para el centro (obligatorio si pides corregir)"}
                  value={comentario}
                  onChange={(e) => setComentario(e.target.value)}
                />
                {error && (
                  <p className={s.error} role="alert">
                    {error}
                  </p>
                )}
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn-rechazar" onClick={() => responder("corregir")} disabled={guardando}>
                    Pedir corregir
                  </button>
                  {estadoRevisando === "por_revisar" && (
                    <button className="btn-aceptar" onClick={() => responder("aprobado")} disabled={guardando}>
                      ✓ Aprobar
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {borrando && (
        <div className="modal-overlay" onClick={() => !guardando && setBorrando(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <p className="modal-nombre">Eliminar &quot;{borrando.titulo}&quot;</p>
            <p className="sub-label">
              Se borra la guía y también las fotos y comentarios de todos los centros. Esta acción no se puede deshacer.
            </p>
            {error && <p className={s.error}>{error}</p>}
            <div style={{ display: "flex", gap: 8 }}>
              <button className="tel-borrar-btn" onClick={() => setBorrando(null)} disabled={guardando}>
                Cancelar
              </button>
              <button className="btn-rechazar" onClick={borrar} disabled={guardando}>
                {guardando ? "Eliminando…" : "🗑 Eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
