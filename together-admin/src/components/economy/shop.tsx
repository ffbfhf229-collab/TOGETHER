"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { Coins, Layers, Package, Plus, Receipt, Search, Sparkles, Upload, UserRound, X } from "lucide-react";
import { COSMETIC_KINDS, libraryArt, RARITIES, type Cosmetic, type CosmeticKind, type Rarity } from "../../../../src/lib/shop";
import { PRESETS } from "../../../../src/components/cosmetics/art";
import { api, ApiError, ago, bytes, date, int, qs, useApi } from "@/lib/client";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, Modal, Pager, SkeletonRows, Stat, Switch, useToast, type Tone } from "@/components/ui";
import { useDebounced } from "@/components/hooks";
import { ArtPreview } from "./art-preview";
import { coins } from "./coins";

type Status = "draft" | "active" | "retired";
type Item = {
  id: string; slug: string; kind: CosmeticKind; name: string; description: string; rarity: Rarity; price_coins: number; plan_required: "free" | "premium";
  collection_id: string | null; collection: string | null; design: { preset?: string; colors?: string[]; tone?: "light" | "dark" }; asset_id: string | null; asset_url: string | null;
  available_from: string | null; available_until: string | null; stock_limit: number | null; sold_count: number; featured: boolean; status: Status; sort_order: number; owners: number; coins_spent: number; updated_at: string;
};
type Collection = { id: string; slug: string; name: string; description: string; kind: "standard" | "seasonal" | "limited" | "exclusive"; starts_at: string | null; ends_at: string | null; status: Status; sort_order: number; items: number; active_items: number };
type Purchase = { id: string; user_id: string; username: string | null; item_id: string; item: string; kind: CosmeticKind; price_paid: number; created_at: string; refunded_at: string | null; refund_reason: string | null };
type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

const KINDS = Object.keys(COSMETIC_KINDS) as CosmeticKind[];
const STATUS_TONE: Record<Status, Tone> = { draft: "neutral", active: "good", retired: "warning" };
const STATUS_LABEL: Record<Status, string> = { draft: "Draft", active: "In the Shop", retired: "Retired" };
// PREMIUM includes members still on the earlier Plus and Master plans.
const PLAN_LABEL = { free: "Everyone", premium: "PREMIUM members" } as const;
const COLLECTION_KINDS = { standard: "Standard", seasonal: "Seasonal", limited: "Limited", exclusive: "Exclusive" } as const;
const DEFAULT_COLORS = ["#5a14fb", "#15161a", "#dac1fc", "#8f97a4"];
const MAX_UPLOAD = 12 * 1024 * 1024;

/** ISO time ⇄ the value of a datetime-local input, in the browser's time zone. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);
const window_ = (from: string | null, until: string | null) => (from || until ? `${from ? date(from) : "Now"} – ${until ? date(until) : "open end"}` : "Always");
const unprefix = (fields: Record<string, string> | undefined, prefix: string) => Object.fromEntries(Object.entries(fields ?? {}).map(([k, v]) => [k.startsWith(prefix) ? k.slice(prefix.length) : k, v]));

export function ShopView() {
  const [tab, setTab] = useState<"items" | "collections" | "purchases">("items");
  const tabs = [["items", "Items", Package], ["collections", "Collections", Layers], ["purchases", "Purchases", Receipt]] as const;
  return (
    <div data-testid="shop">
      <div className="tabs" role="tablist" aria-label="Shop">
        {tabs.map(([k, label, Icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`tab-${k}`}>
            <Icon size={14} style={{ verticalAlign: -2, marginRight: 6 }} aria-hidden />{label}
          </button>
        ))}
      </div>
      <div role="tabpanel" style={{ marginTop: 22 }}>{tab === "items" ? <Items /> : tab === "collections" ? <Collections /> : <Purchases />}</div>
    </div>
  );
}

// ─── Items ──────────────────────────────────────────────────────────────────

function Items() {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Item | "new" | null>(null);
  const [change, setChange] = useState<{ item: Item; to: Status | "delete" } | null>(null);
  const debounced = useDebounced(q.trim());
  const toast = useToast();
  const { data, error, mutate } = useApi<Page<Item> & { stats: { active: number; draft: number; retired: number; purchases: number; coins: number; owners: number } }>(`/api/shop/items${qs({ q: debounced, kind, status, page })}`);
  const verb = change?.to === "active" ? (change.item.status === "draft" ? "Publish" : "Bring back") : change?.to === "retired" ? "Retire" : "Delete";
  return (
    <div className="stack" style={{ gap: 22 }}>
      {data && (
        <div className="grid grid-4">
          <Stat label="In the Shop" icon={<Sparkles />} value={int(data.stats.active)} foot={<>{int(data.stats.draft)} drafts · {int(data.stats.retired)} retired</>} />
          <Stat label="Purchases" icon={<Receipt />} value={int(data.stats.purchases)} foot="Not counting refunds" />
          <Stat label="Coins spent" icon={<Coins />} value={int(data.stats.coins)} foot="On items members still own" />
          <Stat label="Members who bought" icon={<UserRound />} value={int(data.stats.owners)} />
        </div>
      )}
      <Card pad={false} title="Items" actions={<button className="btn sm primary" onClick={() => setEditing("new")} data-testid="item-new"><Plus size={14} /> New item</button>}>
        <div className="collection-toolbar">
          <label className="search"><Search size={16} aria-hidden /><input className="input" type="search" value={q} maxLength={80} placeholder="Search items" aria-label="Search items" onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
          <select className="select" aria-label="Kind" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
            <option value="all">All kinds</option>
            {KINDS.map((k) => <option key={k} value={k}>{COSMETIC_KINDS[k].label}</option>)}
          </select>
          <select className="select" aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="all">Any status</option>
            {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </div>
        {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty icon={<Package />} title="No items match" text="Change the filters, or create a new item. New items start as drafts that members can't see." /> : (
          <>
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Item</th><th>Rarity</th><th className="tabular">Price</th><th>Who can buy</th><th>Status</th><th className="tabular">Owners</th><th /></tr></thead>
              <tbody>{data.items.map((it) => (
                <tr key={it.id} data-testid="item-row">
                  <td>
                    <div className="item-cell">
                      <ArtPreview item={asCosmetic(it)} size="sm" label="Alex" />
                      <div style={{ minWidth: 0 }}>
                        <button className="collection-name link" onClick={() => setEditing(it)}>{it.name}</button>
                        <div className="collection-meta">{COSMETIC_KINDS[it.kind].label}{it.collection ? ` · ${it.collection}` : ""}{it.featured ? " · Featured" : ""}</div>
                      </div>
                    </div>
                  </td>
                  <td>{RARITIES[it.rarity]}</td>
                  <td className="tabular">{it.price_coins ? int(it.price_coins) : "Free"}</td>
                  <td className="muted">{PLAN_LABEL[it.plan_required]}{it.stock_limit ? <div className="collection-meta">{int(it.sold_count)} of {int(it.stock_limit)} sold</div> : null}</td>
                  <td><Badge tone={STATUS_TONE[it.status]}>{STATUS_LABEL[it.status]}</Badge>{(it.available_from || it.available_until) && <div className="collection-meta">{window_(it.available_from, it.available_until)}</div>}</td>
                  <td className="tabular">{int(it.owners)}</td>
                  <td>
                    <div className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                      {it.status === "draft" && <button className="btn sm" onClick={() => setChange({ item: it, to: "active" })}>Publish</button>}
                      {it.status === "active" && <button className="btn sm ghost" onClick={() => setChange({ item: it, to: "retired" })}>Retire</button>}
                      {it.status === "retired" && <button className="btn sm ghost" onClick={() => setChange({ item: it, to: "active" })}>Bring back</button>}
                      {it.status === "draft" && it.sold_count === 0 && <button className="btn sm ghost icon" aria-label={`Delete ${it.name}`} title="Delete draft" onClick={() => setChange({ item: it, to: "delete" })}><X size={14} /></button>}
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
          </>
        )}
      </Card>
      {editing && <ItemEditor item={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => mutate()} />}
      <ActionModal
        open={!!change}
        onClose={() => setChange(null)}
        title={`${verb}: ${change?.item.name ?? ""}`}
        tone={change?.to === "delete" || change?.to === "retired" ? "danger" : "primary"}
        description={change?.to === "active" ? "Members can see and buy it as soon as its time window allows." : change?.to === "retired" ? "It leaves the Shop. Members who own it keep it and can keep wearing it." : "The draft is removed for good. Nobody has bought it."}
        confirmLabel={verb}
        onSubmit={async ({ reason }) => {
          const it = change!.item;
          if (change!.to === "delete") await api(`/api/shop/items/${it.id}`, { method: "DELETE", body: { reason } });
          else await api(`/api/shop/items/${it.id}`, { method: "PATCH", body: { status: change!.to, expected: it.status, reason } });
          toast("good", change!.to === "delete" ? "Draft deleted" : "Status changed");
          await mutate();
        }}
        testId="item-status"
      />
    </div>
  );
}

const asCosmetic = (it: Pick<Item, "id" | "kind" | "name" | "design" | "asset_url">): Cosmetic => ({ id: it.id, kind: it.kind, name: it.name, design: it.design, assetUrl: it.asset_url });

type Draft = {
  kind: CosmeticKind; name: string; description: string; rarity: Rarity; price: string; planRequired: Item["plan_required"]; collectionId: string;
  art: "preset" | "upload" | "library"; library: { src: string; url: string; tone: "light" | "dark" } | null; preset: string; colors: string[]; asset: { id: string; url: string; tone: "light" | "dark"; width: number; height: number; animated: boolean } | null;
  availableFrom: string; availableUntil: string; stockLimit: string; featured: boolean; sortOrder: string; reason: string;
};

const draftOf = (it: Item | null): Draft => ({
  kind: it?.kind ?? "banner",
  name: it?.name ?? "",
  description: it?.description ?? "",
  rarity: it?.rarity ?? "common",
  price: String(it?.price_coins ?? 100),
  planRequired: it?.plan_required ?? "free",
  collectionId: it?.collection_id ?? "",
  art: it?.asset_id ? "upload" : libraryArt(it?.design) ? "library" : "preset",
  // Artwork that ships with the member app (the Signature banners). It stays as it is unless another source is chosen.
  library: it && !it.asset_id && it.asset_url && libraryArt(it.design) ? { src: libraryArt(it.design)!.src, url: it.asset_url, tone: it.design.tone ?? "dark" } : null,
  preset: it?.design.preset ?? PRESETS.banner[0],
  colors: it?.design.colors?.length ? it.design.colors.slice(0, 4) : DEFAULT_COLORS,
  asset: it?.asset_id && it.asset_url ? { id: it.asset_id, url: it.asset_url, tone: it.design.tone ?? "dark", width: 0, height: 0, animated: false } : null,
  availableFrom: toLocal(it?.available_from ?? null),
  availableUntil: toLocal(it?.available_until ?? null),
  stockLimit: it?.stock_limit ? String(it.stock_limit) : "",
  featured: it?.featured ?? false,
  sortOrder: String(it?.sort_order ?? 0),
  reason: "",
});

function ItemEditor({ item, onClose, onSaved }: { item: Item | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(() => draftOf(item));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const { data: cols } = useApi<{ items: Collection[] }>("/api/shop/collections");
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const presets = PRESETS[d.kind] as readonly string[];
  const sold = (item?.sold_count ?? 0) > 0;

  const changeKind = (kind: CosmeticKind) => {
    const list = PRESETS[kind] as readonly string[];
    setD((x) => ({ ...x, kind, preset: list.includes(x.preset) ? x.preset : list[0], asset: kind === x.kind ? x.asset : null }));
  };

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setErrors((e) => ({ ...e, art: "" }));
    if (f.size > MAX_UPLOAD) return setErrors((e) => ({ ...e, art: `This file is ${bytes(f.size)}. The limit is 12 MB.` }));
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) return setErrors((e) => ({ ...e, art: "Use a PNG, JPEG, WebP or GIF image." }));
    setUploading(true);
    try {
      const a = await api<{ id: string; url: string; tone: "light" | "dark"; width: number; height: number; animated: boolean }>(`/api/shop/assets${qs({ kind: d.kind })}`, { file: f });
      setD((x) => ({ ...x, art: "upload", asset: a }));
    } catch (e) {
      setErrors((x) => ({ ...x, art: e instanceof Error ? e.message : "The upload failed." }));
    } finally {
      setUploading(false);
      if (file.current) file.current.value = "";
    }
  };

  const save = async () => {
    setBusy(true);
    setMessage("");
    setErrors({});
    const body = {
      item: {
        kind: d.kind, name: d.name.trim(), description: d.description.trim(), rarity: d.rarity, price: Math.trunc(Number(d.price)), planRequired: d.planRequired,
        collectionId: d.collectionId || null,
        art: d.art === "upload" && d.asset ? { type: "upload", assetId: d.asset.id }
          : d.art === "library" && d.library ? { type: "library", src: d.library.src, tone: d.library.tone }
          : { type: "preset", preset: d.preset, colors: d.colors },
        availableFrom: fromLocal(d.availableFrom), availableUntil: fromLocal(d.availableUntil),
        stockLimit: d.stockLimit ? Math.trunc(Number(d.stockLimit)) : null, featured: d.featured, sortOrder: Math.trunc(Number(d.sortOrder) || 0),
      },
      reason: d.reason.trim(),
    };
    try {
      if (item) await api(`/api/shop/items/${item.id}`, { method: "PUT", body });
      else await api("/api/shop/items", { body });
      toast("good", item ? "Item saved" : "Draft created. Publish it when it's ready.");
      onSaved();
      onClose();
    } catch (e) {
      if (e instanceof ApiError) {
        const f = unprefix(e.fields, "item.");
        setErrors({ ...f, art: f["art.preset"] ?? f["art.assetId"] ?? f.art ?? "" });
        setMessage(e.message === "Invalid request." ? "Check the highlighted fields." : e.message);
      } else setMessage("Saving failed.");
    } finally {
      setBusy(false);
    }
  };

  const preview: Cosmetic = d.art === "library" && d.library
    ? { id: "preview", kind: d.kind, name: d.name || "New item", design: { preset: "image", src: d.library.src, tone: d.library.tone }, assetUrl: d.library.url }
    : { id: "preview", kind: d.kind, name: d.name || "New item", design: d.art === "upload" && d.asset ? { tone: d.asset.tone } : { preset: d.preset, colors: d.colors }, assetUrl: d.art === "upload" && d.asset ? d.asset.url : null };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={item ? `Edit ${item.name}` : "New Shop item"}
      description={item ? `${STATUS_LABEL[item.status]} · ${int(item.owners)} owners · updated ${ago(item.updated_at)}` : "New items are saved as drafts. Members only see them after you publish."}
      testId="item-editor"
      footer={<>
        {message && <span className="form-error" role="alert" style={{ marginRight: "auto" }}>{message}</span>}
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy || uploading || d.reason.trim().length < 3} onClick={save} data-testid="item-save">{busy ? "Saving…" : item ? "Save changes" : "Create draft"}</button>
      </>}
    >
      <div className="editor">
        <div className="form-grid">
          <Field label="Kind" htmlFor="it-kind" error={errors.kind} hint={sold ? "Locked: members already own this item." : undefined}>
            <select id="it-kind" className="select" value={d.kind} disabled={sold} onChange={(e) => changeKind(e.target.value as CosmeticKind)} data-testid="item-kind">
              {KINDS.map((k) => <option key={k} value={k}>{COSMETIC_KINDS[k].label}</option>)}
            </select>
          </Field>
          <Field label="Name" htmlFor="it-name" error={errors.name}><input id="it-name" className="input" maxLength={60} value={d.name} onChange={(e) => set("name", e.target.value)} data-testid="item-name" /></Field>
          <div className="span-2"><Field label="Description" htmlFor="it-desc" error={errors.description} hint={`${d.description.length}/300`}><textarea id="it-desc" className="textarea" rows={2} maxLength={300} value={d.description} onChange={(e) => set("description", e.target.value)} /></Field></div>

          <div className="span-2">
            <Field label="Artwork" error={errors.art}>
              <div className="seg" role="group" aria-label="Artwork source" style={{ marginBottom: 12 }}>
                <button type="button" aria-pressed={d.art === "preset"} onClick={() => set("art", "preset")}>Built-in design</button>
                <button type="button" aria-pressed={d.art === "upload"} onClick={() => set("art", "upload")} data-testid="art-upload">Upload an image</button>
                {d.library ? <button type="button" aria-pressed={d.art === "library"} onClick={() => set("art", "library")}>TOGETHER artwork</button> : null}
              </div>
              {d.art === "library" && d.library ? (
                <p className="faint" style={{ fontSize: 13 }}>Original artwork that ships with the app: <code>{d.library.src}</code>. Choose another source to replace it.</p>
              ) : d.art === "preset" ? (
                <div className="stack" style={{ gap: 12 }}>
                  <select className="select" aria-label="Design" value={d.preset} onChange={(e) => set("preset", e.target.value)} data-testid="item-preset">
                    {presets.map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
                  </select>
                  <div className="swatches">
                    {d.colors.map((c, i) => (
                      <label key={i} className="swatch" style={{ background: c }} title={`Colour ${i + 1}: ${c}`}>
                        <input type="color" value={c} aria-label={`Colour ${i + 1}`} onChange={(e) => set("colors", d.colors.map((x, j) => (j === i ? e.target.value : x)))} />
                      </label>
                    ))}
                    <button type="button" className="btn sm ghost" onClick={() => set("colors", DEFAULT_COLORS)}>Reset colours</button>
                  </div>
                </div>
              ) : (
                <label className="drop">
                  <Upload size={18} aria-hidden />
                  {uploading ? "Uploading and converting…" : d.asset ? <>Replace the image{d.asset.width ? <span className="faint">{d.asset.width}×{d.asset.height}{d.asset.animated ? " · animated" : ""}</span> : null}</> : <>Choose a PNG, JPEG, WebP or GIF (max 12 MB)</>}
                  <span className="faint" style={{ fontSize: 12 }}>{uploadHint(d.kind)}</span>
                  <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => upload(e.target.files?.[0])} data-testid="art-file" />
                </label>
              )}
            </Field>
          </div>

          <Field label="Rarity" htmlFor="it-rarity" error={errors.rarity}>
            <select id="it-rarity" className="select" value={d.rarity} onChange={(e) => set("rarity", e.target.value as Rarity)}>{(Object.keys(RARITIES) as Rarity[]).map((r) => <option key={r} value={r}>{RARITIES[r]}</option>)}</select>
          </Field>
          <Field label="Price in Coins" htmlFor="it-price" error={errors.price} hint="0 makes it free to collect">
            <input id="it-price" className="input tabular" type="number" min={0} max={1000000} step={1} value={d.price} onChange={(e) => set("price", e.target.value)} data-testid="item-price" />
          </Field>
          <Field label="Who can buy it" htmlFor="it-plan" error={errors.planRequired}>
            <select id="it-plan" className="select" value={d.planRequired} onChange={(e) => set("planRequired", e.target.value as Draft["planRequired"])}>{(Object.keys(PLAN_LABEL) as Draft["planRequired"][]).map((p) => <option key={p} value={p}>{PLAN_LABEL[p]}</option>)}</select>
          </Field>
          <Field label="Collection" htmlFor="it-col" error={errors.collectionId}>
            <select id="it-col" className="select" value={d.collectionId} onChange={(e) => set("collectionId", e.target.value)}>
              <option value="">None</option>
              {cols?.items.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status !== "active" ? ` (${STATUS_LABEL[c.status].toLowerCase()})` : ""}</option>)}
            </select>
          </Field>
          <Field label="Available from" htmlFor="it-from" error={errors.availableFrom} hint="Empty: as soon as it's published"><input id="it-from" className="input" type="datetime-local" value={d.availableFrom} onChange={(e) => set("availableFrom", e.target.value)} /></Field>
          <Field label="Available until" htmlFor="it-until" error={errors.availableUntil} hint="Empty: no end"><input id="it-until" className="input" type="datetime-local" value={d.availableUntil} onChange={(e) => set("availableUntil", e.target.value)} /></Field>
          <Field label="Stock" htmlFor="it-stock" error={errors.stockLimit} hint={item?.stock_limit ? `${int(item.sold_count)} sold so far` : "Empty: unlimited"}><input id="it-stock" className="input tabular" type="number" min={Math.max(1, item?.sold_count ?? 0)} max={1000000} step={1} value={d.stockLimit} onChange={(e) => set("stockLimit", e.target.value)} /></Field>
          <Field label="Order" htmlFor="it-order" error={errors.sortOrder} hint="Lower numbers come first"><input id="it-order" className="input tabular" type="number" step={1} value={d.sortOrder} onChange={(e) => set("sortOrder", e.target.value)} /></Field>
          <div className="span-2 row" style={{ gap: 10 }}><Switch checked={d.featured} onChange={(v) => set("featured", v)} label="Featured" /><span>Show it under Featured in the Shop</span></div>
          <div className="span-2"><Field label="Reason (saved in the audit log)" htmlFor="it-reason" error={errors.reason}><input id="it-reason" className="input" maxLength={1000} value={d.reason} onChange={(e) => set("reason", e.target.value)} placeholder="For example: winter collection" data-testid="item-reason" /></Field></div>
        </div>
        <aside className="editor-aside" aria-label="Preview">
          <ArtPreview item={preview} label={d.kind === "nameplate" ? d.name || "Alex Rivera" : undefined} />
          <p className="faint" style={{ fontSize: 12, margin: 0 }}>Members see it like this. {COSMETIC_KINDS[d.kind].label} · {RARITIES[d.rarity]} · {Number(d.price) > 0 ? coins(Number(d.price)) : "Free"}</p>
        </aside>
      </div>
    </Modal>
  );
}

function uploadHint(kind: CosmeticKind) {
  switch (kind) {
    case "banner": return "Shown at 1500×500. Wide images work best.";
    case "animated_banner": return "An animated GIF or WebP, shown at 1200×400.";
    case "avatar_frame":
    case "avatar_decoration": return "Square with a transparent background. The avatar is the circle in the middle, about 62% wide.";
    case "profile_background": return "Fills the whole profile header. Large and calm works best.";
    case "profile_effect": return "A transparent overlay drawn above the profile.";
    default: return "Shown at 800×200 behind the member's name.";
  }
}

// ─── Collections ────────────────────────────────────────────────────────────

function Collections() {
  const { data, error, mutate } = useApi<{ items: Collection[] }>("/api/shop/collections");
  const [editing, setEditing] = useState<Collection | "new" | null>(null);
  return (
    <Card pad={false} title="Collections" sub="Group items into a season or a limited run. A collection's time window applies to every item in it." actions={<button className="btn sm primary" onClick={() => setEditing("new")}><Plus size={14} /> New collection</button>}>
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty icon={<Layers />} title="No collections yet" text="Items don't need a collection. Use one for seasonal or limited sets." /> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Collection</th><th>Kind</th><th>When</th><th>Status</th><th className="tabular">Items</th><th /></tr></thead>
          <tbody>{data.items.map((c) => (
            <tr key={c.id}>
              <td><div className="collection-name">{c.name}</div>{c.description && <div className="collection-meta">{c.description}</div>}</td>
              <td>{COLLECTION_KINDS[c.kind]}</td>
              <td className="muted">{window_(c.starts_at, c.ends_at)}</td>
              <td><Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge></td>
              <td className="tabular">{int(c.active_items)} <span className="faint">of {int(c.items)}</span></td>
              <td><button className="btn sm ghost" onClick={() => setEditing(c)}>Edit</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {editing && <CollectionEditor c={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => mutate()} />}
    </Card>
  );
}

function CollectionEditor({ c, onClose, onSaved }: { c: Collection | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState({ name: c?.name ?? "", description: c?.description ?? "", kind: c?.kind ?? "standard", startsAt: toLocal(c?.starts_at ?? null), endsAt: toLocal(c?.ends_at ?? null), status: c?.status ?? "draft", sortOrder: String(c?.sort_order ?? 0), reason: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (k: keyof typeof d, v: string) => setD((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    setErrors({});
    setMessage("");
    const body = { name: d.name.trim(), description: d.description.trim(), kind: d.kind, startsAt: fromLocal(d.startsAt), endsAt: fromLocal(d.endsAt), status: d.status, sortOrder: Math.trunc(Number(d.sortOrder) || 0), reason: d.reason.trim() };
    try {
      await api(c ? `/api/shop/collections/${c.id}` : "/api/shop/collections", { method: c ? "PUT" : "POST", body });
      toast("good", "Collection saved");
      onSaved();
      onClose();
    } catch (e) {
      if (e instanceof ApiError) { setErrors(e.fields ?? {}); setMessage(e.message === "Invalid request." ? "Check the highlighted fields." : e.message); } else setMessage("Saving failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={c ? `Edit ${c.name}` : "New collection"} footer={<>
      {message && <span className="form-error" role="alert" style={{ marginRight: "auto" }}>{message}</span>}
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy || d.reason.trim().length < 3} onClick={save}>{busy ? "Saving…" : "Save"}</button>
    </>}>
      <div className="form-grid">
        <Field label="Name" htmlFor="co-name" error={errors.name}><input id="co-name" className="input" maxLength={60} value={d.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Kind" htmlFor="co-kind" error={errors.kind}><select id="co-kind" className="select" value={d.kind} onChange={(e) => set("kind", e.target.value)}>{Object.entries(COLLECTION_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <div className="span-2"><Field label="Description" htmlFor="co-desc" error={errors.description}><textarea id="co-desc" className="textarea" rows={2} maxLength={300} value={d.description} onChange={(e) => set("description", e.target.value)} /></Field></div>
        <Field label="Starts" htmlFor="co-from" error={errors.startsAt} hint="Empty: right away"><input id="co-from" className="input" type="datetime-local" value={d.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></Field>
        <Field label="Ends" htmlFor="co-until" error={errors.endsAt} hint={d.kind === "limited" ? "Required for limited collections" : "Empty: no end"}><input id="co-until" className="input" type="datetime-local" value={d.endsAt} onChange={(e) => set("endsAt", e.target.value)} /></Field>
        <Field label="Status" htmlFor="co-status" error={errors.status}><select id="co-status" className="select" value={d.status} onChange={(e) => set("status", e.target.value)}>{(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{s === "active" ? "Active" : STATUS_LABEL[s]}</option>)}</select></Field>
        <Field label="Order" htmlFor="co-order" error={errors.sortOrder}><input id="co-order" className="input tabular" type="number" step={1} value={d.sortOrder} onChange={(e) => set("sortOrder", e.target.value)} /></Field>
        <div className="span-2"><Field label="Reason (saved in the audit log)" htmlFor="co-reason" error={errors.reason}><input id="co-reason" className="input" maxLength={1000} value={d.reason} onChange={(e) => set("reason", e.target.value)} /></Field></div>
      </div>
    </Modal>
  );
}

// ─── Purchases ──────────────────────────────────────────────────────────────

function Purchases() {
  const [q, setQ] = useState("");
  const [state, setState] = useState("all");
  const [page, setPage] = useState(1);
  const [refund, setRefund] = useState<Purchase | null>(null);
  const debounced = useDebounced(q.trim());
  const toast = useToast();
  const { data, error, mutate } = useApi<Page<Purchase>>(`/api/shop/purchases${qs({ q: debounced, state, page })}`);
  return (
    <Card pad={false} title="Purchases" sub="Every item a member bought with Coins.">
      <div className="collection-toolbar">
        <label className="search"><Search size={16} aria-hidden /><input className="input" type="search" value={q} maxLength={120} placeholder="Member or item" aria-label="Search purchases" onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
        <select className="select" aria-label="State" value={state} onChange={(e) => { setState(e.target.value); setPage(1); }}>
          <option value="all">All purchases</option><option value="owned">Owned</option><option value="refunded">Refunded</option>
        </select>
      </div>
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty icon={<Receipt />} title="No purchases" text="Purchases appear here when members buy items in the Shop." /> : (
        <>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>When</th><th>Member</th><th>Item</th><th className="tabular">Paid</th><th>State</th><th /></tr></thead>
            <tbody>{data.items.map((p) => (
              <tr key={p.id}>
                <td className="muted" title={date(p.created_at, true)}>{ago(p.created_at)}</td>
                <td><Link href={`/users/${p.user_id}`}>{p.username ? `@${p.username}` : p.user_id.slice(0, 8)}</Link></td>
                <td><div className="collection-name">{p.item}</div><div className="collection-meta">{COSMETIC_KINDS[p.kind]?.label ?? p.kind}</div></td>
                <td className="tabular">{p.price_paid ? int(p.price_paid) : "Free"}</td>
                <td>{p.refunded_at ? <><Badge tone="warning">Refunded</Badge><div className="collection-meta" title={p.refund_reason ?? ""}>{date(p.refunded_at)}</div></> : <Badge tone="good">Owned</Badge>}</td>
                <td>{!p.refunded_at && <button className="btn sm ghost" onClick={() => setRefund(p)}>Refund</button>}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}
      <ActionModal
        open={!!refund}
        onClose={() => setRefund(null)}
        title={`Refund ${refund?.item ?? ""}`}
        tone="danger"
        description={<>The member gets {refund?.price_paid ? coins(refund.price_paid) : "nothing (it was free)"} back and loses the item. If they are wearing it, it is taken off. They get a notification.</>}
        confirmLabel="Refund"
        onSubmit={async ({ reason }) => {
          await api(`/api/shop/purchases/${refund!.id}`, { body: { reason } });
          toast("good", "Refunded");
          await mutate();
        }}
        testId="refund-modal"
      />
    </Card>
  );
}
