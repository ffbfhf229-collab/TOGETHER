import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";
import { toMe } from "@/server/me";
import { Providers, MeProvider } from "@/components/providers";

export const metadata: Metadata = { title: "Welcome" };

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.status === "banned") redirect("/login?banned=1");
  if (user.onboarded) redirect("/home");
  return (
    <Providers>
      <MeProvider initial={toMe(user)}>{children}</MeProvider>
    </Providers>
  );
}
