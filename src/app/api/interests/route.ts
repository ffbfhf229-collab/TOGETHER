import { handler } from "@/server/api";
import { asGuest } from "@/server/db";
import type { Interest } from "@/lib/types";

export const GET = handler({ auth: "none" }, async () => {
  const items = await asGuest((tx) => tx<Interest[]>`select id, name, icon, color from public.interests where active order by sort_order, name`);
  return { items };
});
