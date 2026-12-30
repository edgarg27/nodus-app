import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { rolPuede } from "@/lib/permisosApi";
import { esVendedora } from "@/lib/roles";
import { admiteVariosClientes, clientesDeOficina } from "@/lib/variosClientes";

const malo = (error: string, status = 400) => NextResponse.json({ error }, { status });

// Revisa permisos y que el contrato y la oficina sean del mismo centro. No toca rentas, fechas ni cobros.
async function revisar(req: NextRequest) {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { falla: malo("No autenticado", 401) };
  const { data: yo } = await supabase.from("profiles").select("rol, centro").eq("id", session.user.id).single();
  if (!rolPuede(yo?.rol, "crearCliente") || esVendedora(yo?.rol)) return { falla: malo("No autorizado", 403) };

  const b = await req.json().catch(() => ({}));
  if (typeof b.oficinaId !== "string" || typeof b.contratoId !== "string") return { falla: malo("Elige al cliente") };
  const admin = createAdminClient();
  const [{ data: oficina }, { data: contrato }] = await Promise.all([
    admin.from("oficinas").select("id, tipo, centro, estado, cliente_id").eq("id", b.oficinaId).maybeSingle(),
    admin.from("contratos").select("id, user_id, centro, estatus, oficina_id").eq("id", b.contratoId).maybeSingle(),
  ]);
  if (!oficina || !contrato) return { falla: malo("No se encontró la oficina o el contrato", 404) };
  if (contrato.centro !== oficina.centro || (yo!.rol === "admin" && yo!.centro !== oficina.centro)) {
    return { falla: malo("El contrato y la oficina deben ser de tu centro", 403) };
  }
  return { admin, oficina, contrato };
}

// Mapa de oficinas: suma una oficina al contrato que el cliente ya tiene (un contrato con varias oficinas).
export async function POST(req: NextRequest) {
  const r = await revisar(req);
  if (r.falla) return r.falla;
  const { admin, oficina, contrato } = r;
  if (!admiteVariosClientes(oficina.tipo)) return malo("Solo se puede con oficinas privadas");
  if (oficina.estado === "mantenimiento") return malo("La oficina está en mantenimiento");
  if (contrato.estatus !== "vigente" || !contrato.user_id) return malo("Ese contrato ya no está vigente");
  const actuales = await clientesDeOficina(admin, oficina.id);
  if (actuales.some((c) => c.id === contrato.user_id)) return malo("Este cliente ya está en esa oficina");

  const { error } = await admin.from("contrato_oficinas").insert({ contrato_id: contrato.id, oficina_id: oficina.id });
  if (error) return malo("No se pudo asignar la oficina: " + error.message, 500);
  if (actuales.length === 0) {
    const { error: errOficina } = await admin.from("oficinas").update({ estado: "ocupada", cliente_id: contrato.user_id }).eq("id", oficina.id);
    if (errOficina) {
      await admin.from("contrato_oficinas").delete().eq("contrato_id", contrato.id).eq("oficina_id", oficina.id);
      return malo("No se pudo marcar la oficina como ocupada. No se guardó nada; intenta de nuevo.", 500);
    }
  }
  return NextResponse.json({ ok: true });
}

// Quita una oficina que se había sumado. La principal del contrato no se quita aquí.
export async function DELETE(req: NextRequest) {
  const r = await revisar(req);
  if (r.falla) return r.falla;
  const { admin, oficina, contrato } = r;
  const { data: quitadas, error } = await admin
    .from("contrato_oficinas")
    .delete()
    .eq("contrato_id", contrato.id)
    .eq("oficina_id", oficina.id)
    .select("oficina_id");
  if (error) return malo("No se pudo quitar la oficina: " + error.message, 500);
  if (!quitadas?.length) return malo("Esa oficina no estaba sumada a ese contrato");
  const quedan = await clientesDeOficina(admin, oficina.id);
  const { error: errOficina } = await admin
    .from("oficinas")
    .update(quedan.length ? { estado: "ocupada", cliente_id: quedan[0].id } : { estado: "disponible", cliente_id: null })
    .eq("id", oficina.id);
  if (errOficina) return malo("Se quitó del contrato, pero no se pudo actualizar la oficina en el mapa.", 500);
  return NextResponse.json({ ok: true });
}
