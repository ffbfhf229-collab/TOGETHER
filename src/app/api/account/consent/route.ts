import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { audit } from "@/server/notify";
import { POLICY_VERSION } from "@/lib/constants";

export const GET = handler({ auth: "user" }, async ({ user }) => {
  const [row] = await asSystem((tx) => tx<{ marketing_opt_in: boolean; terms_accepted_at: Date; privacy_accepted_at: Date; policy_version: string }[]>`
    select marketing_opt_in, terms_accepted_at, privacy_accepted_at, policy_version from public.users where id = ${user.id}`);
  return {
    marketingOptIn: row.marketing_opt_in,
    termsAcceptedAt: row.terms_accepted_at.toISOString(),
    privacyAcceptedAt: row.privacy_accepted_at.toISOString(),
    policyVersion: row.policy_version,
    currentPolicyVersion: POLICY_VERSION,
    needsReconsent: row.policy_version !== POLICY_VERSION,
  };
});

const schema = z.object({ marketingOptIn: z.boolean().optional(), acceptPolicies: z.literal(true).optional() });

export const PATCH = handler({ auth: "user", limit: "settings", body: schema }, async ({ user, body }) => {
  await asSystem(async (tx) => {
    if (body.marketingOptIn !== undefined) await tx`update public.users set marketing_opt_in = ${body.marketingOptIn} where id = ${user.id}`;
    if (body.acceptPolicies) {
      await tx`update public.users set terms_accepted_at = now(), privacy_accepted_at = now(), policy_version = ${POLICY_VERSION} where id = ${user.id}`;
    }
    await audit(tx, user.id, "account.consent", { type: "user", id: user.id }, body);
  }, user.id);
  return { ok: true };
});
