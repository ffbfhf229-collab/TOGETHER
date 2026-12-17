"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { ArrowRight, Ban, ShieldCheck } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, ButtonLink, ErrorState, Notice, Skeleton } from "@/components/ui/core";
import { CosmeticArt, ProfileStage, slotOf, type Wearer } from "@/components/cosmetics/stage";
import { primeCosmetics } from "@/components/cosmetics/store";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { COSMETIC_SLOTS, COSMETIC_SLOT_KEYS, type Cosmetic, type CosmeticSlot, type Equipped, type ShopItem, type ShopOverview } from "@/lib/shop";
import type { Profile } from "@/lib/types";

/** Everything a member owns, sorted by where it goes. Choices show up in the preview first and are saved together. */
export function CustomizeView() {
  const me = useUser();
  const { data, error, mutate } = useSWR<ShopOverview>("/api/shop", { revalidateOnFocus: false });
  const { data: own } = useSWR<{ profile: Profile }>(`/api/users/${encodeURIComponent(me.nickname)}`, { revalidateOnFocus: false });
  const wearer: Wearer = { nickname: me.nickname, displayName: me.displayName, avatarUrl: me.avatarUrl, coverUrl: own?.profile.coverUrl, accent: own?.profile.accent };
  return (
    <>
      <PageHeader width="xl" title="Customize profile" subtitle="Choose how others see you" back={`/u/${me.nickname}`} actions={<ButtonLink href="/shop" variant="secondary" size="sm" className="lg:h-10 lg:px-4">Open shop</ButtonLink>} />
      <PageBody width="xl">
        {error && !data ? <ErrorState error={error} retry={() => mutate()} /> : !data ? (
          <div role="status" aria-label="Loading your pieces" className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"><Skeleton className="h-96 rounded-card" /><Skeleton className="h-96 rounded-card" /></div>
        ) : (
          <Editor shop={data} wearer={wearer} onSaved={(equipped) => mutate({ ...data, equipped }, { revalidate: false })} />
        )}
      </PageBody>
    </>
  );
}

function Editor({ shop, wearer, onSaved }: { shop: ShopOverview; wearer: Wearer; onSaved: (e: Equipped) => Promise<unknown> }) {
  const me = useUser();
  const toast = useToast();
  const [draft, setDraft] = useState<Equipped>(shop.equipped);
  const [busy, setBusy] = useState(false);
  const owned = shop.items.filter((i) => i.owned);
  const bare = COSMETIC_SLOT_KEYS.filter((s) => !owned.some((i) => slotOf(i) === s));
  const changed = COSMETIC_SLOT_KEYS.filter((s) => draft[s]?.id !== shop.equipped[s]?.id);

  const pick = (slot: CosmeticSlot, item: Cosmetic | null) => setDraft((d) => {
    const next = { ...d };
    if (item) next[slot] = item;
    else delete next[slot];
    return next;
  });
  const save = async () => {
    setBusy(true);
    let latest = shop.equipped;
    try {
      for (const slot of changed) {
        latest = (await api<{ equipped: Equipped }>("/api/shop/customize", { method: "PUT", body: { slot, itemId: draft[slot]?.id ?? null } })).equipped;
      }
      toast.success("Your profile is updated");
    } catch (e) {
      toast.error(e);
    } finally {
      // Whatever was saved before an error counts.
      primeCosmetics(me.id, latest);
      await onSaved(latest);
      setBusy(false);
    }
  };

  return (
    <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div className="z-10 lg:sticky lg:top-[calc(var(--top)+24px)]">
        <ProfileStage wearer={wearer} equipped={draft} tall />
        <div className="mt-4 flex min-h-11 flex-wrap items-center gap-2.5">
          {me.needsGuardian ? (
            <Notice icon={<ShieldCheck />} className="w-full">You can save your look once a parent or guardian has agreed to your account.</Notice>
          ) : changed.length ? (
            <>
              <Button size="lg" loading={busy} onClick={save}>Save look</Button>
              <Button size="lg" variant="ghost" disabled={busy} onClick={() => setDraft(shop.equipped)}>Undo changes</Button>
            </>
          ) : (
            <p className="text-callout text-fg-2">This is how your profile looks to others. <Link href={`/u/${me.nickname}`} className="font-semibold text-accent hover:underline">Open it</Link></p>
          )}
        </div>
      </div>

      <div>
        {COSMETIC_SLOT_KEYS.filter((slot) => !bare.includes(slot)).map((slot) => (
          <Slot key={slot} slot={slot} items={owned.filter((i) => slotOf(i) === slot)} chosen={draft[slot] ?? null} wearer={wearer} onPick={(i) => pick(slot, i)} />
        ))}
        {bare.length > 0 && (
          <section className="mt-10 first:mt-0">
            <h2 className="text-title-3 font-bold">{owned.length ? "Still free" : "Nothing to put on yet"}</h2>
            <p className="mt-1 text-callout text-fg-2">Pieces you get in the shop show up here, ready to wear.</p>
            <ul className="mt-2 divide-y divide-line">
              {bare.map((slot) => (
                <li key={slot}>
                  <Link href={`/shop?tab=cosmetics&kind=${slot}`} className="group flex items-center justify-between gap-4 py-3.5 text-body font-semibold">
                    {COSMETIC_SLOTS[slot].label}
                    <span className="inline-flex items-center gap-1.5 text-callout text-fg-2 group-hover:text-accent">See {COSMETIC_SLOTS[slot].plural.toLowerCase()} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="mt-10 border-t border-line pt-6 text-callout text-fg-2">Your photo, name, bio and cover picture are in <Link href="/profile/edit" className="font-semibold text-accent hover:underline">Edit profile</Link>.</p>
      </div>
    </div>
  );
}

function Slot({ slot, items, chosen, wearer, onPick }: { slot: CosmeticSlot; items: ShopItem[]; chosen: Cosmetic | null; wearer: Wearer; onPick: (i: ShopItem | null) => void }) {
  const { label, empty } = COSMETIC_SLOTS[slot];
  const tile = "press relative block aspect-[4/3] w-full overflow-hidden rounded-field bg-surface outline-2 outline-offset-2 transition-[outline-color]";
  return (
    <section aria-label={label} className="mt-9 first:mt-0">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 className="text-title-3 font-bold">{label}</h2>
        <span className="truncate text-callout text-fg-3">{chosen?.name ?? empty}</span>
      </div>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4">
        <li>
          <button type="button" aria-pressed={!chosen} aria-label={empty} title={empty} onClick={() => onPick(null)} className={cn(tile, "flex items-center justify-center text-fg-3", chosen ? "outline-transparent" : "outline-accent")}><Ban className="size-5" /></button>
        </li>
        {items.map((i) => (
          <li key={i.id}>
            <button type="button" aria-pressed={chosen?.id === i.id} aria-label={i.name} title={i.name} onClick={() => onPick(i)} className={cn(tile, chosen?.id === i.id ? "outline-accent" : "outline-transparent")}>
              <CosmeticArt item={i} wearer={wearer} avatar={48} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
