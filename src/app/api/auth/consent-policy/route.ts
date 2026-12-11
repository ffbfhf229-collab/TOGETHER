import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { consentPolicyFor } from "@/server/consent";
import { COUNTRY_CODE_SET } from "@/lib/geo";

/**
 * The age rules that apply in a country (shown during sign-up, so it works
 * signed out). Only the public values are returned, never the legal notes.
 */
export const GET = handler({ auth: "none" }, async ({ query }) => {
  const raw = (query.get("country") ?? "").toUpperCase();
  const country = COUNTRY_CODE_SET.has(raw) ? raw : null;
  const p = await asSystem((tx) => consentPolicyFor(tx, country));
  return { minimumAge: p.minimumAge, consentAge: p.consentAge, policyVersion: p.policyVersion };
});
