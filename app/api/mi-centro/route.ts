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
  const admin = createAdminClient();

  // Al iniciar sesión: la cuenta vuelve a su centro inicial (centros_permitidos.inicial), sin
  // importar en cuál se quedó la vez anterior. Quien no tiene uno marcado se queda como está.
  if (b?.inicial === true) {
    const { data: inicial } = await admin
      .from("centros_permitidos")
      .select("centro")
      .eq("user_id", user.id)
      .eq("inicial", true)
      .maybeSingle();
    if (!inicial?.centro) return NextResponse.json({ ok: true, centro: null });
    const { error } = await admin.from("profiles").update({ centro: inicial.centro }).eq("id", user.id).eq("rol", "admin");
    if (error) return NextResponse.json({ error: "No se pudo poner el centro inicial" }, { status: 500 });
    return NextResponse.json({ ok: true, centro: inicial.centro });
  }

  const centro = typeof b?.centro === "string" ? b.centro : "";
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
