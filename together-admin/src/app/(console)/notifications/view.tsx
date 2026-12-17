"use client";
import Link from "next/link";
import { Bell } from "lucide-react";
import { useApi, int } from "@/lib/client";
import { Badge, Card, Empty, ErrorState, SkeletonRows, type Tone } from "@/components/ui";
import { Toolbar } from "@/components/page-tools";
type Inbox = { generatedAt: string; items: { key: string; count: number; title: string; detail: string; href: string; tone: string }[] };
export function NotificationCenter() {
  const { data, error, mutate } = useApi<Inbox>("/api/notifications");
  return <><Toolbar updatedAt={data?.generatedAt} onRefresh={() => mutate()} /><p className="muted" style={{ margin: "0 0 20px" }}>Items clear when their source is resolved or the time window passes.</p>{error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty icon={<Bell />} title="Nothing needs attention" text="No open queues or recent alerts in the monitored sources." /> : <div className="stack" style={{ gap: 14 }}>{data.items.map(item => <Card key={item.key}><div className="row wrap"><Badge tone={item.tone as Tone}>{int(item.count)}</Badge><h2 style={{ fontSize: 16 }}>{item.title}</h2><div className="spacer" /><Link href={item.href} className="btn sm">Review →</Link></div><p className="muted" style={{ marginTop: 10 }}>{item.detail}</p></Card>)}</div>}</>;
}
