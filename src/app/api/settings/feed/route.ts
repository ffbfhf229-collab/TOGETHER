import { z } from "zod";
import { handler } from "@/server/api";
import { badRequest } from "@/server/errors";
import { LANGUAGE_CODE_SET } from "@/lib/geo";
import { FEED_SHOW_KEYS, MAX_FEED_GAMES, MAX_FEED_LANGUAGES, normalizeFeedPrefs, type FeedShowKey } from "@/lib/feed-prefs";

const schema = z.object({
  languages: z.array(z.string().refine((c) => LANGUAGE_CODE_SET.has(c), "Unknown language")).max(MAX_FEED_LANGUAGES).optional(),
  games: z.array(z.string().trim().min(1).max(40)).max(MAX_FEED_GAMES).optional(),
  show: z.partialRecord(z.enum(FEED_SHOW_KEYS), z.boolean()).optional(),
});

export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  const [row] = await db((tx) => tx<{ feed: unknown }[]>`select feed from public.user_preferences where user_id = ${user.id}`);
  return { feed: normalizeFeedPrefs(row?.feed) };
});

export const PATCH = handler({ auth: "user", limit: "settings", body: schema }, async ({ user, db, body }) => {
  const feed = await db(async (tx) => {
    await tx`insert into public.user_preferences (user_id) values (${user.id}) on conflict (user_id) do nothing`;
    const [row] = await tx<{ feed: unknown }[]>`select feed from public.user_preferences where user_id = ${user.id} for update`;
    const now = normalizeFeedPrefs(row?.feed);
    const next = {
      languages: body.languages ?? now.languages,
      // Same game twice, in any case, is kept once.
      games: body.games ? body.games.filter((g, i, all) => all.findIndex((x) => x.toLowerCase() === g.toLowerCase()) === i) : now.games,
      show: { ...now.show, ...(body.show as Partial<Record<FeedShowKey, boolean>> | undefined) },
    };
    if (!Object.values(next.show).some(Boolean)) throw badRequest("Keep at least one kind of post in your feed.");
    await tx`update public.user_preferences set feed = ${tx.json(next as never)}::jsonb where user_id = ${user.id}`;
    return next;
  });
  return { feed };
});
