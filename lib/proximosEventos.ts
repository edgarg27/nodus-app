// Cumpleaños y eventos que ya se acercan, para el correo diario a Atención al Cliente (app/api/cron/proximos-eventos).
// Todo se calcula con fechas 'YYYY-MM-DD' en UTC, para que no se recorran un día por la hora.

export const DIAS_AVISO = 7;

const ms = (iso: string) => Date.parse(iso + "T00:00:00Z");

export function sumarDias(iso: string, dias: number): string {
  return new Date(ms(iso) + dias * 86400000).toISOString().slice(0, 10);
}

// La siguiente vez que cumple (hoy cuenta). El año guardado no importa. El 29 de febrero se festeja el 28 si el año no
// es bisiesto.
export function proximoCumple(fechaNacimiento: string, hoy: string): string {
  const [, mes, dia] = fechaNacimiento.slice(0, 10).split("-");
  const en = (anio: number) => {
    const iso = `${anio}-${mes}-${dia}`;
    return new Date(ms(iso)).toISOString().slice(0, 10) === iso ? iso : `${anio}-02-28`;
  };
  const anio = Number(hoy.slice(0, 4));
  return en(anio) >= hoy ? en(anio) : en(anio + 1);
}

export type Proximo = {
  tabla: "clientes" | "eventos_centro";
  id: string;
  fecha: string;
  titulo: string;
  detalle: string;
  centro: string;
};

type FilaCumple = { id: string; centro: string; empresa: string | null; nombre: string; fecha_nacimiento: string; avisado_para: string | null };
type FilaEvento = { id: string; centro: string; titulo: string; fecha: string; hora: string | null; lugar: string | null; avisado_para: string | null };

// Lo que cae de hoy a DIAS_AVISO días y todavía no se avisa. `avisado_para` guarda la fecha que ya se avisó: un
// cumpleaños se vuelve a avisar el siguiente año, y un evento si le cambian la fecha.
export function proximosSinAvisar(cumples: FilaCumple[], eventos: FilaEvento[], hoy: string): Proximo[] {
  const limite = sumarDias(hoy, DIAS_AVISO);
  const lista: Proximo[] = [];
  for (const c of cumples) {
    const fecha = proximoCumple(c.fecha_nacimiento, hoy);
    if (fecha <= limite && c.avisado_para !== fecha) {
      lista.push({ tabla: "clientes", id: c.id, fecha, titulo: `🎂 ${c.nombre}`, detalle: c.empresa || "", centro: c.centro });
    }
  }
  for (const e of eventos) {
    if (e.fecha >= hoy && e.fecha <= limite && e.avisado_para !== e.fecha) {
      lista.push({
        tabla: "eventos_centro",
        id: e.id,
        fecha: e.fecha,
        titulo: `🎪 ${e.titulo}`,
        detalle: [e.hora, e.lugar].filter(Boolean).join(" · "),
        centro: e.centro,
      });
    }
  }
  return lista.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.centro.localeCompare(b.centro, "es"));
}

export function asuntoProximos(lista: Proximo[]): string {
  const c = lista.filter((x) => x.tabla === "clientes").length;
  const e = lista.length - c;
  return "Próximamente: " + [c ? `${c} cumpleaños` : "", e ? `${e} evento${e === 1 ? "" : "s"}` : ""].filter(Boolean).join(" y ");
}

export function diaLargo(iso: string): string {
  return new Date(ms(iso)).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}
