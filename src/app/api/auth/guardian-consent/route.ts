import { z } from "zod";
import { handler } from "@/server/api";
import { decideConsent, peekConsent } from "@/server/consent";
import { guardianDecisionSchema } from "@/lib/validation";
import { badRequest } from "@/server/errors";

export const GET = handler({ auth: "none", limit: "emailResend" }, async ({ query, user }) => {
  const token = query.get("token") ?? "";
  if (!z.string().min(20).max(200).safeParse(token).success) throw badRequest("This consent link is incomplete.");
  const info = await peekConsent(token, user);
  if (!info) throw badRequest("This consent link is invalid, was already used or has expired. Your child can send a new one from their account.");
  return info;
});

export const POST = handler({ auth: "none", body: guardianDecisionSchema, limit: "emailResend" }, async ({ body, req, ipHash, user }) => {
  const { nickname } = await decideConsent(body.token, body.decision, { ipHash, userAgent: req.headers.get("user-agent"), guardian: user });
  return { ok: true, nickname, decision: body.decision };
});
