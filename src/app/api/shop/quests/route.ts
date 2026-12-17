import { handler } from "@/server/api";
import { listQuests } from "@/server/shop";

/** Active quests with progress counted from the member's real activity. */
export const GET = handler({}, async ({ db }) => ({ items: await db((tx) => listQuests(tx)) }));
