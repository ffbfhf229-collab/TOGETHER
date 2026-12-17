/** Browser-side API helpers. */
import type { MediaItem } from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

type Init = { method?: string; body?: unknown; signal?: AbortSignal };

export async function api<T = unknown>(path: string, init: Init = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  const form = init.body instanceof FormData ? init.body : null;
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (hasBody ? "POST" : "GET"),
      headers: hasBody && !form ? { "Content-Type": "application/json" } : undefined,
      body: form ?? (hasBody ? JSON.stringify(init.body) : undefined),
      signal: init.signal,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "network", "You seem to be offline. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(res.status, err?.code ?? "error", err?.message ?? `Request failed (${res.status}).`, err?.fields);
  }
  return data as T;
}

export const fetcher = <T,>(url: string) => api<T>(url);

export type Uploaded = MediaItem & { size: number };

/** Uploads a file with progress (0–1). */
export function uploadFile(file: File, purpose: string, onProgress?: (p: number) => void, extra: Record<string, string> = {}): Promise<Uploaded> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/uploads");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      const body = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300 && body?.media) resolve(body.media as Uploaded);
      else reject(new ApiError(xhr.status, body?.error?.code ?? "upload", body?.error?.message ?? "Upload failed.", body?.error?.fields));
    };
    xhr.onerror = () => reject(new ApiError(0, "network", "Upload failed. Check your connection."));
    const fd = new FormData();
    fd.set("purpose", purpose);
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    fd.set("file", file);
    xhr.send(fd);
  });
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}
