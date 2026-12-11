"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { useToast } from "./ui/toast";

/** Opens (or creates) a direct chat with a member. The server checks consent. */
export function useStartChat() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const start = async (userId: string) => {
    setBusy(userId);
    try {
      const r = await api<{ id: string }>("/api/conversations", { body: { type: "direct", userId } });
      router.push(`/chats/${r.id}`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  return { start, busy };
}
