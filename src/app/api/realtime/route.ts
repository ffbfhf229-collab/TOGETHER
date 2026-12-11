import type { NextRequest } from "next/server";
import { z } from "zod";
import { loadSession, SESSION_COOKIE } from "@/server/auth";
import { asUser } from "@/server/db";
import { subscribe, type RealtimeEvent } from "@/server/realtime";

export const dynamic = "force-dynamic";

/**
 * Server-Sent Events. Without parameters: the member's personal stream
 * (notifications, new messages, voice signalling). With ?conversation=<id>:
 * also every event of that conversation, after checking read access.
 */
export async function GET(req: NextRequest) {
  const user = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) return new Response("Unauthorized", { status: 401 });
  const conv = req.nextUrl.searchParams.get("conversation");
  const topics: string[] = [];
  if (conv) {
    if (!z.uuid().safeParse(conv).success) return new Response("Bad request", { status: 400 });
    const [ok] = await asUser(user.id, (tx) => tx`select app.can_read_conversation(${conv}) as ok`);
    if (!ok?.ok) return new Response("Forbidden", { status: 403 });
    topics.push(`conv:${conv}`);
  }
  const channel = req.nextUrl.searchParams.get("voice");
  if (channel) {
    if (!z.uuid().safeParse(channel).success) return new Response("Bad request", { status: 400 });
    // NOTIFY topics bypass RLS: authorize the room before attaching a listener.
    // Knowing a channel ID must never expose another community's live activity.
    if (user.needsGuardian) return new Response("Forbidden", { status: 403 });
    const [room] = await asUser(user.id, (tx) => tx`
      select ch.id from public.community_channels ch
      join public.communities c on c.id = ch.community_id
      where ch.id = ${channel} and ch.kind = 'voice' and c.status = 'active'
        and c.age_policy <> 'all_ages' and app.community_role(c.id) is not null`);
    if (!room) return new Response("Forbidden", { status: 403 });
    topics.push(`voice:${channel}`);
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          cleanup();
        }
      };
      const off = await subscribe({ userId: conv || channel ? undefined : user.id, topics }, (e: RealtimeEvent) => send(e.type, e.data ?? {}));
      // "ready" only once the subscription is live, so clients that refetch on it miss nothing.
      send("ready", { at: Date.now() });
      const ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          cleanup();
        }
      }, 25_000);
      cleanup = () => {
        clearInterval(ping);
        off();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
