import { notFound } from "next/navigation";
import { ArrowUpRight, ChartNoAxesCombined, LockKeyhole, ShieldCheck, Users } from "lucide-react";
import { getSessionUser } from "@/server/auth";
import { adminConsoleUrl } from "@/server/admin-console";
import { PageBody, PageHeader } from "@/components/shell";
import { AdminLaunchButton } from "@/components/admin-launch-button";
import { ButtonLink } from "@/components/ui/core";

export const metadata = { title: "Admin access", referrer: "no-referrer" as const };

export default async function AdminAccess() {
  const user = await getSessionUser();
  if (user?.role !== "admin" || user.status !== "active") notFound();
  const configured = !!adminConsoleUrl();
  return <>
    <PageHeader width="lg" title="Admin" subtitle="Your platform, in perspective" />
    <PageBody width="lg">
      <section className="admin-launch reveal">
        <div className="mb-6 flex size-14 items-center justify-center text-accent"><ShieldCheck className="size-7" /></div>
        <h2>A clear view.<br />Confident decisions.</h2>
        <p className="mt-5 mb-7 max-w-xl text-body leading-relaxed text-fg-2">Manage people, understand growth, and keep your community running smoothly from the private owner console.</p>
        <AdminLaunchButton configured={configured} />
        <p className="mt-4 flex max-w-xl items-start gap-2 text-caption text-fg-3"><LockKeyhole className="mt-0.5 size-4 shrink-0" />{configured ? "Your owner session is checked when the console opens. If it has ended, sign in with your existing owner credentials and two-factor authentication." : "The dashboard address is not configured. Set ADMIN_DASHBOARD_URL on the main app server to the separate console’s HTTPS origin."}</p>
        <div className="admin-launch-grid">
          {[{ icon: Users, title: "People & safety", text: "Accounts, reports, suspensions and moderation history." }, { icon: ChartNoAxesCombined, title: "Growth & revenue", text: "Real activity, payments, subscriptions and analytics." }, { icon: ShieldCheck, title: "Platform & security", text: "Releases, access controls and an auditable action history." }].map(({ icon: Icon, title, text }) => <div key={title}><Icon className="mb-4 size-5 text-accent" /><h3 className="text-callout font-semibold">{title}</h3><p className="mt-2 text-caption leading-relaxed text-fg-3">{text}</p></div>)}
        </div>
      </section>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-5"><div><h2 className="text-callout font-semibold">Community moderation</h2><p className="mt-1 text-caption text-fg-3">Continue using the existing staff tools inside TOGETHER.</p></div><ButtonLink href="/admin" variant="secondary">Open staff tools <ArrowUpRight /></ButtonLink></div>
    </PageBody>
  </>;
}
