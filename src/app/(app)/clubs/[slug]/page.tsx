import { ClubView } from "./view";

export const metadata = { title: "Club" };

export default async function ClubPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ClubView slug={slug} />;
}
