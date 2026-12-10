import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { centrosPermitidosDe } from "@/lib/centrosPermitidos";

// Cambia el centro activo de una admin que lleva varios. Solo a los de su lista (centros_permitidos).
export async function POST(req: NextRequest) {
  const supabase = createClient();
  // getUser valida la sesión contra Supabase (aquí se escribe en el perfil con la llave de servicio).
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const b = await req.json().catch(() => ({}));
  const centro = typeof b?.centro === "string" ? b.centro : "";
  const admin = createAdminClient();
  const [{ data: yo }, permitidos] = await Promise.all([
    admin.from("profiles").select("rol, activo").eq("id", user.id).single(),
    centrosPermitidosDe(admin, user.id),
  ]);
  if (yo?.rol !== "admin" || yo.activo === false || !permitidos.includes(centro)) {
    return NextResponse.json({ error: "No puedes trabajar en ese centro" }, { status: 403 });
  }

  const { error } = await admin.from("profiles").update({ centro }).eq("id", user.id);
  if (error) return NextResponse.json({ error: "No se pudo cambiar de centro" }, { status: 500 });
  return NextResponse.json({ ok: true, centro });
}
