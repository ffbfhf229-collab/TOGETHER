"use client";
import useSWR, { type SWRConfiguration } from "swr";

/** Browser-side helpers. The CSRF token comes from the server-rendered console layout. */
let csrf = "";
export const setCsrf = (t: string) => {
  csrf = t;
};

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  /** Extra details the server sent (attemptsLeft, retryAfter, …). */
  extra: Record<string, unknown>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.extra = extra;
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

/** `file` sends one file as the raw request body (the image upload routes); everything else is JSON. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; file?: Blob; background?: boolean } = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined && !init.file ? "GET" : "POST");
  const headers: Record<string, string> = { accept: "application/json" };
  if (init.file) headers["content-type"] = init.file.type || "application/octet-stream";
  else if (init.body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET") headers["x-csrf-token"] = csrf;
  if (init.background) headers["x-admin-background"] = "1";
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: init.file ?? (init.body === undefined ? undefined : JSON.stringify(init.body)), credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiError(0, "network", "The admin server could not be reached.");
  }
  const data = (await res.json().catch(() => null)) as { error?: { code: string; message: string; fields?: Record<string, string> } & Record<string, unknown> } | null;
  if (!res.ok) {
    if (res.status === 401 && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, data?.error?.code ?? "error", data?.error?.message ?? `Request failed (${res.status}).`, data?.error?.fields, data?.error ?? {});
  }
  return data as T;
}

export function useApi<T>(path: string | null, opts: SWRConfiguration = {}) {
  return useSWR<T, ApiError>(path, (p: string) => api<T>(p), { revalidateOnFocus: false, keepPreviousData: true, ...opts });
}

export const qs = (params: Record<string, string | number | undefined | null>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
};

// ------------------------------------------------------------------ formatting
const LOCALE = "en-GB";
const ZERO_DECIMAL = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);

export function money(minor: number | null | undefined, currency = "eur", opts: { compact?: boolean } = {}) {
  if (minor === null || minor === undefined) return "—";
  const cur = currency.toLowerCase();
  const value = ZERO_DECIMAL.has(cur) ? minor : minor / 100;
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: cur.toUpperCase(),
    notation: opts.compact ? "compact" : "standard",
    maximumFractionDigits: opts.compact ? 1 : undefined,
  }).format(value);
}

export const int = (n: number | null | undefined) => (n === null || n === undefined ? "—" : new Intl.NumberFormat(LOCALE).format(n));
export const compact = (n: number) => new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 1 }).format(n);
export const pct = (n: number) => `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(n)}%`;

export function date(v: string | Date | null | undefined, withTime = false) {
  if (!v) return "—";
  const d = typeof v === "string" ? new Date(v) : v;
  return new Intl.DateTimeFormat(LOCALE, withTime ? { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "short", year: "numeric" }).format(d);
}

export function ago(v: string | Date | null | undefined) {
  if (!v) return "never";
  const ms = Date.now() - (typeof v === "string" ? Date.parse(v) : v.getTime());
  const s = Math.round(ms / 1000);
  if (s < 0) return "in the future";
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return date(v);
}

export function until(v: string | null | undefined) {
  if (!v) return "";
  const ms = Date.parse(v) - Date.now();
  if (ms <= 0) return "ended";
  const h = Math.round(ms / 3_600_000);
  if (h < 48) return `${h} h left`;
  return `${Math.round(h / 24)} d left`;
}

export const dayLabel = (key: string) => {
  // key: YYYY-MM-DD or YYYY-MM
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return new Intl.DateTimeFormat(LOCALE, d ? { day: "numeric", month: "short", timeZone: "UTC" } : { month: "short", year: "2-digit", timeZone: "UTC" }).format(dt);
};

export const bytes = (n: number | null | undefined) => {
  if (n === null || n === undefined) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
};

export const initials = (name: string | null | undefined) =>
  (name || "?")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";
