import { z } from "zod";
import { handler } from "@/server/api";
import { eventSelect, eventVisible, toEvent, type EventRow } from "@/server/groups";
import { checkText } from "@/server/moderation";
import { assertOwnMedia } from "@/server/profiles";
import { notify } from "@/server/notify";
import { notFound, forbidden, badRequest } from "@/server/errors";
import { meetingUrlSchema } from "@/lib/validation";

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const [r] = await tx<EventRow[]>`${eventSelect(tx, user.id)} where e.id = ${params.id} and ${eventVisible(tx, user)}`;
    if (!r) throw notFound("Event not found.");
    return { event: toEvent(r, user) };
  });
});

const patch = z
  .object({
    action: z.enum(["update", "cancel"]).default("update"),
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(3000).optional(),
    startsAt: z.iso.datetime({ offset: true }).optional(),
    endsAt: z.iso.datetime({ offset: true }).nullable().optional(),
    venueName: z.string().trim().min(2).max(100).optional(),
    address: z.string().trim().min(8).max(200).optional(),
    onlineUrl: meetingUrlSchema.optional(),
    maxParticipants: z.number().int().min(1).max(100000).nullable().optional(),
    coverId: z.uuid().nullable().optional(),
    rules: z.string().trim().max(2000).optional(),
    reason: z.string().trim().max(300).optional(),
  });

export const PATCH = handler({ auth: "member", limit: "eventUpdate", body: patch }, async ({ params, user, db, body }) => {
  if (body.title || body.venueName) await checkText(`${body.title ?? ""} ${body.venueName ?? ""}`, { context: "name", field: "title" });
  if (body.description || body.rules) await checkText(`${body.description ?? ""}\n${body.rules ?? ""}`, { context: "post", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id });
  return db(async (tx) => {
    const [r] = await tx<EventRow[]>`${eventSelect(tx, user.id)} where e.id = ${params.id}`;
    if (!r) throw notFound("Event not found.");
    if (!r.can_manage) throw forbidden("Only the organisers can change this event.");
    if (r.status !== "scheduled") throw badRequest("This event was cancelled.");
    const participants = await tx<{ user_id: string }[]>`select user_id from public.event_participants where event_id = ${r.id} and status = 'registered'`;

    if (body.action === "cancel") {
      await tx`update public.events set status = 'cancelled' where id = ${r.id}`;
      for (const p of participants) {
        await notify(tx, { userId: p.user_id, type: "event_cancelled", actorId: user.id, entityType: "event", entityId: r.id, data: { title: r.title, reason: body.reason ?? "" } });
      }
      return { status: "cancelled" };
    }

    const set: Record<string, unknown> = {};
    if (body.title !== undefined) set.title = body.title;
    if (body.description !== undefined) set.description = body.description;
    if (body.rules !== undefined) set.rules = body.rules;
    if (body.startsAt !== undefined) {
      if (new Date(body.startsAt).getTime() < Date.now()) throw badRequest("The start must be in the future.", { startsAt: "In the past" });
      set.starts_at = body.startsAt;
    }
    if (body.endsAt !== undefined) set.ends_at = body.endsAt;
    if (body.maxParticipants !== undefined) {
      if (body.maxParticipants !== null && body.maxParticipants < r.participant_count) {
        throw badRequest(`${r.participant_count} people are already registered.`, { maxParticipants: "Too low" });
      }
      set.max_participants = body.maxParticipants;
    }
    if (body.coverId !== undefined) {
      if (body.coverId) await assertOwnMedia(tx, user.id, body.coverId, ["event_cover", "post"]);
      set.cover_id = body.coverId;
    }
    if (body.venueName !== undefined && body.venueName !== r.venue_name) {
      set.venue_name = body.venueName;
      if (r.venue_status === "official") set.venue_status = "pending";
    }
    if (body.address !== undefined) {
      if (r.location_type === "online") throw badRequest("Online events don't have an address.", { address: "Online event" });
      // Community meetups: an organiser-only address, approved by staff, shown to registered attendees only.
      await checkText(body.address, { context: "name", field: "address" });
      set.address = body.address;
      set.venue_status = "pending";
    }
    if (body.onlineUrl !== undefined) {
      if (r.location_type === "in_person") throw badRequest("Only online and hybrid events have a link to join.", { onlineUrl: "Not an online event" });
      await checkText(body.onlineUrl, { context: "post", accountCreatedAt: user.createdAt, field: "onlineUrl" });
      if (body.onlineUrl !== r.online_url) set.online_url = body.onlineUrl;
    }
    if (body.venueName !== undefined && r.location_type === "online") delete set.venue_name;
    if (!Object.keys(set).length) return { ok: true };
    await tx`update public.events set ${tx(set as Record<string, never>)} where id = ${r.id}`;
    const important = set.starts_at !== undefined || set.venue_name !== undefined || set.address !== undefined || set.online_url !== undefined;
    if (important) {
      for (const p of participants) {
        await notify(tx, { userId: p.user_id, type: "event_updated", actorId: user.id, entityType: "event", entityId: r.id, data: { title: (set.title as string) ?? r.title } });
      }
    }
    if (set.venue_status === "pending") {
      const staff = await tx<{ id: string }[]>`select id from public.members where role in ('admin', 'moderator') and status = 'active'`;
      for (const s of staff) await notify(tx, { userId: s.id, type: "venue_status", actorId: user.id, entityType: "event", entityId: r.id, data: { title: r.title, status: "pending", staff: true } });
    }
    return { ok: true };
  });
});
