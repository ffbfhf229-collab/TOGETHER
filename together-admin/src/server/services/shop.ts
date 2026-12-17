import "server-only";
import { createHash, randomBytes } from "node:crypto";
import sharp, { type OutputInfo } from "sharp";
import { z } from "zod";
import { dropTotal, json, sql, tx } from "../db";
import { audit } from "../audit";
import { AdminError, badRequest, conflict, notFound, zReason, zUuid } from "../http";
import { COSMETIC_KIND_KEYS, libraryArt, RARITIES, type CosmeticKind, type Rarity } from "../../../../src/lib/shop";
import { config } from "../env";
import { PRESETS } from "../../../../src/components/cosmetics/art";

/**
 * Shop management: cosmetic items, collections and uploaded artwork.
 * Members buy through the app's own database function (app.shop_purchase),
 * which checks status, dates, plan, stock and price again under a lock, so
 * whatever is set here is enforced at the moment of purchase.
 */
type Actor = { adminId: string; ip: string };
const PAGE = 25;
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const HEX = /^#[0-9a-f]{6}$/i;
const RARITY_KEYS = Object.keys(RARITIES) as [Rarity, ...Rarity[]];
const KINDS = COSMETIC_KIND_KEYS as [CosmeticKind, ...CosmeticKind[]];
const STATUSES = ["draft", "active", "retired"] as const;

export const assetUrl = (id: string | null) => (id ? `/api/shop/assets/${id}` : null);
/** Artwork that ships with the member app is shown from there (the console's image policy allows that address). */
const libraryUrl = (design: { preset?: string; src?: string } | null) => {
  const own = libraryArt(design);
  return own ? `${config().mainAppUrl}${own.src}` : null;
};

/** Lower-case words joined by hyphens, plus a short random tail when the name is taken. */
function slugify(name: string) {
  const base = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return base.length >= 2 ? base : `item-${randomBytes(3).toString("hex")}`;
}

const zDate = z.union([z.iso.datetime({ offset: true }), z.null()]).default(null);
const zOptionalText = (max: number) => z.string().trim().max(max, `At most ${max} characters.`).default("");

// ─── Items ──────────────────────────────────────────────────────────────────

export const itemQuery = z.object({
  q: z.string().trim().max(80).default(""),
  kind: z.enum(["all", ...KINDS]).default("all"),
  status: z.enum(["all", ...STATUSES]).default("all"),
  collection: z.union([zUuid, z.literal("none"), z.literal("all")]).default("all"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export type AdminItem = {
  id: string; slug: string; kind: CosmeticKind; name: string; description: string; rarity: Rarity; price_coins: number;
  plan_required: "free" | "premium"; collection_id: string | null; collection: string | null; design: { preset?: string; colors?: string[]; tone?: "light" | "dark" };
  asset_id: string | null; available_from: Date | null; available_until: Date | null; stock_limit: number | null; sold_count: number;
  featured: boolean; status: (typeof STATUSES)[number]; sort_order: number; owners: number; coins_spent: number; updated_at: Date;
};

export async function listItems(query: z.infer<typeof itemQuery>) {
  const s = sql();
  const like = `%${likeEscape(query.q)}%`;
  const rows = await s<(AdminItem & { total: number })[]>`
    select i.id, i.slug, i.kind, i.name, i.description, i.rarity, i.price_coins, i.plan_required, i.collection_id, c.name as collection,
           i.design, i.asset_id, i.available_from, i.available_until, i.stock_limit, i.sold_count, i.featured, i.status, i.sort_order, i.updated_at,
           (select count(*)::int from public.shop_purchases b where b.item_id = i.id and b.refunded_at is null) as owners,
           (select coalesce(sum(price_paid), 0)::int from public.shop_purchases b where b.item_id = i.id and b.refunded_at is null) as coins_spent,
           count(*) over ()::int as total
    from public.shop_items i left join public.shop_collections c on c.id = i.collection_id
    where (${query.kind} = 'all' or i.kind = ${query.kind})
      and (${query.status} = 'all' or i.status = ${query.status})
      and (${query.collection} = 'all' or (${query.collection} = 'none' and i.collection_id is null) or i.collection_id::text = ${query.collection})
      and (${query.q} = '' or i.name ilike ${like} or i.slug ilike ${like} or i.description ilike ${like})
    order by i.kind, i.sort_order, i.created_at, i.id
    limit ${PAGE} offset ${(query.page - 1) * PAGE}`;
  const [stats] = await s<{ active: number; draft: number; retired: number; purchases: number; coins: number; owners: number }[]>`
    select count(*) filter (where status = 'active')::int as active, count(*) filter (where status = 'draft')::int as draft,
           count(*) filter (where status = 'retired')::int as retired,
           (select count(*)::int from public.shop_purchases where refunded_at is null) as purchases,
           (select coalesce(sum(price_paid), 0)::float8 from public.shop_purchases where refunded_at is null) as coins,
           (select count(distinct user_id)::int from public.shop_purchases where refunded_at is null) as owners
    from public.shop_items`;
  return { items: dropTotal(rows).map((r) => ({ ...r, asset_url: assetUrl(r.asset_id) ?? libraryUrl(r.design) })), total: rows[0]?.total ?? 0, page: query.page, pageSize: PAGE, stats };
}

const art = z.discriminatedUnion("type", [
  z.object({ type: z.literal("preset"), preset: z.string().max(30), colors: z.array(z.string().regex(HEX, "Use colours like #5a14fb.")).max(6, "At most 6 colours.") }).strict(),
  z.object({ type: z.literal("upload"), assetId: zUuid }).strict(),
  // Artwork that ships with the member app in public/assets/shop/ (see libraryArt).
  z.object({ type: z.literal("library"), src: z.string().max(120), tone: z.enum(["light", "dark"]).default("dark") }).strict(),
]);

export const itemInput = z
  .object({
    kind: z.enum(KINDS),
    name: z.string().trim().min(2, "At least 2 characters.").max(60, "At most 60 characters."),
    description: zOptionalText(300),
    rarity: z.enum(RARITY_KEYS),
    price: z.number().int("Use whole Coins.").min(0, "Use 0 or more.").max(1_000_000, "At most 1,000,000 Coins."),
    planRequired: z.enum(["free", "premium"]),
    collectionId: zUuid.nullable().default(null),
    art,
    availableFrom: zDate,
    availableUntil: zDate,
    stockLimit: z.number().int().min(1, "At least 1.").max(1_000_000).nullable().default(null),
    featured: z.boolean().default(false),
    sortOrder: z.number().int().min(-100_000).max(100_000).default(0),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.availableFrom && v.availableUntil && Date.parse(v.availableUntil) <= Date.parse(v.availableFrom)) {
      ctx.addIssue({ code: "custom", path: ["availableUntil"], message: "Must be after the start." });
    }
    if (v.art.type === "preset" && !(PRESETS[v.kind] as readonly string[]).includes(v.art.preset)) {
      ctx.addIssue({ code: "custom", path: ["art", "preset"], message: "This design isn't available for this kind of item." });
    }
  });
type ItemInput = z.infer<typeof itemInput>;

/** Turns the form's artwork choice into the stored design and asset. Uploaded art keeps the tone measured on upload. */
async function designOf(input: ItemInput) {
  if (input.art.type === "preset") return { design: { preset: input.art.preset, colors: input.art.colors }, assetId: null };
  if (input.art.type === "library") {
    const own = libraryArt({ preset: "image", src: input.art.src });
    if (!own) throw badRequest("This artwork isn't part of the app.", { art: "Unknown artwork" });
    return { design: { preset: "image", src: own.src, tone: input.art.tone }, assetId: null };
  }
  const [a] = await sql()<{ id: string; animated: boolean }[]>`select id, animated from public.shop_assets where id = ${input.art.assetId}`;
  if (!a) throw badRequest("The uploaded image was not found. Upload it again.", { "art.assetId": "Missing upload" });
  if (a.animated && input.kind !== "animated_banner") throw badRequest("Animated images are only for animated banners.", { "art.assetId": "Animated image" });
  return { design: { tone: await measureTone(a.id) }, assetId: a.id };
}

export async function createItem(input: ItemInput, reason: string, actor: Actor) {
  const { design, assetId } = await designOf(input);
  return tx(async (t) => {
    let slug = slugify(input.name);
    const [taken] = await t`select 1 from public.shop_items where slug = ${slug}`;
    if (taken) slug = `${slug.slice(0, 42)}-${randomBytes(3).toString("hex")}`;
    const [row] = await t<{ id: string }[]>`
      insert into public.shop_items (slug, kind, name, description, rarity, price_coins, plan_required, collection_id, design, asset_id,
                                     available_from, available_until, stock_limit, featured, status, sort_order)
      values (${slug}, ${input.kind}, ${input.name}, ${input.description}, ${input.rarity}, ${input.price}, ${input.planRequired}, ${input.collectionId},
              ${json(design)}, ${assetId}, ${input.availableFrom}, ${input.availableUntil}, ${input.stockLimit}, ${input.featured}, 'draft', ${input.sortOrder})
      returning id`;
    await audit(t, { ...actor, action: "shop.item_created", targetType: "shop_item", targetId: row.id, reason, metadata: { name: input.name, kind: input.kind, price: input.price, plan: input.planRequired } });
    return { ok: true, id: row.id };
  });
}

export async function updateItem(id: string, input: ItemInput, reason: string, actor: Actor) {
  const { design, assetId } = await designOf(input);
  return tx(async (t) => {
    const [before] = await t<AdminItem[]>`select * from public.shop_items where id = ${id} for update`;
    if (!before) throw notFound("Item not found.");
    const [{ sold }] = await t<{ sold: number }[]>`select count(*)::int as sold from public.shop_purchases where item_id = ${id}`;
    // Members who own it have it in a slot of this kind; another kind would no longer fit there.
    if (sold > 0 && before.kind !== input.kind) throw badRequest("Members already own this item, so its kind can't change. Create a new item instead.", { kind: "Already bought" });
    if (input.stockLimit !== null && input.stockLimit < before.sold_count) throw badRequest(`${before.sold_count} are already sold, so the limit can't be lower.`, { stockLimit: "Below sold count" });
    await t`
      update public.shop_items set kind = ${input.kind}, name = ${input.name}, description = ${input.description}, rarity = ${input.rarity},
        price_coins = ${input.price}, plan_required = ${input.planRequired}, collection_id = ${input.collectionId}, design = ${json(design)}, asset_id = ${assetId},
        available_from = ${input.availableFrom}, available_until = ${input.availableUntil}, stock_limit = ${input.stockLimit},
        featured = ${input.featured}, sort_order = ${input.sortOrder}
      where id = ${id}`;
    const changed = Object.fromEntries(
      ([["name", before.name, input.name], ["price", before.price_coins, input.price], ["plan", before.plan_required, input.planRequired], ["rarity", before.rarity, input.rarity], ["featured", before.featured, input.featured], ["stockLimit", before.stock_limit, input.stockLimit]] as const)
        .filter(([, a, b]) => a !== b).map(([k, a, b]) => [k, { from: a, to: b }]),
    );
    await audit(t, { ...actor, action: "shop.item_updated", targetType: "shop_item", targetId: id, reason, metadata: { name: input.name, changed } });
    return { ok: true };
  });
}

export const statusInput = z.object({ status: z.enum(STATUSES), expected: z.enum(STATUSES), reason: zReason }).strict();

/** Draft → active (published), active ⇄ retired. Something members bought never goes back to draft. */
export async function setItemStatus(id: string, body: z.infer<typeof statusInput>, actor: Actor) {
  return tx(async (t) => {
    const [item] = await t<{ status: string; name: string }[]>`select status, name from public.shop_items where id = ${id} for update`;
    if (!item) throw notFound("Item not found.");
    if (item.status !== body.expected) throw conflict("This item changed in the meantime. Refresh and try again.");
    if (body.status === item.status) return { ok: true };
    if (body.status === "draft") {
      const [bought] = await t`select 1 from public.shop_purchases where item_id = ${id} limit 1`;
      if (bought) throw conflict("Members already bought this item. Retire it instead.");
    }
    await t`update public.shop_items set status = ${body.status} where id = ${id}`;
    await audit(t, { ...actor, action: `shop.item_${body.status === "active" ? "published" : body.status === "retired" ? "retired" : "unpublished"}`, targetType: "shop_item", targetId: id, reason: body.reason, metadata: { name: item.name, from: item.status, to: body.status } });
    return { ok: true };
  });
}

export async function deleteItem(id: string, reason: string, actor: Actor) {
  return tx(async (t) => {
    const [item] = await t<{ status: string; name: string }[]>`select status, name from public.shop_items where id = ${id} for update`;
    if (!item) throw notFound("Item not found.");
    const [bought] = await t`select 1 from public.shop_purchases where item_id = ${id} limit 1`;
    if (bought || item.status !== "draft") throw conflict("Only drafts that nobody bought can be deleted. Retire this item instead.");
    await t`delete from public.shop_items where id = ${id}`;
    await audit(t, { ...actor, action: "shop.item_deleted", targetType: "shop_item", targetId: id, reason, metadata: { name: item.name } });
    return { ok: true };
  });
}

// ─── Collections ────────────────────────────────────────────────────────────

export async function listCollections() {
  return sql()`
    select c.id, c.slug, c.name, c.description, c.kind, c.starts_at, c.ends_at, c.status, c.sort_order,
           (select count(*)::int from public.shop_items i where i.collection_id = c.id) as items,
           (select count(*)::int from public.shop_items i where i.collection_id = c.id and i.status = 'active') as active_items
    from public.shop_collections c order by c.sort_order, c.created_at`;
}

export const collectionInput = z
  .object({
    name: z.string().trim().min(2, "At least 2 characters.").max(60, "At most 60 characters."),
    description: zOptionalText(300),
    kind: z.enum(["standard", "seasonal", "limited", "exclusive"]),
    startsAt: zDate,
    endsAt: zDate,
    status: z.enum(STATUSES),
    sortOrder: z.number().int().min(-100_000).max(100_000).default(0),
    reason: zReason,
  })
  .strict()
  .refine((v) => !v.startsAt || !v.endsAt || Date.parse(v.endsAt) > Date.parse(v.startsAt), { path: ["endsAt"], message: "Must be after the start." })
  .refine((v) => v.kind !== "limited" || !!v.endsAt, { path: ["endsAt"], message: "A limited collection needs an end." });

export async function saveCollection(id: string | null, v: z.infer<typeof collectionInput>, actor: Actor) {
  return tx(async (t) => {
    let target = id;
    if (id) {
      const [before] = await t`select id from public.shop_collections where id = ${id} for update`;
      if (!before) throw notFound("Collection not found.");
      await t`update public.shop_collections set name = ${v.name}, description = ${v.description}, kind = ${v.kind}, starts_at = ${v.startsAt},
              ends_at = ${v.endsAt}, status = ${v.status}, sort_order = ${v.sortOrder} where id = ${id}`;
    } else {
      let slug = slugify(v.name);
      const [taken] = await t`select 1 from public.shop_collections where slug = ${slug}`;
      if (taken) slug = `${slug.slice(0, 42)}-${randomBytes(3).toString("hex")}`;
      const [row] = await t<{ id: string }[]>`
        insert into public.shop_collections (slug, name, description, kind, starts_at, ends_at, status, sort_order)
        values (${slug}, ${v.name}, ${v.description}, ${v.kind}, ${v.startsAt}, ${v.endsAt}, ${v.status}, ${v.sortOrder}) returning id`;
      target = row.id;
    }
    await audit(t, { ...actor, action: id ? "shop.collection_updated" : "shop.collection_created", targetType: "shop_collection", targetId: target, reason: v.reason, metadata: { name: v.name, kind: v.kind, status: v.status } });
    return { ok: true, id: target };
  });
}

// ─── Uploaded artwork ───────────────────────────────────────────────────────

const MAX_UPLOAD = 12 * 1024 * 1024;
/** Output size per kind. Avatar art uses the app's 160-unit square (the picture is the middle circle). */
const SIZES: Record<CosmeticKind, { width: number; height: number; fit: "cover" | "contain" | "inside" }> = {
  banner: { width: 1500, height: 500, fit: "cover" },
  animated_banner: { width: 1200, height: 400, fit: "cover" },
  avatar_frame: { width: 480, height: 480, fit: "contain" },
  avatar_decoration: { width: 480, height: 480, fit: "contain" },
  profile_background: { width: 2000, height: 2000, fit: "inside" },
  profile_effect: { width: 1600, height: 1600, fit: "inside" },
  nameplate: { width: 800, height: 200, fit: "cover" },
};

/** Only real raster images: decided by the first bytes, never by the name or the type the browser claims. */
function sniff(b: Buffer) {
  if (b.length > 8 && b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (b.length > 6 && (b.toString("ascii", 0, 6) === "GIF87a" || b.toString("ascii", 0, 6) === "GIF89a")) return "gif";
  return null;
}

/** Average brightness decides whether text on the artwork should be light or dark. */
async function toneOfImage(data: Buffer): Promise<"light" | "dark"> {
  const { data: px } = await sharp(data, { animated: false }).flatten({ background: "#808080" }).resize(24, 24, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let sum = 0;
  for (let i = 0; i < px.length; i += 3) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  return sum / (px.length / 3) / 255 > 0.6 ? "light" : "dark";
}
async function measureTone(id: string) {
  const [a] = await sql()<{ data: Buffer }[]>`select data from public.shop_assets where id = ${id}`;
  return a ? toneOfImage(a.data) : "dark";
}

export const uploadQuery = z.object({ kind: z.enum(KINDS) });

/** Re-encodes an upload to WebP at the size its kind needs: no metadata, no original bytes are kept. */
export async function uploadAsset(raw: Buffer, kind: CosmeticKind, actor: Actor) {
  if (!raw.length) throw badRequest("Choose an image.");
  if (raw.length > MAX_UPLOAD) throw new AdminError(413, "too_large", "The image is too large (max 12 MB).");
  const format = sniff(raw);
  if (!format) throw badRequest("Use a PNG, JPG, WebP or GIF image.");
  const animated = kind === "animated_banner";
  const size = SIZES[kind];
  let out: { data: Buffer; info: OutputInfo };
  let frames = 1;
  try {
    const meta = await sharp(raw, { animated, limitInputPixels: 60_000_000 }).metadata();
    frames = animated ? meta.pages ?? 1 : 1;
    if (animated && frames > 300) throw badRequest("The animation has too many frames (max 300).");
    out = await sharp(raw, { animated, failOn: "error", limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: size.width, height: size.height, fit: size.fit, withoutEnlargement: size.fit === "inside", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: animated ? 75 : 86, effort: 4, alphaQuality: 90 })
      .toBuffer({ resolveWithObject: true });
  } catch (e) {
    if (e instanceof AdminError) throw e;
    throw badRequest("This image could not be read. Try a different file.");
  }
  if (out.data.length > 4 * 1024 * 1024) throw badRequest("After conversion the image is still larger than 4 MB. Use a shorter or smaller animation.");
  const sha = createHash("sha256").update(out.data).digest("hex");
  const tone = await toneOfImage(out.data);
  const height = animated && frames > 1 ? Math.round(out.info.height / frames) : out.info.height;
  return tx(async (t) => {
    const [existing] = await t<{ id: string }[]>`select id from public.shop_assets where sha256 = ${sha}`;
    if (existing) return { id: existing.id, url: assetUrl(existing.id), tone, width: out.info.width, height, animated: animated && frames > 1 };
    const [row] = await t<{ id: string }[]>`
      insert into public.shop_assets (mime, width, height, animated, size_bytes, sha256, data)
      values ('image/webp', ${out.info.width}, ${height}, ${animated && frames > 1}, ${out.data.length}, ${sha}, ${out.data}) returning id`;
    await audit(t, { ...actor, action: "shop.asset_uploaded", targetType: "shop_asset", targetId: row.id, metadata: { kind, bytes: out.data.length, width: out.info.width, height, frames } });
    return { id: row.id, url: assetUrl(row.id), tone, width: out.info.width, height, animated: animated && frames > 1 };
  });
}

export async function readAsset(id: string) {
  const [a] = await sql()<{ mime: string; data: Buffer }[]>`select mime, data from public.shop_assets where id = ${id}`;
  if (!a) throw notFound();
  return a;
}
