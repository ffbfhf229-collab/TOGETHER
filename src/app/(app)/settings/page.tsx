import { env } from "@/server/env";
import { SettingsView } from "./view";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  return <SettingsView initialTab={tab ?? "profile"} supportEmail={env.operator.email || null} />;
}
