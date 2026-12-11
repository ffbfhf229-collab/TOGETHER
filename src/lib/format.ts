const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });

export function timeAgo(iso: string | Date, now = Date.now()): string {
  const t = typeof iso === "string" ? new Date(iso).getTime() : iso.getTime();
  const s = Math.round((t - now) / 1000);
  const a = Math.abs(s);
  if (a < 45) return "now";
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (a < 7 * 86400) return rtf.format(Math.round(s / 86400), "day");
  const d = new Date(t);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

export function compact(n: number): string {
  if (n < 1000) return String(n);
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function dateTime(iso: string, opts: Intl.DateTimeFormatOptions = {}) {
  return new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", ...opts });
}

export function dateOnly(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${compact(n)} ${n === 1 ? one : many}`;
}

/** A stable hue for avatar fallbacks. */
export function hueOf(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h % 360;
}

/** "2026-12-07T18:30" for <input type="datetime-local"> in local time. */
export function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Generated cover for anything without a photo: a deep, muted tone with one soft light. */
export function tonalCover(hue: number) {
  return `radial-gradient(120% 140% at 85% 0%, hsl(${(hue + 40) % 360} 55% 45% / 0.7), transparent 60%), linear-gradient(160deg, hsl(${hue} 42% 32%), hsl(${(hue + 28) % 360} 45% 14%))`;
}

/** Generated tile (community icons and the like): a tint of the hue on the current surface. */
export function tonalTile(hue: number) {
  return { background: `color-mix(in srgb, hsl(${hue} 65% 55%) 18%, var(--surface-2))`, color: `hsl(${hue} 60% 58%)` };
}
