import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "./brand";

const PHOTOS = {
  friends: { src: "/landing/social_friends.webp", alt: "Friends laughing together outdoors", focus: "50% 40%" },
  hikers: { src: "/landing/community_hikers.webp", alt: "Hikers on a mountain trail", focus: "50% 60%" },
  football: { src: "/landing/football_5aside.webp", alt: "A five-a-side football match", focus: "62% 50%" },
};

const FACTS = [
  { title: "Teens and adults kept apart", text: "Members aged 13–17 only meet other teens." },
  { title: "Messages need consent", text: "Chats open once you're friends or both agree." },
  { title: "Clubs verified with documents", text: "Reviewed by people before they go public." },
];

/**
 * The frame for sign-in, sign-up, recovery and e-mail links: the form on the
 * left, and on large screens a photo with the three safety facts below it.
 * Nothing is written on the photo, so it needs no dimming.
 */
export function AuthFrame({ children, title, subtitle, photo = "friends" }: { children: ReactNode; title: ReactNode; subtitle?: ReactNode; photo?: keyof typeof PHOTOS }) {
  const p = PHOTOS[photo];
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <section className="flex min-h-dvh flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-6 sm:px-10 lg:px-14">
        <header className="flex h-10 items-center justify-between">
          <Link href="/" aria-label="TOGETHER home" className="rounded-lg"><Logo /></Link>
        </header>
        <main className="reveal mx-auto flex w-full max-w-[430px] flex-1 flex-col justify-center py-10">
          <h1 className="text-title-1 sm:text-[42px] sm:leading-[1.04]">{title}</h1>
          {subtitle && <p className="mt-2.5 text-body text-fg-2">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </main>
        <footer className="flex flex-wrap gap-x-5 gap-y-1 text-caption text-fg-3">
          <Link href="/legal/privacy" className="hover:text-fg">Privacy</Link>
          <Link href="/legal/terms" className="hover:text-fg">Terms</Link>
          <Link href="/legal/guidelines" className="hover:text-fg">Community guidelines</Link>
          <Link href="/legal/imprint" className="hover:text-fg">Imprint</Link>
        </footer>
      </section>
      <aside aria-label="How TOGETHER keeps you safe" className="sticky top-0 hidden h-dvh flex-col gap-6 p-5 lg:flex xl:p-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.src} alt={p.alt} className="min-h-0 w-full flex-1 rounded-sheet bg-surface-2 object-cover" style={{ objectPosition: p.focus }} />
        <dl className="grid grid-cols-3 gap-6 pb-1">
          {FACTS.map((f) => (
            <div key={f.title}>
              <dt className="text-callout font-semibold">{f.title}</dt>
              <dd className="mt-1 text-caption text-fg-2">{f.text}</dd>
            </div>
          ))}
        </dl>
      </aside>
    </div>
  );
}
