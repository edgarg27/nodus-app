"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { pedirLinkFirmado } from "@/lib/storage";
import FileDropzone from "@/app/soporte/FileDropzone";
import ContratoModal from "./ContratoModal";
import type { Contrato } from "./page";

type ContratoVentas = {
  id: string;
  centro: string;
  user_id: string | null;
  cliente_nombre_historico: string | null;
  cliente_email_historico: string | null;
  cliente_empresa_historico: string | null;
  renta_mensual: number | null;
  archivo_url: string | null;
  archivo_machote_url: string | null;
  enviado_a_ventas_at: string | null;
  enviado_a_firma_at: string | null;
  archivo_firmado_url: string | null;
  archivo_firmado_at: string | null;
};

type UltimaVersion = { archivo_url: string; nombre_archivo: string | null; created_at: string };

const COLUMNAS =
  "id, centro, user_id, cliente_nombre_historico, cliente_email_historico, cliente_empresa_historico, renta_mensual, archivo_url, archivo_machote_url, enviado_a_ventas_at, enviado_a_firma_at, archivo_firmado_url, archivo_firmado_at";

const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });

// Lo que ve el rol Ventas al entrar a Contratos. Primero, los contratos de las
// cotizaciones que ella hizo: los llena y los lleva por pasos igual que la
// administradora, hasta aprobarlos y dar de alta al cliente. Después, la última versión que subió la
// administradora de cada contrato que le mandó a firma. La firma en sí la hace
// ella por su cuenta en Cincel; cuando tiene la versión firmada por ambas
// partes, la sube aquí (o llega al correo de la administradora y la sube ella).
// `soloPropios`: sin los que manda a firma la administradora (Ejecutiva de Ventas).
export default function ContratosVentas({
  contratoIdInicial = null,
  soloPropios = false,
  onCambio,
}: {
  contratoIdInicial?: string | null;
  soloPropios?: boolean;
  // Para refrescar la lista de consulta que va debajo.
  onCambio?: () => void;
}) {
  const supabase = createClient();
  const [contratos, setContratos] = useState<ContratoVentas[]>([]);
  const [nombres, setNombres] = useState<Record<string, string>>({});
  const [ultimaVersion, setUltimaVersion] = useState<Record<string, UltimaVersion>>({});
  const [archivos, setArchivos] = useState<Record<string, File[]>>({});
  const [mios, setMios] = useState<Contrato[]>([]);
  const [abierto, setAbierto] = useState<Contrato | null>(null);
  const abrioInicial = useRef(false);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [abriendo, setAbriendo] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Contratos en proceso que salieron de sus propias cotizaciones.
  async function cargarMios(): Promise<Contrato[]> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const { data: pendientes } = await supabase
      .from("contratos")
      .select("*")
      // También los ya aprobados que se quedaron sin dar de alta al cliente.
      .or("estatus.eq.pre_aprobado,and(estatus.eq.vigente,user_id.is.null)")
      .not("cotizacion_id", "is", null)
      .order("created_at", { ascending: false });
    if (!session || !pendientes || pendientes.length === 0) return [];
    const { data: ventas } = await supabase
      .from("cotizaciones_comerciales")
      .select("id, nombre_contesta_telefono, correo_contesta, tipo_espacio")
      .eq("created_by", session.user.id)
      .in(
        "id",
        pendientes.map((c) => c.cotizacion_id)
      );
    const ventaPorId = new Map((ventas || []).map((v) => [v.id, v]));
    const propios = pendientes.filter((c) => ventaPorId.has(c.cotizacion_id));
    const idsClientes = propios.map((c) => c.user_id).filter((id): id is string => !!id);
    const idsOficinas = propios.map((c) => c.oficina_id).filter((id): id is string => !!id);
    const [{ data: clientes }, { data: oficinas }] = await Promise.all([
      idsClientes.length
        ? supabase.from("profiles").select("id, nombre, email, empresa").in("id", idsClientes)
        : Promise.resolve({ data: [] as { id: string; nombre: string; email: string; empresa: string | null }[] }),
      idsOficinas.length
        ? supabase.from("oficinas").select("id, numero").in("id", idsOficinas)
        : Promise.resolve({ data: [] as { id: string; numero: string }[] }),
    ]);
    return propios.map((c) => {
      const venta = ventaPorId.get(c.cotizacion_id);
      const cliente = (clientes || []).find((p) => p.id === c.user_id);
      const oficina = (oficinas || []).find((o) => o.id === c.oficina_id);
      return {
        ...c,
        cliente_nombre: cliente?.nombre || c.cliente_nombre_historico || venta?.nombre_contesta_telefono || undefined,
        cliente_empresa: cliente?.empresa || c.cliente_empresa_historico,
        cliente_email: cliente?.email || c.cliente_email_historico || venta?.correo_contesta || undefined,
        plan_nombre: [venta?.tipo_espacio, oficina ? `Oficina ${oficina.numero}` : null].filter(Boolean).join(" · ") || null,
      } as Contrato;
    });
  }

  async function cargar() {
    const propios = await cargarMios();
    setMios(propios);
    // Al aceptar una cotización se llega aquí con su contrato: se abre solo.
    if (contratoIdInicial && !abrioInicial.current) {
      abrioInicial.current = true;
      setAbierto(propios.find((c) => c.id === contratoIdInicial) || null);
    }
    if (soloPropios) {
      setCargando(false);
      return;
    }
    const idsMios = new Set(propios.map((c) => c.id));
    const [{ data: porFirmar }, { data: firmados }] = await Promise.all([
      supabase
        .from("contratos")
        .select(COLUMNAS)
        .eq("estatus", "pre_aprobado")
        .or("enviado_a_ventas_at.not.is.null,enviado_a_firma_at.not.is.null")
        .is("archivo_firmado_url", null)
        .order("enviado_a_ventas_at", { ascending: false }),
      supabase
        .from("contratos")
        .select(COLUMNAS)
        .not("archivo_firmado_url", "is", null)
        .order("archivo_firmado_at", { ascending: false })
        .limit(15),
    ]);
    const lista = [...(porFirmar || []), ...(firmados || [])].filter((c) => !idsMios.has(c.id)) as ContratoVentas[];
    setContratos(lista);

    // Nombre del cliente (los contratos con cuenta lo traen del perfil).
    const userIds = Array.from(new Set(lista.map((c) => c.user_id).filter((id): id is string => !!id)));
    if (userIds.length > 0) {
      const { data: perfiles } = await supabase.from("profiles").select("id, nombre").in("id", userIds);
      setNombres(Object.fromEntries((perfiles || []).map((p) => [p.id, p.nombre || ""])));
    }

    // Última versión que subió la administradora de cada contrato.
    if (lista.length > 0) {
      const { data: versiones } = await supabase
        .from("contrato_versiones")
        .select("contrato_id, archivo_url, nombre_archivo, created_at")
        .in(
          "contrato_id",
          lista.map((c) => c.id)
        )
        .order("created_at", { ascending: false });
      const mapa: Record<string, UltimaVersion> = {};
      (versiones || []).forEach((v) => {
        if (!mapa[v.contrato_id]) mapa[v.contrato_id] = v;
      });
      setUltimaVersion(mapa);
    }
    setCargando(false);
  }

  async function abrir(url: string) {
    setAbriendo(url);
    const { url: firmado, error: signErr } = await pedirLinkFirmado(url);
    setAbriendo(null);
    if (!firmado) {
      setError("No se pudo abrir el archivo: " + (signErr || "intenta de nuevo"));
      return;
    }
    setError("");
    window.open(firmado, "_blank");
  }

  // La versión firmada también pasa a archivo_url: es la que ven el cliente,
  // Ventas y la administradora.
  async function subirFirmado(c: ContratoVentas) {
    const file = archivos[c.id]?.[0];
    if (!file) return;
    setOcupado(c.id);
    setError("");
    const ext = file.name.split(".").pop() || "pdf";
    const nombre = `${c.user_id || c.id}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("contratos")
      .upload(nombre, file, { contentType: file.type || undefined, upsert: true });
    if (upErr) {
      setError("No se pudo subir el archivo: " + upErr.message);
      setOcupado(null);
      return;
    }
    const url = supabase.storage.from("contratos").getPublicUrl(nombre).data.publicUrl;
    const { error: updErr } = await supabase
      .from("contratos")
      .update({ archivo_firmado_url: url, archivo_firmado_at: new Date().toISOString(), archivo_url: url })
      .eq("id", c.id);
    setOcupado(null);
    if (updErr) {
      setError("No se pudo guardar la versión firmada: " + updErr.message);
      return;
    }
    setArchivos((prev) => ({ ...prev, [c.id]: [] }));
    cargar();
  }

  const porFirmar = contratos.filter((c) => !c.archivo_firmado_url);
  const firmados = contratos.filter((c) => !!c.archivo_firmado_url);

  const nombreDe = (c: ContratoVentas) =>
    c.cliente_nombre_historico || (c.user_id && nombres[c.user_id]) || c.cliente_email_historico || "Cliente";

  const tarjeta = (c: ContratoVentas, cuerpo: React.ReactNode) => (
    <div className="contrato-card-admin" key={c.id}>
      <div className="contrato-card-top">
        <div>
          <p className="contrato-cliente-nombre">
            {nombreDe(c)} {c.cliente_empresa_historico ? `· ${c.cliente_empresa_historico}` : ""}
          </p>
          <p className="contrato-detalle">
            {c.centro}
            {c.renta_mensual ? ` · $${Number(c.renta_mensual).toLocaleString("es-MX")}/mes` : ""}
          </p>
        </div>
      </div>
      {cuerpo}
    </div>
  );

  return (
    <>
      {error && <p style={{ color: "#A32D2D", fontSize: 13 }}>{error}</p>}

      {!cargando && (
        <>
          <p className="panel-section-label">Mis contratos en proceso ({mios.length})</p>
          {mios.length === 0 ? (
            <div className="empty-card">Cuando aceptes una de tus cotizaciones, su contrato aparece aquí.</div>
          ) : (
            mios.map((c) => (
              <div className="contrato-card-admin" key={c.id}>
                <div className="contrato-card-top">
                  <div>
                    <p className="contrato-cliente-nombre">
                      {c.cliente_nombre || "Cliente"} {c.cliente_empresa ? `· ${c.cliente_empresa}` : ""}
                    </p>
                    {c.folio && <p className="contrato-detalle" style={{ fontWeight: 600 }}>Folio {c.folio}</p>}
                    <p className="contrato-detalle">
                      {c.centro}
                      {c.plan_nombre ? ` · ${c.plan_nombre}` : ""}
                      {c.renta_mensual ? ` · $${Number(c.renta_mensual).toLocaleString("es-MX")}/mes` : ""}
                    </p>
                    <p className="contrato-detalle">
                      {c.estatus === "vigente"
                        ? "👤 Aprobado: falta dar de alta al cliente"
                        : c.archivo_firmado_url
                        ? "✅ Firmado: falta que lo apruebes"
                        : c.enviado_a_ventas_at
                        ? "✍ En firma: falta subir la versión firmada"
                        : c.archivo_machote_url || c.archivo_url
                        ? "📝 Por preparar: descarga el machote y sube tu versión"
                        : "⚠️ Falta aceptar su cotización para generar el contrato"}
                    </p>
                  </div>
                </div>
                {c.estatus === "vigente" ? (
                  <a className="ver-pdf-btn" href={`/alta-cliente?contratoId=${c.id}`}>
                    Continuar en Alta de cliente →
                  </a>
                ) : (
                  <button type="button" className="ver-pdf-btn" onClick={() => setAbierto(c)}>
                    ✎ Abrir contrato
                  </button>
                )}
              </div>
            ))
          )}
        </>
      )}

      {abierto && (
        <ContratoModal
          contrato={abierto}
          esVentas
          onClose={() => setAbierto(null)}
          onGuardado={() => {
            setAbierto(null);
            cargar();
            onCambio?.();
          }}
          onRefrescar={() => {
            cargar();
            onCambio?.();
          }}
        />
      )}

      {!soloPropios && <p className="panel-section-label">Contratos por firmar ({porFirmar.length})</p>}
      {soloPropios ? null : cargando ? (
        <div className="empty-card">Cargando…</div>
      ) : porFirmar.length === 0 ? (
        <div className="empty-card">No hay contratos por firmar: cuando la administradora suba uno a firma, aparece aquí.</div>
      ) : (
        porFirmar.map((c) => {
          const v = ultimaVersion[c.id];
          const archivo = v?.archivo_url || c.archivo_machote_url || c.archivo_url;
          const enviado = c.enviado_a_ventas_at || c.enviado_a_firma_at;
          return tarjeta(
            c,
            <>
              <p className="contrato-detalle">
                Última versión que subió la administradora{v ? ` · ${fecha(v.created_at)}` : ""}
                {enviado ? ` · enviada a firma el ${fecha(enviado)}` : ""}
              </p>
              {archivo && (
                <button
                  type="button"
                  className="ver-pdf-btn"
                  style={{ maxWidth: "100%", whiteSpace: "normal", wordBreak: "break-word", textAlign: "left" }}
                  onClick={() => abrir(archivo)}
                  disabled={abriendo === archivo}
                >
                  {abriendo === archivo ? "Abriendo…" : `📥 ${v?.nombre_archivo || "Ver la última versión"}`}
                </button>
              )}
              <p className="sub-label" style={{ marginTop: 10 }}>
                Cuando tengas la versión firmada por ambas partes, súbela aquí
              </p>
              <FileDropzone
                files={archivos[c.id] || []}
                onChange={(f) => setArchivos((prev) => ({ ...prev, [c.id]: f }))}
                maxFiles={1}
                accept="application/pdf,.pdf"
                etiquetaTipos="PDF"
              />
              {(archivos[c.id] || []).length > 0 && (
                <div style={{ marginTop: 8 }}>
                  <button className="btn-aceptar" onClick={() => subirFirmado(c)} disabled={ocupado === c.id}>
                    {ocupado === c.id ? "Subiendo…" : "⬆ Subir versión firmada"}
                  </button>
                </div>
              )}
            </>
          );
        })
      )}

      {firmados.length > 0 && (
        <>
          <p className="panel-section-label">Contratos firmados ({firmados.length})</p>
          {firmados.map((c) =>
            tarjeta(
              c,
              <>
                {c.archivo_firmado_at && <p className="contrato-detalle">Firmado y cargado el {fecha(c.archivo_firmado_at)}</p>}
                <button
                  type="button"
                  className="ver-pdf-btn"
                  onClick={() => abrir(c.archivo_firmado_url!)}
                  disabled={abriendo === c.archivo_firmado_url}
                >
                  {abriendo === c.archivo_firmado_url ? "Abriendo…" : "📥 Ver contrato firmado"}
                </button>
              </>
            )
          )}
        </>
      )}
    </>
  );
}
