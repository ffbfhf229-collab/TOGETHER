import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, BadgeCheck, HeartHandshake, Users } from "lucide-react";
import { Logo } from "./brand";

const PHOTOS = {
  friends: { src: "/landing/social_friends.webp", alt: "Friends laughing together outdoors" },
  hikers: { src: "/landing/community_hikers.webp", alt: "Hikers on a mountain trail" },
  football: { src: "/landing/football_5aside.webp", alt: "A five-a-side football match" },
};

const FACTS = [
  { icon: <Users />, title: "Teens and adults kept apart", text: "Members aged 13–17 only meet other teens." },
  { icon: <HeartHandshake />, title: "Messages need consent", text: "Chats open once you're friends or both agree." },
  { icon: <BadgeCheck />, title: "Clubs verified with documents", text: "Reviewed by people before they go public." },
];

/**
 * The frame for sign-in, sign-up, recovery and e-mail links: a quiet form
 * column, and on large screens a photo panel with the three safety facts.
 */
export function AuthFrame({ children, title, subtitle, photo = "friends" }: { children: ReactNode; title: ReactNode; subtitle?: ReactNode; photo?: keyof typeof PHOTOS }) {
  const p = PHOTOS[photo];
  return (
    <div className="relative grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <div aria-hidden className="ambient" />
      <aside className="hidden p-3 lg:block">
        <div className="sticky top-3 h-[calc(100dvh-1.5rem)] overflow-hidden rounded-[28px] border border-line bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.src} alt={p.alt} className="absolute inset-0 size-full object-cover opacity-90" />
          <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,6,9,0.45)_0%,rgba(5,6,9,0.05)_30%,rgba(5,6,9,0.35)_55%,rgba(5,6,9,0.9)_100%)]" />
          <Link href="/" aria-label="TOGETHER home" className="absolute top-7 left-7 rounded-[8px] text-white"><Logo className="text-white" /></Link>
          <div className="absolute inset-x-0 bottom-0 p-8 text-white xl:p-10">
            <p className="max-w-md font-display text-[34px] leading-[1.05] font-semibold tracking-[-0.035em] xl:text-[40px]">
              Find your people.
              <br />
              <span className="text-white/60">Then do something together.</span>
            </p>
            <ul className="glass-panel glass-dark mt-8 max-w-md rounded-[18px] p-1.5">
              {FACTS.map((f) => (
                <li key={f.title} className="flex items-center gap-3 rounded-[13px] px-3 py-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-white/10 [&_svg]:size-4">{f.icon}</span>
                  <span className="min-w-0">
                    <span className="block text-callout font-semibold">{f.title}</span>
                    <span className="block text-caption text-white/65">{f.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
      <section className="flex min-h-dvh flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-6 sm:px-10">
        <header className="flex h-10 items-center justify-between">
          <Link href="/" aria-label="TOGETHER home" className="rounded-[8px] lg:invisible"><Logo size="sm" /></Link>
          <Link href="/" className="flex items-center gap-1.5 rounded-[8px] text-caption font-medium text-fg-3 transition-colors hover:text-fg">
            <ArrowLeft className="size-3.5" /> Home
          </Link>
        </header>
        <main className="reveal mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-10">
          <h1 className="font-display text-title-1 font-semibold sm:text-[32px] sm:leading-[1.1]">{title}</h1>
          {subtitle && <p className="mt-2 text-body text-fg-2">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </main>
        <footer className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-caption text-fg-3">
          <Link href="/legal/privacy" className="hover:text-fg">Privacy</Link>
          <Link href="/legal/terms" className="hover:text-fg">Terms</Link>
          <Link href="/legal/guidelines" className="hover:text-fg">Community guidelines</Link>
          <Link href="/legal/imprint" className="hover:text-fg">Imprint</Link>
        </footer>
      </section>
    </div>
  );
}
