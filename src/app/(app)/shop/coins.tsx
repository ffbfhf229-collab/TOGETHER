"use client";

import Link from "next/link";
import useSWRInfinite from "swr/infinite";
import { Button, ButtonLink, ErrorState, Skeleton } from "@/components/ui/core";
import { CoinIcon, Coins } from "@/components/coin";
import { planName } from "@/lib/constants";
import { cn } from "@/lib/cn";
import { dateTime } from "@/lib/format";
import { COIN_KINDS, type CoinReward, type CoinWallet } from "@/lib/shop";

/** Balance, where Coins come from, and every single movement. */
export function CoinsTab() {
  const { data, error, size, setSize, isValidating, mutate } = useSWRInfinite<CoinWallet>(
    (i, prev) => (prev && !prev.nextCursor ? null : `/api/shop/coins${i ? `?cursor=${prev!.nextCursor}` : ""}`),
    { revalidateOnFocus: false },
  );
  if (error && !data) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data) {
    return (
      <div role="status" aria-label="Loading Coins">
        <Skeleton className="h-16 w-52 rounded-field" />
        <Skeleton className="mt-10 h-64 rounded-card" />
      </div>
    );
  }
  const wallet = data[0];
  const entries = data.flatMap((d) => d.entries);
  const more = !!data[data.length - 1].nextCursor;
  return (
    <div className="grid items-start gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <div>
        <div className="frame frame-hero overflow-hidden p-6 sm:p-7">
        <span aria-hidden className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--warning)_30%,transparent),transparent_70%)] float-slow" />
        <p className="eyebrow">Your balance</p>
        <p className="mt-1 flex items-center gap-3">
          <CoinIcon className="size-12 drop-shadow-[0_6px_16px_color-mix(in_srgb,var(--warning)_45%,transparent)]" />
          <span className="tabular font-display text-[3.5rem] leading-none font-extrabold tracking-[-0.045em]">{wallet.balance.toLocaleString("en")}<span className="sr-only"> Coins</span></span>
        </p>
        <p className="mt-3 text-callout text-fg-2">{wallet.earned.toLocaleString("en")} earned so far, {wallet.spent.toLocaleString("en")} spent.</p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <ButtonLink href="/shop?tab=quests">See quests</ButtonLink>
          <ButtonLink href="/shop?tab=cosmetics" variant="secondary">Spend Coins</ButtonLink>
        </div>
        </div>

        <h2 className="mt-12 text-title-2">How you get Coins</h2>
        <p className="mt-2 text-body text-fg-2"><Link href="/shop?tab=quests" className="font-semibold text-fg underline-offset-4 hover:underline">Quests</Link> are open to everybody, on every plan. Claim the reward once you&apos;ve finished one.</p>
        {wallet.rewards.length > 0 ? <PlanRewards rewards={wallet.rewards} /> : <p className="mt-3 text-body text-fg-2">Paid plans don&apos;t include Coins at the moment.</p>}
        <p className="mt-6 text-caption text-fg-3">Coins can&apos;t be bought, sent to others or paid out. They only change how your profile looks.</p>
      </div>

      <section aria-labelledby="coin-history">
        <h2 id="coin-history" className="text-title-2">History</h2>
        {!entries.length ? (
          <p className="mt-3 text-body text-fg-2">Nothing yet. Your first quest reward will show up here.</p>
        ) : (
          <ul className="frame mt-4 divide-y divide-line px-5 sm:px-6">
            {entries.map((e) => (
              <li key={e.id} className="flex items-baseline justify-between gap-4 py-3.5">
                <span className="min-w-0">
                  <span className="block truncate text-body font-semibold">{e.note || COIN_KINDS[e.kind]}</span>
                  <span className="block text-caption text-fg-3">{e.note ? `${COIN_KINDS[e.kind]} · ` : ""}{dateTime(e.createdAt)}</span>
                </span>
                <span className="shrink-0 text-right">
                  <Coins amount={e.amount} sign className={cn("text-body", e.amount > 0 && "text-success")} />
                  <span className="tabular block text-caption text-fg-3">{e.balanceAfter.toLocaleString("en")} after</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {more && <Button variant="secondary" className="mt-5" loading={isValidating} onClick={() => setSize(size + 1)}>Show older</Button>}
      </section>
    </div>
  );
}

function PlanRewards({ rewards }: { rewards: CoinReward[] }) {
  const plans = [...new Set(rewards.map((r) => r.plan))];
  return (
    <>
      <p className="mt-3 text-body text-fg-2">Paid plans add Coins every time a payment goes through:</p>
      <dl className="mt-3 divide-y divide-line">
        {plans.map((p) => (
          <div key={p} className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-body font-semibold">{planName(p)}</dt>
            <dd className="flex flex-wrap justify-end gap-x-5 gap-y-1 text-callout text-fg-2">
              {rewards.filter((r) => r.plan === p).map((r) => <span key={r.interval} className="inline-flex items-center gap-1.5"><Coins amount={r.coins} className="text-fg" /> per {r.interval}</span>)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-callout text-fg-2">What you&apos;ve earned stays yours when a plan ends. If a payment is refunded, its Coins go back too. <Link href="/premium" className="font-semibold text-accent hover:underline">Compare plans</Link></p>
    </>
  );
}
