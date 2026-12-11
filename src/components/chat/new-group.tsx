"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Check, Search } from "lucide-react";
import { Modal } from "../ui/overlay";
import { Avatar, Button, Input, Skeleton } from "../ui/core";
import { useToast } from "../ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";

type Friend = { id: string; nickname: string; avatarUrl: string | null };

/** Pick friends: used to create a group, or to add people to an existing one. */
export function FriendPicker({ exclude = [], selected, onChange }: { exclude?: string[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const { data, isLoading } = useSWR<{ items: Friend[] }>("/api/friends");
  const [q, setQ] = useState("");
  const items = useMemo(() => (data?.items ?? []).filter((f) => !exclude.includes(f.id) && f.nickname.toLowerCase().includes(q.trim().toLowerCase())), [data, q, exclude]);
  return (
    <div>
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-fg-3" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search friends" className="h-10 w-full rounded-full border border-line bg-surface-2/60 pr-4 pl-10 text-body outline-none focus:border-accent" />
      </div>
      <div className="max-h-72 space-y-1 overflow-y-auto scrollbar-thin">
        {isLoading ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-callout text-fg-2">{data?.items.length ? "No matching friends." : "You can add friends to groups once you have some."}</p>
        ) : (
          items.map((f) => {
            const on = selected.includes(f.id);
            return (
              <button key={f.id} type="button" onClick={() => onChange(on ? selected.filter((x) => x !== f.id) : [...selected, f.id])} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-surface-2">
                <Avatar src={f.avatarUrl} name={f.nickname} size={40} />
                <span className="flex-1 font-semibold">{f.nickname}</span>
                <span className={cn("flex size-6 items-center justify-center rounded-full border-2 transition", on ? "border-accent bg-accent text-white" : "border-line-strong")}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export function NewGroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="New group" size="md">
      {open && <NewGroupForm onDone={onClose} />}
    </Modal>
  );
}

function NewGroupForm({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <Input label="Group name" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Sunday football" />
      <FriendPicker selected={ids} onChange={setIds} />
      <Button
        block
        size="lg"
        loading={busy}
        disabled={!title.trim() || !ids.length}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await api<{ id: string }>("/api/conversations", { body: { type: "group", title: title.trim(), memberIds: ids } });
            onDone();
            router.push(`/chats/${r.id}`);
          } catch (e) {
            toast.error(e);
            setBusy(false);
          }
        }}
      >
        Create group{ids.length ? ` with ${ids.length}` : ""}
      </Button>
    </div>
  );
}
