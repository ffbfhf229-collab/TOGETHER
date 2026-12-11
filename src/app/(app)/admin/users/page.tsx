"use client";

import { useState } from "react";
import Link from "next/link";
import useSWRInfinite from "swr/infinite";
import { Search, Users } from "lucide-react";
import { AdminPage, Td, Th, fmtDate } from "@/components/admin";
import { Avatar, Badge, Button, Card, Empty, ErrorState, Input, Select, Skeleton } from "@/components/ui/core";

type Row = { id: string; email: string; nickname: string | null; avatarUrl: string | null; role: string; status: string; plan: string; age: number; isMinor: boolean; ageVerified: boolean; emailVerified: boolean; openReports: number; createdAt: string; lastActiveAt: string };

export default function AdminUsers() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [role, setRole] = useState("");
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (status) params.set("status", status);
  if (role) params.set("role", role);
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<{ items: Row[]; nextOffset: number | null }>((i, prev) => (prev && prev.nextOffset === null ? null : `/api/admin/users?${params}&offset=${i === 0 ? 0 : prev!.nextOffset}`));
  const items = data?.flatMap((p) => p.items) ?? [];
  return (
    <AdminPage title="Members">
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2 text-fg-3" />
          <Input aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nickname, e-mail or id" className="pl-11" />
        </div>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-40">
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="banned">Banned</option>
        </Select>
        <Select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} className="w-40">
          <option value="">All roles</option>
          <option value="user">Members</option>
          <option value="moderator">Moderators</option>
          <option value="admin">Admins</option>
        </Select>
      </div>
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !items.length ? <Empty icon={<Users />} title="No members found" /> : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-callout">
            <thead className="border-b border-line"><tr><Th>Member</Th><Th>Age</Th><Th>Plan</Th><Th>Status</Th><Th>Reports</Th><Th>Joined</Th><Th>Last active</Th></tr></thead>
            <tbody className="divide-y divide-line">
              {items.map((u) => (
                <tr key={u.id} className="hover:bg-surface-2/50">
                  <Td>
                    <Link href={`/admin/users/${u.id}`} className="flex items-center gap-2.5">
                      <Avatar src={u.avatarUrl} name={u.nickname ?? u.email} size={34} />
                      <span className="min-w-0">
                        <span className="block font-semibold">{u.nickname ?? "(no profile)"}{u.role !== "user" && <Badge tone="accent" className="ml-1.5">{u.role}</Badge>}</span>
                        <span className="block truncate text-micro text-fg-3">{u.email}{!u.emailVerified && " · unverified"}</span>
                      </span>
                    </Link>
                  </Td>
                  <Td>{u.age}{u.isMinor && <Badge tone="accent" className="ml-1.5">teen</Badge>}</Td>
                  <Td className="capitalize">{u.plan}</Td>
                  <Td><Badge tone={u.status === "active" ? "success" : u.status === "suspended" ? "warning" : "danger"}>{u.status}</Badge></Td>
                  <Td>{u.openReports ? <span className="font-semibold text-danger">{u.openReports}</span> : "—"}</Td>
                  <Td>{fmtDate(u.createdAt)}</Td>
                  <Td>{fmtDate(u.lastActiveAt)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {data && data[data.length - 1]?.nextOffset !== null && <div className="mt-4 flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
    </AdminPage>
  );
}
