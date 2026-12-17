"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { ShieldCheck, Shirt } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { ButtonLink, ErrorState, Notice, Skeleton, Tabs } from "@/components/ui/core";
import { Coins } from "@/components/coin";
import { useUser } from "@/components/providers";
import type { Wearer } from "@/components/cosmetics/stage";
import type { CosmeticSlot, ShopItem, ShopOverview } from "@/lib/shop";
import { Catalogue } from "./catalogue";
import { CoinsTab } from "./coins";
import { Featured } from "./featured";
import { ItemDialog } from "./item-dialog";
import { QuestsTab } from "./quests";

export type ShopTab = "featured" | "cosmetics" | "coins" | "quests";

/** Coins are earned with quests and plans, and spent here on how a profile looks. */
export function ShopView({ tab, kind }: { tab: ShopTab; kind: CosmeticSlot | null }) {
  const me = useUser();
  const router = useRouter();
  const { data, error, mutate } = useSWR<ShopOverview>("/api/shop", { revalidateOnFocus: false });
  const [open, setOpen] = useState<ShopItem | null>(null);
  const wearer: Wearer = { nickname: me.nickname, displayName: me.displayName, avatarUrl: me.avatarUrl };
  // The dialog follows the list, so a purchase shows up in it at once.
  const current = open && (data?.items.find((i) => i.id === open.id) ?? open);

  return (
    <>
      <PageHeader
        width="xl"
        title="Shop"
        subtitle="Make your profile look like you"
        bell
        actions={
          <>
            <ButtonLink href="/profile/customize" variant="secondary" size="sm" className="max-sm:hidden lg:h-10 lg:px-4"><Shirt /> Customize profile</ButtonLink>
            <Link href="/shop?tab=coins" className="press inline-flex h-9 items-center rounded-full px-2.5 text-callout hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] lg:hidden" aria-label="Your Coins">
              {data ? <Coins amount={data.balance} /> : <Skeleton className="h-4 w-12 rounded" />}
            </Link>
          </>
        }
      />
      <PageBody width="xl">
        <Tabs
          label="Shop sections"
          value={tab}
          onChange={(t) => router.replace(t === "featured" ? "/shop" : `/shop?tab=${t}`, { scroll: false })}
          items={[
            { value: "featured", label: "Featured" },
            { value: "cosmetics", label: "Cosmetics" },
            { value: "coins", label: "Coins" },
            { value: "quests", label: "Quests" },
          ]}
          className="mb-6"
        />
        {me.needsGuardian && (
          <Notice icon={<ShieldCheck />} className="mb-6">You can look around now. Buying, wearing and claiming start once a parent or guardian has agreed to your account.</Notice>
        )}
        {tab === "coins" ? <CoinsTab /> : tab === "quests" ? <QuestsTab /> : error && !data ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : !data ? (
          <Loading featured={tab === "featured"} />
        ) : tab === "featured" ? (
          <Featured shop={data} wearer={wearer} onOpen={setOpen} />
        ) : (
          <Catalogue kind={kind} shop={data} wearer={wearer} onOpen={setOpen} />
        )}
      </PageBody>
      {data && <ItemDialog item={current} open={!!open} shop={data} wearer={wearer} onClose={() => setOpen(null)} onChange={() => mutate()} />}
    </>
  );
}

function Loading({ featured }: { featured: boolean }) {
  return (
    <div role="status" aria-label="Loading the shop">
      {featured && (
        <>
          <Skeleton className="-mx-4 aspect-[5/2] rounded-none sm:mx-0 sm:aspect-[3/1] sm:rounded-[28px]" />
          <Skeleton className="mt-5 h-8 w-2/3 max-w-80 rounded" />
          <Skeleton className="mb-12 mt-3 h-4 w-1/2 max-w-96 rounded" />
        </>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className={i < 2 ? "col-span-2" : undefined}>
            <Skeleton className={i < 2 ? "aspect-[3/1] rounded-card sm:aspect-[8/3]" : "aspect-[4/3] rounded-card"} />
            <Skeleton className="mt-3 h-4 w-2/3 rounded" />
            <Skeleton className="mt-2 h-4 w-1/3 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}
