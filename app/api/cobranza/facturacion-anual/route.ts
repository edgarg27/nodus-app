import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { rolPuede } from "@/lib/permisosApi";
import { accesoCliente } from "@/lib/facturasAcceso";

const ROLES_GLOBALES = ["sistemas", "superadmin", "gerente", "cobranza", "gerente_ventas"];

// Cobranza → ⋯ → "Marcar / Quitar facturación anual". Marca al cliente como de facturación anual: en Cobranza sus
// cargos dejan de salir como "falta factura" (su CFDI se emite una vez al año, aparte), pero siguen cobrándose.
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const { data: yo } = await supabase.from("profiles").select("rol, centro").eq("id", session.user.id).single();
  if (!rolPuede(yo?.rol, "pagosMarcarPagado")) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const b = await req.json().catch(() => ({}));
  const userId = typeof b.userId === "string" ? b.userId : "";
  const anual = b.anual === true;
  if (!userId) return NextResponse.json({ error: "Falta el cliente" }, { status: 400 });

  const admin = createAdminClient();
  const acceso = await accesoCliente(admin, yo!.rol, yo!.centro, userId);
  if (!acceso.cliente) return NextResponse.json({ error: "Cliente no encontrado" }, { status: 404 });
  if (!acceso.ok && !ROLES_GLOBALES.includes(yo!.rol)) return NextResponse.json({ error: "No puedes cambiar clientes de otro centro" }, { status: 403 });

  const { error } = await admin.from("profiles").update({ facturacion_anual: anual }).eq("id", userId).eq("rol", "cliente");
  if (error) {
    // Si la columna aún no existe (falta correr migracion_facturacion_anual.sql), se avisa claro.
    const falta = /facturacion_anual/.test(error.message) && /column|does not exist/i.test(error.message);
    return NextResponse.json({ error: falta ? "Falta aplicar la migración (facturacion_anual) en la base" : "No se pudo actualizar: " + error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, anual });
}
