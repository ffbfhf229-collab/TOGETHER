import type { NextRequest } from "next/server";
import { z } from "zod";
import { loadSession, SESSION_COOKIE, isStaff } from "@/server/auth";
import { asSystem, asViewer } from "@/server/db";
import { readStored, storedSize, streamStored } from "@/server/storage";
import { audit } from "@/server/notify";
import { getPost, viewerOf } from "@/server/posts";

const PUBLIC_PURPOSES = new Set(["avatar", "cover", "club_logo", "club_cover", "club_photo", "community_avatar", "event_cover"]);
const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

type MediaRow = { id: string; owner_id: string | null; purpose: string; kind: string; mime: string; size_bytes: number; storage_key: string; encrypted: boolean };

/**
 * Serves uploaded files after checking who may see them:
 *   profile/club/community images → any visitor
 *   post media → whoever can see the post
 *   message images and voice messages → members of the conversation
 *   verification documents → staff only (every access is audit-logged)
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return notFound();
  const user = await loadSession(req.cookies.get(SESSION_COOKIE)?.value);

  const media = await asSystem(async (tx) => {
    const [m] = await tx<MediaRow[]>`select id, owner_id, purpose, kind, mime, size_bytes, storage_key, encrypted from public.media where id = ${id}`;
    return m ?? null;
  });
  if (!media) return notFound();

  let allowed = PUBLIC_PURPOSES.has(media.purpose) || (!!user && media.owner_id === user.id);
  if (!allowed && user && media.purpose === "post") {
    allowed = await asViewer(user.id, async (tx) => {
      const [link] = await tx<{ post_id: string }[]>`select post_id from public.post_media where media_id = ${id} limit 1`;
      return link ? (await getPost(tx, viewerOf(user), link.post_id)) !== null : false;
    });
  }
  if (!allowed && user && (media.purpose === "message" || media.purpose === "voice")) {
    allowed = await asViewer(user.id, async (tx) => {
      const [row] = await tx`
        select 1 from public.messages msg where msg.media_id = ${id} and app.can_read_conversation(msg.conversation_id) limit 1`;
      return !!row;
    });
  }
  if (media.purpose === "verification") {
    allowed = !!user && isStaff(user);
    if (allowed) await asSystem((tx) => audit(tx, user!.id, "verification_document.view", { type: "media", id }));
  }
  if (!allowed && user && isStaff(user)) allowed = true;
  if (!allowed) return notFound();

  const headers: Record<string, string> = {
    "Content-Type": media.mime,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": PUBLIC_PURPOSES.has(media.purpose) ? "public, max-age=86400, immutable" : "private, max-age=3600",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
  if (media.purpose === "verification") {
    headers["Cache-Control"] = "no-store";
    headers["Content-Disposition"] = `inline; filename="document-${id.slice(0, 8)}.${media.mime === "application/pdf" ? "pdf" : "webp"}"`;
  }

  if (media.encrypted) {
    const data = await readStored(media.storage_key, true);
    return new Response(new Uint8Array(data), { headers: { ...headers, "Content-Length": String(data.length) } });
  }

  const size = await storedSize(media.storage_key);
  if (size === null) return notFound();
  // Range requests let videos and voice messages seek and start quickly.
  const seekable = media.kind === "video" || media.kind === "audio";
  const range = req.headers.get("range");
  if (range && seekable) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = 0;
    let end = size - 1;
    if (m && m[1] === "" && m[2]) {
      start = Math.max(0, size - Number(m[2]));
    } else if (m) {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), size - 1) : Math.min(size - 1, start + 2 * 1024 * 1024 - 1);
    }
    if (start >= size || end >= size || start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    const stream = await streamStored(media.storage_key, { start, end });
    if (!stream) return notFound();
    return new Response(stream, {
      status: 206,
      headers: { ...headers, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  const stream = await streamStored(media.storage_key);
  if (!stream) return notFound();
  return new Response(stream, { headers: { ...headers, "Content-Length": String(size), "Accept-Ranges": seekable ? "bytes" : "none" } });
}
