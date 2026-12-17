import { z } from "zod";
import { ownerRoute } from "@/server/http";
import { rangeQuery, resolveRange } from "@/server/services/range";
import { financeSummary, payoutsAndMonths, transactions } from "@/server/services/stripe";

const query = rangeQuery.extend({ status: z.enum(["all", "succeeded", "pending", "failed", "refunded"]).default("all") });

export const GET = ownerRoute({ query }, async ({ query: q }) => {
  const range = await resolveRange(q);
  const refresh = q.refresh === "1";
  const [summary, tx, finance] = await Promise.all([financeSummary(range, refresh), transactions(range, q.status, refresh), payoutsAndMonths(refresh)]);
  return { range: { key: range.key, label: range.label, start: range.start.toISOString(), end: range.end.toISOString() }, summary, transactions: tx, finance };
});
