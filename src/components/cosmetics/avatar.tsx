"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useCosmetics } from "./store";

// The artwork is only loaded once someone on screen wears something.
const AvatarArt = dynamic(() => import("./art").then((m) => m.AvatarArt), { ssr: false });
const Nameplate = dynamic(() => import("./art").then((m) => m.Nameplate), { ssr: false });

/** Below this size frames and decorations would only be noise. */
const MIN_SIZE = 30;

/** Frames sit behind the picture, decorations in front of it. */
export function AvatarCosmetics({ userId, size, layer }: { userId: string; size: number; layer: "behind" | "front" }) {
  const equipped = useCosmetics(size >= MIN_SIZE ? userId : null);
  const item = layer === "behind" ? equipped.frame : equipped.decoration;
  if (!item) return null;
  return <AvatarArt item={item} className="pointer-events-none absolute top-1/2 left-1/2 size-[160%] max-w-none -translate-x-1/2 -translate-y-1/2" />;
}

/** A member's name on their nameplate, or plain when they don't wear one. */
export function MemberName({ userId, children, className }: { userId?: string | null; children: ReactNode; className?: string }) {
  const { nameplate } = useCosmetics(userId);
  if (!nameplate) return <span className={className}>{children}</span>;
  return <Nameplate item={nameplate} className={className}>{children}</Nameplate>;
}
