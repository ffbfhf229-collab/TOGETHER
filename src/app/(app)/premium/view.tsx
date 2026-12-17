"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Check } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, ButtonLink, Notice, Skeleton } from "@/components/ui/core";
import { useMe, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format";
import type { CoinReward, CoinWallet } from "@/lib/shop";
import { Coins } from "@/components/coin";
import { PLANS, PLAN_ORDER, PROMOTION_PRICES, formatMoney, isLegacyPlan, type BillingInterval, type PaidPlan, type PlanOffers } from "@/lib/constants";

type Billing = {
  configured: boolean;
  canPay: boolean;
  payBlocker: string | null;
  freePromotionAvailable: boolean;
  /** Per paid plan and interval: on sale here, and the amount Stripe charges. */
  offers?: PlanOffers;
  subscriptions?: { plan: string; source: string; status: string; interval: "month" | "year" | null }[];
  clubs?: { id: string; slug: string; name: string; status: string; planActive: boolean }[];
};

const LIVE = ["active", "trialing", "past_due"];

export function PremiumView({ canceled }: { canceled: boolean }) {
  const me = useUser();
  const { refresh } = useMe();
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<Billing>("/api/billing");
  // Coins that come with a plan, as the team has set them; nothing is shown while there are none.
  const { data: wallet } = useSWR<CoinWallet>("/api/shop/coins");
  const [busy, setBusy] = useState<string | null>(null);
  const [chosen, setChosen] = useState<BillingInterval>("month");

  const offers = data?.offers;
  // The yearly switch appears only when a paid plan can really be bought yearly here.
  const anyYearly = Boolean(offers?.premium.year.available || offers?.club.year.available);
  const interval: BillingInterval = anyYearly ? chosen : "month";
  /** The interval a plan is sold at right now: yearly only where that plan has a yearly price. */
  const sellAt = (plan: PaidPlan): BillingInterval => (interval === "year" && offers?.[plan].year.available ? "year" : "month");
  const cents = (plan: PaidPlan, iv: BillingInterval) => offers?.[plan][iv].cents ?? (iv === "month" ? PLANS[plan].monthlyCents : PLANS[plan].yearlyCents);
  const currency = (plan: PaidPlan) => offers?.[plan].currency ?? "eur";
  const saving = (plan: PaidPlan) => {
    const m = cents(plan, "month");
    const y = offers?.[plan].year.available ? cents(plan, "year") : null;
    return m && y ? Math.round((1 - y / (m * 12)) * 100) : 0;
  };
  const premiumSub = data?.subscriptions?.find((s) => s.plan === "premium" && LIVE.includes(s.status));
  const legacy = isLegacyPlan(me.plan);
  const nothingOnSale = Boolean(offers && !offers.premium.available && !offers.club.available);

  const buy = async (plan: "premium") => {
    const iv = sellAt(plan);
    setBusy(plan);
    try {
      const r = await api<{ url: string | null; changed?: boolean }>("/api/billing/checkout", { body: { plan, interval: iv } });
      if (r.url) {
        window.location.assign(r.url);
        return;
      }
      toast.success(`You're now on ${PLANS[plan].name}${iv === "year" ? ", billed yearly" : ""}. Stripe settles the difference with your next invoice.`);
      refresh();
      mutate();
    } catch (e) {
      toast.error(e);
    }
    setBusy(null);
  };

  const coins = (plan: CoinReward["plan"], per: CoinReward["interval"]) => wallet?.rewards.find((r) => r.plan === plan && r.interval === per)?.coins ?? 0;
  const tick = <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />;

  const premiumAction = () => {
    const iv = sellAt("premium");
    const onSale = Boolean(offers?.premium[iv].available);
    if (me.plan === "premium" && (!premiumSub || premiumSub.source !== "stripe" || premiumSub.interval === iv || premiumSub.interval === "year")) {
      return <Button block variant="secondary" disabled>Your plan</Button>;
    }
    const label = me.plan === "premium" ? "Switch to yearly" : legacy ? `Switch to ${PLANS.premium.name}` : `Get ${PLANS.premium.name}`;
    return (
      <>
        <Button block variant="accent" loading={busy === "premium"} disabled={!onSale || !data?.canPay} onClick={() => buy("premium")}>{label}</Button>
        {data && !onSale && <p className="mt-2 text-caption text-fg-3">Not on sale yet. Everything in Free keeps working.</p>}
      </>
    );
  };

  const clubAction = () => {
    if (me.isMinor) return <ButtonLink href="/clubs" block variant="secondary">Browse clubs</ButtonLink>;
    const ready = data?.clubs?.find((c) => c.status === "verified" && !c.planActive);
    if (ready) return <ButtonLink href={`/clubs/${ready.slug}/manage`} block variant="accent">Activate for {ready.name}</ButtonLink>;
    const active = data?.clubs?.find((c) => c.planActive);
    if (active) return <ButtonLink href={`/clubs/${active.slug}/manage`} block variant="secondary">Manage {active.name}</ButtonLink>;
    return <ButtonLink href="/clubs/apply" block variant="secondary">Register a club</ButtonLink>;
  };

  return (
    <>
      <PageHeader width="lg" title="Plans" subtitle="Free, TOGETHER PREMIUM for you, TOGETHER CLUB for your club" back />
      <PageBody width="lg">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
          <p className="max-w-[60ch] text-body text-fg-2">TOGETHER is free to use, forever. {PLANS.premium.name} upgrades your own account. {PLANS.club.name} is a separate subscription for a verified club. You can have either, both or neither.</p>
          {anyYearly && (
            <div className="inline-flex rounded-full bg-surface-2 p-1 text-callout font-semibold" role="group" aria-label="Billing interval">
              {(["month", "year"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={interval === v} className={cn("rounded-full px-4 py-1.5 transition-colors", interval === v ? "bg-surface text-fg" : "text-fg-2 hover:text-fg")} onClick={() => setChosen(v)}>
                  {v === "month" ? "Monthly" : <>Yearly{saving("premium") > 0 && <span className="text-success"> saves {saving("premium")}%</span>}</>}
                </button>
              ))}
            </div>
          )}
        </div>

        {canceled && <Notice tone="warning" className="mb-5">Checkout canceled. Nothing was charged.</Notice>}
        {isLoading ? <Skeleton className="h-96 rounded-card" /> : (
          <>
            {error && <Notice tone="warning" className="mb-5">We couldn&apos;t load billing information. <button type="button" className="underline" onClick={() => mutate()}>Try again</button></Notice>}
            {nothingOnSale && <Notice tone="warning" className="mb-5">Paid plans aren&apos;t on sale yet. Free works fully, and your current plan stays as it is.</Notice>}
            {data?.payBlocker && <Notice className="mb-5">{data.payBlocker}</Notice>}
            {legacy && <Notice className="mb-5">You&apos;re on our earlier {me.plan === "plus" ? "Plus" : "Master"} plan. It keeps working as before. {PLANS.premium.name} replaces it for new members.</Notice>}

            <div className="frame grid md:grid-cols-3">
              {PLAN_ORDER.map((id, i) => {
                const p = PLANS[id];
                const paid = id !== "free";
                const iv = paid ? sellAt(id) : "month";
                const price = paid ? cents(id, iv) : 0;
                const bonus = paid ? coins(id, iv) : 0;
                const current = id === "premium" ? me.plan === "premium" || legacy : id === "free" && me.plan === "free";
                return (
                  <section key={id} aria-label={`${p.name} plan`} className={cn("flex flex-col p-5 sm:p-7", i > 0 && "border-t border-line md:border-t-0 md:border-l", id === "premium" && "bg-surface-2/40")}>
                    <p className="text-caption font-semibold tracking-wide text-fg-3 uppercase">{p.audience}</p>
                    <h2 className="mt-1 text-title-2">{p.name}</h2>
                    <p className="tabular mt-3 font-display text-[40px] leading-none font-extrabold tracking-[-0.045em]">
                      {price ? formatMoney(price, paid ? currency(id) : "eur") : "0 €"}
                      <span className="ml-1.5 text-callout font-medium tracking-normal text-fg-3">{!paid ? "forever" : iv === "year" ? "a year" : "a month"}</span>
                    </p>
                    {paid && iv === "year" && price ? <p className="mt-1 text-caption text-fg-3">Billed once a year, about {formatMoney(Math.round(price / 12), currency(id))} a month</p> : null}
                    {paid && interval === "year" && iv === "month" && <p className="mt-1 text-caption text-fg-3">Monthly only for now</p>}
                    <p className="mt-3 text-callout text-fg-2">{p.tagline}</p>
                    <ul className="mt-5 flex-1 space-y-2.5 text-callout">
                      {p.features.map((f) => <li key={f} className="flex gap-2.5">{tick}{f}</li>)}
                      {bonus > 0 && <li className="flex gap-2.5">{tick}<span className="inline-flex flex-wrap items-center gap-1.5"><Coins amount={bonus} /> with every paid {iv}</span></li>}
                    </ul>
                    <div className="mt-7">
                      {id === "free" ? (
                        current ? <Button block variant="secondary" disabled>Your plan</Button> : <ButtonLink href="/settings?tab=subscription" block variant="ghost">Manage subscription</ButtonLink>
                      ) : id === "premium" ? premiumAction() : clubAction()}
                    </div>
                  </section>
                );
              })}
            </div>
            <p className="mt-4 max-w-[80ch] text-caption text-fg-3">
              Subscriptions are billed {anyYearly ? "monthly or yearly" : "monthly"} by Stripe and can be cancelled at any time in <Link href="/settings?tab=subscription" className="font-semibold text-fg-2 hover:text-fg">Settings</Link>, where you also find your receipts. You see the full price before you confirm, and features unlock once Stripe confirms the payment. By subscribing you agree to the <Link href="/legal/terms" className="font-semibold text-fg-2 hover:text-fg">Terms</Link>.
            </p>

            <div className="mt-12 grid gap-x-14 gap-y-10 md:grid-cols-2">
              <section>
                <h2 className="text-title-2">Premium or Club?</h2>
                <dl className="mt-4 space-y-4 text-callout">
                  <div>
                    <dt className="font-semibold">{PLANS.premium.name}</dt>
                    <dd className="mt-1 text-fg-2">For you as a member: unlimited posts, profile extras and more room in your communities. It doesn&apos;t list a club.</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">{PLANS.club.name}</dt>
                    <dd className="mt-1 text-fg-2">For one verified club, paid by its owner: the club is listed publicly and gets the club tools. It doesn&apos;t change your own plan. Register the club first; you&apos;re never charged while it&apos;s in review.</dd>
                  </div>
                </dl>
              </section>

              <section>
                <h2 className="text-title-2">Promote something</h2>
                <p className="mt-2 text-body text-fg-2">Give a public post, an activity, a verified club or a community more reach for a while. Promotions always carry the label “Promoted”, and they never add likes, views or followers.</p>
                <dl className="mt-4 text-callout">
                  {Object.entries(PROMOTION_PRICES).map(([d, c]) => (
                    <div key={d} className="flex justify-between border-t border-line py-2.5 last:border-b">
                      <dt className="text-fg-2">{plural(Number(d), "day")}</dt>
                      <dd className="tabular font-semibold">{formatMoney(c)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-caption text-fg-3">With {PLANS.premium.name} you get {PLANS.premium.entitlements.promotionDiscountPercent}% off and {plural(PLANS.premium.entitlements.freePromotionsPerMonth, "free one-day post promotion")} each month{data?.freePromotionAvailable ? ", and this month's is still available" : ""}. Start a promotion from the menu of the post, activity, club or community.</p>
              </section>
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}
