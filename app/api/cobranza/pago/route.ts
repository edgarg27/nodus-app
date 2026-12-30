import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabaseAdmin";
import { rolPuede } from "@/lib/permisosApi";
import { enviarGraciasPorPago } from "@/lib/correosPagos";
import { complementoAlPagar } from "@/lib/facturapi";
import { emitirComplementoPago } from "@/lib/complementoPago";
import { registrarBitacora } from "@/lib/bitacora";

type Complemento = { facturaId: string; importe: number; completo: boolean; pagosLigados: string[] };

const ROLES_GLOBALES = ["sistemas", "superadmin", "gerente", "cobranza", "gerente_ventas"];
const FORMAS = ["01", "02", "03", "04", "28"];
const FORMA_A_METODO: Record<string, string> = { "01": "cash", "02": "bank_account", "03": "bank_account", "04": "card", "28": "card" };

// Cobranza → "Pagado": registra que el cliente pagó ciertos cargos, con la fecha, la forma de pago y el
// comprobante. No timbra factura (eso lo hace finanzas); si el cargo ya estaba en una factura PPD se emite su
// complemento de pago.
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const { data: yo } = await supabase.from("profiles").select("rol, centro").eq("id", session.user.id).single();
  if (!rolPuede(yo?.rol, "pagosMarcarPagado")) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const b = await req.json().catch(() => ({}));
  const pagoIds: string[] = Array.isArray(b.pagoIds) ? b.pagoIds.filter((x: unknown) => typeof x === "string") : [];
  const facturaIds: string[] = Array.isArray(b.facturaIds) ? b.facturaIds.filter((x: unknown) => typeof x === "string") : [];
  const fecha: string = typeof b.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.fecha) ? b.fecha : "";
  const formaPago: string = FORMAS.includes(b.formaPago) ? b.formaPago : "";
  const comprobanteUrl: string | null = typeof b.comprobanteUrl === "string" && b.comprobanteUrl ? b.comprobanteUrl : null;
  const nota: string | null = typeof b.nota === "string" && b.nota.trim() ? b.nota.trim().slice(0, 300) : null;
  // Facturas PPD a cobrar: una por factura, con su importe (completo = saldo, o parcial). Genera un complemento por factura.
  const complementos: Complemento[] = (Array.isArray(b.complementos) ? b.complementos : [])
    .filter((c: any) => c && typeof c.facturaId === "string" && typeof c.importe === "number" && Number.isFinite(c.importe) && c.importe > 0)
    .slice(0, 50)
    .map((c: any) => ({
      facturaId: c.facturaId,
      importe: c.importe,
      completo: c.completo !== false,
      pagosLigados: Array.isArray(c.pagosLigados) ? c.pagosLigados.filter((x: any) => typeof x === "string") : [],
    }));
  if (pagoIds.length + facturaIds.length + complementos.length === 0) return NextResponse.json({ error: "Elige qué pagó el cliente" }, { status: 400 });
  if (!fecha) return NextResponse.json({ error: "Elige la fecha del pago" }, { status: 400 });
  if (!formaPago) return NextResponse.json({ error: "Elige la forma de pago" }, { status: 400 });

  const admin = createAdminClient();
  const [{ data: pagos }, { data: facturas }, { data: compFacturas }] = await Promise.all([
    pagoIds.length ? admin.from("pagos").select("id, user_id, estado, centro, adicional_tipo").in("id", pagoIds) : Promise.resolve({ data: [] as any[] }),
    facturaIds.length ? admin.from("facturas").select("id, user_id, estado, centro, monto, concepto").in("id", facturaIds) : Promise.resolve({ data: [] as any[] }),
    complementos.length
      ? admin.from("facturas").select("id, user_id, estado, centro, concepto, uuid_cfdi, metodo_pago, cancelacion_estatus").in("id", complementos.map((c) => c.facturaId))
      : Promise.resolve({ data: [] as any[] }),
  ]);
  if (!ROLES_GLOBALES.includes(yo!.rol)) {
    const todos = [...(pagos || []), ...(facturas || []), ...(compFacturas || [])];
    if (todos.some((x) => x.centro && x.centro !== yo!.centro)) return NextResponse.json({ error: "No puedes registrar pagos de otro centro" }, { status: 403 });
  }

  let registrados = 0;
  for (const p of pagos || []) {
    if (p.estado === "pagado") continue;
    const { error } = await admin
      .from("pagos")
      .update({ estado: "pagado", fecha_pago: fecha, registrado_por: session.user.id, ...(comprobanteUrl ? { comprobante_url: comprobanteUrl } : {}), ...(nota ? { notas: nota } : {}) })
      .eq("id", p.id);
    if (error) continue;
    registrados++;
    await registrarBitacora(admin, {
      actorId: session.user.id,
      accion: "pago_marcado_pagado",
      entidad: "pago",
      entidadId: p.id,
      clienteId: p.user_id,
      centro: p.centro,
      detalle: `Forma de pago ${formaPago}`,
    });
    // Forma de pago (columna de migracion_cobranza_promesas.sql; si aún no existe, no pasa nada).
    await admin.from("pagos").update({ forma_pago: formaPago }).eq("id", p.id);
    // Pagar lo que se debe (no un adicional) reactiva una cuenta suspendida, igual que "marcar pagado".
    if (p.user_id && !p.adicional_tipo) await admin.from("profiles").update({ suspendido: false }).eq("id", p.user_id);
    await enviarGraciasPorPago(admin, p.id);
    await complementoAlPagar(admin, p.id, FORMA_A_METODO[formaPago]);
  }
  for (const f of facturas || []) {
    if (f.estado === "pagada") continue;
    const { error } = await admin.from("facturas").update({ estado: "pagada" }).eq("id", f.id);
    if (error) continue;
    registrados++;
    // Se deja un registro de pago ligado a la factura, con la fecha, forma, comprobante y nota del cobro,
    // para que quede en el historial de pagos. Ingresos no lo duplica: ya excluye las facturas pagadas que
    // tienen un pago ligado (ver app/api/ingresos/movimientos/route.ts).
    await admin.from("pagos").insert({
      factura_id: f.id,
      user_id: f.user_id,
      concepto: f.concepto || "Pago",
      monto: f.monto,
      estado: "pagado",
      fecha_pago: fecha,
      forma_pago: formaPago,
      centro: f.centro,
      registrado_por: session.user.id,
      ...(comprobanteUrl ? { comprobante_url: comprobanteUrl } : {}),
      ...(nota ? { notas: nota } : {}),
    });
    await registrarBitacora(admin, {
      actorId: session.user.id,
      accion: "factura_pagada",
      entidad: "factura",
      entidadId: f.id,
      clienteId: f.user_id,
      centro: f.centro,
      detalle: `Forma de pago ${formaPago}`,
    });
    if (f.user_id) await admin.from("profiles").update({ suspendido: false }).eq("id", f.user_id);
  }

  // Facturas PPD timbradas: UN complemento de pago por factura (completo o parcial), no uno por concepto.
  const erroresComp: string[] = [];
  const compPorId = new Map((compFacturas || []).map((f) => [f.id, f]));
  for (const c of complementos) {
    const f = compPorId.get(c.facturaId);
    if (!f) {
      erroresComp.push("No se encontró una de las facturas");
      continue;
    }
    if (!f.uuid_cfdi || f.metodo_pago !== "PPD" || f.estado === "cancelada" || f.cancelacion_estatus === "cancelada") {
      erroresComp.push("Una factura ya no admite complemento (cancelada o no es a pago diferido)");
      continue;
    }
    const r = await emitirComplementoPago(admin, {
      userId: f.user_id,
      items: [{ facturaId: f.id, importe: c.importe }],
      topeSaldo: true,
      formaPago,
      fecha,
      usuarioId: session.user.id,
      pagoId: c.pagosLigados[0] || null,
      comprobanteUrl,
      notas: nota,
    });
    if (!r.ok) {
      erroresComp.push(r.error || "No se pudo emitir el complemento de una factura");
      continue;
    }
    registrados++;
    await registrarBitacora(admin, {
      actorId: session.user.id,
      accion: "complemento_emitido",
      entidad: "factura",
      entidadId: f.id,
      clienteId: f.user_id,
      centro: f.centro,
      detalle: `Complemento de pago (${c.completo ? "completo" : "parcial"}), forma ${formaPago}`,
    });
    // Cobro completo de la factura: se marcan pagados sus renglones (o se deja uno si no tenía) y se reactiva la cuenta.
    if (c.completo) {
      if (c.pagosLigados.length) {
        await admin
          .from("pagos")
          .update({ estado: "pagado", fecha_pago: fecha, registrado_por: session.user.id, ...(comprobanteUrl ? { comprobante_url: comprobanteUrl } : {}), ...(nota ? { notas: nota } : {}) })
          .in("id", c.pagosLigados)
          .eq("factura_id", f.id)
          .neq("estado", "pagado");
        // Forma de pago aparte (la columna puede no existir todavía; si falla, no pasa nada).
        await admin.from("pagos").update({ forma_pago: formaPago }).in("id", c.pagosLigados).eq("factura_id", f.id);
        await enviarGraciasPorPago(admin, c.pagosLigados[0]);
      } else {
        // Factura PPD sin renglones (directa): se deja un pago para el historial y para que Ingresos lo cuente.
        const { data: nuevo } = await admin
          .from("pagos")
          .insert({
            factura_id: f.id,
            user_id: f.user_id,
            concepto: f.concepto || "Pago",
            monto: c.importe,
            estado: "pagado",
            fecha_pago: fecha,
            forma_pago: formaPago,
            centro: f.centro,
            registrado_por: session.user.id,
            ...(comprobanteUrl ? { comprobante_url: comprobanteUrl } : {}),
            ...(nota ? { notas: nota } : {}),
          })
          .select("id")
          .maybeSingle();
        if (nuevo?.id) await enviarGraciasPorPago(admin, nuevo.id);
      }
      if (f.user_id) await admin.from("profiles").update({ suspendido: false }).eq("id", f.user_id);
    }
  }

  return NextResponse.json({ ok: true, registrados, errores: erroresComp.length ? erroresComp : undefined });
}
