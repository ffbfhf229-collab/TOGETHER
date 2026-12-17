/**
 * Optional language-model provider for TOGETHER AI (OpenAI-compatible chat completions API).
 *
 * Off unless every variable is set, so no paid API is ever called by default:
 *   AI_PROVIDER=openai_compatible
 *   AI_BASE_URL=https://…/v1        (https only; http only for localhost outside production)
 *   AI_API_KEY=…                     (server-side only, never sent to the browser)
 *   AI_MODEL=…
 * Without them TOGETHER AI answers with its built-in guide, which only uses TOGETHER's own data.
 *
 * Kept free of "server-only" so the unit tests can drive it against a local fake server.
 */

export type LlmConfig = { baseUrl: string; apiKey: string; model: string; name: string };
export type LlmMessage = { role: "system" | "user" | "assistant"; content: string };

export function llmConfig(env: Record<string, string | undefined> = process.env): LlmConfig | null {
  if (env.AI_PROVIDER !== "openai_compatible") return null;
  const baseUrl = env.AI_BASE_URL?.trim().replace(/\/+$/, "");
  const apiKey = env.AI_API_KEY?.trim();
  const model = env.AI_MODEL?.trim();
  if (!baseUrl || !apiKey || !model) return null;
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local && env.NODE_ENV !== "production")) return null;
  return { baseUrl, apiKey, model, name: model.slice(0, 60) };
}

/**
 * Streams the reply as text pieces. Throws on HTTP errors and when the provider is silent for
 * too long; the caller turns that into a friendly error and never invents an answer.
 */
export async function* streamLlm(cfg: LlmConfig, messages: LlmMessage[], opts: { signal?: AbortSignal; maxTokens?: number; timeoutMs?: number } = {}): AsyncGenerator<string> {
  const ctl = new AbortController();
  const timeout = opts.timeoutMs ?? 30_000;
  let timer = setTimeout(() => ctl.abort(), timeout);
  const onAbort = () => ctl.abort();
  opts.signal?.addEventListener("abort", onAbort);
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.model, messages, stream: true, max_tokens: opts.maxTokens ?? 600, temperature: 0.4 }),
      signal: ctl.signal,
      redirect: "error",
    });
    if (!res.ok || !res.body) throw new Error(`provider_http_${res.status}`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      clearTimeout(timer);
      timer = setTimeout(() => ctl.abort(), timeout);
      buf += value;
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        let piece = "";
        try {
          piece = JSON.parse(data)?.choices?.[0]?.delta?.content ?? "";
        } catch {
          continue;
        }
        if (typeof piece !== "string" || !piece) continue;
        total += piece.length;
        if (total > 8000) return;
        yield piece;
      }
    }
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
