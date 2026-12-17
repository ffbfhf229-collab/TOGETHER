import type { Metadata } from "next";
import { COSMETIC_SLOT_KEYS } from "@/lib/shop";
import { ShopView, type ShopTab } from "./view";

export const metadata: Metadata = { title: "Shop" };

const TABS: ShopTab[] = ["featured", "cosmetics", "coins", "quests"];

export default async function ShopPage({ searchParams }: { searchParams: Promise<{ tab?: string; kind?: string }> }) {
  const { tab, kind } = await searchParams;
  return <ShopView tab={TABS.find((t) => t === tab) ?? "featured"} kind={COSMETIC_SLOT_KEYS.find((k) => k === kind) ?? null} />;
}
