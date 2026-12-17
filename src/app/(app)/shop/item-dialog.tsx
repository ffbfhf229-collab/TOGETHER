"use client";

import Link from "next/link";
import { useState } from "react";
import { Check } from "lucide-react";
import { Button, ButtonLink, Chip } from "@/components/ui/core";
import { BannerArt } from "@/components/cosmetics/art";
import { Modal } from "@/components/ui/overlay";
import { Coins } from "@/components/coin";
import { ProfileStage, RarityMark, slotOf, wearing, type Wearer } from "@/components/cosmetics/stage";
import { primeCosmetics } from "@/components/cosmetics/store";
import { useBadges, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { planName } from "@/lib/constants";
import { COSMETIC_KINDS, type Equipped, type ShopItem, type ShopOverview } from "@/lib/shop";
import { isWide, timeLeft } from "./item-tile";

type Props = { item: ShopItem | null; open: boolean; shop: ShopOverview; wearer: Wearer; onClose: () => void; onChange: () => Promise<unknown> };

/** One piece, worn by the member, with the one action that makes sense: buy, wear, take off, or how to get there. */
export function ItemDialog({ item, open, shop, wearer, onClose, onChange }: Props) {
  return (
    <Modal open={open} onClose={onClose} title={item?.name ?? ""} size="lg">
      {item && <Detail key={item.id} item={item} shop={shop} wearer={wearer} onChange={onChange} />}
    </Modal>
  );
}

function Detail({ item, shop, wearer, onChange }: Omit<Props, "open" | "onClose" | "item"> & { item: ShopItem }) {
  const me = useUser();
  const toast = useToast();
  const { refresh } = useBadges();
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [whole, setWhole] = useState(false);
  const worn = shop.equipped[slotOf(item)]?.id === item.id;
  const missing = item.price - shop.balance;
  const left = timeLeft(item.endsAt);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(e);
      setSure(false);
    } finally {
      await onChange();
      setBusy(false);
    }
  };
  const buy = () => act(async () => {
    await api(`/api/shop/items/${item.id}/purchase`, { body: { price: item.price } });
    toast.success(`${item.name} is yours`);
    setSure(false);
    void refresh();
  });
  const wear = (on: boolean) => act(async () => {
    const { equipped } = await api<{ equipped: Equipped }>("/api/shop/customize", { method: "PUT", body: { slot: slotOf(item), itemId: on ? item.id : null } });
    primeCosmetics(me.id, equipped);
    toast.success(on ? `You're wearing ${item.name}` : `${item.name} taken off`);
  });

  const action = () => {
    if (me.needsGuardian) return <p className="text-callout text-fg-2">Available once a parent or guardian has agreed to your account.</p>;
    if (item.owned) {
      return (
        <>
          <Button size="lg" variant={worn ? "secondary" : "primary"} loading={busy} onClick={() => wear(!worn)}>{worn ? "Take it off" : "Wear it"}</Button>
          <ButtonLink size="lg" variant="ghost" href="/profile/customize">Customize profile</ButtonLink>
        </>
      );
    }
    if (!item.available) return <p className="text-callout text-fg-2">{item.stockLeft === 0 ? "Every copy has found its owner." : "This piece has left the shop."}</p>;
    if (!item.eligible) {
      const plan = planName(item.planRequired);
      return (
        <>
          <p className="w-full text-callout text-fg-2">This piece comes with {plan}. With the plan you can buy it for <Coins amount={item.price} className="align-bottom" />.</p>
          <ButtonLink size="lg" href="/premium">See {plan}</ButtonLink>
        </>
      );
    }
    if (missing > 0) {
      return (
        <>
          <p className="w-full text-callout text-fg-2">You have <Coins amount={shop.balance} className="align-bottom" />. <Coins amount={missing} className="align-bottom" /> more and it&apos;s yours.</p>
          <ButtonLink size="lg" href="/shop?tab=quests">Earn Coins with quests</ButtonLink>
        </>
      );
    }
    return sure ? (
      <>
        <Button size="lg" variant="accent" loading={busy} onClick={buy}>Yes, spend {item.price.toLocaleString("en")} Coins</Button>
        <Button size="lg" variant="ghost" disabled={busy} onClick={() => setSure(false)}>Not now</Button>
        <p className="w-full text-caption text-fg-3">You keep {(shop.balance - item.price).toLocaleString("en")} Coins. Pieces can&apos;t be returned or passed on.</p>
      </>
    ) : (
      <Button size="lg" variant="accent" onClick={() => setSure(true)}>Buy for <Coins amount={item.price} /></Button>
    );
  };

  return (
    <>
      {isWide(item) && (
        <div role="group" aria-label="Preview" className="mb-3 flex gap-1.5">
          <Chip selected={!whole} onClick={() => setWhole(false)}>On my profile</Chip>
          <Chip selected={whole} onClick={() => setWhole(true)}>Whole artwork</Chip>
        </div>
      )}
      {/* Remounts when the piece becomes yours, so a sweep of light marks the purchase. */}
      <div key={item.owned ? "owned" : "shop"} className={item.owned ? "sheen celebrate rounded-card" : undefined}>
      {whole && isWide(item) ? (
        <div className="relative aspect-[3/1] overflow-hidden rounded-card bg-surface"><BannerArt item={item} sizes="(min-width: 768px) 720px, 100vw" /></div>
      ) : (
        <ProfileStage wearer={wearer} equipped={wearing(shop.equipped, item)} className="bg-bg" />
      )}
      </div>
      <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-callout text-fg-2">
        <span>{COSMETIC_KINDS[item.kind].label}</span>
        <RarityMark rarity={item.rarity} className="text-callout text-fg-2" />
        {item.planRequired !== "free" && <span>{planName(item.planRequired)}</span>}
        {!item.owned && left && <span className="font-semibold text-fg">{left}</span>}
        {!item.owned && !!item.stockLeft && <span className="font-semibold text-fg">{item.stockLeft} copies left</span>}
        {item.owned && <span className="inline-flex items-center gap-1 font-semibold text-success"><Check className="size-4" /> {worn ? "Wearing it" : "Yours"}</span>}
      </p>
      <p className="mt-2 max-w-[60ch] text-body">{item.description}</p>
      <div className="mt-6 flex flex-wrap items-center gap-2.5">{action()}</div>
      {!item.owned && item.available && !sure && item.eligible && missing <= 0 && (
        <p className="mt-3 text-caption text-fg-3">You have <Link href="/shop?tab=coins" className="font-semibold text-fg-2 underline-offset-4 hover:underline">{shop.balance.toLocaleString("en")} Coins</Link>.</p>
      )}
    </>
  );
}
