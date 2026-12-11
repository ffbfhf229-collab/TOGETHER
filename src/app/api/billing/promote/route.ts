import { z } from "zod";
import { handler } from "@/server/api";
import { badRequest } from "@/server/errors";
import { startPromotionTarget, promotionQuote } from "@/server/billing";

const schema = z.object({
  targetType: z.enum(["post", "activity", "club", "community"]).default("post"),
  targetId: z.uuid().optional(),
  postId: z.uuid().optional(), // backward compat
  days: z.number().int().positive().max(90),
  useFreeCredit: z.boolean().default(false),
  placement: z.enum(["feed", "featured", "search", "discover"]).optional(),
});

export const GET = handler({ auth: "member" }, async ({ user, query }) => {
  const days = Number(query.get("days") ?? 1);
  const d = Number.isFinite(days) ? days : 1;
  return promotionQuote(user, d);
});

export const POST = handler({ auth: "member", body: schema, limit: "checkout" }, async ({ user, body }) => {
  const targetId = body.targetId ?? body.postId;
  if (!targetId) throw badRequest("Missing targetId");
  return startPromotionTarget(user, { targetType: body.targetType, targetId, days: body.days, useFreeCredit: body.useFreeCredit, placement: body.placement });
});
