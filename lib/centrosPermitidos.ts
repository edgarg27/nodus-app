// Una admin puede llevar más de un centro (tabla centros_permitidos, ver
// migracion_centros_permitidos.sql). El centro activo es el de su perfil.
// Estas funciones son del servidor: reciben el cliente con llave de servicio.
import type { createAdminClient } from "@/lib/supabaseAdmin";

type Admin = ReturnType<typeof createAdminClient>;

// Centros entre los que puede cambiarse ([] = solo el de su perfil).
export async function centrosPermitidosDe(admin: Admin, userId: string): Promise<string[]> {
  const { data } = await admin.from("centros_permitidos").select("centro").eq("user_id", userId);
  return (data || []).map((c) => c.centro as string);
}

// Cuentas que llevan ese centro además de otros, sin importar cuál tengan activo.
export async function usuariosConCentroPermitido(admin: Admin, centro: string | null | undefined): Promise<string[]> {
  if (!centro) return [];
  const { data } = await admin.from("centros_permitidos").select("user_id").eq("centro", centro);
  return (data || []).map((c) => c.user_id as string);
}

// Correos de las admins de un centro, aunque en ese momento tengan activo otro de los suyos.
export async function correosAdminsDeCentro(admin: Admin, centro: string | null | undefined): Promise<string[]> {
  if (!centro) return [];
  const ids = await usuariosConCentroPermitido(admin, centro);
  const [{ data: delCentro }, { data: deVarios }] = await Promise.all([
    admin.from("profiles").select("email").eq("rol", "admin").eq("centro", centro),
    ids.length > 0 ? admin.from("profiles").select("email").eq("rol", "admin").in("id", ids) : Promise.resolve({ data: [] as { email: string | null }[] }),
  ]);
  return Array.from(new Set([...(delCentro || []), ...(deVarios || [])].map((a) => a.email).filter(Boolean))) as string[];
}
