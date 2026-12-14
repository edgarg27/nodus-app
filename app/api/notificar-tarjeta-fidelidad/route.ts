import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { enviarCorreoTarjeta } from "@/lib/correoTarjetaFidelidad";
import { checkRateLimit, ipDeRequest } from "@/lib/rateLimit";

// Endpoint público que manda correos y escribe notificaciones: límite por IP
// para que no sirva para llenar de spam la bandeja de las admins (o la de un
// correo ajeno). Mismo criterio que /api/notificar-solicitud-invitado.
const MAX_AVISOS = 10;
const VENTANA_MS = 10 * 60 * 1000;

// Endpoint público (sin sesión) — lo llama /tarjeta-fidelidad justo después
// de crear la tarjeta, para avisarle al centro. Mismo patrón que
// /api/notificar-solicitud-invitado.
export async function POST(req: NextRequest) {
  if (!checkRateLimit(`tarjeta-fidelidad:${ipDeRequest(req.headers)}`, MAX_AVISOS, VENTANA_MS)) {
    return NextResponse.json({ error: "Demasiadas solicitudes. Intenta más tarde." }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const centro = body?.centro as string | undefined;
  const nombre = body?.nombre as string | undefined;
  const folio = body?.folio as number | undefined;
  const email = body?.email as string | undefined;

  if (!centro || !nombre || !folio) {
    return NextResponse.json({ error: "Faltan datos" }, { status: 400 });
  }

  const admin = createAdminClient();
  const folioMostrar = "NODUS-FID-" + String(folio).padStart(6, "0");

  // 1) Notificación dentro de la app (la campanita del panel del centro).
  await admin.from("notificaciones").insert({
    centro,
    tipo: "nueva_tarjeta_fidelidad",
    mensaje: `💳 ${nombre} pidió su tarjeta de fidelidad (folio ${folioMostrar}) — pídele el folio en su próxima visita para sellarla.`,
  });

  // 2) Correo al cliente con su folio, para que lo guarde. Va por Resend
  //    (lib/email.ts) — la función "send-email" de Supabase no soporta este
  //    tipo, por eso antes nunca llegaba. Best-effort: si falla, la tarjeta
  //    ya está creada.
  if (email) await enviarCorreoTarjeta({ nombre, centro, folio, email });

  return NextResponse.json({ ok: true });
}
