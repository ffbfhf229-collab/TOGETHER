import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Check, Plus } from "lucide-react";
import { getSessionUser } from "@/server/auth";
import { env } from "@/server/env";
import { Logo, LogoMark } from "@/components/brand";
import { ButtonLink } from "@/components/ui/core";
import { ThemeSwitcher } from "@/components/theme";
import { DownloadTogetherButton } from "@/components/install";
import { BackToTop } from "@/components/effects";
import { Ways } from "@/components/landing/ways";
import { Reveal } from "@/components/motion";
import { desktopReleases } from "@/server/releases";
import { PLANS, PLAN_ORDER, formatEuro } from "@/lib/constants";
import { cn } from "@/lib/cn";

const TITLE = "TOGETHER: find friends, teammates, clubs and communities";
const DESCRIPTION =
  "TOGETHER is a free social app to find friends with similar interests, gaming teammates, verified clubs, communities and events near you. Safe by design.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", url: "/", title: TITLE, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

const NAV = [
  { href: "#product", label: "Product" },
  { href: "#safety", label: "Safety" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
  { href: "/download", label: "Download" },
];

/** Shown at their own proportions: `ratio` is width divided by height, so one row always shares one height. */
const PHOTOS = [
  { src: "/landing/event_run_club.webp", alt: "A run club on its way through the city", ratio: 1.5, label: "Run clubs" },
  { src: "/landing/community_hikers.webp", alt: "Hikers on a mountain trail", ratio: 0.667, label: "Weekend hikes" },
  { src: "/landing/football_5aside.webp", alt: "A five-a-side football match", ratio: 1.5, label: "Five-a-side" },
];

/** Each entry describes something the app does today. */
const PRODUCT = [
  { title: "A feed that says why", text: "Posts, photos, videos and team searches from people who share your interests and your city. Every suggestion names its reason, and “Not interested” really removes it." },
  { title: "Friends by interest", text: "Search by what you have in common, language and distance. If nobody fits yet, TOGETHER says so instead of making someone up." },
  { title: "Clubs checked by people", text: "Every club applies with documents. Our team reads them before the club goes public, and only then does the badge appear." },
  { title: "Communities that meet", text: "Text channels for planning, voice rooms for up to 8 people, events for the real thing. Moderators keep it friendly." },
  { title: "Activities with a spot for you", text: "Someone needs two more players? Apply, get accepted, and a group chat opens. Events have sign-ups, limits and reminders." },
  { title: "Messages that need a yes", text: "Direct chats, group chats and calls open once you're friends or both agree. You can block or report anyone from inside the chat." },
];

const SAFETY = [
  { title: "Separate age groups", text: "Members aged 13–17 only meet and message other teens. Adults can't contact them." },
  { title: "Messages need consent", text: "Direct chats open only after you're friends or both agree, for example in a team." },
  { title: "Invisible mode", text: "Hide from Find Friends with one switch. You decide who sees your city, age and posts." },
  { title: "No exact locations", text: "Your position is never shown. Distance search uses an area of about 11 km." },
  { title: "Real moderation", text: "Report anything in two taps. People read the reports." },
  { title: "Your data, your call", text: "Export everything or delete your account at any time (GDPR)." },
];

/** Plain answers; each one describes how the app works today. */
const FAQ: { q: string; a: string }[] = [
  { q: "Is TOGETHER free?", a: "Yes. Everyone gets the full app for free: friends, clubs, communities, events and messages. On Free you may see a few ads, always marked “Sponsored”, while browsing the feed, videos, Find Friends and search, but never in chats or account screens. Paid plans add posting volume, profile extras, no ads or tools for clubs, and they're available from age 18." },
  { q: "How does TOGETHER work?", a: "Create a free account, pick at least three interests and your city, and TOGETHER suggests people, posts, clubs, communities and events that match, each with the reason it was picked. Send a friend request, join a community or apply for a spot in an activity. Chats open once you're friends or both agree." },
  { q: "Can I find gaming teammates?", a: "Yes. Choose Gaming as an interest, then post a team search or apply to someone else's. When you're accepted, a group chat opens for the team. Communities also have text channels and voice rooms for up to 8 people, so you can plan and play together." },
  { q: "Who can join?", a: "Anyone aged 13 or over. Members aged 13–17 only meet and message other teens, and adults can't contact them. Depending on your country, younger members need a parent or guardian to confirm their account." },
  { q: "Can other people see where I live?", a: "No. Your exact position is never stored or shown. Distance search uses an area of about 11 km, and you decide whether your city is visible at all." },
  { q: "Who can message me?", a: "Direct chats open only with consent: after you're friends, or when you both agree, for example by joining the same team. You can also switch direct messages off entirely." },
  { q: "How are clubs verified?", a: "Clubs apply with real documents, such as a registration and proof of who runs it. A person on our team reviews every application before a club can go public and show the verified badge." },
  { q: "What are Coins?", a: "Coins are points inside TOGETHER. You earn them with quests in the Shop and spend them on looks for your profile. They can't be bought, cashed in or sent to others, and nothing you need to meet people costs Coins." },
  { q: "Is there an app for my phone or computer?", a: "Yes. On phones and tablets you install TOGETHER straight from the browser, without an app store. For computers there's an installer where one has been built, or you install it from Chrome or Edge. Store versions for iOS and Android aren't published yet." },
  { q: "How do I get my data or delete my account?", a: "In Settings you can download everything we store about you or delete your account at any time, as the GDPR requires." },
];

export default async function Landing() {
  const user = await getSessionUser();
  if (user && user.status !== "banned") redirect(user.onboarded ? "/home" : "/onboarding");
  // On sale once a paid plan has its Stripe Product and Price configured (checkout re-checks them in Stripe).
  const paymentsOn = env.stripe.planConfigured("premium") || env.stripe.planConfigured("club");
  // Structured data for search engines: only facts the app shows elsewhere on this page. Paid offers are
  // listed only while they are really on sale, with the price the pricing section shows.
  const premiumCents = env.stripe.planConfigured("premium") ? env.stripe.displayCents("premium", "month") ?? PLANS.premium.monthlyCents : null;
  const site = env.appUrl;
  const offer = (name: string, cents: number) => ({ "@type": "Offer", name, price: (cents / 100).toFixed(2), priceCurrency: "EUR" });
  const structuredData = [
    { "@context": "https://schema.org", "@type": "WebSite", name: "TOGETHER", url: `${site}/`, description: DESCRIPTION },
    { "@context": "https://schema.org", "@type": "Organization", name: "TOGETHER", url: `${site}/`, logo: `${site}/icons/app-gradient-512.png` },
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "TOGETHER",
      url: `${site}/`,
      description: DESCRIPTION,
      applicationCategory: "SocialNetworkingApplication",
      operatingSystem: "Any (runs in the browser)",
      browserRequirements: "Requires a current browser with JavaScript",
      offers: [offer(PLANS.free.name, 0), ...(premiumCents ? [offer(PLANS.premium.name, premiumCents)] : [])],
    },
  ];

  return (
    <div className="relative min-h-dvh overflow-x-clip [--dock:0px]">
      <a href="#top" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[90] focus:rounded-control focus:bg-surface focus:px-3 focus:py-2 focus:text-callout focus:font-semibold">Skip to content</a>

      <header className="glass sticky top-0 z-40 border-b border-line">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-5 md:gap-8">
          <Link href="/" aria-label="TOGETHER home" className="shrink-0 rounded-lg"><Logo size="sm" /></Link>
          <nav aria-label="Sections" className="hidden items-center md:flex">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="rounded-full px-3 py-2 text-callout font-semibold text-fg-2 transition-colors duration-150 hover:text-fg">{n.label}</a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <ThemeSwitcher className="mr-1 hidden lg:inline-flex" />
            <ButtonLink href="/login" variant="ghost" className="rounded-full px-3 sm:px-4">Sign in</ButtonLink>
            <ButtonLink href="/signup" variant="accent" className="rounded-full" data-magnetic>Join free</ButtonLink>
          </div>
        </div>
      </header>

      <main id="top">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
        <section className="mx-auto max-w-6xl px-5 pt-12 sm:pt-16 lg:pt-20">
          <div className="grid items-end gap-x-12 gap-y-7 lg:grid-cols-[1fr_400px]">
            <h1 className="font-display text-[clamp(3.6rem,11.5vw,9rem)] leading-[0.86] font-extrabold tracking-[-0.06em]">Find your people.</h1>
            <div className="lg:pb-2">
              <p className="max-w-[44ch] text-[17px] leading-relaxed text-fg-2">Friends who like what you like, clubs that are checked, communities that really meet. All near you, in one app.</p>
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <ButtonLink href="/signup" variant="accent" size="lg" className="rounded-full px-7" data-magnetic>Create your account</ButtonLink>
                <ButtonLink href="#product" variant="ghost" size="lg" className="rounded-full">See what&apos;s inside</ButtonLink>
              </div>
              <p className="mt-3 text-caption text-fg-3">Free, from age 13.</p>
            </div>
          </div>
        </section>

        {/* One wide photo and a pair below it on phones, a single row from tablets up. */}
        <section aria-label="What people do together" className="mx-auto mt-10 max-w-[1400px] px-5 lg:mt-14">
          <div className="flex flex-wrap gap-2.5 sm:flex-nowrap sm:gap-4">
            {PHOTOS.map((p, i) => (
              <figure key={p.src} className={cn("min-w-0 basis-0", i === 0 && "max-sm:basis-full")} style={{ flexGrow: p.ratio, flexShrink: 1 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.src} alt={p.alt} decoding="async" fetchPriority={i === 0 ? "high" : undefined} className="w-full rounded-card bg-surface-2 object-cover" style={{ aspectRatio: p.ratio }} />
                <figcaption className="mt-2 text-caption text-fg-3">{p.label}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section id="ways" className="mx-auto max-w-6xl scroll-mt-24 px-5 pt-24 lg:pt-36">
          <Reveal><h2 className="mb-8 text-title-1 sm:text-[44px] sm:leading-[1.02] lg:mb-12">What are you here for?</h2></Reveal>
          <Ways />
        </section>

        <section id="product" className="mx-auto max-w-6xl scroll-mt-24 px-5 pt-24 lg:pt-36">
          <Reveal className="max-w-2xl">
            <h2 className="text-title-1 sm:text-[44px] sm:leading-[1.02]">Less scrolling, more showing up.</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-fg-2">TOGETHER is done when you close it and go meet someone. That is what every part of it is for.</p>
          </Reveal>
          <dl className="mt-12 grid gap-x-12 md:grid-cols-2 lg:grid-cols-3">
            {PRODUCT.map((x) => (
              <div key={x.title} className="border-t border-line py-6 lg:py-7">
                <dt className="font-display text-title-2 font-bold">{x.title}</dt>
                <dd className="mt-2 text-body text-fg-2">{x.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* A real screen of the app, taken with test accounts. */}
        <section className="mx-auto grid max-w-6xl items-center gap-x-16 gap-y-8 px-5 pt-16 lg:grid-cols-[1fr_1.2fr] lg:pt-28">
          <Reveal>
            <h2 className="text-title-1 sm:text-[44px] sm:leading-[1.02]">A profile that looks like you.</h2>
            <p className="mt-4 max-w-[46ch] text-[17px] leading-relaxed text-fg-2">Pick a banner, a frame, a nameplate. You try everything on before you take it, and you pay with Coins you earn in quests, not with money.</p>
            <ul className="mt-6 space-y-2 text-body text-fg-2">
              {["Quests to earn Coins without a paid plan", "Looks stay yours once you have them", "Change or take them off at any time"].map((x) => (
                <li key={x} className="flex gap-2.5"><Check aria-hidden className="mt-1 size-4 shrink-0 text-accent" />{x}</li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={0.08}>
            {(["light", "dark"] as const).map((t) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={t}
                src={`/landing/app_profile_${t}.webp`}
                alt="A TOGETHER profile with a topographic banner, a petal frame and a marker nameplate"
                width={1440}
                height={1160}
                loading="lazy"
                decoding="async"
                className={cn("h-auto w-full rounded-card", t === "light" ? "dark:hidden" : "hidden dark:block")}
              />
            ))}
          </Reveal>
        </section>

        {/* The one loud surface on the page. */}
        <section id="safety" className="mt-24 scroll-mt-16 bg-brand text-white lg:mt-36">
          <div className="mx-auto max-w-6xl px-5 py-20 lg:py-28">
            <Reveal>
              <h2 className="max-w-[16ch] text-[40px] leading-[0.98] tracking-[-0.045em] sm:text-[60px] lg:text-[76px]">Safe enough to actually show up.</h2>
            </Reveal>
            <dl className="mt-12 grid gap-x-12 sm:grid-cols-2 lg:mt-16 lg:grid-cols-3">
              {SAFETY.map((s) => (
                <div key={s.title} className="border-t border-white/25 py-6">
                  <dt className="text-title-3 font-bold">{s.title}</dt>
                  <dd className="mt-1.5 text-body text-white/85">{s.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="pricing" className="mx-auto max-w-6xl scroll-mt-24 px-5 pt-24 lg:pt-36">
          <Reveal className="max-w-2xl">
            <h2 className="text-title-1 sm:text-[44px] sm:leading-[1.02]">Free is the whole app.</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-fg-2">{PLANS.premium.name} upgrades your own account and removes ads. {PLANS.club.name} is a separate plan for verified clubs. Meeting people never costs anything.</p>
          </Reveal>
          <div className="mt-12 grid gap-y-10 md:grid-cols-3">
            {PLAN_ORDER.map((id, i) => {
              const p = PLANS[id];
              const cents = id === "free" ? 0 : env.stripe.displayCents(id, "month") ?? p.monthlyCents ?? 0;
              return (
                <div key={id} className={cn("flex flex-col border-t border-line pt-6 md:pr-7", i > 0 && "md:border-l md:pl-7")}>
                  <p className="text-caption font-semibold tracking-wide text-fg-3 uppercase">{p.audience}</p>
                  <h3 className="mt-1 text-title-3 font-bold">{p.name}</h3>
                  <p className="tabular mt-3 font-display text-[40px] leading-none font-extrabold tracking-[-0.045em]">
                    {cents ? formatEuro(cents) : "0 €"}
                    <span className="ml-1.5 text-callout font-medium tracking-normal text-fg-3">{cents ? "a month" : "forever"}</span>
                  </p>
                  <p className="mt-3 min-h-11 text-callout text-fg-2">{p.tagline}</p>
                  <ul className="mt-5 flex-1 space-y-2.5">
                    {p.features.map((x) => (
                      <li key={x} className="flex gap-2.5 text-callout text-fg-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />{x}</li>
                    ))}
                  </ul>
                  <ButtonLink href="/signup" variant={id === "free" ? "primary" : "secondary"} className="mt-7" block>
                    {id === "free" ? "Start free" : id === "club" ? "Register a club" : `Start with ${p.name}`}
                  </ButtonLink>
                </div>
              );
            })}
          </div>
          <p className="mt-7 text-caption text-fg-3">
            {paymentsOn ? "Prices include VAT. Payments are processed by Stripe." : "Paid plans are not on sale yet. Everything in Free works today."} Paid plans are available from age 18.
          </p>
        </section>

        <DownloadSection />

        <section id="faq" className="mx-auto grid max-w-6xl scroll-mt-24 gap-x-16 gap-y-8 px-5 pt-24 lg:grid-cols-[1fr_1.7fr] lg:pt-36">
          <Reveal><h2 className="text-title-1 sm:text-[44px] sm:leading-[1.02]">Questions people ask first</h2></Reveal>
          <div>
            {FAQ.map((x) => (
              <details key={x.q} className="group border-t border-line last:border-b">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4.5 text-left text-title-3 font-semibold [&::-webkit-details-marker]:hidden">
                  {x.q}
                  <Plus className="size-5 shrink-0 text-fg-3 transition-transform duration-300 ease-[var(--ease-out-expo)] group-open:rotate-45" aria-hidden />
                </summary>
                <p className="max-w-[64ch] pb-6 text-body text-fg-2">{x.a}</p>
              </details>
            ))}
          </div>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: FAQ.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })),
              }).replace(/</g, "\\u003c"),
            }}
          />
        </section>

        <section className="mx-auto max-w-6xl px-5 py-24 lg:py-36">
          <Reveal className="flex flex-col items-start gap-8 sm:flex-row sm:items-center sm:gap-12">
            <LogoMark className="size-28 shrink-0 sm:size-44" />
            <div>
              <h2 className="text-[40px] leading-[0.98] tracking-[-0.045em] sm:text-[60px]">Start with one thing you love.</h2>
              <p className="mt-4 max-w-[50ch] text-[17px] leading-relaxed text-fg-2">Pick your interests and TOGETHER shows you the people, clubs and events around them.</p>
              <ButtonLink href="/signup" variant="accent" size="lg" className="mt-7 rounded-full px-7" data-magnetic>Create your account</ButtonLink>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <Logo size="sm" />
            <p className="mt-4 max-w-xs text-caption text-fg-3">Friends, teammates, verified clubs, communities and events. Safe by design, from age 13.</p>
          </div>
          <FooterCol title="Product" links={[["#product", "Features"], ["#ways", "Ways in"], ["#safety", "Safety"], ["#pricing", "Pricing"], ["#faq", "FAQ"], ["/download", "Download the app"]]} />
          <FooterCol title="Account" links={[["/signup", "Create account"], ["/login", "Sign in"], ["/forgot-password", "Reset password"]]} />
          <FooterCol title="Legal" links={[["/legal/privacy", "Privacy"], ["/legal/terms", "Terms"], ["/legal/guidelines", "Community guidelines"], ["/legal/imprint", "Imprint"], ["/legal/credits", "Credits"]]} />
        </div>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 pb-8 text-micro text-fg-3">
          <span>© {new Date().getFullYear()} TOGETHER</span>
          <ThemeSwitcher />
        </div>
      </footer>
      <BackToTop className="right-5 bottom-5" />
    </div>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className="text-callout font-semibold">{title}</p>
      <ul className="mt-3 space-y-2.5">
        {links.map(([href, label]) => (
          <li key={href}>
            {href.startsWith("#") ? (
              <a href={href} className="text-callout text-fg-2 transition-colors hover:text-fg">{label}</a>
            ) : (
              <Link href={href} className="text-callout text-fg-2 transition-colors hover:text-fg">{label}</Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DownloadSection() {
  const releases = desktopReleases();
  const win = releases.windows;
  const mac = releases.macArm64 ?? releases.macX64;
  const mb = (n: number | null) => (n ? `, ${Math.round(n / 1048576)} MB` : "");
  const items: { title: string; text: ReactNode }[] = [
    { title: "iPhone and iPad", text: "Open TOGETHER in Safari, tap Share, then Add to Home Screen." },
    { title: "Android", text: "Open TOGETHER in Chrome and tap Install app. No app store needed." },
    {
      title: "Windows",
      text: win
        ? `Download the installer (version ${win.version ?? "1"}${mb(win.size)}). It adds TOGETHER to your Start menu and desktop.`
        : "Install it from Edge or Chrome: open the menu and choose Install TOGETHER.",
    },
    {
      title: "Mac",
      text: mac
        ? `Download the disk image (version ${mac.version ?? "1"}${mb(mac.size)}) and drag TOGETHER to Applications.`
        : "Add TOGETHER to your Dock from Safari (File → Add to Dock), or install it from Chrome.",
    },
  ];
  return (
    <section id="download" className="mx-auto grid max-w-6xl scroll-mt-24 gap-x-16 gap-y-10 px-5 pt-24 lg:grid-cols-[1fr_1.7fr] lg:pt-36">
      <Reveal>
        <h2 className="text-title-1 sm:text-[44px] sm:leading-[1.02]">On your phone, tablet and computer.</h2>
        <p className="mt-4 text-[17px] leading-relaxed text-fg-2">One account, with the same friends, messages and groups everywhere.</p>
        <div className="mt-7"><DownloadTogetherButton /></div>
        <p className="mt-4 text-caption text-fg-3">App Store and Google Play versions aren&apos;t published yet, so there are no store links here.</p>
      </Reveal>
      <dl>
        {items.map((x) => (
          <div key={x.title} className="grid gap-x-8 gap-y-1 border-t border-line py-5 last:border-b sm:grid-cols-[160px_1fr]">
            <dt className="text-title-3 font-bold">{x.title}</dt>
            <dd className="text-body text-fg-2">{x.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
