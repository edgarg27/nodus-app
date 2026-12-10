import type { SupabaseClient } from "@supabase/supabase-js";

export type TicketBase = {
  user_id?: string | null;
  asunto: string;
  descripcion: string;
  categoria: string;
  estado: string;
  urgencia?: string;
  cliente_nombre?: string | null;
  cliente_email?: string | null;
  centro?: string | null;
  foto_url?: string | null;
  foto_urls?: string[] | null;
};

export type ResultadoTicket = { ok: boolean; folio: string; yaExistia?: boolean; error?: string };

// Inserta un ticket con un folio REP-#### único, sin duplicar.
//
// Antes, dos reportes creados casi al mismo tiempo leían el mismo conteo y
// generaban el MISMO folio, creando dos filas. Con el índice único de folio
// (migracion_tickets_folio_unico.sql) eso ya no puede pasar; aquí manejamos
// las dos situaciones que produce el choque de folio:
//  - Choca con OTRO ticket (colisión de numeración): reintenta con el
//    siguiente número hasta encontrar uno libre.
//  - Choca con ESTE MISMO reporte (doble envío: mismo usuario, asunto y
//    descripción): no crea un duplicado y devuelve el folio existente con
//    yaExistia=true, para no mandar aviso/correo de nuevo.
//
// También conserva el respaldo histórico: si la columna foto_urls aún no
// existe, reintenta el mismo folio sin ese campo.
export async function insertarTicketConFolio(
  supabase: SupabaseClient,
  base: TicketBase
): Promise<ResultadoTicket> {
  let incluirFotoUrls = true;
  for (let intento = 0; intento < 6; intento++) {
    const { count } = await supabase.from("tickets").select("*", { count: "exact", head: true });
    const folio = `REP-${((count || 0) + 1 + intento).toString().padStart(4, "0")}`;

    const payload: Record<string, unknown> = { ...base, folio };
    if (!incluirFotoUrls) delete payload.foto_urls;

    const { error } = await supabase.from("tickets").insert(payload);
    if (!error) return { ok: true, folio };

    const msg = error.message || "";
    // La columna foto_urls todavía no existe: reintenta el mismo folio sin ella.
    if (incluirFotoUrls && /foto_urls/i.test(msg)) {
      incluirFotoUrls = false;
      intento--;
      continue;
    }
    // 23505 = violación del índice único de folio.
    if ((error as { code?: string }).code === "23505") {
      const { data: ya } = await supabase
        .from("tickets")
        .select("user_id, asunto, descripcion")
        .eq("folio", folio)
        .limit(1)
        .maybeSingle();
      if (ya && ya.user_id === base.user_id && ya.asunto === base.asunto && ya.descripcion === base.descripcion) {
        return { ok: true, folio, yaExistia: true };
      }
      continue; // era otro ticket con ese folio: prueba el siguiente número
    }
    return { ok: false, folio, error: msg };
  }
  return { ok: false, folio: "", error: "No se pudo generar un folio único para el ticket" };
}
