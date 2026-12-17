import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { rolPuede } from "@/lib/permisosApi";
import { registrarBitacora } from "@/lib/bitacora";

type Admin = ReturnType<typeof createAdminClient>;

const ROLES_GLOBALES = ["sistemas", "superadmin", "gerente", "gerente_ventas", "cobranza"];

// Recargos del 3% por pago tardío que generó el cobro diario (folio REC-…) y que
// SIGUEN pendientes: nunca se timbraron (sin uuid_cfdi ni facturapi_id) y no están
// pagados ni cancelados. Desde dic 2026 la mora se agrega a mano (ver
// app/api/cron/facturacion-diaria/route.ts, MORA_AUTOMATICA=false), así que estos
// cargos quedaron sueltos y hacen que el cliente salga como "falta factura" aunque
// su renta ya esté facturada. Esta ruta los lista (GET) y los cancela en bloque (POST).
async function recargosPendientes(admin: Admin, centro: string | null) {
  let q = admin
    .from("facturas")
    .select("id, folio, concepto, monto, user_id, centro, fecha_emision, estado")
    .like("folio", "REC-%")
    .is("uuid_cfdi", null)
    .is("facturapi_id", null)
    .not("estado", "in", "(pagada,cancelada)");
  if (centro) q = q.eq("centro", centro);
  const { data } = await q.order("fecha_emision", { ascending: false });
  return (data || []) as { id: string; folio: string; concepto: string; monto: number; user_id: string; centro: string | null; fecha_emision: string; estado: string }[];
}

async function sesionYScope(supabase: ReturnType<typeof createClient>) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { error: NextResponse.json({ error: "No autenticado" }, { status: 401 }) };
  const { data: miProfile } = await supabase.from("profiles").select("rol, centro").eq("id", session.user.id).single();
  if (!rolPuede(miProfile?.rol, "facturaCancelar")) return { error: NextResponse.json({ error: "No autorizado" }, { status: 403 }) };
  // Un rol no global solo ve y cancela los recargos de su centro.
  const centro = ROLES_GLOBALES.includes(miProfile!.rol) ? null : miProfile!.centro || null;
  return { session, centro };
}

// Vista previa: cuántos recargos pendientes hay, por cuánto y de qué clientes.
export async function GET() {
  const supabase = createClient();
  const s = await sesionYScope(supabase);
  if ("error" in s) return s.error;

  const admin = createAdminClient();
  const recargos = await recargosPendientes(admin, s.centro);
  const nombres = new Map<string, string>();
  const ids = Array.from(new Set(recargos.map((r) => r.user_id).filter(Boolean)));
  if (ids.length) {
    const { data: perfiles } = await admin.from("profiles").select("id, nombre, empresa, nombre_fiscal").in("id", ids);
    for (const p of perfiles || []) nombres.set(p.id, p.nombre_fiscal || p.empresa || p.nombre || "—");
  }
  const lista = recargos.map((r) => ({
    id: r.id,
    folio: r.folio,
    concepto: r.concepto,
    monto: Number(r.monto) || 0,
    centro: r.centro,
    fechaEmision: r.fecha_emision,
    cliente: nombres.get(r.user_id) || "—",
  }));
  const total = lista.reduce((s, r) => s + r.monto, 0);
  return NextResponse.json({ recargos: lista, count: lista.length, total });
}

// Cancela en bloque los recargos automáticos pendientes (los deja en estado
// "cancelada" y cancela su cargo en línea si lo tuviera). No toca nada timbrado:
// el WHERE exige uuid_cfdi y facturapi_id nulos. Si llega facturaIds, solo cancela
// esos (y solo si son recargos pendientes de verdad).
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const s = await sesionYScope(supabase);
  if ("error" in s) return s.error;

  const body = await req.json().catch(() => ({}));
  const pedidos: string[] | null =
    Array.isArray(body?.facturaIds) && body.facturaIds.every((i: unknown) => typeof i === "string") ? body.facturaIds : null;

  const admin = createAdminClient();
  const candidatos = await recargosPendientes(admin, s.centro);
  const aCancelar = pedidos ? candidatos.filter((r) => pedidos.includes(r.id)) : candidatos;

  let cancelados = 0;
  let montoCancelado = 0;
  for (const r of aCancelar) {
    // El WHERE vuelve a exigir que siga pendiente y sin timbrar (evita pisar algo que cambió en paralelo).
    const { data: upd } = await admin
      .from("facturas")
      .update({ estado: "cancelada" })
      .eq("id", r.id)
      .like("folio", "REC-%")
      .is("uuid_cfdi", null)
      .is("facturapi_id", null)
      .not("estado", "in", "(pagada,cancelada)")
      .select("id");
    if (!upd || upd.length === 0) continue;
    // El cargo en línea (SPEI) del recargo, si lo hubo, se cancela también para que no quede pendiente.
    await admin.from("pagos").update({ estado: "cancelado" }).eq("factura_id", r.id).not("estado", "in", "(pagado,cancelado)");
    cancelados++;
    montoCancelado += Number(r.monto) || 0;
    await registrarBitacora(admin, {
      actorId: s.session.user.id,
      accion: "factura_cancelada",
      entidad: "factura",
      entidadId: r.id,
      folio: r.folio,
      clienteId: r.user_id,
      centro: r.centro,
      monto: r.monto,
      detalle: "Recargo automático 3% cancelado en bloque (mora manual)",
    });
  }

  return NextResponse.json({ ok: true, cancelados, montoCancelado });
}
