import { PremiumSuccess } from "./view";

export const metadata = { title: "Thank you" };

export default async function SuccessPage({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id } = await searchParams;
  return <PremiumSuccess sessionId={session_id ?? null} />;
}
