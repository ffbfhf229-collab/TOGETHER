import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { idSchema } from "@/lib/validation";
import { notFound } from "@/server/errors";

/** Artwork of a cosmetic uploaded by the team, once its item was published (drafts stay private to the Admin).
 * The bytes behind an id never change, so it can be cached for good. */
export const GET = handler({ auth: "none" }, async ({ params }) => {
  const id = idSchema.parse(params.id);
  const [a] = await asSystem((tx) => tx<{ mime: string; data: Buffer }[]>`select a.mime, a.data from public.shop_assets a
      where a.id = ${id} and exists (select 1 from public.shop_items i where i.asset_id = a.id and i.status <> 'draft')`);
  if (!a) throw notFound();
  return new Response(new Uint8Array(a.data), {
    headers: { "Content-Type": a.mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
});
