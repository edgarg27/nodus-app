// Notificaciones push (avisos al celular) con Web Push y llaves VAPID.
//
// Los avisos de la app viven en la tabla `notificaciones` (la campana). Una tarea programada
// (app/api/cron/push-avisos) revisa los nuevos y los manda también al celular de quien le toca
// verlos, con las mismas reglas que la campana (lib/avisosPorRol.ts).

import webpush from "web-push";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { AVISOS_POR_ROL, AVISOS_PROPIOS, avisoEsParaRol } from "@/lib/avisosPorRol";
export { urlDeAviso } from "@/lib/urlDeAviso";
import { usuariosConCentroPermitido } from "@/lib/centrosPermitidos";
import { CENTROS_POR_ROL } from "@/lib/roles";
import { enviarPushNativo, pushNativoConfigurado } from "@/lib/pushNativo";

type Admin = ReturnType<typeof createAdminClient>;

let configurado = false;
function vapidConfigurado(): boolean {
  if (configurado) return true;
  const publica = process.env.VAPID_PUBLIC_KEY;
  const privada = process.env.VAPID_PRIVATE_KEY;
  if (!publica || !privada) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:it.admin@nodusbc.mx", publica, privada);
  configurado = true;
  return true;
}

// Hay al menos un canal de avisos al celular listo: web (VAPID) o la app móvil (lib/pushNativo.ts).
export function pushConfigurado(): boolean {
  return vapidConfigurado() || pushNativoConfigurado();
}

export type AvisoPush = { title: string; body: string; url: string; tag?: string };

// Manda un aviso a todos los dispositivos de las personas indicadas. Las suscripciones que el
// sistema de avisos del teléfono ya dio de baja (404/410) se borran solas.
export async function enviarPush(admin: Admin, userIds: string[], aviso: AvisoPush): Promise<{ enviados: number; fallidos: number; borrados: number }> {
  const resultado = { enviados: 0, fallidos: 0, borrados: 0 };
  if (userIds.length === 0) return resultado;

  // App móvil (Android / iPhone).
  const nativo = await enviarPushNativo(admin, userIds, aviso);
  resultado.enviados += nativo.enviados;
  resultado.fallidos += nativo.fallidos;
  resultado.borrados += nativo.borrados;
  if (!vapidConfigurado()) return resultado;

  const { data: subs } = await admin.from("push_suscripciones").select("id, endpoint, p256dh, auth").in("user_id", Array.from(new Set(userIds)));
  const carga = JSON.stringify(aviso);
  for (const s of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, carga, { TTL: 60 * 60 * 24, urgency: "normal" });
      resultado.enviados++;
      await admin.from("push_suscripciones").update({ ultimo_envio_at: new Date().toISOString() }).eq("id", s.id);
    } catch (err: any) {
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        await admin.from("push_suscripciones").delete().eq("id", s.id);
        resultado.borrados++;
      } else {
        resultado.fallidos++;
        console.error("[push] no se pudo enviar:", err?.statusCode || "", err?.body || err?.message || err);
      }
    }
  }
  return resultado;
}

// ---- A quién le toca cada aviso (mismas reglas que la campana del panel) ----

// Roles del personal con alcance de todos los centros (igual que `esGlobal` de AdminPanel).
const ROLES_ALCANCE_GLOBAL = ["sistemas", "superadmin", "gerente", "gerente_ventas", "operaciones", "cobranza", "atencion_cliente", "diseno", "gastos"];

// Mantenimiento (León) recibe los avisos de todos sus centros, no solo del de su perfil.
const ROLES_VARIOS_CENTROS = ["mantenimiento"];

const TIPOS_DE_PERSONAL = new Set(Object.values(AVISOS_POR_ROL).flat());

export type Aviso = { id: string; tipo: string; mensaje: string | null; centro: string | null; user_id: string | null; categoria?: string | null };

export async function destinatariosDeAviso(admin: Admin, n: Aviso): Promise<string[]> {
  const ids = new Set<string>();

  if (TIPOS_DE_PERSONAL.has(n.tipo)) {
    const roles = Object.entries(AVISOS_POR_ROL)
      .filter(([rol, tipos]) => tipos.includes(n.tipo) && avisoEsParaRol(rol, n))
      .map(([rol]) => rol);
    if (roles.length > 0) {
      const { data: personal } = await admin.from("profiles").select("id, rol, centro").in("rol", roles).eq("activo", true);
      // Admin que lleva varios centros: le llegan los de todos, sin importar cuál tenga activo.
      const conEseCentro = new Set(await usuariosConCentroPermitido(admin, n.centro));
      for (const p of personal || []) {
        const susCentros = ROLES_VARIOS_CENTROS.includes(p.rol) ? CENTROS_POR_ROL[p.rol] : undefined;
        if (susCentros) {
          if (n.centro && susCentros.includes(n.centro)) ids.add(p.id);
        } else if (ROLES_ALCANCE_GLOBAL.includes(p.rol) || (p.centro && p.centro === n.centro) || (p.rol === "admin" && conEseCentro.has(p.id))) ids.add(p.id);
      }
    }
  }
  // Respuestas a algo que pidió esa persona (reservación de sala confirmada, etc.) y avisos del cliente.
  if (n.user_id && (AVISOS_PROPIOS.includes(n.tipo) || !TIPOS_DE_PERSONAL.has(n.tipo))) ids.add(n.user_id);

  return Array.from(ids);
}

export function esAvisoDePersonal(tipo: string): boolean {
  return TIPOS_DE_PERSONAL.has(tipo);
}
