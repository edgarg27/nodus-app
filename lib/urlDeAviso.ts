// A dónde lleva el aviso al tocarlo. Mismas pantallas que al abrirlo en la campana.
export function urlDeAviso(n: { tipo: string; mensaje: string | null }, esPersonal: boolean): string {
  if (!esPersonal) {
    if (n.tipo === "paquete_recibido" || n.tipo === "nuevo_paquete") return "/mi-paqueteria";
    if (["reservacion_confirmada", "reservacion_rechazada", "reservacion_cancelada_centro"].includes(n.tipo)) return "/reservaciones?tab=mis";
    if (["fecha_pago_hoy", "pago_hoy", "recordatorio_pago", "aviso_suspension", "cuenta_pausada", "pago_confirmado"].includes(n.tipo)) return "/estado-cuenta";
    // Respuesta de contabilidad a un gasto que registró alguien del personal.
    if (n.tipo === "gasto_pagado" || n.tipo === "gasto_no_pagado") return "/gastos";
    return "/dashboard-cliente";
  }
  switch (n.tipo) {
    case "nueva_reservacion":
    case "reservacion_confirmada":
    case "reservacion_rechazada":
    case "reservacion_cancelada_centro":
    case "reservacion_cancelada_cliente":
      return "/sala-juntas";
    case "nuevo_tour":
      return "/tours";
    case "contrato_a_firma":
      return "/contratos";
    case "baja_extension":
    case "nuevo_did":
      return "/telefonia";
    case "nuevo_voucher":
      return "/centro/vouchers";
    case "ticket_en_proceso":
    case "ticket_resuelto":
    case "nuevo_ticket":
    case "ticket_comentario":
      return n.mensaje?.includes("📶") ? "/centro/vouchers" : "/tickets";
    case "proximo_mantenimiento":
      return "/mantenimiento";
    case "nuevo_gasto":
    case "gasto_pagado":
    case "gasto_no_pagado":
      return "/gastos";
    case "propuesta_layout":
    case "propuesta_layout_respuesta":
      return "/propuestas-layout";
    case "comparativo_nuevo":
      return "/precios-cotizacion";
    case "comparativo_elegido":
      return "/precios-cotizacion?ver=elegido";
    case "reparacion_para_mantenimiento":
    case "reparacion_para_operaciones":
      return "/reparaciones";
    case "factura_automatica_fallida":
    case "complemento_pago_pendiente":
    case "cancelacion_factura":
      return "/facturas-admin";
    case "pago_confirmado":
    case "fecha_pago_hoy":
    case "pago_hoy":
    case "recordatorio_pago":
    case "aviso_suspension":
    case "cuenta_pausada":
      return "/cobranza";
    case "nueva_solicitud_invitado":
      return "/centro/invitados";
    case "nueva_tarjeta_fidelidad":
      return "/fidelidad-admin";
    case "solicitud_cliente":
      return "/centro/solicitudes";
    case "visita_cliente":
      return "/centro/visitas";
    case "nueva_queja":
      return "/atencion-cliente";
    case "nuevo_logro":
      return "/diseno";
    default:
      return "/dashboard";
  }
}
