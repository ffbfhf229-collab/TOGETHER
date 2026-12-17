"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { Button, Empty } from "@/components/ui/core";
import { Coins } from "@/components/coin";
import { BannerArt } from "@/components/cosmetics/art";
import { CosmeticArt, DressedAvatar, ProfileStage, RarityMark, slotOf, wearing, type Wearer } from "@/components/cosmetics/stage";
import { COSMETIC_KINDS, type Equipped, type ShopCollection, type ShopItem, type ShopOverview } from "@/lib/shop";
import { cn } from "@/lib/cn";
import { ItemGrid, isWide, timeLeft } from "./item-tile";

type Props = { shop: ShopOverview; wearer: Wearer; onOpen: (i: ShopItem) => void };

/**
 * Opens with the Signature banners, then a fitting room for the collection that leaves first,
 * then everything picked by the team, then the other collections.
 */
export function Featured({ shop, wearer, onOpen }: Props) {
  const inCollection = (c: ShopCollection) => shop.items.filter((i) => i.collectionId === c.id && (i.available || i.owned));
  const signature = shop.collections.find((c) => c.slug === "signature");
  const showcase = signature ? inCollection(signature).filter(isWide) : [];
  const filled = shop.collections.filter((c) => c.id !== signature?.id && inCollection(c).length);
  const headline = [...filled].filter((c) => c.endsAt).sort((a, b) => a.endsAt!.localeCompare(b.endsAt!))[0] ?? filled[0];
  const picks = shop.items.filter((i) => i.featured && i.available && i.collectionId !== headline?.id && i.collectionId !== signature?.id);
  if (!headline && !showcase.length) return <Empty title="The shop is being restocked" text="There is nothing on sale at the moment. Quests keep running, so you can save up Coins." />;
  return (
    <>
      {signature && showcase.length > 0 && <Showcase collection={signature} items={showcase} shop={shop} wearer={wearer} onOpen={onOpen} />}
      {headline && (
        <div className={showcase.length ? "mt-16 lg:mt-20" : undefined}>
          <FittingRoom key={headline.id} collection={headline} items={inCollection(headline)} shop={shop} wearer={wearer} onOpen={onOpen} />
        </div>
      )}
      {picks.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-5 text-title-2">Picked by the team</h2>
          <ItemGrid items={picks} wearer={wearer} equipped={shop.equipped} onOpen={onOpen} />
        </section>
      )}
      {filled.filter((c) => c.id !== headline?.id).map((c) => {
        const rest = inCollection(c).filter((i) => !picks.includes(i));
        return rest.length > 0 && (
          <section key={c.id} className="mt-16">
            <CollectionTitle collection={c} />
            <ItemGrid items={rest} wearer={wearer} equipped={shop.equipped} onOpen={onOpen} />
          </section>
        );
      })}
    </>
  );
}

/** The Signature banners at full width, one at a time, with every other one a tap away underneath. */
function Showcase({ collection, items, shop, wearer, onOpen }: Props & { collection: ShopCollection; items: ShopItem[] }) {
  const [at, setAt] = useState(() => Math.max(0, items.findIndex((i) => i.featured)));
  const rail = useRef<HTMLDivElement>(null);
  const item = items[Math.min(at, items.length - 1)];
  const worn = shop.equipped.banner?.id === item.id;
  const go = (n: number) => {
    const next = (n + items.length) % items.length;
    setAt(next);
    rail.current?.querySelectorAll("button")[next]?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  };
  return (
    <section aria-labelledby="showcase-title" className="-mx-4 sm:mx-0 sm:rounded-[32px] sm:border sm:border-[var(--card-edge)] sm:p-2.5 sm:pb-6 sm:shadow-[inset_0_1px_0_var(--card-hi),var(--shadow-card)] sm:[background:radial-gradient(120%_140%_at_0%_0%,color-mix(in_srgb,var(--accent-fill)_16%,transparent),transparent_55%),var(--card-sheen),var(--card-fill)]">
      <div className="relative aspect-[5/2] overflow-hidden bg-surface sm:aspect-[3/1] sm:rounded-[24px]">
        <AnimatePresence initial={false}>
          <motion.div key={item.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5 }} className="absolute inset-0">
            <BannerArt item={item} priority sizes="(min-width: 1280px) 1240px, 100vw" />
          </motion.div>
        </AnimatePresence>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/55 to-transparent max-sm:hidden" />
        <div className="absolute bottom-6 left-7 hidden items-center gap-3.5 text-white sm:flex">
          <DressedAvatar wearer={wearer} size={56} frame={shop.equipped.frame} decoration={shop.equipped.decoration} ring={!shop.equipped.frame} />
          <span className="min-w-0">
            <span className="block font-display text-title-3 font-extrabold tracking-[-0.02em] drop-shadow">{wearer.displayName || wearer.nickname}</span>
            <span className="block text-caption text-white/75">How it looks behind you</span>
          </span>
        </div>
        <span className="absolute right-3 top-3 rounded-full bg-black/45 px-2.5 py-1 text-caption font-semibold tabular-nums text-white backdrop-blur-sm sm:right-5 sm:top-5">{at + 1} / {items.length}</span>
      </div>

      <div className="mt-5 flex flex-col gap-4 px-4 sm:flex-row sm:items-end sm:justify-between sm:px-4">
        <div className="min-w-0">
          <p className="eyebrow">{collection.name} collection</p>
          <h2 id="showcase-title" className="mt-1 text-title-1">{item.name}</h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-callout text-fg-2">
            <RarityMark rarity={item.rarity} className="text-callout text-fg-2" />
            {item.owned ? <span className="inline-flex items-center gap-1 font-semibold text-success"><Check aria-hidden className="size-4" /> {worn ? "Wearing it" : "Yours"}</span> : <Coins amount={item.price} />}
          </p>
          <p className="mt-2 max-w-[56ch] text-body text-fg-2">{item.description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="icon" aria-label="Previous banner" onClick={() => go(at - 1)} className="max-sm:hidden"><ChevronLeft /></Button>
          <Button variant="secondary" size="icon" aria-label="Next banner" onClick={() => go(at + 1)} className="max-sm:hidden"><ChevronRight /></Button>
          <Button variant={item.owned ? "secondary" : "accent"} size="lg" onClick={() => onOpen(item)} className="max-sm:flex-1">{item.owned ? "Open" : "Try it on"}</Button>
        </div>
      </div>

      <div ref={rail} role="group" aria-label={`${collection.name} banners`} className="scrollbar-none mt-6 flex snap-x gap-3 overflow-x-auto px-4 pb-1 sm:px-4">
        {items.map((i, n) => (
          <button
            key={i.id}
            type="button"
            aria-pressed={n === at}
            aria-label={i.name}
            onClick={() => go(n)}
            className={cn("press relative aspect-[3/1] w-36 shrink-0 snap-start overflow-hidden rounded-field bg-surface outline-2 outline-offset-2 transition-[outline-color,opacity] sm:w-44", n === at ? "outline-accent" : "opacity-75 outline-transparent hover:opacity-100")}
          >
            <BannerArt item={i} sizes="176px" />
            {i.owned && <span aria-hidden className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-black/55 text-white"><Check className="size-3" /></span>}
          </button>
        ))}
      </div>
    </section>
  );
}

function CollectionTitle({ collection: c }: { collection: ShopCollection }) {
  const left = timeLeft(c.endsAt);
  return (
    <div className="mb-5">
      <h2 className="text-title-2">{c.name}</h2>
      {(c.description || left) && <p className="mt-1 max-w-[60ch] text-callout text-fg-2">{c.description}{left && <span className="font-semibold text-fg"> {left}.</span>}</p>}
    </div>
  );
}

/** The member's own profile, dressed piece by piece. Nothing is bought or applied here. */
function FittingRoom({ collection, items, shop, wearer, onOpen }: Props & { collection: ShopCollection; items: ShopItem[] }) {
  // Starts with the first piece for every spot, so the collection is seen as a whole.
  const full = items.reduce<Equipped>((set, i) => (set[slotOf(i)] ? set : wearing(set, i)), {});
  const [on, setOn] = useState<Equipped>(full);
  const left = timeLeft(collection.endsAt);
  const toggle = (i: ShopItem) => setOn((s) => {
    if (s[slotOf(i)]?.id !== i.id) return wearing(s, i);
    const next = { ...s };
    delete next[slotOf(i)];
    return next;
  });
  return (
    <section aria-label={collection.name} className="grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-y-5">
      <div className="lg:col-start-2">
        {left && <p className="mb-1.5 text-callout font-semibold text-accent">{left}</p>}
        <h2 className="text-title-1">{collection.name}</h2>
        {collection.description && <p className="mt-2 max-w-[46ch] text-body text-fg-2">{collection.description}</p>}
      </div>
      <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:sticky lg:top-[calc(var(--top)+24px)]">
        <ProfileStage wearer={wearer} equipped={on} tall />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption text-fg-3">A preview only you can see. Tap a piece to put it on or take it off.</p>
          <span className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setOn(shop.equipped)}>What I wear now</Button>
            <Button variant="ghost" size="sm" onClick={() => setOn(full)}><RotateCcw /> Whole set</Button>
          </span>
        </div>
      </div>
      <ul className="divide-y divide-line lg:col-start-2">
        {items.map((i) => {
          const worn = on[slotOf(i)]?.id === i.id;
          return (
            <li key={i.id} className="flex items-center gap-1">
              <button type="button" aria-pressed={worn} onClick={() => toggle(i)} className="press group flex min-w-0 flex-1 items-center gap-3.5 py-2.5 text-left">
                <span aria-hidden className={cn("relative size-14 shrink-0 overflow-hidden rounded-field bg-surface outline-2 outline-offset-2 transition-[outline-color]", worn ? "outline-accent" : "outline-transparent")}>
                  <CosmeticArt item={i} wearer={{ ...wearer, displayName: "Aa" }} avatar={32} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-callout font-semibold">{i.name}</span>
                  <span className="block text-caption text-fg-3">{COSMETIC_KINDS[i.kind].label}</span>
                </span>
                {i.owned ? <span className="text-callout font-semibold text-success">Yours</span> : <Coins amount={i.price} className="text-callout" />}
              </button>
              <Button variant="ghost" size="icon-sm" aria-label={`Open ${i.name}`} onClick={() => onOpen(i)}><ChevronRight /></Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
