"use client";

import { useEffect, useMemo, useState } from "react";
import { exportarExcelHojas } from "@/lib/exportExcel";
import { hoyMexicoISO } from "@/lib/fechaMexico";
import { moneda, rango, type Periodo } from "@/lib/periodoReporte";
import type { FilaMedio, Venta } from "@/app/api/reportes/prospectos-medio/route";

const CENTROS = ["Bosques", "Punto 45", "San Telmo", "Puerta Bajío Piso 2", "Puerta Bajío Piso 8", "Stadium", "ILEVA"];

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

// "Prospectos y ventas por medio de contacto": cuántos prospectos llegaron por cada medio (bot, página web,
// teléfono…), cuántos se volvieron clientes, cuántos contratos se cerraron, su renta mensual y lo ya cobrado.
// Se usa en Reportes y en el Panel de Dirección. Los datos los arma /api/reportes/prospectos-medio.
export default function ProspectosPorMedio({ esGlobal, centroFijo }: { esGlobal: boolean; centroFijo?: string | null }) {
  const hoy = hoyMexicoISO();
  const [periodo, setPeriodo] = useState<Periodo>("mes");
  const [desdeOtro, setDesdeOtro] = useState(hoy.slice(0, 8) + "01");
  const [hastaOtro, setHastaOtro] = useState(hoy);
  const [centro, setCentro] = useState(esGlobal ? "" : centroFijo || "");
  const [filas, setFilas] = useState<FilaMedio[]>([]);
  const [ventas, setVentas] = useState<Venta[]>([]);
  // Clic en un medio de la tabla: la lista de ventas muestra solo ese medio.
  const [medioVentas, setMedioVentas] = useState("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const { desde, hasta } = rango(periodo, hoy, desdeOtro, hastaOtro);

  useEffect(() => {
    if (!desde || !hasta) return;
    setCargando(true);
    setError("");
    const params = new URLSearchParams({ desde, hasta, ...(centro ? { centro } : {}) });
    fetch(`/api/reportes/prospectos-medio?${params}`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, d: await r.json() }))
      .then(({ ok, d }) => {
        if (ok) {
          setFilas(d.filas || []);
          setVentas(d.ventas || []);
          setMedioVentas("");
        } else setError(d.error || "No se pudo cargar el reporte");
      })
      .catch(() => setError("No se pudo conectar"))
      .finally(() => setCargando(false));
  }, [desde, hasta, centro]);

  const totales = useMemo(
    () =>
      filas.reduce(
        (t, f) => ({
          prospectos: t.prospectos + f.prospectos,
          convertidos: t.convertidos + f.convertidos,
          contratos: t.contratos + f.contratos,
          rentaMensual: t.rentaMensual + f.rentaMensual,
          montoTotal: t.montoTotal + (f.montoTotal || 0),
          cobrado: t.cobrado + f.cobrado,
        }),
        { prospectos: 0, convertidos: 0, contratos: 0, rentaMensual: 0, montoTotal: 0, cobrado: 0 }
      ),
    [filas]
  );
  const maxProspectos = Math.max(1, ...filas.map((f) => f.prospectos));

  const ventasVisibles = medioVentas ? ventas.filter((v) => v.medio === medioVentas) : ventas;
  // Medios presentes en las ventas, para el selector de la lista "¿Qué se vendió?".
  const mediosVentas = useMemo(
    () => Array.from(new Set(ventas.map((v) => v.medio))).sort((a, b) => a.localeCompare(b, "es")),
    [ventas]
  );

  function exportar() {
    exportarExcelHojas(`prospectos-por-medio-${centro || "todos"}-${desde}-a-${hasta}`.replace(/\s+/g, "_"), {
      "Por medio": filas.map((f) => ({
        Medio: f.medio,
        "Prospectos que llegaron": f.prospectos,
        "Se hicieron clientes": f.convertidos,
        "Conversión %": pct(f.convertidos, f.prospectos),
        "Contratos cerrados": f.contratos,
        "Renta mensual vendida": f.rentaMensual,
        "Monto total de los contratos": f.montoTotal,
        "Cobrado en el periodo": f.cobrado,
      })),
      Ventas: ventas.map((v) => ({
        Fecha: v.fecha,
        Folio: v.folio || "",
        Centro: v.centro || "",
        Cliente: v.cliente,
        "Qué se vendió": v.queSeVendio,
        "Vendió (hizo la cotización)": v.vendio,
        "Registró el prospecto": v.registroProspecto,
        Medio: v.medio,
        "Renta mensual": v.rentaMensual,
        Meses: v.meses,
        "Monto total del contrato": v.montoTotal,
        "Cobrado en el periodo": v.cobrado,
        Estatus: v.estatus,
      })),
    });
  }

  return (
    <div className="pm-card">
      <div className="pm-cab">
        <div>
          <p className="pm-titulo">Prospectos y ventas por medio de contacto</p>
          <p className="pm-sub">
            Del {desde} al {hasta}
            {centro ? ` · ${centro}` : esGlobal ? " · Todos los centros" : ""}
          </p>
        </div>
        <button type="button" className="btn-exportar" onClick={exportar} disabled={filas.length === 0}>
          📥 Excel
        </button>
      </div>

      <div className="pm-filtros">
        <select value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)}>
          <option value="mes">Este mes</option>
          <option value="mes_pasado">Mes pasado</option>
          <option value="3m">Últimos 3 meses</option>
          <option value="6m">Últimos 6 meses</option>
          <option value="anio">Este año</option>
          <option value="otro">Otras fechas…</option>
        </select>
        {periodo === "otro" && (
          <>
            <input type="date" value={desdeOtro} max={hastaOtro} onChange={(e) => setDesdeOtro(e.target.value)} />
            <input type="date" value={hastaOtro} min={desdeOtro} max={hoy} onChange={(e) => setHastaOtro(e.target.value)} />
          </>
        )}
        {esGlobal && (
          <select value={centro} onChange={(e) => setCentro(e.target.value)}>
            <option value="">Todos los centros</option>
            {CENTROS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      </div>

      {error ? (
        <p className="pm-vacio" style={{ color: "#a32d2d" }}>
          {error}
        </p>
      ) : cargando ? (
        <p className="pm-vacio">Cargando…</p>
      ) : filas.length === 0 ? (
        <p className="pm-vacio">Sin prospectos ni ventas en este periodo</p>
      ) : (
        <div className="pm-tabla-wrap">
          <table className="pm-tabla">
            <thead>
              <tr>
                <th>Medio</th>
                <th className="pm-num">Prospectos</th>
                <th className="pm-num">Clientes</th>
                <th className="pm-num">Conversión</th>
                <th className="pm-num">Contratos</th>
                <th className="pm-num">Renta mensual vendida</th>
                <th className="pm-num">Monto total del contrato</th>
                <th className="pm-num">Cobrado</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr
                  key={f.medio}
                  className={"pm-fila" + (medioVentas === f.medio ? " activa" : "")}
                  onClick={() => setMedioVentas(medioVentas === f.medio ? "" : f.medio)}
                  title="Ver las ventas de este medio"
                >
                  <td>
                    <strong>{f.medio}</strong>
                    <div className="pm-barra">
                      <span style={{ width: `${(f.prospectos / maxProspectos) * 100}%` }} />
                    </div>
                  </td>
                  <td className="pm-num">{f.prospectos}</td>
                  <td className="pm-num">{f.convertidos}</td>
                  <td className="pm-num">{f.prospectos ? `${pct(f.convertidos, f.prospectos)}%` : "—"}</td>
                  <td className="pm-num">{f.contratos}</td>
                  <td className="pm-num">
                    <strong>{moneda(f.rentaMensual)}</strong>
                  </td>
                  <td className="pm-num">
                    <strong>{moneda(f.montoTotal || 0)}</strong>
                  </td>
                  <td className="pm-num">{moneda(f.cobrado)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="pm-num">{totales.prospectos}</td>
                <td className="pm-num">{totales.convertidos}</td>
                <td className="pm-num">{totales.prospectos ? `${pct(totales.convertidos, totales.prospectos)}%` : "—"}</td>
                <td className="pm-num">{totales.contratos}</td>
                <td className="pm-num">{moneda(totales.rentaMensual)}</td>
                <td className="pm-num">{moneda(totales.montoTotal)}</td>
                <td className="pm-num">{moneda(totales.cobrado)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {!cargando && !error && ventas.length > 0 && (
        <>
          <div className="pm-ventas-cab">
            <p className="pm-titulo" style={{ fontSize: 14 }}>
              ¿Qué se vendió y quién lo vendió? ({ventasVisibles.length})
            </p>
            <div className="pm-filtros" style={{ margin: 0 }}>
              <select value={medioVentas} onChange={(e) => setMedioVentas(e.target.value)}>
                <option value="">Todos los medios</option>
                {mediosVentas.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              {medioVentas && (
                <button type="button" className="tel-borrar-btn" onClick={() => setMedioVentas("")}>
                  Ver todas
                </button>
              )}
            </div>
          </div>
          <div className="pm-tabla-wrap">
            <table className="pm-tabla">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Cliente</th>
                  <th>Qué se vendió</th>
                  <th>Vendió</th>
                  <th>Medio</th>
                  <th className="pm-num">Renta mensual</th>
                  <th className="pm-num">Monto total del contrato</th>
                  <th className="pm-num">Cobrado</th>
                </tr>
              </thead>
              <tbody>
                {ventasVisibles.map((v) => (
                  <tr key={v.id}>
                    <td className="pm-nowrap">
                      {v.fecha}
                      {v.folio && <div className="pm-mini">{v.folio}</div>}
                    </td>
                    <td>
                      <strong>{v.cliente}</strong>
                      {esGlobal && !centro && v.centro && <div className="pm-mini">{v.centro}</div>}
                    </td>
                    <td>{v.queSeVendio}</td>
                    <td>
                      {v.vendio}
                      {v.registroProspecto && !v.vendio.startsWith(v.registroProspecto) && (
                        <div className="pm-mini">Registró el prospecto: {v.registroProspecto}</div>
                      )}
                    </td>
                    <td>{v.medio}</td>
                    <td className="pm-num">
                      <strong>{moneda(v.rentaMensual)}</strong>
                    </td>
                    <td className="pm-num">
                      <strong>{moneda(v.montoTotal || 0)}</strong>
                      {v.meses ? <div className="pm-mini">{v.meses} mes{v.meses === 1 ? "" : "es"}</div> : null}
                    </td>
                    <td className="pm-num">{moneda(v.cobrado)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="pm-nota">
        Prospectos: los que se registraron en el periodo. Contratos: aprobados con inicio en el periodo; su medio es el de
        la cotización (o el del prospecto). "Vendió" es quien hizo la cotización. "Redes sociales" son registros de antes
        de que se usara el bot. Da clic en un medio para ver solo sus ventas.
      </p>
    </div>
  );
}
