"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { Earth } from "./earth";

export type GlobeMode = "idle" | "searching" | "matched";

const N = 2600;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const TILT = 0.38;

/** Smooth pseudo-continents on the unit sphere (no map data needed). */
function landAt(x: number, y: number, z: number) {
  const n =
    Math.sin(x * 2.1 + 1.3) * Math.cos(y * 2.7 - 0.4) +
    Math.sin(z * 1.9 + y * 1.3 + 2.1) * 0.8 +
    Math.sin(x * 4.3 + z * 3.7) * 0.35 +
    Math.cos(y * 5.1 - x * 2.2) * 0.25;
  return n > 0.32 && Math.abs(y) < 0.93;
}

function prefersReducedMotion() {
  const m = document.documentElement.dataset.motion;
  if (m === "reduced") return true;
  if (m === "full") return false;
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function readAccent() {
  return getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#5a14fb";
}

const noopSubscribe = () => () => {};
const canUseWebGL = () => {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && c.getContext("webgl"));
  } catch {
    return false;
  }
};

/**
 * The Planet: a lit WebGL planet where the browser supports it, otherwise the
 * lightweight dotted canvas below (also used if the GPU context is lost).
 */
export function Globe({ mode, className }: { mode: GlobeMode; className?: string }) {
  const webgl = useSyncExternalStore(noopSubscribe, canUseWebGL, () => false);
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  if (webgl && !failed) return <Earth mode={mode} className={className} onFail={fail} />;
  return <DottedGlobe mode={mode} className={className} />;
}

/**
 * A rotating dotted planet drawn on a canvas. Spins faster while searching
 * and sends out "signals" from random places; pulses on a match. Pauses when
 * off screen or in a background tab; stays still with reduced motion.
 */
export function DottedGlobe({ mode, className }: { mode: GlobeMode; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef<GlobeMode>(mode);
  const matchedAt = useRef(0);

  useEffect(() => {
    if (mode === "matched" && modeRef.current !== "matched") matchedAt.current = performance.now();
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;

    const pts = new Float32Array(N * 3);
    const land = new Uint8Array(N);
    const landIdx: number[] = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = i * GOLDEN;
      const x = Math.cos(th) * r;
      const z = Math.sin(th) * r;
      pts[i * 3] = x;
      pts[i * 3 + 1] = y;
      pts[i * 3 + 2] = z;
      if (landAt(x, y, z)) {
        land[i] = 1;
        landIdx.push(i);
      }
    }
    const stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + 0.3, a: Math.random() * 0.6 + 0.2, p: Math.random() * 6 }));
    const pings: { i: number; t0: number }[] = [];

    let accent = readAccent();
    const onAppearance = () => {
      accent = readAccent();
    };
    window.addEventListener("tg-appearance-change", onAppearance);

    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      const rect = el.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = rect.width;
      h = rect.height;
      el.width = Math.max(1, Math.round(w * dpr));
      el.height = Math.max(1, Math.round(h * dpr));
    };
    resize();
    // Resizing clears the canvas: always draw again (the loop may be paused
    // with reduced motion). The callback runs after setup, once schedule exists.
    const ro = new ResizeObserver(() => {
      resize();
      schedule();
    });
    ro.observe(el);

    let visible = true;
    const io = new IntersectionObserver((e) => {
      visible = !!e[0]?.isIntersecting;
      if (visible) schedule();
    });
    io.observe(el);

    let rot = 0.6;
    let speed = 0.12;
    let last = performance.now();
    let lastPing = 0;
    let raf = 0;
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    function project(i: number, cr: number, sr: number) {
      const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
      const x1 = x * cr - z * sr;
      const z1 = x * sr + z * cr;
      const y2 = y * Math.cos(TILT) - z1 * Math.sin(TILT);
      const z2 = y * Math.sin(TILT) + z1 * Math.cos(TILT);
      return [x1, y2, z2] as const;
    }

    function frame(now: number) {
      raf = 0;
      const reduced = prefersReducedMotion();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const m = modeRef.current;
      const target = m === "searching" ? 0.85 : m === "matched" ? 0.22 : 0.1;
      speed += (target - speed) * Math.min(1, dt * 2.5);
      if (!reduced) rot += speed * dt;

      const c = ctx!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const R = Math.min(w, h) * 0.34;

      // Stars
      for (const s of stars) {
        const tw = reduced ? 1 : 0.65 + 0.35 * Math.sin(now / 900 + s.p);
        c.globalAlpha = s.a * tw;
        c.fillStyle = "#ffffff";
        c.fillRect(s.x * w, s.y * h, s.r, s.r);
      }

      // Atmosphere glow
      c.globalAlpha = 1;
      const glow = c.createRadialGradient(cx, cy, R * 0.85, cx, cy, R * 1.6);
      glow.addColorStop(0, accent);
      glow.addColorStop(1, "transparent");
      c.globalAlpha = m === "searching" ? 0.55 : 0.4;
      c.fillStyle = glow;
      c.beginPath();
      c.arc(cx, cy, R * 1.6, 0, Math.PI * 2);
      c.fill();

      // Body
      c.globalAlpha = 1;
      const body = c.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
      body.addColorStop(0, "#1b3f8f");
      body.addColorStop(0.55, "#0a1a42");
      body.addColorStop(1, "#02040c");
      c.fillStyle = body;
      c.beginPath();
      c.arc(cx, cy, R, 0, Math.PI * 2);
      c.fill();

      // Dots
      const cr = Math.cos(rot);
      const sr = Math.sin(rot);
      const dot = Math.max(1, R / 150);
      for (let i = 0; i < N; i++) {
        const [x, y, z] = project(i, cr, sr);
        if (z < 0.02) continue;
        const light = Math.max(0, -0.45 * x + 0.5 * y + 0.74 * z);
        const sx = cx + x * R;
        const sy = cy - y * R;
        if (land[i]) {
          c.globalAlpha = 0.28 + 0.72 * light;
          c.fillStyle = "#a9d4ff";
          const s = dot * (1.25 + 0.5 * z);
          c.fillRect(sx - s / 2, sy - s / 2, s, s);
        } else if (i % 3 === 0) {
          c.globalAlpha = 0.05 + 0.18 * light;
          c.fillStyle = accent;
          c.fillRect(sx - dot / 2, sy - dot / 2, dot * 0.9, dot * 0.9);
        }
      }

      // Rim light
      c.globalAlpha = 0.9;
      const rim = c.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.02);
      rim.addColorStop(0, "transparent");
      rim.addColorStop(1, "rgba(170, 210, 255, 0.55)");
      c.fillStyle = rim;
      c.beginPath();
      c.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
      c.fill();

      // Search signals
      if (m === "searching" && !reduced && now - lastPing > 260 && landIdx.length) {
        lastPing = now;
        pings.push({ i: landIdx[(Math.random() * landIdx.length) | 0], t0: now });
      }
      for (let k = pings.length - 1; k >= 0; k--) {
        const p = pings[k];
        const age = (now - p.t0) / 1600;
        if (age >= 1) {
          pings.splice(k, 1);
          continue;
        }
        const [x, y, z] = project(p.i, cr, sr);
        if (z < 0.1) continue;
        const sx = cx + x * R;
        const sy = cy - y * R;
        c.globalAlpha = (1 - age) * 0.9;
        c.strokeStyle = accent;
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(sx, sy, 2 + age * R * 0.12, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = "#ffffff";
        c.fillRect(sx - 1.5, sy - 1.5, 3, 3);
      }

      // Orbit with a scanning satellite
      c.save();
      c.translate(cx, cy);
      c.rotate(-0.42);
      c.globalAlpha = m === "searching" ? 0.75 : 0.35;
      c.strokeStyle = "rgba(255,255,255,0.8)";
      c.lineWidth = 1.2;
      c.beginPath();
      c.ellipse(0, 0, R * 1.45, R * 0.36, 0, 0, Math.PI * 2);
      c.stroke();
      const a = reduced ? 0.9 : now / (m === "searching" ? 700 : 2600);
      const ox = Math.cos(a) * R * 1.45;
      const oy = Math.sin(a) * R * 0.36;
      const front = Math.sin(a) > -0.2;
      if (front || Math.hypot(ox, oy) > R) {
        c.globalAlpha = 1;
        c.fillStyle = "#ffffff";
        c.shadowColor = accent;
        c.shadowBlur = 14;
        c.beginPath();
        c.arc(ox, oy, Math.max(3, R * 0.035), 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
      }
      c.restore();

      // Match pulse
      if (m === "matched") {
        const t = ((now - matchedAt.current) % 2200) / 2200;
        c.globalAlpha = (1 - t) * 0.7;
        c.strokeStyle = accent;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(cx, cy, R * (1.05 + t * 0.5), 0, Math.PI * 2);
        c.stroke();
      }
      c.globalAlpha = 1;

      if (visible && !document.hidden && !reduced) schedule();
    }

    const onVis = () => {
      if (!document.hidden) {
        last = performance.now();
        schedule();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    const onMotion = () => schedule();
    window.addEventListener("tg-appearance-change", onMotion);
    window.addEventListener("tg-globe-kick", onMotion);
    schedule();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("tg-appearance-change", onAppearance);
      window.removeEventListener("tg-appearance-change", onMotion);
      window.removeEventListener("tg-globe-kick", onMotion);
    };
  }, []);

  // Keep drawing when the mode changes (reduced motion stops the loop when idle).
  useEffect(() => {
    window.dispatchEvent(new Event("tg-globe-kick"));
  }, [mode]);

  return <canvas ref={canvas} aria-hidden className={cn("block h-full w-full", className)} />;
}
