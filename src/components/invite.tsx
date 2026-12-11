"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { Check, Search, UserPlus, Users } from "lucide-react";
import { Avatar, Button, ButtonLink, Skeleton } from "@/components/ui/core";
import { Modal } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";

type TargetType = "community" | "club" | "event";
type State = "available" | "invited" | "member" | "pending" | "unavailable";
type Friend = { id: string; nickname: string; displayName: string | null; avatarUrl: string | null; state: State };
type Data = { target: { type: TargetType; id: string; name: string; canApprove: boolean; skipsApproval: boolean }; friends: Friend[] };

const STATE_LABEL: Record<Exclude<State, "available">, string> = {
  invited: "Invited",
  member: "Already in",
  pending: "Asked to join",
  unavailable: "Can't join",
};

/** "Invite friends" button plus its dialog, for a community, club or event the member belongs to. */
export function InviteButton({ type, id, variant = "secondary", compact }: { type: TargetType; id: string; variant?: "secondary" | "ghost" | "soft"; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={compact ? "icon" : undefined} aria-label={compact ? "Invite friends" : undefined} onClick={() => setOpen(true)}>
        <UserPlus className={compact ? "size-5" : "size-4"} />
        {!compact && "Invite"}
      </Button>
      <InviteDialog open={open} onClose={() => setOpen(false)} type={type} id={id} />
    </>
  );
}

export function InviteDialog({ open, onClose, type, id }: { open: boolean; onClose: () => void; type: TargetType; id: string }) {
  return (
    <Modal open={open} onClose={onClose} title="Invite friends" size="md">
      {open && <InviteForm type={type} id={id} onDone={onClose} />}
    </Modal>
  );
}

function InviteForm({ type, id, onDone }: { type: TargetType; id: string; onDone: () => void }) {
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<Data>(`/api/invites?type=${type}&id=${id}`);
  const [q, setQ] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const friends = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.friends ?? []).filter((f) => !needle || f.nickname.toLowerCase().includes(needle) || f.displayName?.toLowerCase().includes(needle));
  }, [data, q]);
  const pick = (f: Friend) => setIds((x) => (x.includes(f.id) ? x.filter((y) => y !== f.id) : x.length >= 30 ? x : [...x, f.id]));

  const send = async () => {
    setBusy(true);
    try {
      const r = await api<{ sent: number }>("/api/invites", { body: { type, id, userIds: ids } });
      toast.success(r.sent === 1 ? "Invitation sent" : r.sent ? `${r.sent} invitations sent` : "They were already invited");
      setIds([]);
      await mutate();
      onDone();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p className="py-6 text-center text-callout text-fg-2">{error.message ?? "Couldn't load your friends."}</p>;
  if (isLoading || !data) return <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>;
  if (!data.friends.length) {
    return (
      <div className="py-6 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Users className="size-6" /></span>
        <p className="mt-3 font-semibold">No friends to invite yet</p>
        <p className="mt-1 text-callout text-fg-2">You can invite people once you&apos;re friends on TOGETHER.</p>
        <ButtonLink href="/friends" variant="soft" className="mt-4">Find friends</ButtonLink>
      </div>
    );
  }
  return (
    <div>
      <p className="mb-3 text-callout text-fg-2">
        Invite friends to <strong className="font-semibold text-fg">{data.target.name}</strong>.
        {data.target.skipsApproval ? ` As ${data.target.type === "club" ? "a club admin" : "a moderator"}, your invitation lets them join without a separate approval.` : ""}
      </p>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-fg-3" />
        <input aria-label="Search friends" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search friends" className="h-10 w-full rounded-full border border-line bg-surface-2/60 pr-4 pl-10 text-body outline-none focus:border-accent" />
      </div>
      <ul className="max-h-80 space-y-1 overflow-y-auto scrollbar-thin" aria-label="Friends">
        {friends.length === 0 ? (
          <li className="py-6 text-center text-callout text-fg-2">No matching friends.</li>
        ) : (
          friends.map((f) => {
            const selectable = f.state === "available" || f.state === "pending";
            const on = ids.includes(f.id);
            return (
              <li key={f.id}>
                <button
                  type="button"
                  disabled={!selectable}
                  aria-pressed={selectable ? on : undefined}
                  onClick={() => pick(f)}
                  className={cn("flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left", selectable ? "hover:bg-surface-2" : "cursor-default opacity-70")}
                >
                  <Avatar src={f.avatarUrl} name={f.nickname} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{f.displayName || f.nickname}</span>
                    <span className="block truncate text-micro text-fg-3">@{f.nickname}{f.state === "pending" ? " · asked to join" : ""}</span>
                  </span>
                  {selectable ? (
                    <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition", on ? "border-accent bg-accent text-white" : "border-line-strong")}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>
                  ) : (
                    <span className="shrink-0 text-micro font-semibold text-fg-3">{STATE_LABEL[f.state as Exclude<State, "available">]}</span>
                  )}
                </button>
              </li>
            );
          })
        )}
      </ul>
      <div className="mt-4 flex gap-3">
        <Button variant="secondary" block onClick={onDone}>Close</Button>
        <Button block disabled={!ids.length} loading={busy} onClick={send}>
          <UserPlus className="size-4" /> {ids.length ? `Invite ${ids.length}` : "Invite"}
        </Button>
      </div>
    </div>
  );
}
