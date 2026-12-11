import { NewEventForm } from "./form";

export const metadata = { title: "New event" };

export default async function NewEventPage({ searchParams }: { searchParams: Promise<{ club?: string; community?: string }> }) {
  const sp = await searchParams;
  return <NewEventForm initialClub={sp.club ?? null} initialCommunity={sp.community ?? null} />;
}
