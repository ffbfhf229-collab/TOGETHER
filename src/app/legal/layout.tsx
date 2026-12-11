import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Logo } from "@/components/brand";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="glass sticky top-0 z-30 border-b border-line">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-5">
          <Link href="/" aria-label="TOGETHER home"><Logo size="sm" /></Link>
          <Link href="/home" className="ml-auto inline-flex items-center gap-1 text-callout font-semibold text-fg-2 hover:text-fg"><ChevronLeft className="size-4" /> Back to the app</Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">{children}</main>
      <footer className="border-t border-line">
        <nav className="mx-auto flex max-w-3xl flex-wrap gap-x-5 gap-y-2 px-5 py-6 text-caption text-fg-3">
          <Link href="/legal/privacy" className="hover:text-fg">Privacy</Link>
          <Link href="/legal/terms" className="hover:text-fg">Terms</Link>
          <Link href="/legal/guidelines" className="hover:text-fg">Community guidelines</Link>
          <Link href="/legal/imprint" className="hover:text-fg">Imprint</Link>
          <Link href="/legal/credits" className="hover:text-fg">Credits</Link>
        </nav>
      </footer>
    </div>
  );
}
