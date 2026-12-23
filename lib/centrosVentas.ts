import type { SupabaseClient } from "@supabase/supabase-js";
import { CENTROS_POR_ROL, esVendedora } from "@/lib/roles";

const ORDEN = ["Bosques", "Punto 45", "San Telmo", "Puerta Bajío Piso 2", "Puerta Bajío Piso 8", "Stadium", "ILEVA"];

// Centros entre los que elige una vendedora: la Ejecutiva de Ventas, los de su rol (León); la Asesora de Ventas,
// los de su lista en centros_permitidos (sin lista, solo el de su perfil). Para los demás roles regresa vacío.
export async function centrosDeVendedora(supabase: SupabaseClient, rol: string | null | undefined, userId: string): Promise<string[]> {
  if (!rol || !esVendedora(rol)) return [];
  if (CENTROS_POR_ROL[rol]) return CENTROS_POR_ROL[rol];
  const { data } = await supabase.from("centros_permitidos").select("centro").eq("user_id", userId);
  const lista = (data || []).map((c) => c.centro as string);
  return ORDEN.filter((c) => lista.includes(c));
}
