"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { clientesDeOficina, type ClienteDeOficina } from "@/lib/variosClientes";
import { conOficinasAdicionales, leerOficinasAdicionales } from "@/lib/oficinasAdicionales";
import { masIva } from "@/lib/adicionales";
import { hoyMexicoISO } from "@/lib/fechaMexico";

// `contrato`: el que ya tiene vigente en el centro; la oficina se suma a ese mismo contrato. Un cliente con varios
// contratos sale una vez por cada uno. `sinOpcion`: su contrato es de otro centro, no se puede sumar aquí.
type Cliente = {
  id: string;
  nombre: string | null;
  empresa: string | null;
  email: string | null;
  contrato: { id: string; texto: string } | null;
  sinOpcion?: boolean;
};

const moneda = (n: number) => "$" + n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Quién está en la oficina y botón para agregar un cliente sin cotizar (ver lib/variosClientes.ts):
// - Si ya tiene contrato, la oficina se suma a ese mismo contrato (un contrato con varias oficinas).
// - Si no tiene, y la oficina está ocupada, entra con su propio contrato.
// En una oficina libre solo salen los que ya tienen contrato: un cliente nuevo se registra desde Cotizar.
export default function ClientesOficina({
  centro,
  oficinaId,
  numero,
  onAbierto,
  onCambio,
}: {
  centro: string;
  oficinaId: string;
  numero: string;
  // Avisa si el formulario está abierto, para esconder lo demás de la ventana.
  onAbierto: (abierto: boolean) => void;
  // La oficina cambió de estado: hay que refrescar el mapa.
  onCambio: () => void;
}) {
  const supabase = createClient();
  const [actuales, setActuales] = useState<ClienteDeOficina[] | null>(null);
  const [porQuitar, setPorQuitar] = useState<ClienteDeOficina | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [aviso, setAviso] = useState("");

  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [elegido, setElegido] = useState<Cliente | null>(null);
  const [fechaInicio, setFechaInicio] = useState(() => hoyMexicoISO());
  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [pagaRenta, setPagaRenta] = useState<boolean | null>(null);
  const [renta, setRenta] = useState("");
  const [diaPago, setDiaPago] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let sigue = true;
    clientesDeOficina(supabase, oficinaId).then((lista) => sigue && setActuales(lista));
    return () => {
      sigue = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oficinaId]);

  useEffect(() => {
    onAbierto(abierto);
    return () => onAbierto(false);
  }, [abierto, onAbierto]);

  async function abrir() {
    setAbierto(true);
    setAviso("");
    setError("");
    setPorQuitar(null);
    const { data } = await supabase
      .from("profiles")
      .select("id, nombre, empresa, email")
      .eq("rol", "cliente")
      .eq("centro", centro)
      .eq("activo", true)
      .order("nombre");
    const ids = (data || []).map((c) => c.id as string);
    const [{ data: vigentes }, { data: oficinas }, adicionales] = await Promise.all([
      ids.length
        ? supabase.from("contratos").select("id, user_id, folio, centro, oficina_id").eq("estatus", "vigente").in("user_id", ids)
        : Promise.resolve({ data: [] as { id: string; user_id: string; folio: string | null; centro: string | null; oficina_id: string | null }[] }),
      supabase.from("oficinas").select("id, numero, tipo").eq("centro", centro),
      leerOficinasAdicionales(supabase),
    ]);
    const nombreOficina = new Map((oficinas || []).map((o) => [o.id as string, `${o.tipo === "Oficina Privada" ? "Oficina" : o.tipo} ${o.numero}`]));
    const porContrato = conOficinasAdicionales(vigentes || [], adicionales);
    const yaEstan = new Set((actuales || []).map((c) => c.id));
    setClientes(
      (data || [])
        .filter((c) => !yaEstan.has(c.id))
        .flatMap((c): Cliente[] => {
          const suyos = (vigentes || []).filter((k) => k.user_id === c.id);
          if (suyos.length === 0) return [{ ...c, contrato: null }];
          const deAqui = suyos.filter((k) => k.centro === centro);
          if (deAqui.length === 0) return [{ ...c, contrato: null, sinOpcion: true }];
          return deAqui.map((k) => {
            const lugares = porContrato.filter((x) => x.id === k.id && x.oficina_id).map((x) => nombreOficina.get(x.oficina_id!) || "");
            return { ...c, contrato: { id: k.id, texto: ["Contrato", k.folio, lugares.filter(Boolean).length ? `(${lugares.filter(Boolean).join(", ")})` : ""].filter(Boolean).join(" ") } };
          });
        })
    );
  }

  const ocupada = !!actuales && actuales.length > 0;

  const encontrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (clientes || [])
      .filter((c) => ocupada || c.contrato)
      .filter((c) => !q || [c.nombre, c.empresa, c.email].some((v) => (v || "").toLowerCase().includes(q)))
      .slice(0, 8);
  }, [clientes, busqueda, ocupada]);

  async function guardar() {
    if (guardando) return;
    if (!elegido) return setError("Elige al cliente");
    if (!elegido.contrato && pagaRenta === null) return setError("Indica si paga su propia renta");
    setError("");
    setGuardando(true);
    try {
      const res = await fetch(elegido.contrato ? "/api/oficinas/contrato" : "/api/oficinas/agregar-cliente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          elegido.contrato
            ? { oficinaId, contratoId: elegido.contrato.id }
            : {
                oficinaId,
                userId: elegido.id,
                fechaInicio,
                fechaVencimiento,
                pagaRenta,
                rentaConIva: pagaRenta ? masIva(Number(renta) || 0) : 0,
                diaPago: pagaRenta ? Number(diaPago) : null,
              }
        ),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(r.error || "No se pudo agregar. Intenta de nuevo.");
        return;
      }
      setAviso(`${elegido.nombre || "El cliente"} ya está en esta oficina.`);
      setAbierto(false);
      setElegido(null);
      setBusqueda("");
      setFechaVencimiento("");
      setPagaRenta(null);
      setRenta("");
      setDiaPago("");
      setActuales(await clientesDeOficina(supabase, oficinaId));
      onCambio();
    } catch {
      setError("No hay conexión. Lo que escribiste sigue aquí; intenta de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  async function quitar() {
    if (guardando || !porQuitar?.contratoAdicional) return;
    setError("");
    setGuardando(true);
    try {
      const res = await fetch("/api/oficinas/contrato", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oficinaId, contratoId: porQuitar.contratoAdicional }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(r.error || "No se pudo quitar. Intenta de nuevo.");
        return;
      }
      setAviso(`La oficina ${numero} ya no está en el contrato de ${porQuitar.nombre}.`);
      setPorQuitar(null);
      setActuales(await clientesDeOficina(supabase, oficinaId));
      onCambio();
    } catch {
      setError("No hay conexión. Intenta de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  if (actuales === null) return null;

  return (
    <div className="disp-form disp-clientes" style={{ background: "#f7f8fb", borderRadius: 12, padding: 14 }}>
      <div style={{ fontSize: 14 }}>
        {ocupada ? (
          <strong>Oficina {numero}, ocupada por:</strong>
        ) : (
          <span>¿La oficina {numero} es de un cliente que ya tiene contrato? Asígnasela aquí, sin cotizar.</span>
        )}
        {actuales.map((c) => (
          <div key={c.id}>
            • {c.nombre}
            {c.contratoAdicional && !abierto && (
              <button type="button" className="tel-borrar-btn" style={{ marginLeft: 8 }} onClick={() => setPorQuitar(c)}>
                Quitar
              </button>
            )}
          </div>
        ))}
      </div>
      {porQuitar && !abierto && (
        <div className="disp-nota">
          ¿Quitar la oficina {numero} del contrato de {porQuitar.nombre}? Su contrato, su renta y sus demás oficinas no cambian.
          <div className="disp-acciones" style={{ marginTop: 8 }}>
            <button type="button" className="disp-cerrar" style={{ padding: "8px 14px" }} disabled={guardando} onClick={() => setPorQuitar(null)}>
              Cancelar
            </button>
            <button type="button" className="btn-rechazar" disabled={guardando} onClick={quitar}>
              {guardando ? "Quitando..." : "Quitar oficina"}
            </button>
          </div>
          {error && <p style={{ color: "#A32D2D", margin: "6px 0 0" }}>{error}</p>}
        </div>
      )}
      {aviso && (
        <div className="disp-resultado ok">
          <span className="disp-resultado-icono">✓</span>
          <span>{aviso}</span>
        </div>
      )}
      {!abierto ? (
        <button type="button" className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600, alignSelf: "flex-start" }} onClick={abrir}>
          {ocupada ? "＋ Agregar otro cliente" : "＋ Asignar a un cliente con contrato"}
        </button>
      ) : (
        <>
          <div className="disp-campo">
            <span>Cliente</span>
            {elegido ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 14 }}>
                <span>
                  <strong>{[elegido.nombre, elegido.empresa].filter(Boolean).join(" · ")}</strong>
                  {elegido.contrato && <div style={{ fontSize: 12, color: "#555" }}>{elegido.contrato.texto}</div>}
                </span>
                <button type="button" className="tel-borrar-btn" style={{ color: "#0d1b3e" }} onClick={() => setElegido(null)}>
                  Cambiar
                </button>
              </div>
            ) : (
              <>
                <input placeholder="Buscar por nombre, empresa o correo" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                <div style={{ maxHeight: 180, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                  {clientes === null && <p className="disp-ayuda" style={{ margin: 0 }}>Cargando clientes...</p>}
                  {encontrados.map((c) => (
                    <button
                      key={c.id + (c.contrato?.id || "")}
                      type="button"
                      className="lista-espacios-item"
                      disabled={c.sinOpcion}
                      onClick={() => setElegido(c)}
                      style={{ textAlign: "left" }}
                    >
                      {[c.nombre, c.empresa].filter(Boolean).join(" · ") || c.email}
                      {c.contrato ? ` · ${c.contrato.texto}` : c.sinOpcion ? " · su contrato es de otro centro" : ""}
                    </button>
                  ))}
                  {clientes !== null && encontrados.length === 0 && <p className="disp-ayuda" style={{ margin: 0 }}>No se encontró.</p>}
                </div>
                <p className="disp-nota">
                  {!ocupada ? "Solo salen los clientes con contrato vigente. Si es un cliente nuevo, cotízale esta oficina." : <>
                  ¿No tiene cuenta? Primero <Link href="/alta-cliente">dalo de alta</Link> eligiendo “Sin contrato”; luego
                  agrégalo aquí.
                  </>}
                </p>
              </>
            )}
          </div>
          {elegido?.contrato && (
            <p className="disp-nota">La oficina {numero} se suma a su mismo contrato. No cambian su renta, sus fechas ni sus cobros.</p>
          )}
          {elegido && !elegido.contrato && (
          <>
          <div className="disp-grid">
            <div className="disp-campo">
              <span>Fecha de inicio</span>
              <input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} />
            </div>
            <div className="disp-campo">
              <span>Fecha de vencimiento</span>
              <input type="date" value={fechaVencimiento} onChange={(e) => setFechaVencimiento(e.target.value)} />
            </div>
          </div>
          <div className="disp-campo">
            <span>¿Paga su propia renta?</span>
            <select
              value={pagaRenta === null ? "" : pagaRenta ? "si" : "no"}
              onChange={(e) => setPagaRenta(e.target.value === "" ? null : e.target.value === "si")}
            >
              <option value="">Elige una opción</option>
              <option value="si">Sí, paga su renta</option>
              <option value="no">No, solo comparte la oficina</option>
            </select>
          </div>
          {pagaRenta && (
            <div className="disp-grid">
              <div className="disp-campo">
                <span>Renta mensual + IVA</span>
                <input type="number" min="0" step="0.01" placeholder="Sin IVA" value={renta} onChange={(e) => setRenta(e.target.value)} />
                {Number(renta) > 0 && <small>Con IVA: {moneda(masIva(Number(renta)))} al mes</small>}
              </div>
              <div className="disp-campo">
                <span>Día de pago</span>
                <input type="number" min="1" max="31" value={diaPago} onChange={(e) => setDiaPago(e.target.value)} />
              </div>
            </div>
          )}
          </>
          )}
          {error && <p style={{ color: "#A32D2D", fontSize: 13, margin: 0 }}>{error}</p>}
          <div className="disp-acciones">
            <button type="button" className="disp-cerrar" disabled={guardando} onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button type="button" className="reservar-btn disp-continuar" disabled={guardando} onClick={guardar}>
              {guardando ? "Guardando..." : elegido?.contrato ? "Sumar a su contrato" : "Agregar a la oficina"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
