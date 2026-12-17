"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { hueOf, tonalCover } from "@/lib/format";
import { COSMETIC_KINDS, RARITIES, type Cosmetic, type Equipped, type Rarity } from "@/lib/shop";
import { Avatar } from "@/components/ui/core";
import { AvatarArt, BackgroundArt, BannerArt, EffectArt, Nameplate, toneOf } from "./art";

export type Wearer = { nickname: string; displayName: string | null; avatarUrl: string | null; coverUrl?: string | null; accent?: string | null };

/** The picture behind a profile's head: a worn banner, the member's own cover photo, or a calm tone. */
export function CoverArt({ wearer, banner, className }: { wearer: Wearer; banner?: Cosmetic; className?: string }) {
  const background = wearer.accent ? `color-mix(in srgb, ${wearer.accent} 55%, var(--surface-2))` : tonalCover(hueOf(wearer.nickname));
  return (
    <div className={cn("relative overflow-hidden", className)} style={banner || wearer.coverUrl ? undefined : { background }}>
      {banner ? <BannerArt item={banner} /> : wearer.coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={wearer.coverUrl} alt="" className="absolute inset-0 size-full object-cover" />
      )}
    </div>
  );
}

/** An avatar wearing exactly these pieces, whatever the member has applied. */
export function DressedAvatar({ wearer, size, frame, decoration, className, ring }: { wearer: Wearer; size: number; frame?: Cosmetic; decoration?: Cosmetic; className?: string; ring?: boolean }) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={{ width: size, height: size }}>
      {ring && <span aria-hidden className="absolute -inset-1 rounded-full bg-surface" />}
      {frame && <AvatarArt item={frame} />}
      <Avatar src={wearer.avatarUrl} name={wearer.nickname} size={size} />
      {decoration && <AvatarArt item={decoration} />}
    </span>
  );
}

/** A member's profile head wearing a set of pieces. Used to try things on before buying or applying them. */
export function ProfileStage({ wearer, equipped, className, children, tall }: { wearer: Wearer; equipped: Equipped; className?: string; children?: ReactNode; tall?: boolean }) {
  return (
    <div className={cn("relative isolate overflow-hidden rounded-card bg-surface", toneOf(equipped.background), className)}>
      {equipped.background && <BackgroundArt item={equipped.background} className="-z-10" />}
      <CoverArt wearer={wearer} banner={equipped.banner} className={tall ? "h-40 sm:h-56" : "h-32 sm:h-40"} />
      <div className="relative flex flex-col items-start px-5 pb-6 sm:px-7">
        <DressedAvatar wearer={wearer} size={tall ? 104 : 88} frame={equipped.frame} decoration={equipped.decoration} ring={!equipped.frame} className="-mt-12" />
        <p className={cn("mt-6 max-w-full font-display font-extrabold tracking-[-0.03em]", tall ? "text-[1.75rem] leading-tight" : "text-title-2")}>
          <Nameplate item={equipped.nameplate}>{wearer.displayName || wearer.nickname}</Nameplate>
        </p>
        <p className="mt-1 text-callout text-fg-2">@{wearer.nickname}</p>
        {children}
      </div>
      {equipped.effect && <EffectArt item={equipped.effect} />}
    </div>
  );
}

/** One piece on its own, filling its (positioned) parent: avatar pieces are shown on the member. */
export function CosmeticArt({ item, wearer, avatar = 72, sizes }: { item: Cosmetic; wearer: Wearer; avatar?: number; sizes?: string }) {
  switch (item.kind) {
    case "banner":
    case "animated_banner":
      return <BannerArt item={item} sizes={sizes} />;
    case "profile_background":
      return <BackgroundArt item={item} />;
    case "profile_effect":
      return <div className="absolute inset-0 bg-[#191b24]"><EffectArt item={item} /></div>;
    case "nameplate":
      return (
        <div className="absolute inset-0 flex items-center justify-center px-2">
          <span className={cn("max-w-full font-display font-extrabold tracking-[-0.025em]", avatar < 72 ? "text-callout" : "text-title-2")}><Nameplate item={item}>{wearer.displayName || wearer.nickname}</Nameplate></span>
        </div>
      );
    default:
      return (
        <div className="absolute inset-0 flex items-center justify-center">
          <DressedAvatar wearer={wearer} size={avatar} frame={item.kind === "avatar_frame" ? item : undefined} decoration={item.kind === "avatar_decoration" ? item : undefined} />
        </div>
      );
  }
}

/** How rare a piece is: one to four filled marks and the word. */
export function RarityMark({ rarity, className }: { rarity: Rarity; className?: string }) {
  const level = Object.keys(RARITIES).indexOf(rarity) + 1;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-caption text-fg-3", className)}>
      <span aria-hidden className="inline-flex gap-[3px]">
        {[1, 2, 3, 4].map((i) => <span key={i} className={cn("h-2.5 w-[3px] rounded-full", i <= level ? "bg-fg-2" : "bg-line-strong")} />)}
      </span>
      {RARITIES[rarity]}
    </span>
  );
}

export const slotOf = (item: Cosmetic) => COSMETIC_KINDS[item.kind].slot;
/** The set with this piece put on. */
export const wearing = (equipped: Equipped, item: Cosmetic): Equipped => ({ ...equipped, [slotOf(item)]: item });
