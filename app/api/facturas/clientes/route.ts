import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { rolPuede } from "@/lib/permisosApi";

export const dynamic = "force-dynamic";

const ROLES_GLOBALES = ["sistemas", "superadmin", "gerente", "gerente_ventas", "cobranza"];
const CAMPOS =
  "id, nombre, email, empresa, nombre_fiscal, rfc, regimen_fiscal, cp_fiscal, uso_cfdi, centro, concepto_factura, correos_factura, metodo_pago_habitual, forma_pago_habitual, dom_tipo_vialidad, dom_vialidad, dom_num_exterior, dom_num_interior, dom_colonia, dom_localidad, dom_municipio, dom_entidad, dom_entre_calle, dom_y_calle";

// Clientes que se pueden facturar desde un centro: los de ese centro más los que, aunque su perfil sea de otro,
// tienen un contrato en este centro.
export async function GET(req: NextRequest) {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { data: miProfile } = await supabase.from("profiles").select("rol, centro").eq("id", session.user.id).single();
  if (!rolPuede(miProfile?.rol, "pagosVincular")) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const centro = ROLES_GLOBALES.includes(miProfile!.rol) ? req.nextUrl.searchParams.get("centro") || miProfile!.centro : miProfile!.centro;
  if (!centro) return NextResponse.json({ error: "Falta el centro" }, { status: 400 });

  const admin = createAdminClient();
  // Solo clientes activos: a un cliente dado de baja ya no se le integran facturas
  // nuevas (su adeudo, si lo hubiera, se timbra desde Estados de cuenta). activo
  // null = clientes viejos sin la columna, se tratan como activos.
  const { data: propios } = await admin.from("profiles").select(CAMPOS).eq("rol", "cliente").eq("centro", centro).or("activo.is.null,activo.eq.true").order("nombre");
  const idsPropios = new Set((propios || []).map((p) => p.id));

  const { data: contratos } = await admin.from("contratos").select("user_id").eq("centro", centro).not("user_id", "is", null);
  const idsContrato = Array.from(new Set((contratos || []).map((c) => c.user_id as string))).filter((id) => !idsPropios.has(id));
  const { data: porContrato } = idsContrato.length
    ? await admin.from("profiles").select(CAMPOS).eq("rol", "cliente").in("id", idsContrato).or("activo.is.null,activo.eq.true").order("nombre")
    : { data: [] as typeof propios };

  const clientes = [
    ...(propios || []).map((p) => ({ ...p, porContrato: false })),
    ...(porContrato || []).map((p) => ({ ...p, porContrato: true })),
  ].sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"));

  return NextResponse.json({ clientes });
}
