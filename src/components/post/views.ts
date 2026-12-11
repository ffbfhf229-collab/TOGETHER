/** Batches "seen" posts and reports them so the feed doesn't repeat itself. */
const queue = new Set<string>();
const seen = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  if (!queue.size) return;
  const ids = Array.from(queue).slice(0, 30);
  ids.forEach((i) => queue.delete(i));
  fetch("/api/posts/views", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
    credentials: "same-origin",
    keepalive: true,
  }).catch(() => null);
  if (queue.size) schedule();
}

function schedule() {
  if (!timer) timer = setTimeout(flush, 4000);
}

export function trackView(id: string) {
  if (seen.has(id)) return;
  seen.add(id);
  queue.add(id);
  schedule();
}

if (typeof window !== "undefined") window.addEventListener("pagehide", flush);
