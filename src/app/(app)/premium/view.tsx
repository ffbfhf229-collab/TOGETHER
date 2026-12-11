"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { motion } from "motion/react";
import { BadgeCheck, Building2, Check, Crown, Megaphone, Sparkles, Zap } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, ButtonLink, Card, Notice, Skeleton } from "@/components/ui/core";
import { useMe, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { MASTER_PROMOTION_DISCOUNT, PLANS, PROMOTION_PRICES, formatEuro } from "@/lib/constants";

type Billing = {
  configured: boolean;
  canPay: boolean;
  payBlocker: string | null;
  freePromotionAvailable: boolean;
  /** Yearly prices in cents from Stripe; null when a plan has no yearly price. */
  annual?: Partial<Record<"plus" | "master" | "club", number | null>>;
};

export function PremiumView({ canceled }: { canceled: boolean }) {
  const me = useUser();
  const { refresh } = useMe();
  const toast = useToast();
  const { data, isLoading } = useSWR<Billing>("/api/billing");
  const [busy, setBusy] = useState<string | null>(null);
  const [chosenInterval, setInterval] = useState<"month" | "year">("month");

  // Yearly billing is offered only when Stripe has a yearly price for both plans; the amounts
  // shown are the ones Stripe will charge.
  const yearly = data?.annual;
  const canPayYearly = Boolean(yearly?.plus && yearly?.master);
  const interval = canPayYearly ? chosenInterval : "month";
  const yearlyCents = (id: "plus" | "master") => yearly?.[id] ?? null;
  const priceFor = (id: "free" | "plus" | "master", monthlyCents: number) => (interval === "year" && id !== "free" ? yearlyCents(id) ?? monthlyCents : monthlyCents);
  const suffix = interval === "year" ? "/year" : "/month";
  const plusSaving = canPayYearly ? Math.round((1 - (yearly!.plus as number) / (PLANS.plus.priceCents * 12)) * 100) : 0;

  const buy = async (plan: "plus" | "master") => {
    setBusy(plan);
    try {
      const r = await api<{ url: string | null; changed?: boolean }>("/api/billing/checkout", { body: { plan, interval } });
      if (r.url) {
        window.location.assign(r.url);
        return;
      }
      toast.success(`You're now on ${PLANS[plan].name}. The price difference is settled on your next invoice.`);
      refresh();
    } catch (e) {
      toast.error(e);
    }
    setBusy(null);
  };

  const tiers = [
    { id: "free" as const, icon: <Zap />, color: "from-slate-400 to-slate-600" },
    { id: "plus" as const, icon: <Sparkles />, color: "from-sky-400 to-blue-600", popular: true },
    { id: "master" as const, icon: <Crown />, color: "from-amber-400 to-orange-600" },
  ];

  return (
    <>
      <PageHeader title="Premium" subtitle="Plans for members and creators" back />
      <PageBody width="lg">
        <div className="mb-8 text-center">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Grow on TOGETHER. <span className="bg-accent-gradient bg-clip-text text-transparent">Support your community.</span></h2>
          <p className="mx-auto mt-2 max-w-2xl text-fg-2">TOGETHER is free to use. Premium creator plans unlock advanced tools for clubs and communities. Paid promotions give eligible content extra visibility and are always clearly labeled.</p>
          {canPayYearly && (
            <div className="mt-5 inline-flex rounded-full border border-line bg-surface-2 p-1 text-callout" role="group" aria-label="Billing interval">
              <button type="button" aria-pressed={interval === "month"} className={cn("rounded-full px-4 py-2", interval === "month" && "bg-surface text-fg shadow-sm")} onClick={() => setInterval("month")}>Monthly</button>
              <button type="button" aria-pressed={interval === "year"} className={cn("rounded-full px-4 py-2", interval === "year" && "bg-surface text-fg shadow-sm")} onClick={() => setInterval("year")}>Yearly{plusSaving > 0 && <span className="text-success"> (save {plusSaving}%)</span>}</button>
            </div>
          )}
        </div>

        {canceled && <Notice tone="warning" className="mb-5">Checkout canceled. Nothing was charged.</Notice>}
        {isLoading ? <Skeleton className="h-96 rounded-card" /> : (
          <>
            {data && !data.configured && <Notice tone="warning" className="mb-5">Online payments aren&apos;t set up on this server yet, so plans can&apos;t be bought right now. The app owner needs to connect Stripe (see STRIPE_SETUP_GUIDE.md).</Notice>}
            {data?.payBlocker && <Notice className="mb-5">{data.payBlocker}</Notice>}

            <div className="grid gap-4 md:grid-cols-3">
              {tiers.map((t, i) => {
                const p = PLANS[t.id];
                const current = me.plan === t.id;
                const showPrice = p.priceCents > 0 ? priceFor(t.id, p.priceCents) : 0;
                return (
                  <motion.div key={t.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
                    <Card className={cn("relative flex h-full flex-col p-6", t.popular && "border-accent shadow-pop")}>
                      {t.popular && <span className="absolute -top-3 left-6 rounded-full bg-accent-gradient px-3 py-1 text-micro font-semibold text-white">Most popular</span>}
                      <span className={cn("flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-6", t.color)}>{t.icon}</span>
                      <h3 className="mt-4 text-xl font-semibold">{p.name}</h3>
                      <p className="text-callout text-fg-2">{p.tagline}</p>
                      <p className="mt-4"><span className="text-4xl font-semibold">{formatEuro(showPrice)}</span>{p.priceCents > 0 && <span className="text-fg-3"> {suffix}</span>}</p>
                      {interval === "year" && p.priceCents > 0 && <p className="text-caption text-fg-3">Billed once a year · about {formatEuro(Math.round(showPrice / 12))} per month</p>}
                      <ul className="mt-5 flex-1 space-y-2.5 text-callout">
                        {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />{f}</li>)}
                      </ul>
                      <div className="mt-6">
                        {current ? (
                          <Button block variant="secondary" disabled>Your plan</Button>
                        ) : t.id === "free" ? (
                          me.plan !== "free" ? <ButtonLink href="/settings?tab=subscription" block variant="ghost">Manage subscription</ButtonLink> : null
                        ) : (
                          <Button block variant={t.popular ? "primary" : "secondary"} loading={busy === t.id} disabled={!data?.configured || !data?.canPay} onClick={() => buy(t.id as "plus" | "master")}> 
                            {me.plan === "free" ? `Get ${p.name}` : `Switch to ${p.name}`}
                          </Button>
                        )}
                      </div>
                    </Card>
                  </motion.div>
                );
              })}
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-2">
              <Card className="p-6">
                <h3 className="flex items-center gap-2 text-lg font-semibold"><Building2 className="size-5 text-accent" /> Creator plans (clubs & communities)</h3>
                <p className="mt-1 text-callout text-fg-2">Creators can start for free. Verified clubs can upgrade to the Club plan for public listing, events, management tools and premium creator features.</p>
                <ul className="mt-4 space-y-2 text-callout">
                  <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />Free Creator: create and manage your community basics</li>
                  <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />Premium Creator / Club: {formatEuro(PLANS.club.priceCents)}/month, billed monthly</li>
                </ul>
                <ButtonLink href={me.isMinor ? "/clubs" : "/clubs/apply"} variant="soft" className="mt-4">{me.isMinor ? "Browse clubs" : "Register a club"}</ButtonLink>
              </Card>

              <Card className="p-6">
                <h3 className="flex items-center gap-2 text-lg font-semibold"><Megaphone className="size-5 text-accent" /> TOGETHER Promote</h3>
                <p className="mt-1 text-callout text-fg-2">Pay to promote eligible content. Promotions are clearly labeled as &quot;Promoted&quot; and never sell fake likes, views, or followers.</p>
                <div className="mt-4 grid grid-cols-2 gap-2 text-center text-caption">
                  {[
                    ["Post", "Boost a public post"],
                    ["Activity", "Promote an event/activity"],
                    ["Club", "Promote a verified club"],
                    ["Community", "Promote a community"],
                  ].map(([name, desc]) => (
                    <div key={name} className="rounded-2xl bg-surface-2 p-3 text-left">
                      <p className="font-medium text-fg">{name}</p>
                      <p className="text-fg-3">{desc}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  {Object.entries(PROMOTION_PRICES).map(([d, c]) => (
                    <div key={d} className="rounded-2xl bg-surface-2 p-3">
                      <p className="text-caption text-fg-3">{d} {d === "1" ? "day" : "days"}</p>
                      <p className="font-semibold">{formatEuro(c)}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-caption text-fg-3">Master: {MASTER_PROMOTION_DISCOUNT}% off every promotion and one free 1-day post promotion each month{data?.freePromotionAvailable ? " (available now)" : ""}. Final prices are configurable by admins.</p>
              </Card>
            </div>

            <Card className="mt-6 p-6">
              <h3 className="flex items-center gap-2 text-lg font-semibold"><BadgeCheck className="size-5 text-accent" /> Billing & safety</h3>
              <ul className="mt-3 grid gap-2 text-callout text-fg-2 sm:grid-cols-2">
                <li>Secure Stripe Checkout (server-side session creation).</li>
                <li>Stripe webhooks verify signatures and process events idempotently.</li>
                <li>Paid features/promotions activate only after verified payment confirmation.</li>
                <li>Manage/cancel subscriptions in Stripe Customer Portal.</li>
                <li>Subscriptions: upgrades, downgrades, cancellation, renewal, payment-failure handling.</li>
                <li>Currency default: EUR. Germany business configuration supported.</li>
              </ul>
            </Card>

            <p className="mt-8 text-center text-caption text-fg-3">
              {canPayYearly ? "Monthly or yearly" : "Monthly"} subscriptions, cancel anytime in Settings. Prices shown are defaults and may be configured by the operator. Payments are handled securely by Stripe. By subscribing you agree to the <Link href="/legal/terms" className="text-accent">Terms</Link>.
            </p>
          </>
        )}
      </PageBody>
    </>
  );
}
