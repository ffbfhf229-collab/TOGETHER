/** Pure validation shared with tests. No browser-supplied destination is accepted. */
export function adminDestination(raw, { production = false, appUrl = "" } = {}) {
  const loopback = (hostname) => ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  let app;
  try { app = new URL(appUrl); } catch { return null; }
  const value = raw?.trim() || (!production && loopback(app.hostname) ? "http://127.0.0.1:3100" : "");
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    if (url.origin === app.origin) return null;
    if (production && loopback(url.hostname)) return null;
    if (url.protocol !== "https:" && !(url.protocol === "http:" && !production && loopback(url.hostname))) return null;
    return `${url.origin}/`;
  } catch { return null; }
}
