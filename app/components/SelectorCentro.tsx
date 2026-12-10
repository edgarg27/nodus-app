"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { alCambiarCentro, cambiarCentroActivo, centroCambiandoAqui } from "@/lib/cambiarCentro";

const REVISAR_CADA_MS = 30_000;

// Barra de arriba para la admin que lleva más de un centro: muestra en cuál está trabajando y le
// deja cambiar. A las demás cuentas no les aparece nada.
export default function SelectorCentro() {
  const [userId, setUserId] = useState<string | null>(null);
  const [centros, setCentros] = useState<string[]>([]);
  const [activo, setActivo] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState(false);
  const [error, setError] = useState("");

  // La barra vive en el layout: hay que enterarse de cuándo entra o sale una cuenta.
  useEffect(() => {
    const supabase = createClient();
    const { data } = supabase.auth.onAuthStateChange((_evento, session) => setUserId(session?.user?.id || null));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let vigente = true;
    setCentros([]);
    setActivo(null);
    if (!userId) return;
    (async () => {
      const supabase = createClient();
      const { data: filas } = await supabase.from("centros_permitidos").select("centro").eq("user_id", userId).order("centro");
      if (!vigente || !filas || filas.length < 2) return;
      const { data: yo } = await supabase.from("profiles").select("centro, rol").eq("id", userId).single();
      if (!vigente || yo?.rol !== "admin") return;
      setCentros(filas.map((f) => f.centro as string));
      setActivo(yo.centro);
    })();
    return () => {
      vigente = false;
    };
  }, [userId]);

  // Si se cambió en otra pestaña o en otro equipo, esta se recarga para no guardar en el piso equivocado.
  useEffect(() => {
    if (!userId || !activo || centros.length < 2) return;
    const soltar = alCambiarCentro(() => {
      if (!centroCambiandoAqui()) window.location.reload();
    });
    const revisar = async () => {
      if (document.visibilityState !== "visible" || centroCambiandoAqui()) return;
      const { data } = await createClient().from("profiles").select("centro").eq("id", userId).single();
      if (data?.centro && data.centro !== activo && !centroCambiandoAqui()) window.location.reload();
    };
    const id = setInterval(revisar, REVISAR_CADA_MS);
    document.addEventListener("visibilitychange", revisar);
    window.addEventListener("focus", revisar);
    return () => {
      soltar();
      clearInterval(id);
      document.removeEventListener("visibilitychange", revisar);
      window.removeEventListener("focus", revisar);
    };
  }, [userId, activo, centros]);

  if (!activo || centros.length < 2) return null;

  async function elegir(centro: string) {
    if (centro === activo || cambiando) return;
    setError("");
    setCambiando(true);
    if (await cambiarCentroActivo(centro)) {
      // Al panel: lo que estuviera abierto (un cliente, una factura) es del otro piso.
      window.location.href = "/dashboard";
      return;
    }
    setCambiando(false);
    setError("No se pudo cambiar de centro. Intenta de nuevo.");
  }

  return (
    <div className="selector-centro" role="region" aria-label="Centro de trabajo">
      {centros.map((c) => (
        <button
          key={c}
          type="button"
          className={"selector-centro-btn" + (c === activo ? " activo" : "")}
          aria-pressed={c === activo}
          disabled={cambiando}
          onClick={() => elegir(c)}
        >
          {c}
        </button>
      ))}
      {error && <span className="selector-centro-error">{error}</span>}
    </div>
  );
}
