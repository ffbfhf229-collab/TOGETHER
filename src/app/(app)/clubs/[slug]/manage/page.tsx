import { ManageClub } from "./view";

export const metadata = { title: "Manage club" };

export default async function ManageClubPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ billing?: string }> }) {
  const { slug } = await params;
  const { billing } = await searchParams;
  return <ManageClub slug={slug} billingCanceled={billing === "canceled"} />;
}
