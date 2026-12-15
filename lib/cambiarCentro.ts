// Cambio de centro activo desde el navegador (admin que lleva varios centros).
const CANAL = "nodus-centro-activo";

// Esta misma pestaña está cambiando de centro: no debe recargarse sola, ya va a otra pantalla.
let cambiandoAqui = false;
export const centroCambiandoAqui = () => cambiandoAqui;

// Avisa a las demás pestañas para que se recarguen y nadie guarde en el centro anterior.
export async function cambiarCentroActivo(centro: string): Promise<boolean> {
  cambiandoAqui = true;
  const r = await fetch("/api/mi-centro", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ centro }),
  }).catch(() => null);
  if (!r?.ok) {
    cambiandoAqui = false;
    return false;
  }
  if (typeof BroadcastChannel !== "undefined") {
    const canal = new BroadcastChannel(CANAL);
    canal.postMessage(centro);
    canal.close();
  }
  return true;
}

export function alCambiarCentro(fn: (centro: string) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const canal = new BroadcastChannel(CANAL);
  canal.onmessage = (e) => fn(String(e.data));
  return () => canal.close();
}
