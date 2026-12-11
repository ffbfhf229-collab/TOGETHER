import { z } from "zod";
import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";
import { notify, audit } from "@/server/notify";
import { sendMail } from "@/server/mail";
import { env } from "@/server/env";
import { notFound, badRequest } from "@/server/errors";
import { ORGANIZATION_TYPES } from "@/lib/constants";

export const GET = handler({ auth: "staff" }, async ({ params, db }) => {
  return db(async (tx) => {
    const [c] = await tx`
      select c.*, op.nickname as owner_nickname, u.email as owner_email, m.age as owner_age, u.email_verified_at as owner_email_verified,
             u.created_at as owner_created_at, u.status as owner_status
        from public.clubs c
        left join public.profiles op on op.user_id = c.owner_id
        left join public.users u on u.id = c.owner_id
        left join public.members m on m.id = c.owner_id
       where c.id = ${params.id}`;
    if (!c) throw notFound("Club not found.");
    const verifications = await tx<{
      id: string; status: string; owner_legal_name: string; owner_role: string; owner_phone: string; identity_doc_id: string | null;
      authorization_doc_id: string | null; existence_doc_id: string | null; existence_proof_url: string | null; check_identity: boolean;
      check_organization: boolean; check_existence: boolean; reviewer_notes: string | null; decision_reason: string | null; decided_at: Date | null;
      documents_purged_at: Date | null; created_at: Date; reviewer: string | null;
      info_request: string | null; info_requested_at: Date | null; info_response: string | null; info_responded_at: Date | null;
    }[]>`
      select v.*, rp.nickname as reviewer from public.club_verifications v left join public.profiles rp on rp.user_id = v.reviewer_id
       where v.club_id = ${c.id} order by v.created_at desc`;
    const [subscription] = await tx`select status, current_period_end from public.subscriptions where club_id = ${c.id} order by created_at desc limit 1`;
    const history = await tx<{ id: number; event: string; note: string; internal: boolean; created_at: Date; actor: string | null }[]>`
      select e.id, e.event, e.note, e.internal, e.created_at, ap.nickname as actor
        from public.club_verification_events e left join public.profiles ap on ap.user_id = e.actor_id
       where e.club_id = ${c.id} order by e.created_at desc, e.id desc limit 200`;
    return {
      club: {
        id: c.id, slug: c.slug, name: c.name, description: c.description, categoryId: c.category_id, city: c.city, countryCode: c.country_code,
        venueName: c.venue_name, venueAddress: c.venue_address, schedule: c.schedule, contactEmail: c.contact_email, contactPhone: c.contact_phone,
        website: c.website, organizationName: c.organization_name, organizationType: ORGANIZATION_TYPES[c.organization_type as keyof typeof ORGANIZATION_TYPES] ?? c.organization_type,
        registrationNumber: c.registration_number, status: c.status, statusReason: c.status_reason, verifiedAt: c.verified_at, planActive: c.plan_active,
        memberCount: c.member_count, createdAt: c.created_at, logoUrl: mediaUrl(c.logo_id), coverUrl: mediaUrl(c.cover_id),
        owner: c.owner_id ? { id: c.owner_id, nickname: c.owner_nickname, email: c.owner_email, age: c.owner_age, emailVerified: !!c.owner_email_verified, createdAt: c.owner_created_at, status: c.owner_status } : null,
        subscription: subscription ?? null,
      },
      verifications: verifications.map((v) => ({
        id: v.id, status: v.status, ownerLegalName: v.owner_legal_name, ownerRole: v.owner_role, ownerPhone: v.owner_phone,
        documents: v.documents_purged_at ? [] : [
          v.identity_doc_id && { label: "Identity document", url: mediaUrl(v.identity_doc_id) },
          v.authorization_doc_id && { label: "Authorisation to act for the organisation", url: mediaUrl(v.authorization_doc_id) },
          v.existence_doc_id && { label: "Proof the club exists", url: mediaUrl(v.existence_doc_id) },
        ].filter(Boolean),
        existenceProofUrl: v.existence_proof_url, checks: { identity: v.check_identity, organization: v.check_organization, existence: v.check_existence },
        reviewerNotes: v.reviewer_notes, decisionReason: v.decision_reason, decidedAt: v.decided_at?.toISOString() ?? null,
        infoRequest: v.info_request, infoRequestedAt: v.info_requested_at?.toISOString() ?? null,
        infoResponse: v.info_response, infoRespondedAt: v.info_responded_at?.toISOString() ?? null,
        documentsPurgedAt: v.documents_purged_at?.toISOString() ?? null, createdAt: v.created_at.toISOString(), reviewer: v.reviewer,
      })),
      history: history.map((h) => ({ id: h.id, event: h.event, note: h.note, internal: h.internal, actor: h.actor, createdAt: h.created_at.toISOString() })),
    };
  });
});

const schema = z.object({
  action: z.enum(["checklist", "start_review", "request_info", "note", "approve", "reject", "suspend", "reinstate"]),
  checks: z.object({ identity: z.boolean(), organization: z.boolean(), existence: z.boolean() }).optional(),
  notes: z.string().trim().max(2000).optional(),
  reason: z.string().trim().max(1000).optional(),
});

export const PATCH = handler({ auth: "staff", body: schema }, async ({ params, user, db, body }) => {
  const outcome = await db(async (tx) => {
    const [c] = await tx<{ id: string; slug: string; name: string; status: string; owner_id: string | null; owner_email: string | null }[]>`
      select c.id, c.slug, c.name, c.status, c.owner_id, u.email as owner_email from public.clubs c left join public.users u on u.id = c.owner_id where c.id = ${params.id}`;
    if (!c) throw notFound("Club not found.");
    const [v] = await tx<{ id: string; status: string; check_identity: boolean; check_organization: boolean; check_existence: boolean }[]>`
      select id, status, check_identity, check_organization, check_existence from public.club_verifications where club_id = ${c.id} order by created_at desc limit 1`;
    let mail: { subject: string; heading: string; lines: string[]; action?: { label: string; url: string } } | null = null;
    // Every step is part of the club's verification history.
    const log = (event: string, note = "", internal = false) =>
      tx`insert into public.club_verification_events (club_id, verification_id, actor_id, event, note, internal)
          values (${c.id}, ${v?.id ?? null}, ${user.id}, ${event}, ${note.slice(0, 2000)}, ${internal})`;

    if (body.action === "checklist") {
      if (!v) throw badRequest("There is no verification request.");
      await tx`update public.club_verifications
                  set check_identity = ${body.checks?.identity ?? v.check_identity}, check_organization = ${body.checks?.organization ?? v.check_organization},
                      check_existence = ${body.checks?.existence ?? v.check_existence}, reviewer_notes = coalesce(${body.notes ?? null}, reviewer_notes),
                      reviewer_id = ${user.id}
                where id = ${v.id}`;
      const done = [body.checks?.identity && "identity", body.checks?.organization && "organisation", body.checks?.existence && "existence"].filter(Boolean);
      await log("checklist", done.length ? `Checked: ${done.join(", ")}` : "Checklist updated", true);
    } else if (body.action === "note") {
      if (!body.notes) throw badRequest("Write a note.", { notes: "Required" });
      await log("note", body.notes, true);
    } else if (body.action === "request_info") {
      if (!v) throw badRequest("There is no verification request.");
      if (!body.reason) throw badRequest("Tell the applicant what you need (they will see this).", { reason: "Required" });
      if (c.status === "verified" || c.status === "suspended") throw badRequest("This club isn't in review.");
      await tx`update public.club_verifications
                  set status = 'needs_info', info_request = ${body.reason}, info_requested_at = now(), info_response = null, info_responded_at = null, reviewer_id = ${user.id}
                where id = ${v.id}`;
      await tx`update public.clubs set status = 'needs_info', status_reason = ${body.reason} where id = ${c.id}`;
      await log("info_requested", body.reason);
      if (c.owner_id) await notify(tx, { userId: c.owner_id, type: "club_status", entityType: "club", entityId: c.id, data: { name: c.name, slug: c.slug, status: "needs_info", reason: body.reason } });
      mail = {
        subject: `More information needed for ${c.name}`,
        heading: "We need a little more information",
        lines: [`Our review team asks: ${body.reason}`, "Answer and add documents from your club dashboard. Your application stays open."],
        action: { label: "Answer the request", url: `${env.appUrl}/clubs/${c.slug}/manage#verification` },
      };
    } else if (body.action === "start_review") {
      if (!v) throw badRequest("There is no verification request.");
      await tx`update public.club_verifications set status = 'under_review', reviewer_id = ${user.id} where id = ${v.id} and status = 'pending'`;
      await tx`update public.clubs set status = 'under_review' where id = ${c.id} and status in ('pending', 'under_review')`;
      await log("review_started");
      if (c.owner_id) await notify(tx, { userId: c.owner_id, type: "club_status", actorId: null, entityType: "club", entityId: c.id, data: { name: c.name, slug: c.slug, status: "under_review" } });
    } else if (body.action === "approve") {
      if (!v) throw badRequest("There is no verification request.");
      const checks = { identity: body.checks?.identity ?? v.check_identity, organization: body.checks?.organization ?? v.check_organization, existence: body.checks?.existence ?? v.check_existence };
      if (!checks.identity || !checks.organization || !checks.existence) {
        throw badRequest("Confirm all three checks (identity, organisation, existence) before approving.");
      }
      await tx`update public.club_verifications
                  set status = 'approved', check_identity = true, check_organization = true, check_existence = true,
                      reviewer_id = ${user.id}, reviewer_notes = coalesce(${body.notes ?? null}, reviewer_notes), decided_at = now(), decision_reason = null
                where id = ${v.id}`;
      await tx`update public.clubs set status = 'verified', verified_at = now(), status_reason = null where id = ${c.id}`;
      await log("approved", body.notes ?? "");
      await tx`update public.events set venue_status = 'official'
                where club_id = ${c.id} and venue_status = 'pending' and address = (select venue_address from public.clubs where id = ${c.id})`;
      if (c.owner_id) await notify(tx, { userId: c.owner_id, type: "club_status", entityType: "club", entityId: c.id, data: { name: c.name, slug: c.slug, status: "verified" } });
      mail = {
        subject: `${c.name} is verified on TOGETHER`,
        heading: "Your club is verified",
        lines: [
          `Great news: ${c.name} passed verification.`,
          "Activate the Club plan (€9.99/month) to publish the club, post announcements and run events with registration.",
        ],
        action: { label: "Activate your club", url: `${env.appUrl}/clubs/${c.slug}/manage` },
      };
    } else if (body.action === "reject") {
      if (!body.reason) throw badRequest("Tell the applicant why (they will see this).", { reason: "Required" });
      if (v) await tx`update public.club_verifications set status = 'rejected', decision_reason = ${body.reason}, reviewer_id = ${user.id}, decided_at = now() where id = ${v.id}`;
      await tx`update public.clubs set status = 'rejected', status_reason = ${body.reason} where id = ${c.id}`;
      await log("rejected", body.reason);
      if (c.owner_id) await notify(tx, { userId: c.owner_id, type: "club_status", entityType: "club", entityId: c.id, data: { name: c.name, slug: c.slug, status: "rejected", reason: body.reason } });
      mail = {
        subject: `Your club application for ${c.name}`,
        heading: "We couldn't verify your club yet",
        lines: [`Reason: ${body.reason}`, "You can correct the details and submit new documents from your club page."],
        action: { label: "Open your application", url: `${env.appUrl}/clubs/${c.slug}/manage` },
      };
    } else if (body.action === "suspend") {
      if (!body.reason) throw badRequest("Add a reason.", { reason: "Required" });
      await tx`update public.clubs set status = 'suspended', status_reason = ${body.reason} where id = ${c.id}`;
      await log("suspended", body.reason);
      if (c.owner_id) await notify(tx, { userId: c.owner_id, type: "club_status", entityType: "club", entityId: c.id, data: { name: c.name, slug: c.slug, status: "suspended", reason: body.reason } });
    } else if (body.action === "reinstate") {
      if (c.status !== "suspended") throw badRequest("Only suspended clubs can be reinstated.");
      await tx`update public.clubs set status = 'verified', status_reason = null, verified_at = coalesce(verified_at, now()) where id = ${c.id}`;
      await log("reinstated", body.reason ?? "");
      if (c.owner_id) await notify(tx, { userId: c.owner_id, type: "club_status", entityType: "club", entityId: c.id, data: { name: c.name, slug: c.slug, status: "verified" } });
    }
    await audit(tx, user.id, `admin.club.${body.action}`, { type: "club", id: c.id }, { reason: body.reason, checks: body.checks });
    return { mail, email: c.owner_email };
  });
  if (outcome.mail && outcome.email) await sendMail({ to: outcome.email, ...outcome.mail }).catch((e) => console.error("[mail]", e));
  return { ok: true };
});
