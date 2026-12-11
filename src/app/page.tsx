import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import {
  ArrowRight, BadgeCheck, CalendarDays, Check, EyeOff, FileSearch, Hash, Heart, HeartHandshake, Lock, MapPinOff, Megaphone, MessageCircle,
  MessageSquareWarning, Send, Flag, ShieldCheck, Sparkles, ThumbsDown, Trophy, UserRoundSearch, Users, Volume2, Building2, Compass, Plus,
  Download, Laptop, MapPin, Smartphone, ChevronDown, Ticket,
} from "lucide-react";
import { getSessionUser } from "@/server/auth";
import { env } from "@/server/env";
import { Logo, LogoMark } from "@/components/brand";
import { ButtonLink } from "@/components/ui/core";
import { ThemeSwitcher } from "@/components/theme";
import { ProductPreview } from "@/components/landing/preview";
import { Reveal } from "@/components/motion";
import { desktopReleases } from "@/server/releases";
import { PLANS, formatEuro } from "@/lib/constants";
import { cn } from "@/lib/cn";

export const metadata: Metadata = {
  title: { absolute: "TOGETHER — Find your people" },
  description: "Friends, teammates, verified clubs, communities and events near you. Safe by design.",
  alternates: { canonical: "/" },
};

const PHOTOS = {
  friends: { src: "/landing/social_friends.webp", alt: "Friends laughing together outdoors" },
  football: { src: "/landing/football_5aside.webp", alt: "A five-a-side football match" },
  band: { src: "/landing/club_music_band.webp", alt: "A band rehearsing" },
  hikers: { src: "/landing/community_hikers.webp", alt: "Hikers on a mountain trail" },
  training: { src: "/landing/club_football_training.webp", alt: "Football club training" },
  openMic: { src: "/landing/event_open_mic.webp", alt: "An open mic night" },
};

/** The four intents a new member picks from during onboarding. */
const INTENTS = [
  { icon: <UserRoundSearch />, title: "Find friends", text: "People nearby who like what you like. Not a dating app.", photo: PHOTOS.friends },
  { icon: <Compass />, title: "Find a club", text: "Verified clubs with real schedules, members and events.", photo: PHOTOS.training },
  { icon: <Building2 />, title: "Create a club", text: "Apply with your documents. We verify before you go public.", photo: PHOTOS.band },
  { icon: <Hash />, title: "Start a community", text: "Channels, voice rooms and events for your crowd.", photo: PHOTOS.hikers },
];

const SAFETY = [
  { icon: <Users />, title: "Separate age groups", text: "Members aged 13–17 only meet and message other teens. Adults can't contact them." },
  { icon: <HeartHandshake />, title: "Messages need consent", text: "Direct chats open only after you're friends or both agree, for example in a team." },
  { icon: <EyeOff />, title: "Invisible mode", text: "Hide from Find Friends with one switch. You decide who sees your city, age and posts." },
  { icon: <MapPinOff />, title: "No exact locations", text: "Your position is never shown. Distance search uses an area of about 11 km." },
  { icon: <ShieldCheck />, title: "Real moderation", text: "Report anything in two taps. Reports are reviewed by people, not ignored." },
  { icon: <Lock />, title: "Your data, your call", text: "Export everything or delete your account at any time (GDPR)." },
];

const NAV = [
  { href: "#product", label: "Product" },
  { href: "#safety", label: "Safety" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
];

/** Plain answers; each one describes how the app works today. */
const FAQ: { q: string; a: string }[] = [
  { q: "Is TOGETHER free?", a: "Yes. Everyone gets the full app for free: friends, clubs, communities, events and messages. Paid plans only add posting volume, profile extras or tools for clubs, and they're available from age 18." },
  { q: "Who can join?", a: "Anyone aged 13 or over. Members aged 13–17 only meet and message other teens, and adults can't contact them. Depending on your country, younger members need a parent or guardian to confirm their account." },
  { q: "Can other people see where I live?", a: "No. Your exact position is never stored or shown. Distance search uses an area of about 11 km, and you decide whether your city is visible at all." },
  { q: "Who can message me?", a: "Direct chats open only with consent: after you're friends, or when you both agree, for example by joining the same team. You can also switch direct messages off entirely." },
  { q: "How are clubs verified?", a: "Clubs apply with real documents, such as a registration and proof of who runs it. A person on our team reviews every application before a club can go public and show the verified badge." },
  { q: "Is there an app for my phone or computer?", a: "Yes. On phones and tablets you install TOGETHER straight from the browser, without an app store. For computers there's an installer where one has been built, or you install it from Chrome or Edge. Store versions for iOS and Android aren't published yet." },
  { q: "How do I get my data or delete my account?", a: "In Settings you can download everything we store about you or delete your account at any time, as the GDPR requires." },
];

function Photo({ p, className }: { p: { src: string; alt: string }; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={p.src} alt={p.alt} loading="lazy" decoding="async" className={cn("size-full object-cover", className)} />;
}

export default async function Landing() {
  const user = await getSessionUser();
  if (user && user.status !== "banned") redirect(user.onboarded ? "/home" : "/onboarding");
  const paymentsOn = env.stripe.configured;

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div aria-hidden className="ambient" />
      <a href="#top" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[90] focus:rounded-[10px] focus:bg-surface focus:px-3 focus:py-2 focus:text-callout focus:font-semibold">Skip to content</a>

      {/* Floating glass bar */}
      <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
        <div className="glass-panel mx-auto flex h-14 max-w-6xl items-center gap-3 rounded-[16px] pr-2 pl-4 sm:gap-8">
          <Link href="/" aria-label="TOGETHER home" className="shrink-0 rounded-[8px]"><Logo size="sm" /></Link>
          <nav aria-label="Sections" className="hidden items-center gap-0.5 md:flex">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="rounded-[9px] px-3 py-1.5 text-callout font-medium text-fg-2 transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] hover:text-fg">{n.label}</a>
            ))}
            <Link href="/download" className="rounded-[9px] px-3 py-1.5 text-callout font-medium text-fg-2 transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] hover:text-fg">App</Link>
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <ThemeSwitcher className="mr-1 hidden lg:inline-flex" />
            <ButtonLink href="/login" variant="ghost" size="sm">Sign in</ButtonLink>
            <ButtonLink href="/signup" size="sm"><span className="sm:hidden">Join</span><span className="hidden sm:inline">Create account</span></ButtonLink>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-14 pb-20 sm:pt-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)] lg:gap-14 lg:pt-24 lg:pb-28">
          <div className="reveal">
            <p className="inline-flex items-center gap-2 rounded-full bg-surface/70 py-1 pr-3 pl-1 text-caption font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]">
              <span className="flex h-6 items-center gap-1 rounded-full bg-accent-soft px-2 text-micro font-semibold text-accent"><ShieldCheck className="size-3.5" /> 13+</span>
              Safe by design for teens and adults
            </p>
            <h1 className="mt-6 font-display text-[40px] leading-[1.03] font-semibold tracking-[-0.04em] text-balance sm:text-[54px] lg:text-[50px] xl:text-[62px]">
              Find your people.
              <br />
              <span className="text-fg-2">Then do something </span>
              <span className="text-gradient">together.</span>
            </h1>
            <p className="mt-6 max-w-[34rem] text-[17px] leading-relaxed text-fg-2 lg:text-[18px]">
              Friends who share your interests, teammates for Thursday&apos;s game, verified clubs, communities and events near you. One calm app, built around consent.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/signup" size="lg">Get started <ArrowRight className="size-4" /></ButtonLink>
              <ButtonLink href="/download" variant="secondary" size="lg"><Download className="size-4" /> Download App</ButtonLink>
            </div>
            <p className="mt-4 text-caption text-fg-3">Already a member? <Link href="/login" className="font-semibold text-fg-2 underline-offset-4 hover:text-fg hover:underline">Sign in</Link></p>
            <ul className="mt-10 grid max-w-[34rem] gap-x-6 gap-y-3 border-t border-line pt-6 text-caption text-fg-2 sm:grid-cols-3">
              <li className="flex items-start gap-2"><Users className="mt-px size-4 shrink-0 text-accent" /> Teens and adults kept apart</li>
              <li className="flex items-start gap-2"><BadgeCheck className="mt-px size-4 shrink-0 text-accent" /> Clubs verified with documents</li>
              <li className="flex items-start gap-2"><HeartHandshake className="mt-px size-4 shrink-0 text-accent" /> Messages only with consent</li>
            </ul>
          </div>
          <ProductPreview className="mx-auto w-full max-w-[560px]" />
        </section>

        {/* Four ways in */}
        <section id="ways" className="mx-auto max-w-6xl scroll-mt-24 px-5 pb-24 lg:pb-32">
          <Reveal><SectionHead overline="Four ways in" title="Start from what you want to do." text="Pick one when you sign up. Everything else stays one tap away." /></Reveal>
          <ul className="scrollbar-none -mx-5 mt-10 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
            {INTENTS.map((i, n) => (
              <li key={i.title} className="w-[74%] shrink-0 snap-start sm:w-auto">
                <Reveal delay={n * 0.07}>
                <Link href="/signup" className="group press relative block aspect-[4/5] overflow-hidden rounded-[20px] bg-surface-2 outline-offset-4">
                  <Photo p={i.photo} className="transition-transform duration-700 ease-[var(--ease-out-expo)] group-hover:scale-[1.035]" />
                  <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                  <span className="absolute inset-x-0 bottom-0 flex flex-col p-4 text-white">
                    <span className="flex size-8 items-center justify-center rounded-[10px] bg-white/14 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)] [&_svg]:size-4">{i.icon}</span>
                    <span className="mt-3 flex items-center gap-1.5 text-title-3 font-semibold">
                      {i.title}
                      <ArrowRight className="size-4 -translate-x-1 opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100" />
                    </span>
                    <span className="mt-1 text-caption text-white/75">{i.text}</span>
                  </span>
                </Link>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>

        {/* Product, one idea per row */}
        <section id="product" className="mx-auto max-w-6xl scroll-mt-24 space-y-24 px-5 pb-24 lg:space-y-32 lg:pb-32">
          <FeatureRow
            overline="Your feed"
            title="A feed that tells you why."
            text="Posts, photos, videos, team searches and events from people who share your interests and your city. Each recommendation says why it is there, and you can tell it what you'd rather not see."
            points={["Different layouts for posts, team searches and events", "“Not interested” on anything that isn't for you", "Filter by type when you only want one thing"]}
            visual={<FeedVisual />}
          />
          <FeatureRow
            flip
            overline="Clubs and events"
            title="Clubs checked by people, not by a form."
            text="Every club applies with real documents. Our team reviews each application before the club can go public, and the badge only appears after that."
            points={["Club events with registration", "Member management and roles", "Announcements that reach the feed"]}
            visual={<VerifyVisual />}
          />
          <FeatureRow
            overline="Communities"
            title="Communities that actually meet."
            text="Run a hiking group, a study circle or a gaming squad. Text channels for planning, voice rooms for hanging out, events for the real thing."
            points={["Text and announcement channels", "Voice rooms for up to 8 people", "Moderators, join requests, mutes and bans"]}
            visual={<CommunityVisual />}
          />
          <FeatureRow
            flip
            overline="Activities and events"
            title="From “anyone up for it?” to actually going."
            text="Post an activity and people with the same interest apply. Accept them and a group chat opens. Clubs and communities add events with sign-ups, limits and reminders."
            points={["Activities with spots, skill level and age range", "Events with sign-up limits and a clear full state", "Reminders a day and an hour before"]}
            visual={<EventsVisual />}
          />
        </section>

        {/* Safety */}
        <section id="safety" className="scroll-mt-24 border-y border-line bg-[color-mix(in_srgb,var(--bg-deep)_70%,transparent)]">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-24 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16 lg:py-28">
            <div>
              <Reveal><SectionHead overline="Safety" title="Built so people feel safe showing up." text="Teens and adults are kept apart. Contact needs consent. Clubs are verified with documents. And you can always leave without a trace." /></Reveal>
              <div className="mt-8 hidden h-52 overflow-hidden rounded-[20px] border border-line lg:block"><Photo p={PHOTOS.openMic} /></div>
            </div>
            <dl className="grid content-start sm:grid-cols-2">
              {SAFETY.map((s, i) => (
                <Reveal key={s.title} delay={(i % 2) * 0.06} className={cn("flex gap-4 border-t border-line py-6", i % 2 === 1 && "sm:border-l sm:pl-7", i % 2 === 0 && "sm:pr-7")}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-surface-2 text-accent shadow-[inset_0_0_0_1px_var(--line)] [&_svg]:size-[18px]">{s.icon}</span>
                  <div>
                    <dt className="text-title-3 font-semibold">{s.title}</dt>
                    <dd className="mt-1 text-callout text-fg-2">{s.text}</dd>
                  </div>
                </Reveal>
              ))}
            </dl>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-24 lg:py-32">
          <Reveal><SectionHead center overline="Pricing" title="Free to start. Fair when you grow." text="Everyone gets the full app. Paid plans add posting volume, profile extras and club tools." /></Reveal>
          <Reveal delay={0.05} className="surface mt-12 grid overflow-hidden rounded-[22px] md:grid-cols-2 lg:grid-cols-4">
            {(["free", "plus", "master", "club"] as const).map((id, i) => {
              const p = PLANS[id];
              return (
                <div key={id} className={cn("flex flex-col p-6 lg:p-7", i > 0 && "border-t border-line md:border-t-0", i % 2 === 1 && "md:border-l", i >= 2 && "md:border-t lg:border-t-0", i === 2 && "lg:border-l")}>
                  <h3 className="flex items-center gap-2 text-title-3 font-semibold">
                    {p.name}
                    {id === "club" && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-micro font-medium text-fg-3 shadow-[inset_0_0_0_1px_var(--line)]">Organisations</span>}
                  </h3>
                  <p className="mt-1 min-h-10 text-callout text-fg-2">{p.tagline}</p>
                  <p className="tabular mt-5 font-display text-[34px] leading-none font-semibold tracking-[-0.03em]">
                    {p.priceCents ? formatEuro(p.priceCents) : "0 €"}
                    <span className="ml-1 text-callout font-medium tracking-normal text-fg-3">/ month</span>
                  </p>
                  <ul className="mt-6 flex-1 space-y-2.5">
                    {p.features.map((x) => (
                      <li key={x} className="flex gap-2.5 text-callout text-fg-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{x}</li>
                    ))}
                  </ul>
                  <ButtonLink href="/signup" variant={id === "free" ? "primary" : "secondary"} className="mt-7" block>
                    {id === "free" ? "Start free" : id === "club" ? "Register a club" : `Get ${p.name}`}
                  </ButtonLink>
                </div>
              );
            })}
          </Reveal>
          <p className="mx-auto mt-6 max-w-2xl text-center text-caption text-fg-3">
            {paymentsOn ? "Prices include VAT. Payments are processed securely by Stripe." : "Paid plans are not on sale yet. Everything in Free works today."} Paid plans are available from age 18.
          </p>
        </section>

        <DownloadSection />

        {/* FAQ */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-24 px-5 pb-24 lg:pb-32">
          <Reveal><SectionHead center overline="FAQ" title="Questions people ask first." /></Reveal>
          <div className="mt-10 divide-y divide-line rounded-[22px] border border-line bg-[color-mix(in_srgb,var(--surface)_60%,transparent)]">
            {FAQ.map((x, i) => (
              <Reveal key={x.q} delay={Math.min(i, 4) * 0.04}>
                <details className="group px-5 py-1 sm:px-6">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-body font-semibold [&::-webkit-details-marker]:hidden">
                    {x.q}
                    <ChevronDown className="size-5 shrink-0 text-fg-3 transition-transform duration-200 group-open:rotate-180" aria-hidden />
                  </summary>
                  <p className="pb-5 text-callout leading-relaxed text-fg-2">{x.a}</p>
                </details>
              </Reveal>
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

        {/* Closing call */}
        <section className="mx-auto max-w-6xl px-5 pb-24 lg:pb-32">
          <div className="glass-panel relative overflow-hidden rounded-[28px] px-6 py-16 text-center sm:px-16">
            <div aria-hidden className="absolute inset-0 -z-[1] bg-[radial-gradient(55%_90%_at_50%_0%,color-mix(in_srgb,var(--accent)_20%,transparent),transparent_70%)]" />
            <LogoMark className="mx-auto size-10" />
            <h2 className="mt-6 font-display text-[32px] leading-[1.08] font-semibold tracking-[-0.035em] text-balance sm:text-[44px]">Start with one thing you love.</h2>
            <p className="mx-auto mt-4 max-w-lg text-[16px] leading-relaxed text-fg-2 sm:text-[17px]">Pick your interests and TOGETHER shows you the people, clubs and events around them.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <ButtonLink href="/signup" size="lg">Create your account <ArrowRight className="size-4" /></ButtonLink>
              <ButtonLink href="/download" variant="secondary" size="lg">Get the app</ButtonLink>
            </div>
          </div>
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
        <div className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 text-micro text-fg-3">
            <span>© {new Date().getFullYear()} TOGETHER</span>
            <ThemeSwitcher />
          </div>
        </div>
      </footer>
    </div>
  );
}

function SectionHead({ overline, title, text, center }: { overline: string; title: string; text?: string; center?: boolean }) {
  return (
    <div className={cn(center && "text-center")}>
      <p className="text-overline-label">{overline}</p>
      <h2 className={cn("mt-3 max-w-2xl font-display text-[30px] leading-[1.08] font-semibold tracking-[-0.032em] text-balance sm:text-[40px]", center && "mx-auto")}>{title}</h2>
      {text && <p className={cn("mt-4 max-w-xl text-[16px] leading-relaxed text-fg-2 sm:text-[17px]", center && "mx-auto")}>{text}</p>}
    </div>
  );
}

function FeatureRow({ overline, title, text, points, visual, flip }: { overline: string; title: string; text: string; points: string[]; visual: ReactNode; flip?: boolean }) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <Reveal className={cn(flip && "lg:order-2")}>
        <SectionHead overline={overline} title={title} text={text} />
        <ul className="mt-7 space-y-3">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-3 text-callout text-fg">
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><Check className="size-3" /></span>
              {p}
            </li>
          ))}
        </ul>
      </Reveal>
      <Reveal delay={0.08}><Stage>{visual}</Stage></Reveal>
    </div>
  );
}

/** A quiet frame for the illustrations: a solid surface, a soft light and an "Example" tag. */
function Stage({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden className="relative isolate overflow-hidden rounded-[24px] border border-line bg-[color-mix(in_srgb,var(--surface)_55%,transparent)] p-4 sm:p-8">
      <div className="absolute inset-0 -z-[1] bg-[radial-gradient(70%_60%_at_80%_0%,color-mix(in_srgb,var(--violet)_12%,transparent),transparent_70%)]" />
      <span className="absolute top-3 right-4 text-micro text-fg-3">Example</span>
      <div className="mx-auto max-w-[440px] pt-4">{children}</div>
    </div>
  );
}

function Dot({ hue, letter, className }: { hue: number; letter: string; className?: string }) {
  return (
    <span
      className={cn("flex size-9 shrink-0 items-center justify-center rounded-full font-display text-callout font-semibold text-white", className)}
      style={{ background: `linear-gradient(160deg, hsl(${hue} 42% 52%), hsl(${hue + 28} 48% 36%))` }}
    >
      {letter}
    </span>
  );
}

function FeedVisual() {
  return (
    <div className="relative space-y-3">
      <div className="rounded-[18px] border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
        <p className="mb-3 flex items-center gap-1.5 text-micro font-medium text-accent"><Sparkles className="size-3.5" /> Because you like Hiking</p>
        <div className="flex items-center gap-3">
          <Dot hue={168} letter="L" />
          <div className="min-w-0 flex-1">
            <p className="text-callout font-semibold">Lena</p>
            <p className="text-micro text-fg-3">Berlin · 2 h</p>
          </div>
        </div>
        <p className="mt-3 text-callout text-fg">Sunrise on the ridge was worth the 5 am start. Who&apos;s in for the next one?</p>
        <div className="mt-3 aspect-[16/8] overflow-hidden rounded-[12px]"><Photo p={PHOTOS.hikers} /></div>
        <div className="mt-3 flex items-center gap-4 text-micro font-medium text-fg-3 [&_svg]:size-4">
          <span className="flex items-center gap-1.5"><Heart /> Like</span>
          <span className="flex items-center gap-1.5"><MessageCircle /> Comment</span>
          <span className="flex items-center gap-1.5"><Send /> Share</span>
        </div>
      </div>
      <div className="rounded-[18px] border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
        <div className="flex items-center gap-2 text-micro font-semibold text-accent">
          <span className="flex size-6 items-center justify-center rounded-[8px] bg-accent-soft"><Trophy className="size-3.5" /></span>
          Looking for teammates
        </div>
        <p className="mt-2 text-title-3 font-semibold">Two more for 5-a-side</p>
        <p className="text-micro text-fg-3">Thu 19:00 · Riverside pitches</p>
        <div className="mt-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex -space-x-2">
              {[212, 20, 280].map((h, i) => <Dot key={h} hue={h} letter={"JAK"[i]} className="size-7 text-[11px] ring-2 ring-surface" />)}
              {[0, 1].map((i) => <span key={i} className="size-7 rounded-full border border-dashed border-line-strong bg-surface ring-2 ring-surface" />)}
            </div>
            <span className="text-micro whitespace-nowrap text-fg-3">3 of 5</span>
          </div>
          <span className="bg-accent-gradient flex h-8 items-center rounded-[10px] px-3 text-micro font-semibold text-white">Apply</span>
        </div>
      </div>
      <div className="glass-panel glass-strong absolute top-[150px] -right-2 w-44 rounded-[14px] p-1 sm:-right-6">
        <p className="flex h-8 items-center gap-2 rounded-[10px] bg-[color-mix(in_srgb,var(--fg)_8%,transparent)] px-2.5 text-caption font-medium"><ThumbsDown className="size-4 text-fg-2" /> Not interested</p>
        <p className="flex h-8 items-center gap-2 px-2.5 text-caption font-medium text-fg-2"><Flag className="size-4" /> Report</p>
      </div>
    </div>
  );
}

function VerifyVisual() {
  const steps = [
    { icon: <Send />, label: "Application submitted", meta: "Registration and ID documents", tone: "text-fg-2" },
    { icon: <FileSearch />, label: "Review started", meta: "A person on our team checks them", tone: "text-accent" },
    { icon: <MessageSquareWarning />, label: "More information requested", meta: "Proof of the training venue", tone: "text-warning" },
    { icon: <BadgeCheck />, label: "Verified", meta: "The club can now go public", tone: "text-success" },
  ];
  return (
    <div>
      <div className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
        <span className="size-12 shrink-0 overflow-hidden rounded-[14px]"><Photo p={PHOTOS.football} /></span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-title-3 font-semibold">Riverside FC <BadgeCheck className="size-4 text-accent" /></p>
          <p className="text-micro text-fg-3">Football · Training Tue and Thu</p>
        </div>
        <span className="flex h-8 items-center rounded-[10px] bg-surface-2 px-3 text-micro font-semibold shadow-[inset_0_0_0_1px_var(--line)]">Join</span>
      </div>
      <ol className="mt-4 rounded-[18px] border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
        {steps.map((s, i) => (
          <li key={s.label} className="relative flex gap-3 pb-4 last:pb-0">
            {i < steps.length - 1 && <span className="absolute top-8 bottom-0 left-[15px] w-px bg-line" />}
            <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)] [&_svg]:size-4", s.tone)}>{s.icon}</span>
            <div className="pt-1">
              <p className="text-callout font-semibold">{s.label}</p>
              <p className="text-micro text-fg-3">{s.meta}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function CommunityVisual() {
  return (
    <div className="grid grid-cols-[124px_1fr] overflow-hidden rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)] sm:grid-cols-[170px_1fr]">
      <div className="border-r border-line bg-surface-2/50 p-3">
        <div className="flex items-center gap-2">
          <span className="size-7 overflow-hidden rounded-[9px]"><Photo p={PHOTOS.hikers} /></span>
          <p className="truncate text-caption font-semibold">Trail people</p>
        </div>
        <p className="text-overline-label mt-4 mb-1.5 px-1">Channels</p>
        {[
          { icon: <Megaphone />, n: "announcements" },
          { icon: <Hash />, n: "general", active: true },
          { icon: <Hash />, n: "weekend-plans" },
        ].map((c) => (
          <p key={c.n} className={cn("flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 text-caption [&_svg]:size-3.5", c.active ? "bg-[color-mix(in_srgb,var(--fg)_8%,transparent)] font-semibold text-fg" : "text-fg-2")}>{c.icon}<span className="truncate">{c.n}</span></p>
        ))}
        <p className="text-overline-label mt-3 mb-1.5 px-1">Voice</p>
        <p className="flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 text-caption text-fg-2 [&_svg]:size-3.5"><Volume2 /><span className="truncate">Hangout</span></p>
        <div className="mt-1 flex -space-x-1.5 pl-6">
          {[200, 340, 40].map((h, i) => <Dot key={h} hue={h} letter={"RSD"[i]} className="size-5 text-[9px] ring-2 ring-surface-2" />)}
        </div>
      </div>
      <div className="flex min-w-0 flex-col p-3">
        <p className="flex items-center gap-1.5 border-b border-line pb-2 text-caption font-semibold"><Hash className="size-3.5 text-fg-3" /> general</p>
        <div className="flex-1 space-y-2.5 py-3">
          {[
            { h: 200, l: "R", n: "Rami", t: "Route for Sunday is up in the event." },
            { h: 340, l: "S", n: "Sofia", t: "Bringing the spare poles!" },
          ].map((m) => (
            <div key={m.n} className="flex gap-2">
              <Dot hue={m.h} letter={m.l} className="size-6 text-[10px]" />
              <div className="min-w-0">
                <p className="text-micro font-semibold">{m.n}</p>
                <p className="text-caption text-fg-2">{m.t}</p>
              </div>
            </div>
          ))}
          <div className="flex items-center gap-2 rounded-[12px] border border-line bg-surface-2/60 p-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-success-soft text-success"><CalendarDays className="size-4" /></span>
            <div className="min-w-0">
              <p className="truncate text-caption font-semibold">Sunday trail</p>
              <p className="text-micro text-success">Registration open</p>
            </div>
          </div>
        </div>
        <div className="flex h-8 items-center gap-2 rounded-[10px] bg-surface-2 px-2.5 text-micro text-fg-3 shadow-[inset_0_0_0_1px_var(--line)]"><Plus className="size-3.5" /> Message #general</div>
      </div>
    </div>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className="text-overline-label">{title}</p>
      <ul className="mt-4 space-y-2.5">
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

function EventsVisual() {
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]">
        <div className="aspect-[16/7] overflow-hidden"><Photo p={PHOTOS.openMic} /></div>
        <div className="p-4">
          <p className="flex items-center gap-1.5 text-micro font-semibold text-accent"><CalendarDays className="size-3.5" /> Fri 20:00 · Club event</p>
          <p className="mt-1 text-title-3 font-semibold">Open mic night</p>
          <p className="flex items-center gap-1 text-micro text-fg-3"><MapPin className="size-3.5" /> Community hall</p>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]"><div className="h-full w-3/4 rounded-full bg-accent" /></div>
            <span className="bg-accent-gradient flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-micro font-semibold text-white"><Ticket className="size-3.5" /> Sign up</span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-3.5 shadow-[var(--shadow-card)]">
        <span className="flex size-9 items-center justify-center rounded-[11px] bg-accent-soft text-accent"><MessageCircle className="size-4" /></span>
        <p className="min-w-0 flex-1 text-callout"><span className="font-semibold">You&apos;re in.</span> <span className="text-fg-2">The group chat for Saturday&apos;s hike is open.</span></p>
      </div>
    </div>
  );
}

/** What can be installed today, read from the published builds (no placeholder downloads). */
function DownloadSection() {
  const releases = desktopReleases();
  const win = releases.windows;
  const mac = releases.macArm64 ?? releases.macX64;
  const mb = (n: number | null) => (n ? ` · ${Math.round(n / 1048576)} MB` : "");
  const items = [
    { icon: <Smartphone />, title: "iPhone and iPad", text: "Open TOGETHER in Safari, tap Share, then Add to Home Screen." },
    { icon: <Smartphone />, title: "Android", text: "Open TOGETHER in Chrome and tap Install app. No app store needed." },
    win
      ? { icon: <Laptop />, title: "Windows", text: `Download the installer (version ${win.version ?? "1"}${mb(win.size)}). It adds TOGETHER to your Start menu and desktop.` }
      : { icon: <Laptop />, title: "Windows", text: "Install it from Edge or Chrome: open the menu and choose Install TOGETHER." },
    mac
      ? { icon: <Laptop />, title: "Mac", text: `Download the disk image (version ${mac.version ?? "1"}${mb(mac.size)}) and drag TOGETHER to Applications.` }
      : { icon: <Laptop />, title: "Mac", text: "Add TOGETHER to your Dock from Safari (File → Add to Dock), or install it from Chrome." },
  ];
  return (
    <section id="download" className="mx-auto max-w-6xl scroll-mt-24 px-5 pb-24 lg:pb-32">
      <div className="grid items-center gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
        <Reveal>
          <SectionHead overline="Download" title="On your phone, tablet and computer." text="The app is TOGETHER itself: one account, the same friends, messages and groups everywhere." />
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/download" size="lg"><Download className="size-4" /> Download App</ButtonLink>
          </div>
          <p className="mt-4 text-caption text-fg-3">App Store and Google Play versions aren&apos;t published yet, so there are no store links here.</p>
        </Reveal>
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((x, i) => (
            <li key={x.title}>
              <Reveal delay={i * 0.06} className="h-full rounded-[20px] border border-line bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] p-5">
                <span className="flex size-10 items-center justify-center rounded-[12px] bg-accent-soft text-accent [&_svg]:size-5">{x.icon}</span>
                <p className="mt-4 font-semibold">{x.title}</p>
                <p className="mt-1 text-callout leading-relaxed text-fg-2">{x.text}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
