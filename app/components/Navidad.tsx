"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Tema navideño: nieve cayendo al abrir/recargar y gorrito de Santa en los
 * avatares de perfil (vía la clase `navidad` en <body>, que activa el CSS).
 *
 * Solo se muestra en temporada: del 15 de diciembre al 6 de enero (Reyes).
 * - Se pausa cuando la pestaña está oculta (ahorra batería en la app móvil).
 * - Respeta "reducir movimiento": muestra menos copos y más lentos.
 * - En el login NO se monta la nieve (el canvas fijo sobre el fondo con blur
 *   traba esa pantalla en iOS); el gorro del logo sí se mantiene.
 */
function enTemporada(d: Date): boolean {
  const mes = d.getMonth(); // 0 = enero, 11 = diciembre
  const dia = d.getDate();
  if (mes === 11 && dia >= 15) return true; // 15–31 de diciembre
  if (mes === 0 && dia <= 6) return true; // 1–6 de enero
  return false;
}

export default function Navidad() {
  const pathname = usePathname();
  useEffect(() => {
    if (!enTemporada(new Date())) return;

    // El gorro navideño (incluido el del logo del login) se mantiene en todas
    // las pantallas vía la clase `navidad`.
    document.body.classList.add("navidad");

    // En el login no montamos la nieve: ahí es donde se traba en iOS.
    if (pathname === "/login") {
      return () => {
        document.body.classList.remove("navidad");
      };
    }

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // En móvil bajamos resolución y densidad para que la nieve no se sienta lenta.
    const esMovil = window.matchMedia("(max-width: 768px), (pointer: coarse)").matches;
    const dprMax = esMovil ? 1 : 2;

    const canvas = document.createElement("canvas");
    canvas.className = "snow-canvas";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    let ancho = 0;
    let alto = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, dprMax);

    type Copo = { x: number; y: number; r: number; vy: number; vx: number; fase: number; vang: number };
    let copos: Copo[] = [];

    function crearCopos() {
      // Densidad relativa al área; menos copos si se pide reducir movimiento.
      const base = reduce ? 14000 : esMovil ? 16000 : 7000;
      const cantidad = Math.min(reduce ? 40 : esMovil ? 55 : 160, Math.round((ancho * alto) / base));
      copos = Array.from({ length: cantidad }, () => nuevoCopo(true));
    }

    function nuevoCopo(inicial: boolean): Copo {
      const r = 1 + Math.random() * 2.6;
      return {
        x: Math.random() * ancho,
        y: inicial ? Math.random() * alto : -8,
        r,
        // Copos más grandes caen un poco más rápido (parallax).
        vy: (reduce ? 0.25 : 0.5) * (0.6 + r * 0.5),
        vx: (Math.random() - 0.5) * 0.4,
        fase: Math.random() * Math.PI * 2,
        vang: 0.01 + Math.random() * 0.02,
      };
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
      crearCopos();
    }

    let raf = 0;
    let ultimo = 0;
    // En móvil limitamos a ~30fps: la mitad de trabajo en el hilo principal,
    // suficiente para que la nieve se vea suave (clave en iOS/WKWebView).
    const minMs = esMovil ? 33 : 0;
    function dibujar(t: number) {
      raf = window.requestAnimationFrame(dibujar);
      if (minMs && t - ultimo < minMs) return;
      ultimo = t;
      if (!ctx) return;
      ctx.clearRect(0, 0, ancho, alto);
      // Un solo trazo + un solo fill() para todos los copos (mucho más barato
      // que un beginPath/fill por copo, sobre todo en móvil).
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.beginPath();
      for (const c of copos) {
        c.fase += c.vang;
        c.y += c.vy;
        c.x += c.vx + Math.sin(c.fase) * 0.4;
        if (c.y - c.r > alto) {
          Object.assign(c, nuevoCopo(false));
        }
        if (c.x < -8) c.x = ancho + 8;
        else if (c.x > ancho + 8) c.x = -8;
        ctx.moveTo(c.x + c.r, c.y);
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      }
      ctx.fill();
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

    // En móvil, pausar la nieve mientras se hace scroll: animar un canvas fijo
    // durante el scroll es lo que más traba en iOS. Se reanuda al soltar.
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
      // capture: true para captar también el scroll de contenedores internos.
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
      document.body.classList.remove("navidad");
    };
  }, [pathname]);

  return null;
}
