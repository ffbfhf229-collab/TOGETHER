"use client";

import { useState } from "react";
import useSWR from "swr";
import { Gift, Rocket } from "lucide-react";
import { Modal } from "../ui/overlay";
import { Button, Notice, Skeleton, Switch } from "../ui/core";
import { useToast } from "../ui/toast";
import { useUser } from "../providers";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { formatEuro, PROMOTION_PRICES } from "@/lib/constants";
import type { PostCtl } from "./use-post";

type Quote = { base: number; discount: number; amount: number; freeAvailable: boolean };

export function PromoteDialog({ open, onClose, ctl }: { open: boolean; onClose: () => void; ctl: PostCtl }) {
  const me = useUser();
  const toast = useToast();
  const [days, setDays] = useState<1 | 3 | 7>(3);
  const [free, setFree] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: quote, isLoading } = useSWR<Quote>(open ? `/api/billing/promote?days=${days}` : null);
  const blocked = me.isMinor ? "Payments are available from age 18." : !me.emailVerified ? "Confirm your e-mail address before paying." : null;
  const useFree = free && !!quote?.freeAvailable;
  return (
    <Modal open={open} onClose={onClose} title="Promote post" size="sm">
      <p className="text-callout text-fg-2">Promoted posts appear more often in For you, marked as &ldquo;Promoted&rdquo;. They still follow all safety rules.</p>
      <div className="mt-5 grid grid-cols-3 gap-2">
        {([1, 3, 7] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDays(d)}
            className={cn("rounded-field p-3 text-center transition-[background-color,box-shadow]", days === d ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent)]" : "bg-surface-2 hover:bg-surface-3")}
          >
            <span className="block text-lg font-semibold">{d} {d === 1 ? "day" : "days"}</span>
            <span className="text-caption text-fg-2">{formatEuro(PROMOTION_PRICES[d])}</span>
          </button>
        ))}
      </div>
      {quote?.freeAvailable && (
        <div className="mt-5 border-t border-line pt-4">
          <Switch checked={free} onChange={setFree} label={<span className="flex items-center gap-2"><Gift className="size-4 text-accent" /> Use your free monthly promotion</span>} description="Included with TOGETHER PREMIUM every month." />
        </div>
      )}
      <div className="mt-4 space-y-1.5 rounded-2xl bg-surface-2/60 p-4 text-callout">
        {isLoading || !quote ? (
          <Skeleton className="h-12" />
        ) : (
          <>
            <div className="flex justify-between"><span className="text-fg-2">Price</span><span>{formatEuro(quote.base)}</span></div>
            {quote.discount > 0 && !useFree && <div className="flex justify-between text-success"><span>Premium discount ({quote.discount}%)</span><span>−{formatEuro(quote.base - quote.amount)}</span></div>}
            <div className="flex justify-between border-t border-line pt-1.5 font-semibold"><span>Total</span><span>{useFree ? formatEuro(0) : formatEuro(quote.amount)}</span></div>
          </>
        )}
      </div>
      {blocked && !useFree && <Notice tone="warning" className="mt-4">{blocked}</Notice>}
      <Button
        block
        size="lg"
        className="mt-5"
        loading={busy}
        disabled={!quote || (!!blocked && !useFree)}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await api<{ url: string | null; activated: boolean }>("/api/billing/promote", { body: { postId: ctl.post.id, days, useFreeCredit: useFree } });
            if (r.url) {
              window.location.assign(r.url);
              return;
            }
            if (r.activated) {
              ctl.setPost((p) => ({ ...p, promoted: true }));
              toast.success("Your post is promoted");
              onClose();
            }
          } catch (e) {
            toast.error(e);
          }
          setBusy(false);
        }}
      >
        <Rocket className="size-4" /> {useFree ? "Promote for free" : "Continue to payment"}
      </Button>
      {!useFree && <p className="mt-3 text-center text-micro text-fg-3">Secure payment with Stripe. Prices include VAT.</p>}
    </Modal>
  );
}
