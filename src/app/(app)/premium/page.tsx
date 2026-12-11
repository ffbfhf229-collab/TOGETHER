import { PremiumView } from "./view";

export const metadata = { title: "Premium" };

export default async function PremiumPage({ searchParams }: { searchParams: Promise<{ canceled?: string }> }) {
  const { canceled } = await searchParams;
  return <PremiumView canceled={canceled === "1"} />;
}
