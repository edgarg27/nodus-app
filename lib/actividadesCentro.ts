import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyMexicoISO } from "@/lib/fechaMexico";
import { esSuperadmin } from "@/lib/roles";

// Decoraciones y festividades (ver migracion_actividades_centro.sql): Atención al Cliente publica la guía, cada
// centro sube fotos de cómo quedó y Atención al Cliente aprueba o pide corregir.

export const BUCKET_ACTIVIDADES = "actividades-centro";

export type Actividad = {
  id: string;
  titulo: string;
  fecha_limite: string;
  decoracion: string | null;
  comida: string | null;
  notas: string | null;
  fotos_urls: string[];
  manual_url: string | null;
  manual_nombre: string | null;
  centros: string[];
  creado_por_nombre: string | null;
  created_at: string;
};

export type Movimiento = {
  id: string;
  actividad_id: string;
  centro: string;
  tipo: "evidencia" | "corregir" | "aprobado";
  comentario: string | null;
  fotos_urls: string[];
  creado_por_nombre: string | null;
  created_at: string;
};

export type EstadoCentro = "pendiente" | "atrasado" | "por_revisar" | "corregir" | "aprobado";

export const ESTADO_LABEL: Record<EstadoCentro, { label: string; bg: string; color: string }> = {
  pendiente: { label: "Pendiente", bg: "#F0F0F0", color: "#555" },
  atrasado: { label: "Atrasado", bg: "#FCEBEB", color: "#A32D2D" },
  por_revisar: { label: "Por revisar", bg: "#E6F1FB", color: "#185FA5" },
  corregir: { label: "Corregir", bg: "#FAEEDA", color: "#854F0B" },
  aprobado: { label: "✓ Aprobado", bg: "#E1F5EE", color: "#0F6E56" },
};

// Quien publica las guías y revisa (igual que las políticas RLS de la migración).
export function revisaActividades(rol: string | null | undefined): boolean {
  return rol === "atencion_cliente" || esSuperadmin(rol);
}

export function movimientosDe(movs: Movimiento[], actividadId: string, centro: string): Movimiento[] {
  return movs
    .filter((m) => m.actividad_id === actividadId && m.centro === centro)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

// El estado de un centro es su último movimiento; sin ninguno, sigue pendiente.
export function estadoDe(movs: Movimiento[], a: Pick<Actividad, "id" | "fecha_limite">, centro: string): EstadoCentro {
  const ultimo = movimientosDe(movs, a.id, centro).at(-1);
  if (!ultimo) return a.fecha_limite < hoyMexicoISO() ? "atrasado" : "pendiente";
  return ultimo.tipo === "evidencia" ? "por_revisar" : ultimo.tipo;
}

export async function cargarActividades(supabase: SupabaseClient, centro: string | null) {
  let qa = supabase.from("actividades_centro").select("*").order("fecha_limite", { ascending: false });
  let qm = supabase.from("actividades_centro_movimientos").select("*").order("created_at");
  if (centro) {
    qa = qa.contains("centros", [centro]);
    qm = qm.eq("centro", centro);
  }
  const [a, m] = await Promise.all([qa, qm]);
  return {
    actividades: (a.data || []) as Actividad[],
    movimientos: (m.data || []) as Movimiento[],
    error: a.error || m.error,
  };
}

// Para la tarjeta del inicio: lo que a esa cuenta le toca atender. Quien revisa, las comprobaciones por revisar;
// el centro, lo que le falta subir o corregir.
export async function contarPorAtender(supabase: SupabaseClient, rol: string, centro: string | null): Promise<number> {
  const revisa = revisaActividades(rol);
  if (!revisa && !centro) return 0;
  const { actividades, movimientos } = await cargarActividades(supabase, revisa ? null : centro);
  if (revisa) {
    return actividades.reduce((n, a) => n + a.centros.filter((c) => estadoDe(movimientos, a, c) === "por_revisar").length, 0);
  }
  return actividades.filter((a) => ["pendiente", "atrasado", "corregir"].includes(estadoDe(movimientos, a, centro as string))).length;
}

// Las fotos del celular pesan varios MB: se achican antes de subirlas. Si el navegador no puede leer el
// formato, se sube el archivo original.
export async function achicarFoto(archivo: File, ladoMax = 1600): Promise<File> {
  if (!archivo.type.startsWith("image/") || archivo.type === "image/gif") return archivo;
  try {
    const img = await createImageBitmap(archivo, { imageOrientation: "from-image" });
    const escala = Math.min(1, ladoMax / Math.max(img.width, img.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(img.width * escala);
    lienzo.height = Math.round(img.height * escala);
    const ctx = lienzo.getContext("2d");
    if (!ctx) return archivo;
    // Fondo blanco: un PNG transparente quedaría negro en JPG.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
    const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, "image/jpeg", 0.82));
    if (!blob || blob.size >= archivo.size) return archivo;
    return new File([blob], archivo.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return archivo;
  }
}

// Sube a guias/ o evidencias/ y regresa las URL. Si una falla, quita las que alcanzó a subir y avisa.
export async function subirArchivos(
  supabase: SupabaseClient,
  carpeta: "guias" | "evidencias",
  archivos: File[]
): Promise<{ urls: string[]; error: string | null }> {
  const bucket = supabase.storage.from(BUCKET_ACTIVIDADES);
  const rutas: string[] = [];
  for (const original of archivos) {
    const archivo = await achicarFoto(original);
    // Sin el nombre del centro ni del archivo: Storage no acepta acentos en la ruta.
    const ext = (archivo.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const ruta = `${carpeta}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
    const { error } = await bucket.upload(ruta, archivo, { contentType: archivo.type || undefined });
    if (error) {
      if (rutas.length) await bucket.remove(rutas);
      return { urls: [], error: error.message };
    }
    rutas.push(ruta);
  }
  return { urls: rutas.map((r) => bucket.getPublicUrl(r).data.publicUrl), error: null };
}

export function fechaLarga(f: string): string {
  return new Date(f + "T00:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
}
