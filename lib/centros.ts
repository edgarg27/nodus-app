// Dirección completa por centro, para los correos de confirmación de Tours
// y de envío a firma — antes solo existía CIUDAD_POR_CENTRO en
// app/api/crear-cliente/route.ts, que da la ciudad pero no la calle.
// Completar conforme se tengan las direcciones de los demás centros.
export const UBICACION_POR_CENTRO: Record<string, string | null> = {
  Bosques: "Av Aguascalientes Norte #517 interior 1, Fraccionamiento Bosques del Prado Sur, CP 20130, Aguascalientes, Ags.",
  "Punto 45": "Blvd. a Zacatecas 845, 311 A, 3er piso, Col. Desarrollo Especial Plaza Punto 45, CP 20126, Aguascalientes, Ags.",
  "San Telmo": "Prolongación Gral. Ignacio Zaragoza #4200, edificio 1A, primer piso, Trojes de Alonso, CP 20115, Aguascalientes, Ags.",
  "Puerta Bajío Piso 2": "Paseo de los Insurgentes No. 3356, Piso 2, Cumbres del Campestre, CP 37330, León, Gto.",
  "Puerta Bajío Piso 8": "Paseo de los Insurgentes No. 3356, Piso 8, Cumbres del Campestre, CP 37330, León, Gto.",
  Stadium: "Blvd. Adolfo López Mateos No. 1702, Piso 4, DP07A, La Martinica, CP 37500, León, Gto.",
  ILEVA: "Av. Parque Chapultepec No. 1610, Int. 3, Privadas del Pedregal, CP 78295, San Luis Potosí, S.L.P.",
};

// Código postal de cada centro: es el "lugar de expedición" de las facturas y el que se
// usa en una factura a público en general. Completar conforme se tengan.
export const CP_POR_CENTRO: Record<string, string | null> = {
  Bosques: "20130",
  "Punto 45": "20126",
  "San Telmo": "20115",
  "Puerta Bajío Piso 2": "37330",
  "Puerta Bajío Piso 8": "37330",
  Stadium: "37500",
  ILEVA: "78295",
};

export function cpCentro(centro: string | null | undefined): string {
  return (centro && CP_POR_CENTRO[centro]) || "";
}

export function ubicacionCentro(centro: string): string {
  return UBICACION_POR_CENTRO[centro] || `Centro ${centro}`;
}

// Serie de las facturas de cada centro (la lleva el CFDI junto con el folio: A12, SNT3…).
// El folio cuenta por separado en cada serie. Definidas por el área de facturación.
export const SERIE_POR_CENTRO: Record<string, string> = {
  Bosques: "A",
  "Punto 45": "P45",
  "San Telmo": "SNT",
  "Puerta Bajío Piso 2": "PB2",
  "Puerta Bajío Piso 8": "PB8",
  Stadium: "STA",
  ILEVA: "ILE",
};

export function serieCentro(centro: string | null | undefined): string | null {
  return (centro && SERIE_POR_CENTRO[centro]) || null;
}

// Cuenta predial del inmueble de cada centro. En cada factura va solo en el primer concepto de renta de oficina
// (nodo CuentaPredial del CFDI), como pidió el área de facturación.
// Son texto: algunas empiezan con cero. Definidas por el área de facturación.
export const CUENTA_PREDIAL_POR_CENTRO: Record<string, string> = {
  Bosques: "U050706",
  "San Telmo": "0846397",
  "Punto 45": "0851501",
  "Puerta Bajío Piso 2": "03G000750009",
  "Puerta Bajío Piso 8": "03G000750022",
  Stadium: "02C002495001",
  ILEVA: "5422207600",
};

// El centro de una factura se conoce por su serie.
export function cuentaPredialDeSerie(serie: string | null | undefined): string | null {
  const centro = Object.keys(SERIE_POR_CENTRO).find((c) => SERIE_POR_CENTRO[c] === serie);
  return (centro && CUENTA_PREDIAL_POR_CENTRO[centro]) || null;
}

// Únicamente la renta de oficina privada lleva cuenta predial. Un cobro sin tipo de servicio se timbra con la clave de
// oficina aunque sea de Working Desk, un depósito o el estacionamiento del contrato: por eso se revisa quién es el
// cliente (oficinaPrivada) y el concepto. Los tipos de abajo ya dicen que es renta de oficina.
const TIPOS_RENTA_OFICINA = ["renta_oficina_privada", "oficina_privada"];
const NO_ES_RENTA = /^\s*(dep[oó]sito|estacionamiento|tel[eé]fono|extensi[oó]n|adicional)/i;

// La línea de la factura que lleva la cuenta predial: la primera de renta de oficina privada (-1 si ninguna lo es).
export function lineaConCuentaPredial(lineas: { adicionalTipo?: string | null; concepto: string | null | undefined }[], oficinaPrivada: boolean): number {
  return lineas.findIndex(
    (l) => !NO_ES_RENTA.test(l.concepto || "") && (l.adicionalTipo ? TIPOS_RENTA_OFICINA.includes(l.adicionalTipo) : oficinaPrivada)
  );
}
