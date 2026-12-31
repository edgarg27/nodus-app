"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Temas de temporada (se activan y desactivan solos cada año por la fecha):
 *   - Navidad: del 15 al 25 de diciembre. Nieve cayendo + gorro de Santa en
 *     los avatares (clase `navidad` en <body>, que activa el CSS).
 *   - Año Nuevo: del 28 de diciembre al 5 de enero. Fuegos artificiales +
 *     copa de champagne en los avatares (clase `anio-nuevo`).
 *
 * En ambos:
 * - Se pausa cuando la pestaña está oculta (ahorra batería en la app móvil).
 * - Respeta "reducir movimiento": menos partículas y más lentas.
 * - En el login NO se monta el canvas (el canvas fijo sobre el fondo con blur
 *   traba esa pantalla en iOS); la decoración del logo sí se mantiene.
 * - En celular tampoco se monta el canvas: un canvas fijo a pantalla completa
 *   que se repinta y recompone cada frame traba Safari/WKWebView y hace lento
 *   el arranque de las páginas. La decoración CSS (copa/gorro) sí se mantiene.
 */
type Tema = "navidad" | "anio-nuevo";

export function temaActivo(d: Date): Tema | null {
  const mes = d.getMonth(); // 0 = enero, 11 = diciembre
  const dia = d.getDate();
  if (mes === 11 && dia >= 15 && dia <= 25) return "navidad"; // 15–25 dic
  if ((mes === 11 && dia >= 28) || (mes === 0 && dia <= 5)) return "anio-nuevo"; // 28 dic – 5 ene
  return null;
}

export default function Temporada() {
  const pathname = usePathname();
  useEffect(() => {
    const tema = temaActivo(new Date());
    if (!tema) return;

    // El gorro (incluido el del logo del login) se mantiene en todas las
    // pantallas vía la clase del tema.
    document.body.classList.add(tema);

    // En el login no montamos el canvas: ahí es donde se traba en iOS.
    if (pathname === "/login") {
      return () => {
        document.body.classList.remove(tema);
      };
    }

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const esMovil = window.matchMedia("(max-width: 768px), (pointer: coarse)").matches;

    // En celular NO montamos el canvas (fuegos/nieve): el canvas fijo a pantalla
    // completa, repintándose cada frame, traba Safari/WKWebView y vuelve lento el
    // arranque de las páginas y el login. La decoración CSS (copa/gorro sobre los
    // avatares y el logo) sí se mantiene vía la clase del tema.
    if (esMovil) {
      return () => {
        document.body.classList.remove(tema);
      };
    }

    const dprMax = 2;

    const canvas = document.createElement("canvas");
    canvas.className = tema === "navidad" ? "snow-canvas" : "fireworks-canvas";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    let ancho = 0;
    let alto = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, dprMax);

    // ---------- Nieve (Navidad) ----------
    type Copo = { x: number; y: number; r: number; vy: number; vx: number; fase: number; vang: number };
    let copos: Copo[] = [];

    function nuevoCopo(inicial: boolean): Copo {
      const r = 1 + Math.random() * 2.6;
      return {
        x: Math.random() * ancho,
        y: inicial ? Math.random() * alto : -8,
        r,
        vy: (reduce ? 0.25 : 0.5) * (0.6 + r * 0.5),
        vx: (Math.random() - 0.5) * 0.4,
        fase: Math.random() * Math.PI * 2,
        vang: 0.01 + Math.random() * 0.02,
      };
    }

    function crearCopos() {
      const base = reduce ? 14000 : esMovil ? 16000 : 7000;
      const cantidad = Math.min(reduce ? 40 : esMovil ? 55 : 160, Math.round((ancho * alto) / base));
      copos = Array.from({ length: cantidad }, () => nuevoCopo(true));
    }

    function dibujarNieve() {
      if (!ctx) return;
      ctx.clearRect(0, 0, ancho, alto);
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.beginPath();
      for (const c of copos) {
        c.fase += c.vang;
        c.y += c.vy;
        c.x += c.vx + Math.sin(c.fase) * 0.4;
        if (c.y - c.r > alto) Object.assign(c, nuevoCopo(false));
        if (c.x < -8) c.x = ancho + 8;
        else if (c.x > ancho + 8) c.x = -8;
        ctx.moveTo(c.x + c.r, c.y);
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // ---------- Fuegos artificiales (Año Nuevo) ----------
    type Chispa = { x: number; y: number; vx: number; vy: number; vida: number; maxVida: number; color: string; r: number };
    const COLORES = ["#FFC107", "#FF6B6B", "#6C7BE0", "#2FB170", "#B084F0", "#FF5FA2"];
    const MAX_CHISPAS = reduce ? 160 : esMovil ? 260 : 600;
    let chispas: Chispa[] = [];
    let proximoLanzamiento = 0;

    function estallar() {
      // Los estallidos salen en la franja de arriba para no tapar el contenido.
      const cx = ancho * (0.12 + Math.random() * 0.76);
      const cy = alto * (0.1 + Math.random() * 0.38);
      const n = reduce ? 14 : esMovil ? 20 : 34;
      const color = COLORES[Math.floor(Math.random() * COLORES.length)];
      const vel = reduce ? 1.4 : 2.2;
      for (let i = 0; i < n; i++) {
        const ang = (Math.PI * 2 * i) / n + Math.random() * 0.25;
        const v = vel * (0.55 + Math.random() * 1.3);
        chispas.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * v,
          vy: Math.sin(ang) * v,
          vida: 0,
          maxVida: 55 + Math.random() * 45,
          color,
          r: 1.3 + Math.random() * 1.6,
        });
      }
    }

    function dibujarFuegos(t: number) {
      if (!ctx) return;
      const intervalo = reduce ? 2200 : esMovil ? 1200 : 850;
      if (t > proximoLanzamiento && chispas.length < MAX_CHISPAS) {
        estallar();
        if (!reduce && Math.random() < 0.35) estallar(); // a veces dos a la vez
        proximoLanzamiento = t + intervalo + Math.random() * intervalo;
      }
      ctx.clearRect(0, 0, ancho, alto);
      // Mezcla normal (no "lighter"): así las chispas se ven tanto sobre el
      // header oscuro como sobre las tarjetas blancas del contenido.
      const vivas: Chispa[] = [];
      for (const s of chispas) {
        s.vida += 1;
        if (s.vida >= s.maxVida) continue;
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.025; // gravedad
        s.vx *= 0.99;
        s.vy *= 0.99;
        const alpha = 1 - s.vida / s.maxVida;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
        vivas.push(s);
      }
      chispas = vivas;
      ctx.globalAlpha = 1;
    }

    function reiniciarParticulas() {
      if (tema === "navidad") crearCopos();
      else chispas = [];
    }

    function redimensionar() {
      ancho = window.innerWidth;
      alto = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, dprMax);
      canvas.width = Math.floor(ancho * dpr);
      canvas.height = Math.floor(alto * dpr);
      canvas.style.width = ancho + "px";
      canvas.style.height = alto + "px";
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      reiniciarParticulas();
    }

    let raf = 0;
    let ultimo = 0;
    // En móvil limitamos a ~30fps: suficiente para que se vea suave (clave en iOS/WKWebView).
    const minMs = esMovil ? 33 : 0;
    function dibujar(t: number) {
      raf = window.requestAnimationFrame(dibujar);
      if (minMs && t - ultimo < minMs) return;
      ultimo = t;
      if (tema === "navidad") dibujarNieve();
      else dibujarFuegos(t);
    }

    function arrancar() {
      if (!raf) raf = window.requestAnimationFrame(dibujar);
    }
    function parar() {
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    }

    function onVisibilidad() {
      if (document.hidden) parar();
      else arrancar();
    }

    // En móvil, pausar mientras se hace scroll: animar un canvas fijo durante el
    // scroll es lo que más traba en iOS. Se reanuda al soltar.
    let scrollTimer = 0;
    function pausarPorScroll() {
      parar();
      if (scrollTimer) window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        if (!document.hidden) arrancar();
      }, 350);
    }

    redimensionar();
    arrancar();
    window.addEventListener("resize", redimensionar);
    document.addEventListener("visibilitychange", onVisibilidad);
    if (esMovil) {
      window.addEventListener("scroll", pausarPorScroll, { passive: true, capture: true });
      window.addEventListener("touchmove", pausarPorScroll, { passive: true });
    }

    return () => {
      parar();
      if (scrollTimer) window.clearTimeout(scrollTimer);
      window.removeEventListener("resize", redimensionar);
      document.removeEventListener("visibilitychange", onVisibilidad);
      if (esMovil) {
        window.removeEventListener("scroll", pausarPorScroll, { capture: true } as EventListenerOptions);
        window.removeEventListener("touchmove", pausarPorScroll);
      }
      canvas.remove();
      document.body.classList.remove(tema);
    };
  }, [pathname]);

  return null;
}
