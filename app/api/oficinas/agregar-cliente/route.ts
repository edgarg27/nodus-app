import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { rolPuede } from "@/lib/permisosApi";
import { esVendedora } from "@/lib/roles";
import { accesoCliente } from "@/lib/facturasAcceso";
import { admiteVariosClientes, clientesDeOficina } from "@/lib/variosClientes";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Mapa de oficinas → "Agregar otro cliente": suma un cliente a una oficina privada que ya está ocupada, sin cotizar.
// Entra con su propio contrato vigente y no genera cobros al guardarlo. Sin renta no lleva día de pago, así que la
// facturación diaria no lo toma en cuenta.
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  const { data: yo } = await supabase.from("profiles").select("rol, centro").eq("id", session.user.id).single();
  if (!rolPuede(yo?.rol, "crearCliente") || esVendedora(yo?.rol)) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const b = await req.json().catch(() => ({}));
  const oficinaId = typeof b.oficinaId === "string" ? b.oficinaId : "";
  const userId = typeof b.userId === "string" ? b.userId : "";
  const malo = (error: string, status = 400) => NextResponse.json({ error }, { status });
  if (!oficinaId || !userId) return malo("Elige al cliente");
  if (!FECHA.test(b.fechaInicio || "") || !FECHA.test(b.fechaVencimiento || "")) return malo("Pon la fecha de inicio y la de vencimiento");
  if (b.fechaVencimiento <= b.fechaInicio) return malo("La fecha de vencimiento debe ser después de la de inicio");
  const pagaRenta = b.pagaRenta === true;
  const renta = Math.round(Number(b.rentaConIva) * 100) / 100;
  const diaPago = Number(b.diaPago);
  if (pagaRenta && !(renta > 0)) return malo("Pon la renta mensual");
  if (pagaRenta && !(Number.isInteger(diaPago) && diaPago >= 1 && diaPago <= 31)) return malo("Pon el día de pago (del 1 al 31)");

  const admin = createAdminClient();
  const { data: oficina } = await admin.from("oficinas").select("id, numero, tipo, centro").eq("id", oficinaId).maybeSingle();
  if (!oficina) return malo("No se encontró la oficina", 404);
  if (!admiteVariosClientes(oficina.centro, oficina.tipo)) return malo("En esta oficina solo puede haber un cliente");
  const acceso = await accesoCliente(admin, yo!.rol, yo!.centro, userId);
  if (!acceso.cliente) return malo("Cliente no encontrado", 404);
  if (!acceso.ok || acceso.cliente.centro !== oficina.centro || (yo!.rol === "admin" && yo!.centro !== oficina.centro)) {
    return malo("El cliente y la oficina deben ser de tu centro", 403);
  }

  const actuales = await clientesDeOficina(admin, oficinaId);
  if (actuales.length === 0) return malo("La oficina está libre: regístralo desde Cotizar");
  // La facturación mensual y la cuenta del cliente usan un solo contrato por cliente: otro más dejaría de cobrar el que ya tiene.
  const { data: vigentes, error: errVigentes } = await admin.from("contratos").select("id").eq("user_id", userId).eq("estatus", "vigente").limit(1);
  if (errVigentes) return malo("No se pudo revisar si ya tiene contrato. Intenta de nuevo.", 500);
  if (vigentes && vigentes.length > 0) return malo("Este cliente ya tiene un contrato vigente");

  const { data: perfil } = await admin
    .from("profiles")
    .select("rol, activo, rfc, nombre_fiscal, regimen_fiscal, cp_fiscal, uso_cfdi")
    .eq("id", userId)
    .maybeSingle();
  if (perfil?.rol !== "cliente" || perfil.activo === false) return malo("Esa cuenta no es de un cliente activo");

  const { data: creado, error } = await admin
    .from("contratos")
    .insert({
      user_id: userId,
      centro: oficina.centro,
      oficina_id: oficinaId,
      tipo_servicio: "oficina_privada",
      fecha_inicio: b.fechaInicio,
      fecha_vencimiento: b.fechaVencimiento,
      renta_mensual: pagaRenta ? renta : 0,
      dia_pago: pagaRenta ? diaPago : null,
      deposito_garantia: 0,
      horas_sala_juntas: 0,
      horas_bolsa: 0,
      estatus: "vigente",
      firmado: false,
      rfc: perfil.rfc || null,
      nombre_fiscal: perfil.nombre_fiscal || null,
      regimen_fiscal: perfil.regimen_fiscal || null,
      cp_fiscal: perfil.cp_fiscal || null,
      uso_cfdi: perfil.uso_cfdi || null,
    })
    .select("id, folio")
    .single();
  if (error || !creado) return malo("No se pudo agregar: " + (error?.message || ""), 500);
  if (pagaRenta) await admin.from("profiles").update({ dia_pago: diaPago }).eq("id", userId);
  return NextResponse.json({ ok: true, folio: creado.folio });
}
