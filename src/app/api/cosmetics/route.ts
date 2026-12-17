import { z } from "zod";
import { handler } from "@/server/api";
import { equippedFor } from "@/server/shop";

const ids = z.array(z.uuid()).max(100);

/** What the listed members show next to their name (`?ids=a,b,c`, up to 100). Batched by the browser. */
export const GET = handler({}, async ({ db, query }) => {
  const list = ids.parse([...new Set((query.get("ids") ?? "").split(",").filter(Boolean))]);
  return { items: await db((tx) => equippedFor(tx, list)) };
});
