import { cn } from "@/lib/cn";
import { BACK_PATH, FRONT_PATH } from "@/lib/brand-mark.mjs";

/** The TOGETHER Coin: the ring, struck in gold. */
export function CoinIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" className={cn("size-4 shrink-0", className)} aria-hidden>
      <circle cx="512" cy="512" r="496" fill="#e8a400" />
      <circle cx="512" cy="512" r="436" fill="#ffc933" />
      <g transform="translate(-92 -92) scale(1.18)">
        <path d={BACK_PATH} fill="#c98300" />
        <path d={FRONT_PATH} fill="#8f5200" />
      </g>
    </svg>
  );
}

const format = new Intl.NumberFormat("en");

/** An amount of Coins, read out in full by screen readers. */
export function Coins({ amount, className, iconClassName, sign }: { amount: number; className?: string; iconClassName?: string; sign?: boolean }) {
  const text = `${sign && amount > 0 ? "+" : amount < 0 ? "−" : ""}${format.format(Math.abs(amount))}`;
  return (
    <span className={cn("tabular inline-flex items-center gap-1.5 font-semibold whitespace-nowrap", className)}>
      <CoinIcon className={iconClassName} />
      <span aria-hidden>{text}</span>
      <span className="sr-only">{text} {Math.abs(amount) === 1 ? "Coin" : "Coins"}</span>
    </span>
  );
}
