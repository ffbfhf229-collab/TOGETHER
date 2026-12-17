import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UserView } from "./view";

export const metadata: Metadata = { title: "User profile" };

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  return <UserView id={id.toLowerCase()} />;
}
