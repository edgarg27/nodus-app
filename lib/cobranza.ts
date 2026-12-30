// Datos de Cobranza: por cliente, lo que debe (cargos pendientes con su fecha límite) y lo que ha pagado.
// Un "cargo" es un pago pendiente (renta, adicional, depósito…) o una factura pendiente que no tiene pagos ligados
// (por ejemplo, las importadas). La fecha límite es la del estado de cuenta; un cargo suelto vence a los 10 días.
import type { createAdminClient } from "@/lib/supabaseAdmin";
import { etiquetaPagoSuelto } from "@/lib/adicionales";
import { saldosFacturas } from "@/lib/complementoPago";

type Admin = ReturnType<typeof createAdminClient>;

export const DIAS_PARA_PAGAR = 10;

export type TipoCargo = "renta" | "adicional" | "deposito" | "otro";

export type ClienteCobranza = {
  id: string;
  nombre: string;
  email: string;
  empresa: string | null;
  telefono: string | null;
  centro: string | null;
  suspendido: boolean;
  activo: boolean;
  numero_usuario: string | null;
  nombre_fiscal: string | null;
  forma_pago_habitual?: string | null;
  notas?: string | null;
  // Se le factura una vez al año (no mes a mes): sus cargos no se marcan "falta factura".
  facturacion_anual?: boolean;
};

export type Cargo = {
  id: string;
  origen: "pago" | "factura";
  userId: string;
  concepto: string;
  monto: number;
  estado: string;
  fechaLimite: string;
  tipo: TipoCargo;
  comprobanteUrl: string | null;
  folio: string | null;
  // Folio fiscal (serie + folio del CFDI, ej. "A-481"). Solo existe si ya se timbró; null si falta factura.
  folioFiscal: string | null;
  centro: string | null;
  // true solo si el cargo ya está respaldado por un CFDI timbrado (uuid_cfdi). Si el estado de cuenta solo se
  // integró pero no se timbró, o es un cargo suelto sin factura, es false ("falta factura").
  facturado: boolean;
  // UUID de la factura (facturas.id) de respaldo, cuando existe. Sirve para agrupar por factura.
  facturaId: string | null;
  // Factura a pago diferido (PPD) ya timbrada: el cargo representa la FACTURA COMPLETA (su saldo), no un
  // concepto suelto. Al cobrarla se emite UN complemento de pago por factura (con opción completo/parcial),
  // no uno por concepto. Los renglones de pago que la integran van en pagosLigados.
  esComplemento?: boolean;
  // Ids de los renglones de `pagos` pendientes que integran esta factura PPD; se marcan pagados al cobrarla.
  pagosLigados?: string[];
};

export type Pagado = { userId: string; monto: number; fecha: string; tipo: TipoCargo; centro: string | null };

export type Baja = { userId: string; fechaBaja: string | null; montoAdeudado: number };

export function tipoDeCargo(concepto: string | null | undefined, adicionalTipo: string | null | undefined): TipoCargo {
  if (adicionalTipo) return "adicional";
  const c = (concepto || "").toLowerCase();
  if (/dep[oó]sito/.test(c)) return "deposito";
  if (/renta|mensualidad|contrato|estacionamiento/.test(c)) return "renta";
  return "otro";
}

function sumarDias(iso: string, dias: number) {
  const d = new Date(iso.slice(0, 10) + "T12:00:00");
  d.setDate(d.getDate() + dias);
  return d.toLocaleDateString("en-CA");
}

async function enTrozos<T>(ids: string[], consulta: (trozo: string[]) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const res: T[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await consulta(ids.slice(i, i + 200));
    res.push(...(data || []));
  }
  return res;
}

// centro null = todos los centros. userIds = solo esos clientes (recordatorios).
export async function cargarCobranza(admin: Admin, opts: { centro: string | null; userIds?: string[] }) {
  let q = admin.from("profiles").select("id, nombre, email, empresa, telefono, centro, suspendido, activo, numero_usuario, nombre_fiscal, forma_pago_habitual, notas").eq("rol", "cliente");
  if (opts.centro) q = q.eq("centro", opts.centro);
  if (opts.userIds) q = q.in("id", opts.userIds);
  const { data: perfiles } = await q.order("nombre");
  const todos = (perfiles || []) as ClienteCobranza[];
  const ids = todos.map((c) => c.id);

  const pagos = await enTrozos<any>(ids, (t) =>
    admin.from("pagos").select("id, user_id, concepto, monto, estado, adicional_tipo, factura_id, created_at, fecha_pago, comprobante_url, centro").in("user_id", t)
  );
  const facturas = await enTrozos<any>(ids, (t) =>
    admin.from("facturas").select("id, user_id, folio, serie, folio_fiscal, concepto, monto, estado, fecha_emision, fecha_vencimiento, cancelacion_estatus, centro, uuid_cfdi, metodo_pago").in("user_id", t)
  );
  const facturaPorId = new Map(facturas.map((f) => [f.id, f]));
  const facturasConPagos = new Set(pagos.map((p) => p.factura_id).filter(Boolean));

  // Facturas a pago diferido (PPD) ya timbradas y vigentes: en Cobranza se muestran como UNA factura con su
  // saldo (monto menos lo cubierto por complementos no cancelados), no como conceptos sueltos. Al cobrarlas se
  // emite un complemento por factura (completo o parcial), no uno por concepto.
  const ppdActivas = facturas.filter(
    (f) => f.uuid_cfdi && f.metodo_pago === "PPD" && !["pagada", "cancelada"].includes(f.estado) && f.cancelacion_estatus !== "cancelada"
  );
  const ppdIds = new Set<string>(ppdActivas.map((f) => f.id));
  const saldosPPD = await saldosFacturas(admin, ppdActivas.map((f) => f.id));
  // Renglones de pago pendientes que integran cada factura PPD (se marcan pagados al cobrar la factura completa).
  const pagosLigadosPPD = new Map<string, string[]>();
  const comprobantePPD = new Map<string, string>();

  // Clientes de facturación anual: su CFDI se emite una vez al año, aparte, así que sus cargos NO son
  // "falta factura" (se tratan como ya facturados para Cobranza). La columna puede no existir todavía
  // (migracion_facturacion_anual.sql): si la consulta falla, el data llega null y nadie queda como anual.
  const anuales = await enTrozos<any>(ids, (t) => admin.from("profiles").select("id").eq("facturacion_anual", true).in("id", t));
  const anualIds = new Set(anuales.map((a) => a.id));

  const cargos: Cargo[] = [];
  const pagados: Pagado[] = [];
  for (const p of pagos) {
    const tipo = tipoDeCargo(p.concepto, p.adicional_tipo);
    if (p.estado === "pagado") {
      pagados.push({ userId: p.user_id, monto: Number(p.monto) || 0, fecha: String(p.fecha_pago || p.created_at).slice(0, 10), tipo, centro: p.centro || null });
      continue;
    }
    if (["cancelado", "rechazado"].includes(p.estado)) continue;
    const f = p.factura_id ? facturaPorId.get(p.factura_id) : null;
    if (f && (f.estado === "cancelada" || f.cancelacion_estatus === "cancelada")) continue;
    // Si integra una factura PPD timbrada, no se muestra como concepto suelto: se agrupa bajo esa factura.
    if (f && ppdIds.has(f.id)) {
      pagosLigadosPPD.set(f.id, [...(pagosLigadosPPD.get(f.id) || []), p.id]);
      if (p.comprobante_url && !comprobantePPD.has(f.id)) comprobantePPD.set(f.id, p.comprobante_url);
      continue;
    }
    cargos.push({
      id: p.id,
      origen: "pago",
      userId: p.user_id,
      concepto: etiquetaPagoSuelto(p.concepto),
      monto: Number(p.monto) || 0,
      estado: p.estado,
      fechaLimite: f?.fecha_vencimiento || sumarDias(String(p.created_at), DIAS_PARA_PAGAR),
      tipo,
      comprobanteUrl: p.comprobante_url || null,
      folio: f?.folio || null,
      folioFiscal: f && f.serie ? f.serie + "-" + (f.folio_fiscal || "") : null,
      centro: p.centro || null,
      // Facturado si su estado de cuenta ya se timbró (CFDI) o si el cliente es de facturación anual.
      facturado: !!(f && f.uuid_cfdi) || anualIds.has(p.user_id),
      facturaId: f ? f.id : null,
    });
  }
  for (const f of facturas) {
    if (facturasConPagos.has(f.id)) continue;
    if (ppdIds.has(f.id)) continue; // Las PPD timbradas se arman aparte (con su saldo y su complemento).
    if (["pagada", "cancelada"].includes(f.estado) || f.cancelacion_estatus === "cancelada") continue;
    cargos.push({
      id: f.id,
      origen: "factura",
      userId: f.user_id,
      concepto: f.concepto || "Factura",
      monto: Number(f.monto) || 0,
      estado: f.estado,
      fechaLimite: f.fecha_vencimiento || f.fecha_emision,
      tipo: tipoDeCargo(f.concepto, null),
      comprobanteUrl: null,
      folio: f.folio,
      folioFiscal: f.serie ? f.serie + "-" + (f.folio_fiscal || "") : null,
      centro: f.centro || null,
      facturado: !!f.uuid_cfdi || anualIds.has(f.user_id),
      facturaId: f.uuid_cfdi ? f.id : null,
    });
  }
  // Facturas PPD timbradas: una línea por factura con su saldo. Al cobrarla se emite un solo complemento.
  for (const f of ppdActivas) {
    const saldo = Math.round((Number(f.monto) - (saldosPPD.get(f.id)?.pagado || 0)) * 100) / 100;
    if (saldo <= 0.005) continue; // Ya quedó cubierta por complementos: no se muestra.
    cargos.push({
      id: f.id,
      origen: "factura",
      userId: f.user_id,
      concepto: f.concepto || "Factura",
      monto: saldo,
      estado: f.estado,
      fechaLimite: f.fecha_vencimiento || f.fecha_emision,
      tipo: tipoDeCargo(f.concepto, null),
      comprobanteUrl: comprobantePPD.get(f.id) || null,
      folio: f.folio,
      folioFiscal: f.serie ? f.serie + "-" + (f.folio_fiscal || "") : null,
      centro: f.centro || null,
      facturado: true,
      facturaId: f.id,
      esComplemento: true,
      pagosLigados: pagosLigadosPPD.get(f.id) || [],
    });
  }

  // Bajas que se fueron debiendo (contrato "inactivo_debe"): el adeudo que se anotó al darlos de baja.
  const contratosBaja = await enTrozos<any>(ids, (t) =>
    admin.from("contratos").select("user_id, fecha_baja, monto_adeudado").eq("estatus", "inactivo_debe").in("user_id", t)
  );
  const bajas: Baja[] = contratosBaja.map((ct) => ({
    userId: ct.user_id,
    fechaBaja: ct.fecha_baja,
    montoAdeudado: Number(ct.monto_adeudado) || 0,
  }));

  // Clientes con contrato vigente: son los que se cobran mes a mes.
  const contratosVigentes = await enTrozos<any>(ids, (t) =>
    admin.from("contratos").select("user_id").eq("estatus", "vigente").in("user_id", t)
  );
  const conContrato = new Set(contratosVigentes.map((c) => c.user_id));

  // Clientes que entran a Cobranza: los que tienen contrato vigente (se cobran mes a mes),
  // los que deben algo (cualquier cargo pendiente) y las bajas con adeudo. Un cliente activo que
  // solo renta por hora / sala de juntas (sin contrato) y no debe nada NO entra: no hay qué cobrarle.
  const conCargo = new Set(cargos.map((c) => c.userId));
  const bajaConAdeudo = new Set(bajas.map((b) => b.userId));
  const clientes = todos
    .filter((c) => conContrato.has(c.id) || conCargo.has(c.id) || bajaConAdeudo.has(c.id))
    .map((c) => ({ ...c, facturacion_anual: anualIds.has(c.id) }));
  return { clientes, cargos, pagados, bajas };
}

// Saldo y fecha límite más próxima de un cliente (para el texto de los recordatorios).
export function resumenCliente(cargos: Cargo[], userId: string) {
  const suyos = cargos.filter((c) => c.userId === userId);
  const saldo = Math.round(suyos.reduce((s, c) => s + c.monto, 0) * 100) / 100;
  const fechaLimite = suyos.map((c) => c.fechaLimite).sort()[0] || null;
  return { saldo, fechaLimite };
}
