import "server-only";
import { asSystem } from "./db";
import { tooMany } from "./errors";

/**
 * Fixed-window rate limiting stored in PostgreSQL, so limits hold across server
 * restarts and multiple app instances.
 */
export const LIMITS = {
  signup: { limit: 5, windowSec: 3600 },
  signupGlobal: { limit: 120, windowSec: 3600 },
  login: { limit: 10, windowSec: 900 },
  loginEmail: { limit: 8, windowSec: 900 },
  passwordReset: { limit: 5, windowSec: 3600 },
  emailResend: { limit: 5, windowSec: 3600 },
  verifyCode: { limit: 10, windowSec: 900 },
  post: { limit: 10, windowSec: 3600 },
  comment: { limit: 30, windowSec: 600 },
  like: { limit: 300, windowSec: 3600 },
  follow: { limit: 100, windowSec: 3600 },
  friendRequest: { limit: 40, windowSec: 86400 },
  friendSearch: { limit: 120, windowSec: 3600 },
  search: { limit: 300, windowSec: 600 },
  typing: { limit: 40, windowSec: 60 },
  reaction: { limit: 120, windowSec: 60 },
  messageEdit: { limit: 30, windowSec: 600 },
  planet: { limit: 30, windowSec: 3600 },
  call: { limit: 30, windowSec: 3600 },
  message: { limit: 30, windowSec: 60 },
  messageHour: { limit: 400, windowSec: 3600 },
  groupCreate: { limit: 10, windowSec: 86400 },
  upload: { limit: 60, windowSec: 3600 },
  report: { limit: 20, windowSec: 3600 },
  apply: { limit: 30, windowSec: 86400 },
  clubApply: { limit: 3, windowSec: 86400 },
  communityCreate: { limit: 5, windowSec: 86400 },
  eventCreate: { limit: 20, windowSec: 86400 },
  checkout: { limit: 20, windowSec: 3600 },
  export: { limit: 3, windowSec: 3600 },
  voiceSignal: { limit: 600, windowSec: 60 },
  view: { limit: 600, windowSec: 600 },
  general: { limit: 600, windowSec: 60 },
  // Writes that notify other members or leave audit records get their own, tighter budgets.
  eventUpdate: { limit: 40, windowSec: 86400 },
  channelCreate: { limit: 30, windowSec: 86400 },
  groupInvite: { limit: 100, windowSec: 86400 },
  invite: { limit: 60, windowSec: 3600 },
  manage: { limit: 300, windowSec: 3600 },
  settings: { limit: 120, windowSec: 600 },
  appeal: { limit: 10, windowSec: 86400 },
  verification: { limit: 10, windowSec: 3600 },
  purchase: { limit: 30, windowSec: 600 },
  questClaim: { limit: 40, windowSec: 600 },
  adTrack: { limit: 240, windowSec: 600 },
  feedback: { limit: 4, windowSec: 600 },
  feedbackDay: { limit: 12, windowSec: 86400 },
  assistant: { limit: 20, windowSec: 600 },
  assistantDay: { limit: 200, windowSec: 86400 },
} as const;
export type LimitName = keyof typeof LIMITS;

export async function rateLimit(name: LimitName, subject: string) {
  const { limit, windowSec } = LIMITS[name];
  const key = `${name}:${subject}`;
  const [row] = await asSystem(
    (tx) => tx<{ count: number; reset_in: number }[]>`
      insert into public.rate_limits as r (key, window_start, count)
      values (${key}, now(), 1)
      on conflict (key) do update set
        count = case when r.window_start < now() - make_interval(secs => ${windowSec}) then 1 else r.count + 1 end,
        window_start = case when r.window_start < now() - make_interval(secs => ${windowSec}) then now() else r.window_start end
      returning count, greatest(1, ceil(extract(epoch from (r.window_start + make_interval(secs => ${windowSec}) - now()))))::int as reset_in`,
  );
  if (row.count > limit) {
    const minutes = Math.ceil(row.reset_in / 60);
    throw tooMany(
      `You're doing that too often. Try again in ${minutes <= 1 ? "a minute" : `${minutes} minutes`}.`,
      row.reset_in,
    );
  }
}

export async function cleanupRateLimits() {
  await asSystem((tx) => tx`delete from public.rate_limits where window_start < now() - interval '2 days'`);
}
