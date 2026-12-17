import type { CSSProperties, ReactNode } from "react";
// Relative imports: TOGETHER ADMIN draws its previews with this same file.
import { cn } from "../../lib/cn";
import { libraryArt, type Cosmetic } from "../../lib/shop";

/**
 * Draws every cosmetic. The catalogue stores a preset name and colours; the
 * artwork itself is vector and lives here, so it stays sharp at any size.
 * Uploaded artwork (TOGETHER ADMIN → Shop) replaces the drawing with an image.
 *
 * Avatar pieces use a 160-unit square in which the picture is the circle with
 * radius 50 in the middle. Uploads follow the same proportions.
 */
export const AVATAR_ART_SCALE = 1.6;

type ArtProps = { c: string[]; still?: boolean };

const n = (v: number) => Number(v.toFixed(1));
/** Small deterministic generator: the server and the browser must draw the same picture. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
const polar = (r: number, deg: number, cx = 80, cy = 80) => [n(cx + r * Math.cos((deg * Math.PI) / 180)), n(cy + r * Math.sin((deg * Math.PI) / 180))] as const;
const arc = (r: number, from: number, to: number) => {
  const [x1, y1] = polar(r, from);
  const [x2, y2] = polar(r, to);
  return `M${x1} ${y1}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
};

// ─── Banners (1200 × 400) ────────────────────────────────────────────────

/** A closed, slightly irregular ring: one height line on a map. */
function contourRing(cx: number, cy: number, r: number, seed: number) {
  const rnd = random(seed);
  const wobble = Array.from({ length: 10 }, () => 0.86 + rnd() * 0.28);
  const pts = wobble.map((w, i) => {
    const a = (i / wobble.length) * Math.PI * 2;
    return [cx + Math.cos(a) * r * w * 1.45, cy + Math.sin(a) * r * w];
  });
  let d = "";
  pts.forEach((p, i) => {
    const next = pts[(i + 1) % pts.length];
    const mid = [(p[0] + next[0]) / 2, (p[1] + next[1]) / 2];
    d += i === 0 ? `M${n((pts[pts.length - 1][0] + p[0]) / 2)} ${n((pts[pts.length - 1][1] + p[1]) / 2)}` : "";
    d += `Q${n(p[0])} ${n(p[1])} ${n(mid[0])} ${n(mid[1])}`;
  });
  return `${d}Z`;
}

function Contour({ c }: ArtProps) {
  const rings = [
    { cx: 300, cy: 250, seed: 11, max: 11 },
    { cx: 890, cy: 130, seed: 29, max: 13 },
  ];
  return (
    <>
      <rect width="1200" height="400" fill={c[0]} />
      {rings.map((g) => Array.from({ length: g.max }, (_, i) => (
        <path key={`${g.seed}-${i}`} d={contourRing(g.cx, g.cy, 22 + i * 27, g.seed)} fill="none" stroke={i % 4 === 0 ? c[2] : c[1]} strokeWidth={i % 4 === 0 ? 2.6 : 1.5} opacity={i % 4 === 0 ? 0.85 : 0.75} />
      )))}
    </>
  );
}

function Halftone({ c }: ArtProps) {
  let near = "";
  let far = "";
  for (let y = 0; y < 15; y++) {
    for (let x = 0; x < 42; x++) {
      const px = x * 30 + (y % 2 ? 15 : 0);
      const py = y * 29;
      const d = Math.hypot(px - 820, (py - 330) * 1.15);
      const r = Math.max(0, Math.min(16.5, 17.5 - d / 34));
      if (r < 1.2) continue;
      const dot = `M${n(px - r)} ${py}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0`;
      if (d < 190) near += dot;
      else far += dot;
    }
  }
  return (
    <>
      <rect width="1200" height="400" fill={c[0]} />
      <path d={far} fill={c[1]} />
      <path d={near} fill={c[2]} />
    </>
  );
}

function Hills({ c }: ArtProps) {
  return (
    <>
      <rect width="1200" height="400" fill={c[0]} />
      <circle cx="880" cy="140" r="62" fill="#fff" opacity="0.72" />
      <path d="M0 250Q160 150 330 215T640 190T930 235T1200 170V400H0Z" fill={c[1]} />
      <path d="M0 310Q200 215 400 285T760 260T1200 300V400H0Z" fill={c[2]} />
      <path d="M0 360Q260 290 520 350T960 330T1200 365V400H0Z" fill={c[3] ?? c[2]} />
    </>
  );
}

function Windows({ c }: ArtProps) {
  const rnd = random(7);
  const houses: ReactNode[] = [];
  let x = 0;
  let i = 0;
  while (x < 1200) {
    const w = 86 + Math.round(rnd() * 70);
    const h = 170 + Math.round(rnd() * 170);
    const cols = Math.floor((w - 20) / 22);
    const rows = Math.floor((h - 24) / 30);
    let lit = "";
    let dark = "";
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const p = `M${x + 13 + k * 22} ${400 - h + 16 + r * 30}h11v16h-11z`;
      if (rnd() > 0.68) lit += p;
      else dark += p;
    }
    houses.push(
      <g key={i++}>
        <rect x={x} y={400 - h} width={w - 4} height={h} fill={c[1]} />
        <path d={dark} fill={c[0]} opacity="0.55" />
        <path d={lit} fill={c[2]} />
      </g>,
    );
    x += w;
  }
  return <><rect width="1200" height="400" fill={c[0]} />{houses}</>;
}

const wave = (y: number, amp: number) => {
  let d = `M0 ${y}`;
  for (let x = 0; x < 2400; x += 300) d += `q75 ${-amp} 150 0t150 0`;
  return `${d}V420H0Z`;
};
function Tide({ c }: ArtProps) {
  return (
    <>
      <rect width="1200" height="400" fill={c[0]} />
      <path className="cx-tide" style={{ animationDuration: "34s" }} d={wave(170, 60)} fill={c[1]} />
      <path className="cx-tide" style={{ animationDuration: "24s", animationDirection: "reverse" }} d={wave(245, 46)} fill={c[2]} />
      <path className="cx-tide" style={{ animationDuration: "17s" }} d={wave(325, 34)} fill={c[3] ?? c[2]} />
    </>
  );
}

function Signal({ c }: ArtProps) {
  return (
    <>
      <rect width="1200" height="400" fill={c[0]} />
      {[0, 1, 2, 3, 4].map((i) => (
        <circle key={i} className="cx-signal" style={{ animationDelay: `${i * -1.8}s`, ["--rest" as string]: 0.2 + i * 0.19 }} cx="840" cy="210" r="560" fill="none" stroke={c[1]} strokeWidth="10" />
      ))}
      <circle cx="840" cy="210" r="26" fill={c[1]} />
      <circle cx="840" cy="210" r="11" fill={c[2]} />
    </>
  );
}

function Aurora({ c }: ArtProps) {
  return (
    <>
      <rect width="1200" height="400" fill={c[0]} />
      <g className="cx-blur">
        <path className="cx-aurora" d="M-100 330Q120 60 340 210T760 120T1300 220L1300 310Q1000 190 780 260T360 330T-100 400Z" fill={c[1]} opacity="0.8" />
        <path className="cx-aurora" style={{ animationDelay: "-7s", animationDuration: "19s" }} d="M-100 240Q200 20 470 150T900 70T1300 120L1300 190Q980 130 840 190T420 240T-100 300Z" fill={c[2]} opacity="0.62" />
        <path className="cx-aurora" style={{ animationDelay: "-12s", animationDuration: "23s" }} d="M300 150Q560 -20 780 80T1300 20L1300 90Q1040 60 860 130T300 220Z" fill={c[3] ?? c[2]} opacity="0.55" />
      </g>
      <path d="M0 345L120 300L210 330L360 262L470 322L610 286L760 340L880 292L1010 335L1120 305L1200 330V400H0Z" fill="#03090d" />
    </>
  );
}

// ─── Avatar frames (behind the picture) ──────────────────────────────────

function DoubleFrame({ c }: ArtProps) {
  return <><circle cx="80" cy="80" r="53" fill="none" stroke={c[0]} strokeWidth="6" /><circle cx="80" cy="80" r="61.5" fill="none" stroke={c[1]} strokeWidth="3.5" /></>;
}
function StitchFrame({ c }: ArtProps) {
  return <><circle cx="80" cy="80" r="55" fill="none" stroke={c[0]} strokeWidth="13" /><circle cx="80" cy="80" r="56" fill="none" stroke={c[1]} strokeWidth="2.6" strokeDasharray="7 4.73" strokeLinecap="round" /></>;
}
function PetalFrame({ c }: ArtProps) {
  return <>{Array.from({ length: 12 }, (_, i) => <ellipse key={i} cx="80" cy="25" rx="12.5" ry="14" fill={i % 2 ? c[1] : c[0]} transform={`rotate(${i * 30} 80 80)`} />)}<circle cx="80" cy="80" r="53" fill={c[1]} /></>;
}
function OrbitFrame({ c }: ArtProps) {
  return (
    <g className="cx-spin" style={{ animationDuration: "26s" }}>
      <circle cx="80" cy="80" r="57" fill="none" stroke={c[0]} strokeWidth="4.5" strokeDasharray="15 8.87" strokeLinecap="round" />
      <circle cx="80" cy="23" r="7" fill={c[1]} />
      <circle cx="80" cy="137" r="4.5" fill={c[1]} />
    </g>
  );
}
function SpectrumFrame({ c }: ArtProps) {
  const step = 360 / c.length;
  return <>{c.map((color, i) => <path key={i} d={arc(56, i * step - 90, i * step - 90 + step - 11)} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" />)}</>;
}

// ─── Avatar decorations (in front of the picture) ────────────────────────

function Headphones({ c }: ArtProps) {
  return (
    <>
      <path d={arc(55, 188, 352)} fill="none" stroke={c[0]} strokeWidth="8" strokeLinecap="round" />
      {[0, 1].map((i) => (
        <g key={i} transform={i ? "translate(160 0) scale(-1 1)" : undefined}>
          <rect x="14" y="62" width="20" height="42" rx="10" fill={c[0]} />
          <rect x="28" y="67" width="10" height="32" rx="5" fill={c[1]} />
        </g>
      ))}
    </>
  );
}
function Ears({ c }: ArtProps) {
  return (
    <>
      {[0, 1].map((i) => (
        <g key={i} transform={i ? "translate(160 0) scale(-1 1)" : undefined}>
          <g className="cx-twitch" style={{ animationDelay: i ? "-1.2s" : "0s" }}>
            <path d="M33 56L28 13L68 33Z" fill={c[0]} stroke={c[0]} strokeWidth="7" strokeLinejoin="round" />
            <path d="M38 47L35 23L57 34Z" fill={c[1]} stroke={c[1]} strokeWidth="3" strokeLinejoin="round" />
          </g>
        </g>
      ))}
    </>
  );
}
function Sprout({ c }: ArtProps) {
  return (
    <g className="cx-sway">
      <path d="M80 37Q81 24 79 14" fill="none" stroke={c[0]} strokeWidth="4.5" strokeLinecap="round" />
      <path d="M79 17Q62 18 55 3Q74 -3 79 17Z" fill={c[1]} />
      <path d="M79 17Q84 -3 106 2Q101 20 79 17Z" fill={c[0]} />
    </g>
  );
}
function Comet({ c }: ArtProps) {
  return (
    <g className="cx-spin" style={{ animationDuration: "9s" }}>
      {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={arc(60, -62 - i * 15, -46 - i * 15)} fill="none" stroke={c[1]} strokeWidth={n(6 - i * 0.9)} opacity={n(0.8 - i * 0.13)} />)}
      <circle cx={polar(60, -44)[0]} cy={polar(60, -44)[1]} r="8" fill={c[0]} />
    </g>
  );
}
function Crown({ c }: ArtProps) {
  return (
    <g transform="rotate(-9 80 30)">
      <path d="M48 40L44 10L63 24L80 3L97 24L116 10L112 40Z" fill={c[0]} stroke={c[0]} strokeWidth="4" strokeLinejoin="round" />
      <path d="M63 24L63 40H48L44 10ZM97 24L97 40H80V3Z" fill={c[1]} opacity="0.75" />
      <path d="M48 36H112V43Q80 49 48 43Z" fill={c[1]} />
    </g>
  );
}

// ─── Profile backgrounds ─────────────────────────────────────────────────

const backgrounds: Record<string, (c: string[]) => CSSProperties> = {
  dots: (c) => ({ backgroundImage: `radial-gradient(color-mix(in srgb, ${c[0]} 62%, transparent) 1.3px, transparent 1.6px)`, backgroundSize: "20px 20px" }),
  blueprint: (c) => ({
    backgroundColor: c[0],
    backgroundImage: [1, 0].map((v) => `linear-gradient(${v ? "90deg" : "0deg"}, color-mix(in srgb, ${c[1]} 42%, transparent) 1px, transparent 1px)`).concat([1, 0].map((v) => `linear-gradient(${v ? "90deg" : "0deg"}, color-mix(in srgb, ${c[1]} 17%, transparent) 1px, transparent 1px)`)).join(","),
    backgroundSize: "110px 110px, 110px 110px, 22px 22px, 22px 22px",
  }),
  glow: (c) => ({ backgroundImage: `radial-gradient(60% 70% at 0% 0%, color-mix(in srgb, ${c[0]} 62%, transparent), transparent 70%), radial-gradient(60% 70% at 100% 100%, color-mix(in srgb, ${c[1]} 52%, transparent), transparent 70%)` }),
  stars: (c) => ({ backgroundImage: `linear-gradient(180deg, ${c[0]}, ${c[1]})` }),
};

function Stars({ c }: ArtProps) {
  const rnd = random(41);
  return (
    <svg className="absolute inset-0 size-full" aria-hidden>
      {Array.from({ length: 90 }, (_, i) => (
        <circle key={i} className={i % 5 === 0 ? "cx-twinkle" : undefined} style={i % 5 === 0 ? { animationDelay: `${-n(rnd() * 6)}s` } : undefined} cx={`${n(rnd() * 100)}%`} cy={`${n(rnd() * 100)}%`} r={n(0.5 + rnd() * rnd() * 1.9)} fill={c[2] ?? "#fff"} opacity={n(0.4 + rnd() * 0.6)} />
      ))}
    </svg>
  );
}

// ─── Profile effects ─────────────────────────────────────────────────────

function Particles({ preset, c }: { preset: string; c: string[] }) {
  const rnd = random(preset === "snow" ? 5 : preset === "confetti" ? 17 : 23);
  const count = preset === "snow" ? 30 : preset === "confetti" ? 26 : 14;
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const size = preset === "snow" ? 3 + rnd() * 4 : preset === "confetti" ? 6 + rnd() * 5 : 4 + rnd() * 3;
        const time = preset === "fireflies" ? 8 + rnd() * 8 : 9 + rnd() * 9;
        const color = c[i % c.length];
        return (
          <span
            key={i}
            className={cn("cx-bit", `cx-${preset}`)}
            style={{
              left: `${n(rnd() * 100)}%`,
              ["--rest" as string]: `${n(rnd() * 92)}%`,
              width: n(size),
              height: n(preset === "confetti" ? size * 0.55 : size),
              background: color,
              color,
              animationDuration: `${n(time)}s`,
              animationDelay: `${-n(rnd() * time)}s`,
              ["--drift" as string]: `${n((rnd() - 0.5) * 80)}px`,
            }}
          />
        );
      })}
    </>
  );
}

const BANNERS: Record<string, (p: ArtProps) => ReactNode> = { contour: Contour, halftone: Halftone, hills: Hills, windows: Windows, tide: Tide, signal: Signal, aurora: Aurora };
const FRAMES: Record<string, (p: ArtProps) => ReactNode> = { double: DoubleFrame, stitch: StitchFrame, petal: PetalFrame, orbit: OrbitFrame, spectrum: SpectrumFrame };
const DECORATIONS: Record<string, (p: ArtProps) => ReactNode> = { headphones: Headphones, ears: Ears, sprout: Sprout, comet: Comet, crown: Crown };
const EFFECTS = ["fireflies", "snow", "confetti"];
const NAMEPLATES = ["marker", "ribbon", "ember", "woven"];

/** The presets the app can draw, by kind. TOGETHER ADMIN offers exactly these. */
export const PRESETS = {
  banner: ["contour", "halftone", "hills", "windows"],
  animated_banner: ["tide", "signal", "aurora"],
  avatar_frame: Object.keys(FRAMES),
  avatar_decoration: Object.keys(DECORATIONS),
  profile_background: Object.keys(backgrounds),
  profile_effect: EFFECTS,
  nameplate: NAMEPLATES,
} as const;

const FALLBACK = ["#5a14fb", "#15161a", "#dac1fc", "#8f97a4"];
const colorsOf = (x: Cosmetic) => {
  const given = x.design.colors ?? [];
  return given.length >= 4 ? given : [...given, ...FALLBACK.slice(given.length)];
};

const Picture = ({ src, srcSet, sizes, className, priority }: { src: string; srcSet?: string; sizes?: string; className?: string; priority?: boolean }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src={src} srcSet={srcSet} sizes={srcSet ? sizes : undefined} alt="" aria-hidden draggable={false} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined} decoding="async" className={cn("pointer-events-none absolute inset-0 size-full", className)} />
);

/** Fills its (positioned) parent with a banner. */
/** `sizes` tells the browser how wide the banner is drawn, so phones get a small copy. */
export function BannerArt({ item, className, sizes = "(min-width: 1024px) 960px, 100vw", priority }: { item: Cosmetic; className?: string; sizes?: string; priority?: boolean }) {
  const own = libraryArt(item.design);
  if (own && item.assetUrl === own.src) return <Picture src={own.src} srcSet={own.srcSet} sizes={sizes} priority={priority} className={cn("object-cover", className)} />;
  if (item.assetUrl) return <Picture src={item.assetUrl} className={cn("object-cover", className)} />;
  const Art = BANNERS[item.design.preset ?? ""];
  if (!Art) return null;
  return <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice" aria-hidden className={cn("absolute inset-0 size-full", className)}><Art c={colorsOf(item)} /></svg>;
}

/** One layer of avatar artwork, centred on the picture and 1.6 times its size. */
export function AvatarArt({ item, className }: { item: Cosmetic; className?: string }) {
  const place = cn("pointer-events-none absolute -inset-[30%] size-[160%] max-w-none overflow-visible", className);
  if (item.assetUrl) return <Picture src={item.assetUrl} className={cn(place, "object-contain")} />;
  const Art = (item.kind === "avatar_frame" ? FRAMES : DECORATIONS)[item.design.preset ?? ""];
  if (!Art) return null;
  return <svg viewBox="0 0 160 160" aria-hidden className={place}><Art c={colorsOf(item)} /></svg>;
}

const DARK_BACKGROUNDS = ["blueprint", "stars"];
/** Theme class for text on a background: dark artwork needs light text. Empty when it follows the page. */
export function toneOf(item?: Cosmetic | null) {
  if (!item) return "";
  const tone = item.assetUrl ? item.design.tone ?? "dark" : DARK_BACKGROUNDS.includes(item.design.preset ?? "") ? "dark" : null;
  return tone ? `${tone} text-fg` : "";
}

/** Fills its (positioned) parent with a profile background. */
export function BackgroundArt({ item, className }: { item: Cosmetic; className?: string }) {
  if (item.assetUrl) return <Picture src={item.assetUrl} className={cn("object-cover", className)} />;
  const style = backgrounds[item.design.preset ?? ""];
  if (!style) return null;
  const c = colorsOf(item);
  return <div aria-hidden className={cn("absolute inset-0", className)} style={style(c)}>{item.design.preset === "stars" && <Stars c={c} />}</div>;
}

/** Slow particles over its (positioned) parent. Standing still under reduced motion. */
export function EffectArt({ item, className }: { item: Cosmetic; className?: string }) {
  if (item.assetUrl) return <Picture src={item.assetUrl} className={cn("object-cover", className)} />;
  if (!EFFECTS.includes(item.design.preset ?? "")) return null;
  // Exactly the colours from the catalogue: a filler colour would show up as stray particles.
  return <div aria-hidden className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)}><Particles preset={item.design.preset!} c={item.design.colors?.length ? item.design.colors : FALLBACK} /></div>;
}

/** A name on its nameplate. Without one, just the name. */
export function Nameplate({ item, children, className }: { item?: Cosmetic | null; children: ReactNode; className?: string }) {
  if (!item) return <span className={className}>{children}</span>;
  if (item.assetUrl) return <span className={cn("cx-plate cx-plate-image", className)} style={{ backgroundImage: `url("${item.assetUrl}")` }}>{children}</span>;
  const preset = item.design.preset ?? "";
  if (!NAMEPLATES.includes(preset)) return <span className={className}>{children}</span>;
  const c = colorsOf(item);
  return <span className={cn("cx-plate", `cx-plate-${preset}`, className)} style={{ ["--c0" as string]: c[0], ["--c1" as string]: c[1] }}>{children}</span>;
}
