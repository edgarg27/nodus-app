"use client";

import { useEffect, useState } from "react";
import { temaActivo } from "./Temporada";

/**
 * Banner "¡Feliz Año Nuevo!" para el header del panel.
 * Solo aparece del 28 de diciembre al 5 de enero (misma ventana que el tema).
 *
 * La animación (public/video/feliz-anio.gif) viene con fondo negro; se integra
 * con `mix-blend-mode: screen` sobre el header navy, así el negro desaparece y
 * el texto/logo quedan brillando (ver .hny-banner en globals.css).
 *
 * Se decide en el cliente (useEffect) para no desencajar la hidratación: en el
 * servidor no se pinta nada.
 */
export default function BannerAnioNuevo() {
  const [activo, setActivo] = useState(false);

  useEffect(() => {
    setActivo(temaActivo(new Date()) === "anio-nuevo");
  }, []);

  if (!activo) return null;

  return (
    <div className="hny-banner" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/video/feliz-anio.gif" alt="" />
    </div>
  );
}
