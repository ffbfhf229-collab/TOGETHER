import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { assertOwnMedia } from "@/server/profiles";
import { notify, audit } from "@/server/notify";
import { notFound, forbidden, badRequest } from "@/server/errors";

const uuid = z.uuid();
const httpsUrl = z.string().trim().max(200).refine((v) => /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(v), "Use a full https:// address");

const schema = z.object({
  ownerLegalName: z.string().trim().min(3).max(120),
  ownerRole: z.string().trim().min(2).max(80),
  ownerPhone: z.string().trim().regex(/^\+?[0-9 ()/-]{6,24}$/, "Enter a valid phone number"),
  identityDocId: uuid,
  authorizationDocId: uuid,
  existenceProofUrl: httpsUrl.optional().or(z.literal("")),
  existenceDocId: uuid.nullable().optional(),
  confirmAccuracy: z.literal(true, { error: "Please confirm the information is accurate" }),
});

/** The owner's view of the application: status, open questions and the public part of the history. */
export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const [c] = await tx<{ id: string; status: string; status_reason: string | null; owner_id: string | null }[]>`
      select id, status, status_reason, owner_id from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.owner_id !== user.id) throw forbidden("Only the club owner can see the verification.");
    const [v] = await tx<{ status: string; info_request: string | null; info_requested_at: Date | null; info_response: string | null; info_responded_at: Date | null; created_at: Date }[]>`
      select status, info_request, info_requested_at, info_response, info_responded_at, created_at
        from public.club_verifications where club_id = ${c.id} order by created_at desc limit 1`;
    const history = await tx<{ id: number; event: string; note: string; created_at: Date }[]>`
      select id, event, note, created_at from public.club_verification_events
       where club_id = ${c.id} and not internal order by created_at desc, id desc limit 50`;
    return {
      status: c.status,
      reason: c.status_reason,
      request: v ? {
        status: v.status, submittedAt: v.created_at.toISOString(),
        infoRequest: v.info_request, infoRequestedAt: v.info_requested_at?.toISOString() ?? null,
        infoResponse: v.info_response, infoRespondedAt: v.info_responded_at?.toISOString() ?? null,
      } : null,
      history: history.map((h) => ({ id: h.id, event: h.event, note: h.note, createdAt: h.created_at.toISOString() })),
    };
  });
});

const answerSchema = z.object({
  response: z.string().trim().min(5, "Write a short answer").max(2000),
  documentIds: z.array(uuid).max(3).default([]),
});

/** Answer a reviewer's request for more information (text and optional extra documents). */
export const PATCH = handler({ auth: "member", body: answerSchema, limit: "clubApply" }, async ({ params, user, db, body }) => {
  const club = await db(async (tx) => {
    const [c] = await tx<{ id: string; name: string; status: string; owner_id: string | null }[]>`
      select id, name, status, owner_id from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.owner_id !== user.id) throw forbidden("Only the club owner can answer.");
    if (c.status !== "needs_info") throw badRequest("There is no open question from the review team.");
    for (const id of body.documentIds) await assertOwnMedia(tx, user.id, id, ["verification"]);
    return c;
  });
  await asSystem(async (tx) => {
    const [v] = await tx<{ id: string }[]>`
      select id from public.club_verifications where club_id = ${club.id} and status = 'needs_info' order by created_at desc limit 1`;
    if (!v) throw badRequest("There is no open question from the review team.");
    const docs = body.documentIds.length ? ` (${body.documentIds.length} document${body.documentIds.length > 1 ? "s" : ""} attached)` : "";
    await tx`update public.club_verifications
                set status = 'under_review', info_response = ${body.response}, info_responded_at = now()
              where id = ${v.id}`;
    await tx`update public.clubs set status = 'under_review', status_reason = null where id = ${club.id}`;
    await tx`insert into public.club_verification_events (club_id, verification_id, actor_id, event, note)
              values (${club.id}, ${v.id}, ${user.id}, 'info_provided', ${body.response + docs})`;
    // Extra documents stay attached to the application for the reviewer.
    for (const id of body.documentIds) {
      await tx`insert into public.club_verification_events (club_id, verification_id, actor_id, event, note, internal)
                values (${club.id}, ${v.id}, ${user.id}, 'note', ${"Additional document: /api/media/" + id}, true)`;
    }
    const staff = await tx<{ id: string }[]>`select id from public.members where role in ('admin', 'moderator') and status = 'active'`;
    for (const s of staff) await notify(tx, { userId: s.id, type: "club_status", actorId: user.id, entityType: "club", entityId: club.id, data: { name: club.name, slug: params.slug, status: "under_review", staff: true } });
    await audit(tx, user.id, "club.verification.answer", { type: "club", id: club.id }, { documents: body.documentIds.length });
  }, user.id);
  return { ok: true };
});

/** Re-submit verification after a rejection (or after a change of address). */
export const POST = handler({ auth: "member", body: schema, limit: "clubApply" }, async ({ params, user, db, body }) => {
  const club = await db(async (tx) => {
    const [c] = await tx<{ id: string; name: string; status: string; owner_id: string | null }[]>`
      select id, name, status, owner_id from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.owner_id !== user.id) throw forbidden("Only the club owner can submit verification documents.");
    if (!["rejected", "under_review", "pending", "needs_info"].includes(c.status)) throw badRequest("This club doesn't need a new verification.");
    const [open] = await tx`select 1 from public.club_verifications where club_id = ${c.id} and status in ('pending', 'under_review') and created_at > now() - interval '1 day'`;
    if (open && c.status !== "rejected") throw badRequest("Your documents were received today and are waiting for review.");
    await assertOwnMedia(tx, user.id, body.identityDocId, ["verification"]);
    await assertOwnMedia(tx, user.id, body.authorizationDocId, ["verification"]);
    if (body.existenceDocId) await assertOwnMedia(tx, user.id, body.existenceDocId, ["verification"]);
    await tx`
      insert into public.club_verifications (club_id, submitted_by, owner_legal_name, owner_role, owner_phone,
                                             identity_doc_id, authorization_doc_id, existence_proof_url, existence_doc_id)
      values (${c.id}, ${user.id}, ${body.ownerLegalName}, ${body.ownerRole}, ${body.ownerPhone},
              ${body.identityDocId}, ${body.authorizationDocId}, ${body.existenceProofUrl || null}, ${body.existenceDocId ?? null})`;
    return c;
  });
  await asSystem(async (tx) => {
    // Older open requests are superseded by the new one.
    await tx`update public.club_verifications set status = 'rejected', decision_reason = 'Superseded by a newer submission', decided_at = now()
              where club_id = ${club.id} and status in ('pending', 'under_review')
                and id <> (select id from public.club_verifications where club_id = ${club.id} order by created_at desc limit 1)`;
    if (club.status === "rejected" || club.status === "needs_info") await tx`update public.clubs set status = 'pending', status_reason = null where id = ${club.id}`;
    await tx`insert into public.club_verification_events (club_id, verification_id, actor_id, event)
              select ${club.id}, id, ${user.id}, 'resubmitted' from public.club_verifications where club_id = ${club.id} order by created_at desc limit 1`;
    const staff = await tx<{ id: string }[]>`select id from public.members where role in ('admin', 'moderator') and status = 'active'`;
    for (const s of staff) await notify(tx, { userId: s.id, type: "club_status", actorId: user.id, entityType: "club", entityId: club.id, data: { name: club.name, slug: params.slug, status: "pending", staff: true } });
    await audit(tx, user.id, "club.verification.resubmit", { type: "club", id: club.id }, {});
  }, user.id);
  return { ok: true };
});
