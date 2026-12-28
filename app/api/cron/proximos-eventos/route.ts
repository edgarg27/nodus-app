import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { enviarAVarios, LINK, plantillaAviso } from "@/lib/avisosCorreo";
import { hoyMexicoISO } from "@/lib/fechaMexico";
import { asuntoProximos, diaLargo, proximosSinAvisar, type Proximo } from "@/lib/proximosEventos";

// Correo diario (9:05 am, ver deploy/cron/iniciar-cron.sh) a Atención al Cliente con los cumpleaños y eventos de los
// próximos 7 días que se capturaron en Calendario de Eventos, para que publique su actividad en Decoraciones. Cada uno
// se avisa una sola vez (columna avisado_para, migracion_aviso_proximos_eventos.sql). Si no hay nada, no manda correo.
export async function POST(req: NextRequest) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const admin = createAdminClient();
  const hoy = hoyMexicoISO();
  const [cumples, eventos, destinatarios] = await Promise.all([
    admin.from("clientes").select("id, centro, empresa, nombre, fecha_nacimiento, avisado_para").not("fecha_nacimiento", "is", null),
    admin.from("eventos_centro").select("id, centro, titulo, fecha, hora, lugar, avisado_para").gte("fecha", hoy),
    admin.from("profiles").select("email").eq("rol", "atencion_cliente").eq("activo", true).not("email", "is", null),
  ]);
  const error = cumples.error || eventos.error || destinatarios.error;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const lista = proximosSinAvisar(cumples.data || [], eventos.data || [], hoy);
  if (lista.length === 0) return NextResponse.json({ ok: true, avisados: 0 });
  const correos = (destinatarios.data || []).map((d) => d.email as string);
  if (correos.length === 0) return NextResponse.json({ ok: false, error: "No hay cuenta de Atención al Cliente con correo" }, { status: 500 });

  const html = plantillaAviso({
    etiqueta: "Calendario de eventos",
    titulo: "Cumpleaños y eventos próximos",
    parrafos: ["Estos son los que ya se acercan. Publica su actividad en Decoraciones para que el centro sepa qué preparar."],
    filas: lista.map((x) => [diaLargo(x.fecha), [x.titulo, x.detalle, x.centro].filter(Boolean).join(" · ")]),
    boton: { texto: "Ir a Decoraciones", url: LINK.decoraciones },
  });
  const { enviados, errores } = await enviarAVarios(correos, asuntoProximos(lista), html);
  // Si no salió, no se marca: se vuelve a intentar mañana.
  if (enviados === 0) return NextResponse.json({ ok: false, errores }, { status: 502 });

  const marcar = async (x: Proximo) => admin.from(x.tabla).update({ avisado_para: x.fecha }).eq("id", x.id);
  const sinMarcar = (await Promise.all(lista.map(marcar))).filter((r) => r.error).length;
  return NextResponse.json({ ok: true, avisados: lista.length, enviados, errores, sinMarcar });
}
