import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";
import { toMe } from "@/server/me";
import { Providers, MeProvider } from "@/components/providers";
import { AppShell } from "@/components/shell";

/** Member areas are private: never indexed by search engines. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Sign-in, then back to the page that was asked for (set by src/proxy.ts). */
async function signInPath() {
  const path = (await headers()).get("x-together-path");
  return path && path !== "/home" && /^\/(?![/\\])/.test(path) ? `/login?next=${encodeURIComponent(path)}` : "/login";
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect(await signInPath());
  if (user.status === "banned") redirect("/login?banned=1");
  if (!user.onboarded) redirect("/onboarding");
  return (
    <Providers>
      <MeProvider initial={toMe(user)}>
        <AppShell>{children}</AppShell>
      </MeProvider>
    </Providers>
  );
}
