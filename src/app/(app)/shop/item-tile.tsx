"use client";

import { Check } from "lucide-react";
import { Coins } from "@/components/coin";
import { CosmeticArt, RarityMark, slotOf, type Wearer } from "@/components/cosmetics/stage";
import { planName } from "@/lib/constants";
import { cn } from "@/lib/cn";
import type { Cosmetic, Equipped, ShopItem } from "@/lib/shop";

/** "3 days left", "5 hours left". Null once nothing is left or nothing ends. */
export function timeLeft(iso: string | null, now = Date.now()) {
  if (!iso) return null;
  const minutes = Math.floor((new Date(iso).getTime() - now) / 60_000);
  if (minutes <= 0) return null;
  const [n, unit] = minutes >= 2880 ? [Math.floor(minutes / 1440), "day"] : minutes >= 120 ? [Math.floor(minutes / 60), "hour"] : [minutes, "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"} left`;
}

/** Banners are wide pictures, so they get two columns and keep their shape. */
export const isWide = (item: Cosmetic) => item.kind === "banner" || item.kind === "animated_banner";

/** One piece in a list: the artwork, its name, and what it takes to get it. */
export function ItemTile({ item, wearer, worn, onOpen }: { item: ShopItem; wearer: Wearer; worn?: boolean; onOpen: (i: ShopItem) => void }) {
  const wide = isWide(item);
  const left = item.owned ? null : item.stockLeft !== null ? (item.stockLeft ? `${item.stockLeft} left` : "Sold out") : timeLeft(item.endsAt);
  return (
    <button type="button" onClick={() => onOpen(item)} className="group press lift frame block w-full p-2 text-left outline-offset-4">
      <span data-tilt className={cn("relative block overflow-hidden rounded-[16px] bg-surface", wide ? "aspect-[3/1] sm:aspect-[8/3]" : "aspect-[4/3]")}>
        <span aria-hidden className="pointer-events-none absolute inset-y-0 -left-1/2 z-[1] w-1/2 -translate-x-full skew-x-[-18deg] bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-1000 ease-out group-hover:translate-x-[400%] motion-reduce:hidden" />
        <span aria-hidden className="absolute inset-0 transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none">
          <CosmeticArt item={item} wearer={wearer} sizes={wide ? "(min-width: 1024px) 620px, (min-width: 640px) 66vw, 100vw" : undefined} />
        </span>
        {item.owned && (
          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-caption font-semibold text-white backdrop-blur-sm">
            <Check aria-hidden className="size-3.5" /> {worn ? "Wearing" : "Yours"}
          </span>
        )}
      </span>
      <span className="mt-2.5 flex items-start justify-between gap-3 px-1.5 pb-1">
        <span className="min-w-0">
          <span className="block truncate text-callout font-semibold transition-colors group-hover:text-accent">{item.name}</span>
          <RarityMark rarity={item.rarity} className="mt-0.5" />
        </span>
        <span className="flex shrink-0 flex-col items-end text-callout">
          {item.owned ? <span className="font-semibold text-success">{worn ? "Wearing" : "Yours"}</span> : <Coins amount={item.price} />}
          {(left || item.planRequired !== "free") && (
            <span className="mt-0.5 text-caption text-fg-3">{[item.planRequired !== "free" && !item.owned ? planName(item.planRequired) : null, left].filter(Boolean).join(" · ")}</span>
          )}
        </span>
      </span>
    </button>
  );
}

/** Two columns on a phone, up to four on a wide screen. Banners take two, and smaller pieces fill the gaps. */
export function ItemGrid({ items, wearer, equipped, onOpen }: { items: ShopItem[]; wearer: Wearer; equipped?: Equipped; onOpen: (i: ShopItem) => void }) {
  return (
    <ul className="stagger grid grid-flow-row-dense grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
      {items.map((i) => (
        <li key={i.id} className={isWide(i) ? "col-span-2" : undefined}>
          <ItemTile item={i} wearer={wearer} worn={equipped?.[slotOf(i)]?.id === i.id} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}
