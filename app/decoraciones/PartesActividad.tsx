"use client";

import { useState } from "react";
import ImagenPrivada from "@/app/components/ImagenPrivada";
import BotonArchivo from "@/app/components/BotonArchivo";
import { pedirLinkFirmado } from "@/lib/storage";
import { BUCKET_ACTIVIDADES, ESTADO_LABEL, type Actividad, type EstadoCentro, type Movimiento } from "@/lib/actividadesCentro";
import s from "./decoraciones.module.css";

export function EstadoChip({ estado }: { estado: EstadoCentro }) {
  const e = ESTADO_LABEL[estado];
  return (
    <span className={s.estado} style={{ background: e.bg, color: e.color }}>
      {e.label}
    </span>
  );
}

export function Fotos({ urls, alt }: { urls: string[]; alt: string }) {
  const [error, setError] = useState("");
  if (urls.length === 0) return null;
  async function abrir(url: string) {
    const { url: firmada } = await pedirLinkFirmado(url);
    if (firmada) window.open(firmada, "_blank", "noopener");
    else setError("No se pudo abrir la foto. Intenta de nuevo.");
  }
  return (
    <>
      <div className={s.fotos}>
        {urls.map((u, i) => (
          <ImagenPrivada key={u} src={u} alt={`${alt} ${i + 1}`} className={s.foto} onClick={() => abrir(u)} />
        ))}
      </div>
      {error && <p className={s.error}>{error}</p>}
    </>
  );
}

// Lo que publicó Atención al Cliente: qué decoración, qué comida, ejemplos y manual.
export function Guia({ actividad: a }: { actividad: Actividad }) {
  const bloques: [string, string | null][] = [
    ["Decoración", a.decoracion],
    ["Comida", a.comida],
    ["Notas", a.notas],
  ];
  return (
    <>
      {bloques.map(([titulo, texto]) =>
        texto ? (
          <div className={s.bloque} key={titulo}>
            <b>{titulo}</b>
            <p>{texto}</p>
          </div>
        ) : null
      )}
      {a.fotos_urls.length > 0 && (
        <div>
          <p className="sub-label" style={{ marginBottom: 6 }}>
            Fotos de ejemplo
          </p>
          <Fotos urls={a.fotos_urls} alt="Ejemplo" />
        </div>
      )}
      {a.manual_url && (
        <BotonArchivo url={a.manual_url} bucket={BUCKET_ACTIVIDADES}>
          📄 {a.manual_nombre || "Ver manual"}
        </BotonArchivo>
      )}
    </>
  );
}

const TITULO_MOVIMIENTO: Record<Movimiento["tipo"], string> = {
  evidencia: "Subió fotos",
  corregir: "Pidió corregir",
  aprobado: "Aprobó",
};

export function Historial({ movimientos }: { movimientos: Movimiento[] }) {
  return (
    <>
      {movimientos.map((m) => (
        <div
          className={s.movimiento}
          key={m.id}
          style={{ borderColor: ESTADO_LABEL[m.tipo === "evidencia" ? "por_revisar" : m.tipo].color }}
        >
          <small>
            <b>{TITULO_MOVIMIENTO[m.tipo]}</b>
            {m.creado_por_nombre ? ` · ${m.creado_por_nombre}` : ""} ·{" "}
            {new Date(m.created_at).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
          </small>
          {m.comentario && <p>{m.comentario}</p>}
          <Fotos urls={m.fotos_urls} alt="Foto" />
        </div>
      ))}
    </>
  );
}
