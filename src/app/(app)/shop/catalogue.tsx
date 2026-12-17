"use client";

import { useMemo, useState } from "react";
import { Button, Chip, Empty, Select } from "@/components/ui/core";
import type { Wearer } from "@/components/cosmetics/stage";
import { COSMETIC_KINDS, COSMETIC_SLOTS, RARITIES, libraryArt, type CosmeticSlot, type ShopItem, type ShopOverview } from "@/lib/shop";
import { ItemGrid } from "./item-tile";

const SORTS = { picked: "Our order", cheap: "Lowest price", dear: "Highest price", rare: "Rarest first" };
const rank = (i: ShopItem) => Object.keys(RARITIES).indexOf(i.rarity);

/** Everything on sale, by kind. */
export function Catalogue({ kind, shop, wearer, onOpen }: { kind: CosmeticSlot | null; shop: ShopOverview; wearer: Wearer; onOpen: (i: ShopItem) => void }) {
  const [slot, setSlot] = useState<CosmeticSlot | null>(kind);
  const [affordable, setAffordable] = useState(false);
  const [sort, setSort] = useState<keyof typeof SORTS>("picked");
  const items = useMemo(() => {
    const list = shop.items.filter((i) => (i.available || i.owned) && (!slot || COSMETIC_KINDS[i.kind].slot === slot) && (!affordable || (!i.owned && i.eligible && i.price <= shop.balance)));
    // Our order starts with the artwork made for TOGETHER, then follows the shop's own order.
    if (sort === "picked") list.sort((a, b) => Number(!!libraryArt(b.design)) - Number(!!libraryArt(a.design)));
    if (sort === "cheap") list.sort((a, b) => a.price - b.price);
    if (sort === "dear") list.sort((a, b) => b.price - a.price);
    if (sort === "rare") list.sort((a, b) => rank(b) - rank(a));
    return list;
  }, [shop, slot, affordable, sort]);
  return (
    <>
      <div className="mb-7 flex flex-col gap-x-6 gap-y-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div role="group" aria-label="Kind" className="fade-x scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-1 sm:flex-wrap sm:px-0 sm:[mask-image:none]">
          <Chip selected={!slot} onClick={() => setSlot(null)}>All</Chip>
          {(Object.keys(COSMETIC_SLOTS) as CosmeticSlot[]).map((s) => <Chip key={s} selected={slot === s} onClick={() => setSlot(s)}>{COSMETIC_SLOTS[s].plural}</Chip>)}
        </div>
        <div className="flex items-center gap-2">
          <Chip selected={affordable} onClick={() => setAffordable((v) => !v)}>I can afford</Chip>
          <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)} className="h-10 w-40">
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </div>
      </div>
      {items.length ? <ItemGrid items={items} wearer={wearer} equipped={shop.equipped} onOpen={onOpen} /> : (
        <Empty
          title={affordable ? "Nothing in reach yet" : "Nothing here at the moment"}
          text={affordable ? "Finish a quest or two and come back." : "Try another kind."}
          action={<Button variant="secondary" onClick={() => { setAffordable(false); setSlot(null); }}>Show everything</Button>}
        />
      )}
    </>
  );
}
