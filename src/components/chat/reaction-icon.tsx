import { createLucideIcon, Flame, Frown, HandHeart, Heart, Laugh, PartyPopper, ThumbsUp, type LucideIcon } from "lucide-react";
import type { MessageReaction } from "@/lib/constants";

// The same 24-unit grid, rounded outlines and shared stroke as Lucide.
const Surprised = createLucideIcon("ReactionSurprised", [
  ["circle", { cx: "12", cy: "12", r: "9", key: "face" }],
  ["path", { d: "M8 9h.01M16 9h.01", key: "eyes" }],
  ["circle", { cx: "12", cy: "15", r: "2", key: "mouth" }],
]);

const icons: Record<MessageReaction, LucideIcon> = {
  "👍": ThumbsUp,
  "❤️": Heart,
  "😂": Laugh,
  "😮": Surprised,
  "😢": Frown,
  "🙏": HandHeart,
  "🔥": Flame,
  "🎉": PartyPopper,
};

/** Only the presentation changes: stored reaction values and API remain intact. */
export function ReactionIcon({ reaction, className }: { reaction: string; className: string }) {
  const Icon = icons[reaction as MessageReaction] ?? Heart;
  return <Icon className={className} aria-hidden />;
}
