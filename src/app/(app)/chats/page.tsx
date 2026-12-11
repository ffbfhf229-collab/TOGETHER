import { MessageCircle } from "lucide-react";

export const metadata = { title: "Chats" };

export default function ChatsIndex() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
      <span className="mb-4 flex size-14 items-center justify-center rounded-[18px] bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--line)]"><MessageCircle className="size-7" /></span>
      <h2 className="text-title-2 font-semibold">Your messages</h2>
      <p className="mt-2 max-w-sm text-body text-fg-2">Pick a chat on the left. Direct messages open once you&apos;re friends or teammates — nobody can message you out of the blue.</p>
    </div>
  );
}
