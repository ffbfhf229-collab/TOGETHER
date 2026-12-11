import { CommunityView } from "./view";

export const metadata = { title: "Community" };

export default async function CommunityPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { slug } = await params;
  const { tab } = await searchParams;
  return <CommunityView slug={slug} initialTab={tab ?? null} />;
}
