"use client";

import { useState } from "react";
import useSWR from "swr";
import { Plus } from "lucide-react";
import { AdminPage, Td, Th } from "@/components/admin";
import { Button, Card, ErrorState, Input, InterestIcon, Skeleton, Switch } from "@/components/ui/core";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";

type Row = { id: string; name: string; icon: string; color: string; sortOrder: number; active: boolean; members: number; posts: number };

export default function AdminInterests() {
  const me = useUser();
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<{ items: Row[] }>("/api/admin/interests");
  const [f, setF] = useState({ id: "", name: "", icon: "", color: "#2f7bff", sortOrder: 100 });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const isAdmin = me.role === "admin";
  const patch = async (id: string, body: Partial<Row>) => {
    try {
      await api("/api/admin/interests", { method: "PATCH", body: { id, ...body } });
      mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <AdminPage title="Interests" subtitle="Categories for profiles, posts, clubs and events">
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error || !data ? <ErrorState error={error} retry={() => mutate()} /> : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-callout">
            <thead className="border-b border-line"><tr><Th>Interest</Th><Th>Icon</Th><Th>Order</Th><Th>Members</Th><Th>Posts</Th><Th>Active</Th></tr></thead>
            <tbody className="divide-y divide-line">
              {data.items.map((i) => (
                <tr key={i.id} className={i.active ? undefined : "opacity-60"}>
                  <Td>
                    <span className="flex items-center gap-2.5">
                      <span className="flex size-8 items-center justify-center rounded-lg text-white" style={{ background: i.color }}><InterestIcon name={i.icon} className="size-4" /></span>
                      <span><span className="block font-semibold">{i.name}</span><span className="font-mono text-micro text-fg-3">{i.id}</span></span>
                    </span>
                  </Td>
                  <Td className="font-mono text-micro">{i.icon}</Td>
                  <Td>
                    {isAdmin ? <Input aria-label="Order" type="number" className="w-20" defaultValue={i.sortOrder} onBlur={(e) => Number(e.target.value) !== i.sortOrder && patch(i.id, { sortOrder: Number(e.target.value) })} /> : i.sortOrder}
                  </Td>
                  <Td>{i.members}</Td>
                  <Td>{i.posts}</Td>
                  <Td>{isAdmin ? <Switch checked={i.active} onChange={(v) => patch(i.id, { active: v })} /> : i.active ? "Yes" : "No"}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {isAdmin && (
        <Card className="mt-5 p-5">
          <h3 className="mb-3 font-semibold">Add an interest</h3>
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_90px_90px]">
            <Input label="Id" value={f.id} onChange={(e) => setF({ ...f, id: e.target.value.toLowerCase() })} placeholder="table-tennis" error={errors.id} />
            <Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Table tennis" error={errors.name} />
            <Input label="Lucide icon" value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })} placeholder="trophy" error={errors.icon} />
            <Input label="Colour" type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="h-12 p-1" />
            <Input label="Order" type="number" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) })} />
          </div>
          <Button
            className="mt-3"
            variant="soft"
            disabled={!f.id || !f.name || !f.icon}
            onClick={async () => {
              setErrors({});
              try {
                await api("/api/admin/interests", { body: f });
                setF({ id: "", name: "", icon: "", color: "#2f7bff", sortOrder: 100 });
                mutate();
              } catch (e) {
                if (e instanceof ApiError && e.fields) setErrors(e.fields);
                toast.error(e);
              }
            }}
          >
            <Plus className="size-4" /> Add interest
          </Button>
        </Card>
      )}
    </AdminPage>
  );
}
