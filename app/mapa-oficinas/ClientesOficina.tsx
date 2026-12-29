"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { clientesDeOficina } from "@/lib/variosClientes";
import { masIva } from "@/lib/adicionales";
import { hoyMexicoISO } from "@/lib/fechaMexico";

type Cliente = { id: string; nombre: string | null; empresa: string | null; email: string | null; conContrato: boolean };

const moneda = (n: number) => "$" + n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Quién está en una oficina ocupada y botón para agregar otro cliente sin cotizar (solo donde se permite, ver
// lib/variosClientes.ts). Si la oficina está libre no muestra nada: esa se registra desde Cotizar.
export default function ClientesOficina({
  centro,
  oficinaId,
  numero,
  onAbierto,
}: {
  centro: string;
  oficinaId: string;
  numero: string;
  // Avisa si el formulario está abierto, para esconder lo demás de la ventana.
  onAbierto: (abierto: boolean) => void;
}) {
  const supabase = createClient();
  const [actuales, setActuales] = useState<{ id: string; nombre: string }[]>([]);
  const [abierto, setAbierto] = useState(false);
  const [agregado, setAgregado] = useState("");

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
    setAgregado("");
    setError("");
    const { data } = await supabase
      .from("profiles")
      .select("id, nombre, empresa, email")
      .eq("rol", "cliente")
      .eq("centro", centro)
      .eq("activo", true)
      .order("nombre");
    const ids = (data || []).map((c) => c.id as string);
    const { data: vigentes } = ids.length
      ? await supabase.from("contratos").select("user_id").eq("estatus", "vigente").in("user_id", ids)
      : { data: [] as { user_id: string }[] };
    const conContrato = new Set((vigentes || []).map((c) => c.user_id));
    setClientes((data || []).map((c) => ({ ...c, conContrato: conContrato.has(c.id) })));
  }

  // Primero los que sí se pueden agregar.
  const encontrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (clientes || [])
      .filter((c) => !q || [c.nombre, c.empresa, c.email].some((v) => (v || "").toLowerCase().includes(q)))
      .sort((a, b) => Number(a.conContrato) - Number(b.conContrato))
      .slice(0, 8);
  }, [clientes, busqueda]);

  async function guardar() {
    if (guardando) return;
    if (!elegido) return setError("Elige al cliente");
    if (pagaRenta === null) return setError("Indica si paga su propia renta");
    setError("");
    setGuardando(true);
    try {
      const res = await fetch("/api/oficinas/agregar-cliente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          oficinaId,
          userId: elegido.id,
          fechaInicio,
          fechaVencimiento,
          pagaRenta,
          rentaConIva: pagaRenta ? masIva(Number(renta) || 0) : 0,
          diaPago: pagaRenta ? Number(diaPago) : null,
        }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(r.error || "No se pudo agregar. Intenta de nuevo.");
        return;
      }
      setAgregado(elegido.nombre || "El cliente");
      setAbierto(false);
      setElegido(null);
      setBusqueda("");
      setFechaVencimiento("");
      setPagaRenta(null);
      setRenta("");
      setDiaPago("");
      setActuales(await clientesDeOficina(supabase, oficinaId));
    } catch {
      setError("No hay conexión. Lo que escribiste sigue aquí; intenta de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  if (actuales.length === 0) return null;

  return (
    <div className="disp-form disp-clientes" style={{ background: "#f7f8fb", borderRadius: 12, padding: 14 }}>
      <div style={{ fontSize: 14 }}>
        <strong>Oficina {numero}, ocupada por:</strong>
        {actuales.map((c) => (
          <div key={c.id}>• {c.nombre}</div>
        ))}
      </div>
      {agregado && (
        <div className="disp-resultado ok">
          <span className="disp-resultado-icono">✓</span>
          <span>{agregado} ya está en esta oficina.</span>
        </div>
      )}
      {!abierto ? (
        <button type="button" className="tel-borrar-btn" style={{ color: "#0d1b3e", fontWeight: 600, alignSelf: "flex-start" }} onClick={abrir}>
          ＋ Agregar otro cliente
        </button>
      ) : (
        <>
          <div className="disp-campo">
            <span>Cliente</span>
            {elegido ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 14 }}>
                <strong>{[elegido.nombre, elegido.empresa].filter(Boolean).join(" · ")}</strong>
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
                      key={c.id}
                      type="button"
                      className="lista-espacios-item"
                      disabled={c.conContrato}
                      onClick={() => setElegido(c)}
                      style={{ textAlign: "left" }}
                    >
                      {[c.nombre, c.empresa].filter(Boolean).join(" · ") || c.email}
                      {c.conContrato ? " · ya tiene contrato" : ""}
                    </button>
                  ))}
                  {clientes !== null && encontrados.length === 0 && <p className="disp-ayuda" style={{ margin: 0 }}>No se encontró.</p>}
                </div>
                <p className="disp-nota">
                  ¿No tiene cuenta? Primero <Link href="/alta-cliente">dalo de alta</Link> eligiendo “Sin contrato”; luego
                  agrégalo aquí.
                </p>
              </>
            )}
          </div>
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
          {error && <p style={{ color: "#A32D2D", fontSize: 13, margin: 0 }}>{error}</p>}
          <div className="disp-acciones">
            <button type="button" className="disp-cerrar" disabled={guardando} onClick={() => setAbierto(false)}>
              Cancelar
            </button>
            <button type="button" className="reservar-btn disp-continuar" disabled={guardando} onClick={guardar}>
              {guardando ? "Guardando..." : "Agregar a la oficina"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
