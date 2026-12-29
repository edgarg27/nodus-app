import type { SupabaseClient } from "@supabase/supabase-js";

// Centros donde, desde el Mapa de oficinas, se puede agregar otro cliente a una oficina privada ya ocupada.
// Cotizar y Anexar contrato de ZORA no cambian: ahí una oficina ocupada sigue bloqueada, en todos los centros.
const CENTROS_VARIOS_CLIENTES = ["Punto 45"];

export function admiteVariosClientes(centro: string | null | undefined, tipo: string | null | undefined) {
  return CENTROS_VARIOS_CLIENTES.includes((centro || "").trim()) && (tipo || "").trim().toLowerCase() === "oficina privada";
}

// Clientes con contrato vigente en la oficina (sin repetir).
export async function clientesDeOficina(supabase: SupabaseClient, oficinaId: string): Promise<{ id: string; nombre: string }[]> {
  const { data: contratos } = await supabase
    .from("contratos")
    .select("user_id")
    .eq("oficina_id", oficinaId)
    .eq("estatus", "vigente")
    .not("user_id", "is", null);
  const ids = Array.from(new Set((contratos || []).map((c) => c.user_id as string)));
  if (ids.length === 0) return [];
  const { data: perfiles } = await supabase.from("profiles").select("id, nombre, empresa").in("id", ids);
  const porId = new Map((perfiles || []).map((p) => [p.id as string, p]));
  return ids.map((id) => ({
    id,
    nombre: [porId.get(id)?.nombre, porId.get(id)?.empresa].filter((x) => x && x.trim()).join(" · ") || "Cliente",
  }));
}
