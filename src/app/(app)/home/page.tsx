import type { Metadata } from "next";
import { isFeedKind } from "@/lib/constants";
import { FeedView } from "./view";
import { isListTab } from "./feed-tabs";

export const metadata: Metadata = { title: "Feed" };

export default async function FeedPage({ searchParams }: { searchParams: Promise<{ tab?: string; kind?: string }> }) {
  const sp = await searchParams;
  // "video" has its own full-screen tab; in the list the filter covers the other kinds.
  const kind = isFeedKind(sp.kind) && sp.kind !== "video" ? sp.kind : "all";
  return <FeedView tab={isListTab(sp.tab) ? sp.tab : "foryou"} kind={kind} />;
}
