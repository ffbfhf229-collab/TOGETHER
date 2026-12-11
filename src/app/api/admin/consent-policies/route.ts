import { z } from "zod";
import { handler } from "@/server/api";
import { audit } from "@/server/notify";
import { consentPolicyUpdateSchema } from "@/lib/validation";
import { badRequest, notFound } from "@/server/errors";

type Row = { jurisdiction: string; minimum_age: number; consent_age: number; policy_version: string; legal_note: string; updated_at: Date; updated_by: string | null };

/** Age & consent rules per country. Staff can read; only admins change them. */
export const GET = handler({ auth: "staff" }, async ({ db }) => {
  const rows = await db((tx) => tx<Row[]>`
    select cp.jurisdiction, cp.minimum_age, cp.consent_age, cp.policy_version, cp.legal_note, cp.updated_at, p.nickname as updated_by
      from public.consent_policies cp left join public.profiles p on p.user_id = cp.updated_by
     order by (cp.jurisdiction = '*') desc, cp.jurisdiction`);
  const [counts] = await db((tx) => tx<{ pending: number; declined: number; granted: number }[]>`
    select count(*) filter (where status = 'pending')::int as pending,
           count(*) filter (where status = 'declined')::int as declined,
           count(*) filter (where status = 'granted')::int as granted
      from public.parental_consents`);
  return {
    items: rows.map((r) => ({
      jurisdiction: r.jurisdiction, minimumAge: r.minimum_age, consentAge: r.consent_age, policyVersion: r.policy_version,
      legalNote: r.legal_note, updatedAt: r.updated_at.toISOString(), updatedBy: r.updated_by,
    })),
    consents: counts,
  };
});

export const PUT = handler({ auth: "admin", body: consentPolicyUpdateSchema }, async ({ user, db, body }) => {
  await db(async (tx) => {
    const [before] = await tx<Row[]>`select * from public.consent_policies where jurisdiction = ${body.jurisdiction}`;
    await tx`
      insert into public.consent_policies (jurisdiction, minimum_age, consent_age, policy_version, legal_note, updated_by, updated_at)
      values (${body.jurisdiction}, ${body.minimumAge}, ${body.consentAge}, ${body.policyVersion}, ${body.legalNote}, ${user.id}, now())
      on conflict (jurisdiction) do update
        set minimum_age = excluded.minimum_age, consent_age = excluded.consent_age, policy_version = excluded.policy_version,
            legal_note = excluded.legal_note, updated_by = excluded.updated_by, updated_at = now()`;
    await audit(tx, user.id, "consent_policy.update", { type: "consent_policy", id: body.jurisdiction }, {
      before: before ? { minimumAge: before.minimum_age, consentAge: before.consent_age, policyVersion: before.policy_version } : null,
      after: { minimumAge: body.minimumAge, consentAge: body.consentAge, policyVersion: body.policyVersion },
    });
  });
  return { ok: true };
});

export const DELETE = handler({ auth: "admin" }, async ({ user, db, query }) => {
  const j = query.get("jurisdiction") ?? "";
  if (!z.string().regex(/^[A-Z]{2}$/).safeParse(j).success) throw badRequest("The default rule can be edited but not removed.");
  await db(async (tx) => {
    const r = await tx`delete from public.consent_policies where jurisdiction = ${j} returning jurisdiction`;
    if (!r.length) throw notFound();
    await audit(tx, user.id, "consent_policy.delete", { type: "consent_policy", id: j }, {});
  });
  return { ok: true };
});
