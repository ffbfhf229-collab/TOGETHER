import type { Metadata } from "next";
import { FriendsView } from "./view";

export const metadata: Metadata = { title: "Friends" };

export default async function FriendsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  return <FriendsView initialTab={tab === "requests" || tab === "friends" || tab === "discover" ? tab : "planet"} />;
}
