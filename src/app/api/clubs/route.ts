import { handler, requireGuardianConsent } from "@/server/api";
import { clubApplicationSchema } from "@/lib/validation";
import { checkText } from "@/server/moderation";
import { uniqueSlug, clubSelect, toClub, type ClubRow } from "@/server/groups";
import { assertOwnMedia } from "@/server/profiles";
import { notify, audit } from "@/server/notify";
import { sendMail } from "@/server/mail";
import { env } from "@/server/env";
import { forbidden, badRequest } from "@/server/errors";
import { asSystem } from "@/server/db";
import { resolvePlace } from "@/server/places";

export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 60);
  const like = "%" + q.replace(/[%_\\]/g, "\\$&") + "%";
  const category = query.get("category");
  const city = (query.get("city") ?? "").trim().slice(0, 80);
  const mine = query.get("mine") === "1";
  const newest = query.get("sort") === "new";
  const rows = await db((tx) => tx<ClubRow[]>`
    ${clubSelect(tx, user.id)}
     where ${mine
       ? tx`(cm.user_id is not null or cl.owner_id = ${user.id})`
       : tx`cl.status = 'verified' and cl.plan_active`}
       and (${q} = '' or cl.name ilike ${like} or cl.description ilike ${like} or cl.city ilike ${like})
       and (${category}::text is null or cl.category_id = ${category}::text)
       and (${city} = '' or lower(cl.city) = lower(${city}))
     order by ${newest ? tx`cl.verified_at desc nulls last,` : tx``}
              (cm.user_id is not null) desc,
              (cl.category_id in (select interest_id from public.user_interests where user_id = ${user.id})) desc nulls last,
              (lower(cl.city) = lower((select city from public.profiles where user_id = ${user.id}))) desc nulls last,
              cl.member_count desc, cl.created_at desc
     limit 60`);
  return { items: rows.map(toClub) };
});

/**
 * Apply for a verified club. The club stays private ("pending") until an
 * administrator has checked the owner's identity, their authority to act for
 * the organisation and that the club really exists.
 */
export const POST = handler({ auth: "member", body: clubApplicationSchema, limit: "clubApply" }, async ({ body, user, db }) => {
  requireGuardianConsent(user);
  if (user.isMinor) throw forbidden("Club owners must be at least 18. Ask an adult from your club to apply.");
  if (!user.emailVerified) throw forbidden("Please confirm your e-mail address before applying for a club.");
  await checkText(body.name, { context: "name", field: "name" });
  await checkText(`${body.description}\n${body.venueName}`, { context: "post", accountCreatedAt: user.createdAt, field: "description" });
  const result = await db(async (tx) => {
    const [{ n }] = await tx`select count(*)::int as n from public.clubs where owner_id = ${user.id} and status in ('pending', 'under_review', 'needs_info', 'verified')`;
    if (n >= 3) throw badRequest("You can own up to 3 clubs (including applications in review).");
    await assertOwnMedia(tx, user.id, body.identityDocId, ["verification"]);
    await assertOwnMedia(tx, user.id, body.authorizationDocId, ["verification"]);
    if (body.existenceDocId) await assertOwnMedia(tx, user.id, body.existenceDocId, ["verification"]);
    if (body.logoId) await assertOwnMedia(tx, user.id, body.logoId, ["club_logo"]);
    if (body.coverId) await assertOwnMedia(tx, user.id, body.coverId, ["club_cover"]);
    const place = await resolvePlace(tx, { cityId: body.cityId, city: body.city, countryCode: body.countryCode });
    const slug = await uniqueSlug(tx, "clubs", body.name);
    const [club] = await tx<{ id: string }[]>`
      insert into public.clubs (slug, name, category_id, description, logo_id, cover_id, city, city_id, country_code, venue_name, venue_address,
                                schedule, contact_email, contact_phone, website, organization_name, organization_type, registration_number, owner_id)
      values (${slug}, ${body.name}, ${body.categoryId}, ${body.description}, ${body.logoId ?? null}, ${body.coverId ?? null},
              ${place.city}, ${place.cityId}, ${place.countryCode}, ${body.venueName}, ${body.venueAddress}, ${tx.json(body.schedule as never)},
              ${body.contactEmail}, ${body.contactPhone || null}, ${body.website || null}, ${body.organizationName},
              ${body.organizationType}, ${body.registrationNumber || null}, ${user.id})
      returning id`;
    await tx`insert into public.club_members (club_id, user_id, role) values (${club.id}, ${user.id}, 'owner')`;
    await tx`
      insert into public.club_verifications (club_id, submitted_by, owner_legal_name, owner_role, owner_phone,
                                             identity_doc_id, authorization_doc_id, existence_proof_url, existence_doc_id)
      values (${club.id}, ${user.id}, ${body.ownerLegalName}, ${body.ownerRole}, ${body.ownerPhone},
              ${body.identityDocId}, ${body.authorizationDocId}, ${body.existenceProofUrl || null}, ${body.existenceDocId ?? null})`;
    const staff = await tx<{ id: string }[]>`select id from public.members where role in ('admin', 'moderator') and status = 'active'`;
    for (const s of staff) {
      await notify(tx, { userId: s.id, type: "club_status", actorId: user.id, entityType: "club", entityId: club.id, data: { name: body.name, slug, status: "pending", staff: true } });
    }
    await audit(tx, user.id, "club.apply", { type: "club", id: club.id }, { name: body.name });
    return { id: club.id, slug };
  });
  // First entry of the club's verification history.
  await asSystem((tx) => tx`
    insert into public.club_verification_events (club_id, verification_id, actor_id, event)
    select ${result.id}, id, ${user.id}, 'submitted' from public.club_verifications where club_id = ${result.id} order by created_at desc limit 1`, user.id);
  await sendMail({
    to: user.email,
    subject: `We received your club application: ${body.name}`,
    heading: "Your club application is in review",
    lines: [
      `Thanks for applying to run ${body.name} on TOGETHER.`,
      "Our team checks the owner's identity, the link to the organisation and that the club exists. A person reviews every application, so it can take a few working days.",
      "Your club stays private until it's verified. We'll e-mail you as soon as there's a decision.",
    ],
    action: { label: "View application", url: `${env.appUrl}/clubs/${result.slug}` },
  }).catch((e) => console.error("[mail] club application:", e));
  return result;
});
