import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";

function describe(ua: string | null) {
  if (!ua) return "Unknown device";
  const os = /Windows/i.test(ua) ? "Windows" : /Android/i.test(ua) ? "Android" : /iPhone|iPad|iOS/i.test(ua) ? "iOS" : /Mac OS X|Macintosh/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "Unknown OS";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

export const GET = handler({ auth: "user" }, async ({ user }) => {
  const rows = await asSystem((tx) => tx<{ id: string; created_at: Date; last_seen_at: Date; user_agent: string | null }[]>`
    select id, created_at, last_seen_at, user_agent from public.sessions where user_id = ${user.id} and expires_at > now() order by last_seen_at desc`);
  return {
    items: rows.map((r) => ({
      id: r.id.slice(0, 16),
      device: describe(r.user_agent),
      createdAt: r.created_at.toISOString(),
      lastSeenAt: r.last_seen_at.toISOString(),
      current: r.id === user.sessionId,
    })),
  };
});

const schema = z.object({ id: z.string().regex(/^[a-f0-9]{16}$/).optional(), others: z.boolean().optional() });

export const DELETE = handler({ auth: "user", body: schema }, async ({ user, body }) => {
  await asSystem(async (tx) => {
    if (body.others) {
      await tx`delete from public.sessions where user_id = ${user.id} and id <> ${user.sessionId}`;
    } else if (body.id) {
      await tx`delete from public.sessions where user_id = ${user.id} and left(id, 16) = ${body.id} and id <> ${user.sessionId}`;
    }
  });
  return { ok: true };
});
