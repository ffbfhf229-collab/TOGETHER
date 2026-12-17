import "server-only";
import { z } from "zod";
import { sql } from "../db";
import { AdminError } from "../http";

/** Date filters shared by Overview, Payments and Analytics. Days are counted in ADMIN_TIMEZONE (default Europe/Berlin). */
export const rangeQuery = z.object({
  range: z.enum(["today", "7d", "30d", "90d", "custom"]).default("30d"),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  refresh: z.enum(["0", "1"]).optional(),
});
export type RangeQuery = z.infer<typeof rangeQuery>;

export type Range = { key: RangeQuery["range"]; start: Date; end: Date; days: number; tz: string; label: string };

export const timezone = () => {
  const tz = process.env.ADMIN_TIMEZONE || "Europe/Berlin";
  return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz) ? tz : "UTC";
};

const DAYS = { today: 1, "7d": 7, "30d": 30, "90d": 90 } as const;

export async function resolveRange(q: RangeQuery): Promise<Range> {
  const tz = timezone();
  if (q.range === "custom") {
    if (!q.from || !q.to) throw new AdminError(400, "invalid", "Choose a start and an end date.", { from: "Required", to: "Required" });
    if (q.from > q.to) throw new AdminError(400, "invalid", "The start date must be before the end date.", { from: "After end date" });
  }
  const days = q.range === "custom" ? null : DAYS[q.range];
  const [r] = await sql()<{ start: Date; end: Date; days: number }[]>`
    select s.start, s.end, greatest(1, ceil(extract(epoch from (s.end - s.start)) / 86400))::int as days from (
      select
        case when ${q.range} = 'custom' then (${q.from ?? null}::date)::timestamp at time zone ${tz}
             else (date_trunc('day', now() at time zone ${tz}) - make_interval(days => ${(days ?? 1) - 1})) at time zone ${tz} end as start,
        case when ${q.range} = 'custom' then ((${q.to ?? null}::date + 1)::timestamp at time zone ${tz}) else now() end as end
    ) s`;
  if (r.days > 400) throw new AdminError(400, "invalid", "Choose at most 400 days.", { to: "Range too long" });
  const label = q.range === "custom" ? `${q.from} – ${q.to}` : q.range === "today" ? "Today" : `Last ${days} days`;
  return { key: q.range, start: r.start, end: r.end, days: r.days, tz, label };
}
