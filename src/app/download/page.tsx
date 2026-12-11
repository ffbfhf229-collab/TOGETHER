import type { Metadata } from "next";
import Link from "next/link";
import { getSessionUser } from "@/server/auth";
import { Logo } from "@/components/brand";
import { ButtonLink } from "@/components/ui/core";
import { Providers } from "@/components/providers";
import { desktopReleases } from "@/server/releases";
import { DownloadView } from "./view";

export const metadata: Metadata = {
  title: "Download the app",
  description: "Install TOGETHER on your iPhone, iPad, Android phone or computer. Same account, same friends and messages as on the website.",
  alternates: { canonical: "/download" },
};

export default async function DownloadPage() {
  const user = await getSessionUser();
  const releases = desktopReleases();
  return (
    <Providers>
    <div className="min-h-dvh">
      <div aria-hidden className="ambient" />
      <header className="glass sticky top-0 z-40 border-b border-[var(--glass-edge)]">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-4 px-5">
          <Link href={user ? "/home" : "/"} aria-label="TOGETHER"><Logo /></Link>
          <div className="ml-auto flex items-center gap-2">
            {user ? (
              <ButtonLink href="/home" size="sm" variant="secondary">Open TOGETHER</ButtonLink>
            ) : (
              <>
                <ButtonLink href="/login" size="sm" variant="ghost">Sign in</ButtonLink>
                <ButtonLink href="/signup" size="sm">Join free</ButtonLink>
              </>
            )}
          </div>
        </div>
      </header>
      <DownloadView releases={releases} />
    </div>
    </Providers>
  );
}
