import type { SupabaseClient } from "@supabase/supabase-js";
import { leerOficinasAdicionales } from "@/lib/oficinasAdicionales";

// Desde el Mapa de oficinas, en todos los centros, a una oficina privada ocupada se le puede agregar otro cliente, y
// cualquier oficina privada se puede sumar al contrato que un cliente ya tiene (un contrato con varias oficinas).
// Cotizar y Anexar contrato de ZORA no cambian: ahí una oficina ocupada sigue bloqueada.
export function admiteVariosClientes(tipo: string | null | undefined) {
  return (tipo || "").trim().toLowerCase() === "oficina privada";
}

// `contratoAdicional`: la oficina se sumó a ese contrato (no es su oficina principal) y por eso se puede quitar.
export type ClienteDeOficina = { id: string; nombre: string; contratoAdicional?: string };

// Clientes con contrato vigente en la oficina (sin repetir).
export async function clientesDeOficina(supabase: SupabaseClient, oficinaId: string): Promise<ClienteDeOficina[]> {
  const adicionales = (await leerOficinasAdicionales(supabase, oficinaId)).map((a) => a.contrato_id);
  const vigentes = () => supabase.from("contratos").select("id, user_id").eq("estatus", "vigente").not("user_id", "is", null);
  const [{ data: principales }, { data: sumados }] = await Promise.all([
    vigentes().eq("oficina_id", oficinaId),
    adicionales.length ? vigentes().in("id", adicionales) : Promise.resolve({ data: [] as { id: string; user_id: string }[] }),
  ]);
  const clientes = new Map<string, string | undefined>();
  (sumados || []).forEach((c) => clientes.set(c.user_id as string, c.id as string));
  (principales || []).forEach((c) => clientes.set(c.user_id as string, undefined));
  const ids = Array.from(clientes.keys());
  if (ids.length === 0) return [];
  const { data: perfiles } = await supabase.from("profiles").select("id, nombre, empresa").in("id", ids);
  const porId = new Map((perfiles || []).map((p) => [p.id as string, p]));
  return ids.map((id) => ({
    id,
    nombre: [porId.get(id)?.nombre, porId.get(id)?.empresa].filter((x) => x && x.trim()).join(" · ") || "Cliente",
    contratoAdicional: clientes.get(id),
  }));
}
