"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Coins, Search, Users, Wallet } from "lucide-react";
import { COIN_KINDS, type CoinKind } from "../../../../src/lib/shop";
import { api, ago, date, dayLabel, int, qs, useApi } from "@/lib/client";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, Pager, rangeParams, RangePicker, SkeletonRows, SkeletonStats, Stat, Switch, useRange, useToast } from "@/components/ui";
import { BarChart, HBars, SERIES } from "@/components/charts";
import { Toolbar } from "@/components/page-tools";
import { useDebounced } from "@/components/hooks";

type Rule = { plan: "premium" | "club" | "plus" | "master"; interval: "month" | "year"; coins: number; enabled: boolean; updated_at: string; members: number };
type Overview = {
  range: { key: string; label: string };
  totals: { balance: number; earned: number; spent: number; holders: number };
  byKind: { kind: CoinKind; coins: number; entries: number; members: number }[];
  daily: { day: string; earned: number; spent: number }[];
  rules: Rule[];
  rewards: { granted: number; reversed: number };
  updatedAt: string;
};
type Wallet = { id: string; username: string | null; display_name: string | null; plan: string; status: string; balance: number; earned: number; spent: number; last_at: string | null };
type Entry = { id: string; user_id: string; username: string | null; amount: number; balance_after: number; kind: CoinKind; note: string; created_at: string };
type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

const PLAN = { premium: "TOGETHER PREMIUM", club: "TOGETHER CLUB", plus: "PLUS (earlier plan)", master: "MASTER (earlier plan)" } as const;
export const coins = (n: number) => `${int(n)} ${Math.abs(n) === 1 ? "Coin" : "Coins"}`;
const signed = (n: number) => <span className={`coin-amount ${n > 0 ? "plus" : "minus"}`}>{n > 0 ? "+" : "−"}{int(Math.abs(n))}</span>;

export function CoinsView() {
  const [range, setRange] = useRange();
  const path = `/api/coins${qs(rangeParams(range))}`;
  const { data, error, mutate } = useApi<Overview>(path);
  const earned = data?.byKind.filter((k) => k.coins > 0).reduce((a, k) => a + k.coins, 0) ?? 0;
  const spent = data ? -data.byKind.filter((k) => k.kind === "purchase" || k.kind === "purchase_refund").reduce((a, k) => a + k.coins, 0) : 0;
  return (
    <div className="stack" style={{ gap: 22 }} data-testid="coins">
      <Toolbar updatedAt={data?.updatedAt} onRefresh={() => mutate()}>
        <RangePicker value={range} onChange={setRange} />
      </Toolbar>
      {error && !data ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonStats /> : (
        <>
          <div className="grid grid-4">
            <Stat label="Coins held by members" icon={<Wallet />} value={int(data.totals.balance)} foot={data.totals.holders === 1 ? "1 member holds Coins" : <>{int(data.totals.holders)} members hold Coins</>} />
            <Stat label="Coins earned" icon={<ArrowDownLeft />} value={int(earned)} foot={data.range.label} />
            <Stat label="Coins spent in the Shop" icon={<ArrowUpRight />} value={int(spent)} foot={data.range.label} />
            <Stat label="Plan rewards paid" icon={<Coins />} value={int(data.rewards.granted)} foot={data.rewards.reversed ? <>{int(data.rewards.reversed)} taken back after refunds</> : data.range.label} />
          </div>
          <div className="grid grid-main">
            <Card title="Earned and spent per day">
              <BarChart title="Coins earned and spent per day" labels={data.daily.map((d) => dayLabel(d.day))} series={[{ name: "Earned", values: data.daily.map((d) => d.earned), color: SERIES[0] }, { name: "Spent", values: data.daily.map((d) => d.spent), color: SERIES[1] }]} format={(n) => coins(n)} axisFormat={(n) => int(n)} empty="No Coins moved in this period." />
            </Card>
            <Card title="Where Coins came from and went">
              <HBars rows={data.byKind.map((k) => ({ label: COIN_KINDS[k.kind] ?? k.kind, value: Math.abs(k.coins), hint: `${k.coins < 0 ? "out" : "in"} · ${int(k.members)} members` }))} format={(n) => int(n)} empty="No Coins moved in this period." />
            </Card>
          </div>
          <RewardRules rules={data.rules} onSaved={() => mutate()} />
        </>
      )}
      <Balances />
      <Ledger />
    </div>
  );
}

/** The owner decides what a paid plan period is worth. Nothing is paid while a rule is off. */
function RewardRules({ rules, onSaved }: { rules: Rule[]; onSaved: () => void }) {
  const [draft, setDraft] = useState(rules);
  const [seen, setSeen] = useState(rules);
  if (seen !== rules) {
    setSeen(rules);
    setDraft(rules);
  }
  const [confirm, setConfirm] = useState(false);
  const toast = useToast();
  const changed = draft.filter((r, i) => r.coins !== rules[i]?.coins || r.enabled !== rules[i]?.enabled);
  const set = (i: number, patch: Partial<Rule>) => setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const invalid = draft.some((r) => !Number.isInteger(r.coins) || r.coins < 0 || r.coins > 1_000_000 || (r.enabled && r.coins === 0));
  return (
    <Card
      title="Subscription Coins"
      sub="Paid once per plan period, after Stripe confirms the payment. Members keep these Coins when they cancel; a full refund takes back what is left of that reward."
      actions={changed.length ? <><button className="btn sm ghost" onClick={() => setDraft(rules)}>Discard</button><button className="btn sm primary" disabled={invalid} onClick={() => setConfirm(true)} data-testid="rules-save">Save {changed.length} change{changed.length === 1 ? "" : "s"}</button></> : null}
    >
      <table className="rules">
        <thead><tr><th>Plan</th><th>Billing</th><th>Coins per period</th><th>Paying out</th></tr></thead>
        <tbody>
          {draft.map((r, i) => (
            <tr key={`${r.plan}-${r.interval}`}>
              {(i === 0 || draft[i - 1].plan !== r.plan) && <td rowSpan={draft.filter((x) => x.plan === r.plan).length} style={{ verticalAlign: "top" }}><b>{PLAN[r.plan]}</b><div className="collection-meta">{int(r.members)} paying now</div></td>}
              <td className="muted">{r.interval === "month" ? "Monthly" : "Yearly"}</td>
              <td>
                <input className="input tabular" type="number" min={0} max={1000000} step={1} inputMode="numeric" value={Number.isNaN(r.coins) ? "" : r.coins} aria-label={`Coins for ${PLAN[r.plan]} ${r.interval === "month" ? "monthly" : "yearly"}`} data-testid={`rule-${r.plan}-${r.interval}`}
                  onChange={(e) => { const v = e.target.value === "" ? NaN : Number(e.target.value); set(i, { coins: v, enabled: v > 0 ? r.enabled : false }); }} />
              </td>
              <td><Switch checked={r.enabled} disabled={!(r.coins > 0)} onChange={(v) => set(i, { enabled: v })} label={`Pay Coins for ${PLAN[r.plan]} ${r.interval}`} testId={`rule-${r.plan}-${r.interval}-on`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {rules.every((r) => !r.enabled) && <p className="faint" style={{ marginTop: 14 }}>No plan pays Coins yet. Set an amount and switch it on to start.</p>}
      <ActionModal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Change subscription Coins"
        description="Applies to payments Stripe confirms from now on. Earlier rewards stay as they are."
        extra={() => <ul style={{ margin: 0, paddingLeft: 18 }}>{changed.map((r) => <li key={`${r.plan}${r.interval}`}>{PLAN[r.plan]} {r.interval === "month" ? "monthly" : "yearly"}: {r.enabled ? coins(r.coins) : "off"}</li>)}</ul>}
        confirmLabel="Save rewards"
        onSubmit={async ({ reason }) => {
          await api("/api/coins/rewards", { method: "PUT", body: { rules: draft.map(({ plan, interval, coins, enabled }) => ({ plan, interval, coins, enabled })), reason } });
          toast("good", "Subscription Coins saved");
          onSaved();
        }}
        testId="rules-confirm"
      />
    </Card>
  );
}

function Balances() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<Wallet | null>(null);
  const [requestId, setRequestId] = useState("");
  const debounced = useDebounced(q.trim());
  const toast = useToast();
  const { data, error, mutate } = useApi<Page<Wallet>>(`/api/coins/wallets${qs({ q: debounced, page })}`);
  const open = (w: Wallet) => { setRequestId(crypto.randomUUID()); setTarget(w); };
  return (
    <Card title="Balances" sub={debounced ? "Members matching your search." : "Members who have earned Coins, the largest balance first."} pad={false}>
      <div className="collection-toolbar">
        <label className="search"><Search size={16} aria-hidden /><input className="input" type="search" value={q} maxLength={120} placeholder="Find a member by name, e-mail or ID" aria-label="Find a member" onChange={(e) => { setQ(e.target.value); setPage(1); }} data-testid="wallet-search" /></label>
      </div>
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty icon={<Users />} title={debounced ? "No member matches" : "Nobody has earned Coins yet"} text={debounced ? "Try a nickname, an e-mail address or a user ID." : "Balances appear once members claim quests or receive plan rewards."} /> : (
        <>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Member</th><th>Plan</th><th className="tabular">Balance</th><th className="tabular">Earned</th><th className="tabular">Spent</th><th>Last change</th><th /></tr></thead>
            <tbody>{data.items.map((w) => (
              <tr key={w.id}>
                <td><Link href={`/users/${w.id}`} className="collection-name">{w.display_name || w.username || "Member"}</Link><div className="collection-meta">{w.username ? `@${w.username}` : w.id.slice(0, 8)}</div></td>
                <td>{w.plan.toUpperCase()}</td>
                <td className="tabular"><b>{int(w.balance)}</b></td>
                <td className="tabular muted">{int(w.earned)}</td>
                <td className="tabular muted">{int(w.spent)}</td>
                <td className="muted">{w.last_at ? ago(w.last_at) : "—"}</td>
                <td><button className="btn sm ghost" onClick={() => open(w)} data-testid="adjust-open">Adjust</button></td>
              </tr>
            ))}</tbody>
          </table></div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}
      <ActionModal
        open={!!target}
        onClose={() => setTarget(null)}
        title={`Adjust Coins: ${target?.display_name || target?.username || "member"}`}
        description={<>Current balance: <b>{coins(target?.balance ?? 0)}</b>. The member gets a notification with your note. Use a minus sign to remove Coins.</>}
        confirmLabel="Apply"
        extra={(f, set, errors) => (
          <div className="form-grid">
            <Field label="Amount" htmlFor="adj-amount" error={errors.amount} hint="For example 50 or -20"><input id="adj-amount" className="input tabular" type="number" step={1} min={-100000} max={100000} value={f.amount ?? ""} onChange={(e) => set("amount", e.target.value)} data-testid="adjust-amount" /></Field>
            <Field label="Note for the member" htmlFor="adj-note" error={errors.note} hint="Optional, up to 120 characters"><input id="adj-note" className="input" maxLength={120} value={f.note ?? ""} onChange={(e) => set("note", e.target.value)} /></Field>
          </div>
        )}
        onSubmit={async ({ reason, fields }) => {
          const amount = Number(fields.amount);
          const r = await api<{ balance: number; repeated?: boolean }>("/api/coins/adjust", { body: { userId: target!.id, amount: Number.isFinite(amount) ? Math.trunc(amount) : 0, note: fields.note ?? "", requestId, reason } });
          toast("good", r.repeated ? "Already applied" : `New balance: ${coins(r.balance)}`);
          await mutate();
        }}
        testId="adjust-modal"
      />
    </Card>
  );
}

function Ledger() {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [page, setPage] = useState(1);
  const debounced = useDebounced(q.trim());
  const { data, error, mutate } = useApi<Page<Entry>>(`/api/coins/ledger${qs({ q: debounced, kind, page })}`);
  return (
    <Card title="Ledger" sub="Every Coin movement, newest first. Entries are permanent: corrections are new entries." pad={false}>
      <div className="collection-toolbar">
        <label className="search"><Search size={16} aria-hidden /><input className="input" type="search" value={q} maxLength={120} placeholder="Member or note" aria-label="Search the ledger" onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
        <select className="select" aria-label="Kind" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
          <option value="all">All movements</option>
          {Object.entries(COIN_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>
      {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty title="No movements" text="Coin movements appear here as soon as they happen." /> : (
        <>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>When</th><th>Member</th><th>What</th><th className="tabular">Coins</th><th className="tabular">Balance after</th></tr></thead>
            <tbody>{data.items.map((t) => (
              <tr key={t.id}>
                <td className="muted" title={date(t.created_at, true)}>{ago(t.created_at)}</td>
                <td><Link href={`/users/${t.user_id}`}>{t.username ? `@${t.username}` : t.user_id.slice(0, 8)}</Link></td>
                <td><Badge tone={t.kind === "team_adjustment" ? "info" : t.kind.includes("reversal") || t.kind === "purchase_refund" ? "warning" : "neutral"}>{COIN_KINDS[t.kind] ?? t.kind}</Badge>{t.note && <div className="collection-meta">{t.note}</div>}</td>
                <td className="tabular">{signed(t.amount)}</td>
                <td className="tabular muted">{int(t.balance_after)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}
    </Card>
  );
}
