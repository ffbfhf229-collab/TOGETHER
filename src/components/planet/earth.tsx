"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import type { GlobeMode } from "./globe";

/*
 * A lit planet rendered with WebGL (no libraries, no textures to download).
 *
 * One full-screen triangle; the fragment shader intersects each pixel's ray
 * with a sphere and shades it: procedural continents (simplex-noise fBm),
 * oceans with a sun glint, drifting clouds, a soft day/night terminator, an
 * atmosphere rim and a starfield. Markers and arcs (your signal, the match)
 * are drawn on a 2D canvas on top with the same projection.
 *
 * What it shows is honest: while searching, a scan sweeps the planet from
 * your beacon; a second beacon and an arc only appear for a real match. No
 * dots pretend to be other people online.
 *
 * Costs: the pixel ratio is capped at 1.5, idle frames are limited to ~30 fps,
 * drawing stops off screen and in background tabs, and with reduced motion a
 * single still frame is drawn (redrawn only when you drag the planet).
 */

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes;
uniform float uTime;
uniform float uRot;
uniform float uTilt;
uniform float uRadius;
uniform vec2 uCenter;
uniform vec3 uAccent;
uniform float uScan;
uniform float uScanY;
uniform float uMotion;

// Simplex noise (Ashima Arts / Stefan Gustavson, MIT licence)
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float fbm(vec3 p) {
  float f = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    f += a * snoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return f;
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  float m = min(uRes.x, uRes.y);
  vec2 p = (gl_FragCoord.xy - uCenter) / (0.5 * m);
  float r = uRadius * 2.0;
  float d2 = dot(p, p);
  vec3 L = normalize(vec3(-0.55, 0.4, 0.75));
  vec3 sky = mix(vec3(0.35, 0.62, 1.0), uAccent, 0.35);
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  if (d2 < r * r) {
    vec3 n = vec3(p, sqrt(r * r - d2)) / r;
    // view space -> planet space: undo the tilt (x axis), then the spin (y axis)
    float ct = cos(uTilt), st = sin(uTilt);
    vec3 a = vec3(n.x, n.y * ct + n.z * st, -n.y * st + n.z * ct);
    float cr = cos(uRot), sr = sin(uRot);
    vec3 o = vec3(a.x * cr + a.z * sr, a.y, -a.x * sr + a.z * cr);

    float h = fbm(o * 1.25 + vec3(4.0, 1.0, 7.0));
    float land = smoothstep(0.1, 0.14, h);
    float coast = smoothstep(0.0, 0.1, h) * (1.0 - land);
    float lat = abs(o.y);

    vec3 ocean = mix(vec3(0.012, 0.05, 0.14), vec3(0.03, 0.2, 0.36), coast);
    float relief = clamp((h - 0.14) * 2.4, 0.0, 1.0);
    vec3 green = mix(vec3(0.11, 0.27, 0.12), vec3(0.24, 0.33, 0.16), relief);
    vec3 dry = vec3(0.52, 0.43, 0.27);
    float desert = smoothstep(0.55, 0.85, snoise(o * 2.3 + 11.0) * 0.5 + 0.5) * (1.0 - smoothstep(0.25, 0.55, lat));
    vec3 ground = mix(green, dry, max(desert, relief * 0.6));
    float ice = smoothstep(0.94, 0.985, lat + snoise(o * 4.0) * 0.03);
    vec3 surface = mix(ocean, ground, land);
    surface = mix(surface, vec3(0.86, 0.9, 0.95), ice);

    float diff = dot(n, L);
    float day = smoothstep(-0.18, 0.3, diff);
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(n, H), 0.0), 90.0) * (1.0 - land) * (1.0 - ice) * 0.55;

    float cl = fbm(o * 3.2 + vec3(uTime * 0.012 * uMotion, 0.0, uTime * 0.006 * uMotion));
    float cloud = smoothstep(0.22, 0.62, cl) * 0.42;

    vec3 lit = surface * (0.06 + 0.95 * max(diff, 0.0)) + spec * vec3(1.0, 0.96, 0.85);
    lit = mix(lit, vec3(0.9) * (0.08 + 0.85 * max(diff, 0.0)), cloud);
    vec3 night = surface * 0.035 + vec3(0.004, 0.01, 0.03);
    col = mix(night, lit, day);

    float fres = pow(1.0 - n.z, 2.6);
    col += sky * fres * (0.2 + 0.8 * day) * 0.7;

    // the search scan: a soft band sweeping over the planet
    float band = exp(-pow((n.y - uScanY) / 0.055, 2.0)) * uScan;
    col += uAccent * band * (0.3 + 0.7 * day) * 0.6;

    // anti-aliased edge
    float edge = smoothstep(r, r - 2.0 / (0.5 * m), sqrt(d2));
    col *= edge;
    alpha = edge;
  }

  // atmosphere halo outside the sphere
  float dist = sqrt(d2) - r;
  if (dist > -0.01) {
    float glow = exp(-max(dist, 0.0) * 11.0 / r);
    vec2 dir = normalize(p + 1e-5);
    float side = 0.45 + 0.55 * max(dot(dir, normalize(L.xy)), 0.0);
    col += sky * glow * side * 0.55 * (1.0 + uScan * 0.5);
  }

  // stars
  if (d2 > r * r) {
    vec2 cell = floor(gl_FragCoord.xy / 3.0);
    float s = hash(cell);
    if (s > 0.9965) {
      float tw = 0.65 + 0.35 * sin(uTime * (1.0 + s * 3.0) * uMotion + s * 40.0);
      col += vec3(0.85, 0.9, 1.0) * (s - 0.9965) / 0.0035 * tw * 0.9;
    }
  }

  col = min(col, vec3(1.0));
  alpha = max(alpha, max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(col, alpha);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

/** Any CSS colour → [r, g, b] in 0–1. */
function cssColor(value: string): [number, number, number] {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return [0.18, 0.48, 1];
  c.fillStyle = "#5a14fb";
  c.fillStyle = value;
  const v = c.fillStyle;
  if (v.startsWith("#")) {
    const n = parseInt(v.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const m = v.match(/[\d.]+/g);
  return m ? [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255] : [0.18, 0.48, 1];
}

function reducedMotion() {
  const m = document.documentElement.dataset.motion;
  if (m === "reduced") return true;
  if (m === "full") return false;
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const BASE_TILT = 0.36;

export function Earth({ mode, className, onFail }: { mode: GlobeMode; className?: string; onFail: () => void }) {
  const glCanvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef<GlobeMode>(mode);
  const failRef = useRef(onFail);
  const changedAt = useRef(0);

  useEffect(() => {
    failRef.current = onFail;
  }, [onFail]);

  useEffect(() => {
    if (modeRef.current !== mode) changedAt.current = performance.now();
    modeRef.current = mode;
    window.dispatchEvent(new Event("tg-globe-kick"));
  }, [mode]);

  useEffect(() => {
    const el = glCanvas.current;
    const ov = overlay.current;
    if (!el || !ov) return;
    const gl = el.getContext("webgl", { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: "low-power", preserveDrawingBuffer: false });
    const ctx = ov.getContext("2d");
    if (!gl || !ctx) {
      failRef.current();
      return;
    }
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      failRef.current();
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      failRef.current();
      return;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const u = (name: string) => gl.getUniformLocation(prog, name);
    const U = {
      res: u("uRes"), time: u("uTime"), rot: u("uRot"), tilt: u("uTilt"), radius: u("uRadius"), center: u("uCenter"),
      accent: u("uAccent"), scan: u("uScan"), scanY: u("uScanY"), motion: u("uMotion"),
    };

    let accentCss = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#5a14fb";
    let accent = cssColor(accentCss);
    const onAppearance = () => {
      accentCss = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#5a14fb";
      accent = cssColor(accentCss);
      schedule();
    };
    window.addEventListener("tg-appearance-change", onAppearance);

    let w = 0, h = 0, dpr = 1;
    const resize = () => {
      const rect = el.getBoundingClientRect();
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = rect.width;
      h = rect.height;
      el.width = Math.max(1, Math.round(w * dpr));
      el.height = Math.max(1, Math.round(h * dpr));
      ov.width = el.width;
      ov.height = el.height;
      gl.viewport(0, 0, el.width, el.height);
    };
    resize();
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

    // Motion state
    let rot = 2.2;
    let tilt = BASE_TILT;
    let speed = 0.08;
    let radius = 0.34;
    let scan = 0;
    let dragging = false;
    let vel = 0;
    let lastX = 0, lastY = 0;
    let last = performance.now();
    let lastDraw = 0;
    let raf = 0;
    const t0 = performance.now();
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    // Drag to turn the planet (with a little inertia when motion is allowed).
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      vel = 0;
      el.setPointerCapture(e.pointerId);
      el.style.cursor = "grabbing";
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const k = 2.4 / Math.max(120, Math.min(w, h));
      rot -= dx * k;
      tilt = Math.max(-0.2, Math.min(0.9, tilt + dy * k));
      vel = -dx * k * 60;
      schedule();
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      el.style.cursor = "";
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      schedule();
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);

    const lost = (e: Event) => {
      e.preventDefault();
      failRef.current();
    };
    el.addEventListener("webglcontextlost", lost);

    const frame = (now: number) => {
      raf = 0;
      const reduced = reducedMotion();
      const m = modeRef.current;
      const animating = !reduced && visible && !document.hidden;
      // Idle: ~30 fps is plenty for a slow spin.
      if (animating && m === "idle" && !dragging && now - lastDraw < 32) {
        schedule();
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      lastDraw = now;

      const targetSpeed = m === "searching" ? 0.55 : m === "matched" ? 0.04 : 0.08;
      const targetRadius = m === "searching" ? 0.37 : m === "matched" ? 0.33 : 0.34;
      const targetScan = m === "searching" ? 1 : 0;
      const ease = reduced ? 1 : Math.min(1, dt * 2.2);
      speed += (targetSpeed - speed) * ease;
      radius += (targetRadius - radius) * ease;
      scan += (targetScan - scan) * ease;
      if (!dragging) {
        if (!reduced) {
          rot += speed * dt + vel * dt;
          vel *= Math.pow(0.04, dt);
          tilt += (BASE_TILT - tilt) * Math.min(1, dt * 0.8);
        }
      }
      const time = (now - t0) / 1000;
      const scanY = Math.sin(time * 1.1) * 0.85;
      const cx = w / 2;
      const cy = h / 2;

      gl.uniform2f(U.res, el.width, el.height);
      gl.uniform1f(U.time, time);
      gl.uniform1f(U.rot, rot);
      gl.uniform1f(U.tilt, tilt);
      gl.uniform1f(U.radius, radius);
      gl.uniform2f(U.center, cx * dpr, el.height - cy * dpr);
      gl.uniform3f(U.accent, accent[0], accent[1], accent[2]);
      gl.uniform1f(U.scan, reduced ? 0 : scan);
      gl.uniform1f(U.scanY, scanY);
      gl.uniform1f(U.motion, reduced ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      drawOverlay(time, m, reduced, cx, cy);

      if (animating || (dragging && !reduced)) schedule();
    };

    /** Your beacon, its signal while searching, and the arc to a real match. */
    const drawOverlay = (time: number, m: GlobeMode, reduced: boolean, cx: number, cy: number) => {
      const c = ctx!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      const R = Math.min(w, h) * radius;
      const you = { x: cx - R * 0.28, y: cy - R * 0.2 };
      const them = { x: cx + R * 0.42, y: cy + R * 0.16 };

      const beacon = (x: number, y: number, size: number) => {
        c.globalAlpha = 1;
        c.shadowColor = accentCss;
        c.shadowBlur = 12;
        c.fillStyle = "#ffffff";
        c.beginPath();
        c.arc(x, y, size, 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
        c.strokeStyle = accentCss;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, size + 2.5, 0, Math.PI * 2);
        c.stroke();
      };

      if (m === "searching" || m === "idle") {
        if (m === "searching" && !reduced) {
          for (let k = 0; k < 3; k++) {
            const t = ((time * 0.6 + k / 3) % 1);
            c.globalAlpha = (1 - t) * 0.8;
            c.strokeStyle = accentCss;
            c.lineWidth = 1.5;
            c.beginPath();
            c.arc(you.x, you.y, 6 + t * R * 0.55, 0, Math.PI * 2);
            c.stroke();
          }
        }
        beacon(you.x, you.y, Math.max(3, R * 0.025));
      }

      if (m === "matched") {
        const since = Math.min(1, (performance.now() - changedAt.current) / 1400);
        const prog = reduced ? 1 : 1 - Math.pow(1 - since, 3);
        // Arc bulging away from the planet's centre.
        const mx = (you.x + them.x) / 2;
        const my = (you.y + them.y) / 2;
        const nx = mx - cx;
        const ny = my - cy;
        const nl = Math.hypot(nx, ny) || 1;
        const lift = R * 0.55;
        const qx = mx + (nx / nl) * lift;
        const qy = my + (ny / nl) * lift - R * 0.25;
        const at = (t: number) => ({
          x: (1 - t) * (1 - t) * you.x + 2 * (1 - t) * t * qx + t * t * them.x,
          y: (1 - t) * (1 - t) * you.y + 2 * (1 - t) * t * qy + t * t * them.y,
        });
        c.globalAlpha = 0.95;
        c.strokeStyle = accentCss;
        c.lineWidth = 2;
        c.shadowColor = accentCss;
        c.shadowBlur = 10;
        c.beginPath();
        const steps = 48;
        for (let i = 0; i <= steps * prog; i++) {
          const p = at(i / steps);
          if (i === 0) c.moveTo(p.x, p.y);
          else c.lineTo(p.x, p.y);
        }
        c.stroke();
        c.shadowBlur = 0;
        if (!reduced && prog >= 1) {
          const p = at((time * 0.35) % 1);
          c.globalAlpha = 1;
          c.fillStyle = "#ffffff";
          c.beginPath();
          c.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
          c.fill();
        }
        beacon(you.x, you.y, Math.max(3, R * 0.025));
        if (prog > 0.95) beacon(them.x, them.y, Math.max(3, R * 0.025));
      }
      c.globalAlpha = 1;
    };

    const onVis = () => {
      if (!document.hidden) {
        last = performance.now();
        schedule();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    const kick = () => schedule();
    window.addEventListener("tg-globe-kick", kick);
    schedule();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("tg-appearance-change", onAppearance);
      window.removeEventListener("tg-globe-kick", kick);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("webglcontextlost", lost);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
    };
  }, []);

  return (
    <div className={cn("relative h-full w-full", className)}>
      <canvas
        ref={glCanvas}
        aria-hidden
        className="absolute inset-0 block h-full w-full cursor-grab touch-pan-y"
      />
      <canvas ref={overlay} aria-hidden className="pointer-events-none absolute inset-0 block h-full w-full" />
    </div>
  );
}
