import type { SupabaseClient } from "@supabase/supabase-js";

// Un contrato puede llevar varias oficinas: la principal en contratos.oficina_id y las demás en contrato_oficinas
// (migracion_contrato_varias_oficinas.sql). Todo lo que calcula ocupación debe contar las dos.
export type OficinaAdicional = { contrato_id: string; oficina_id: string };

// Si no se puede leer (p. ej. aún no se corre el SQL) regresa vacío: la app sigue como antes de tener adicionales.
export async function leerOficinasAdicionales(supabase: SupabaseClient, oficinaId?: string): Promise<OficinaAdicional[]> {
  let q = supabase.from("contrato_oficinas").select("contrato_id, oficina_id");
  if (oficinaId) q = q.eq("oficina_id", oficinaId);
  const { data } = await q;
  return (data as OficinaAdicional[]) || [];
}

// Repite cada contrato una vez por cada oficina adicional, con esa oficina en oficina_id.
export function conOficinasAdicionales<T extends { id: string; oficina_id: string | null }>(contratos: T[], adicionales: OficinaAdicional[]): T[] {
  const porId = new Map(contratos.map((c) => [c.id, c]));
  const extra = adicionales.flatMap((a) => {
    const c = porId.get(a.contrato_id);
    return c && c.oficina_id !== a.oficina_id ? [{ ...c, oficina_id: a.oficina_id }] : [];
  });
  return [...contratos, ...extra];
}
