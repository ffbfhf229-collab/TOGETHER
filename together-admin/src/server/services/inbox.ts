import "server-only";
import { sql } from "../db";
/** Derived from live sources: no duplicate alert records or invented read state. */
export async function notificationCenter() {
  const [c] = await sql()<{ reports: number; appeals: number; errors: number; security: number; jobs: number; drafts: number; feedback: number }[]>`
    select
      (select count(*)::int from public.reports where status in ('open', 'reviewing')) as reports,
      (select count(*)::int from public.appeals where status = 'open') as appeals,
      (select count(*)::int from public.system_errors where at > now() - interval '24 hours') as errors,
      (select count(*)::int from owner_admin.auth_events where kind in ('login_failure','mfa_failure','step_up_failure','ip_denied','lockout') and at > now() - interval '24 hours') as security,
      (select count(*)::int from public.job_runs where last_status = 'failed') as jobs,
      (select count(*)::int from public.app_releases where status = 'draft') as drafts,
      (select count(*)::int from public.feedback_submissions where status = 'received' and moderated_at is null) as feedback`;
  return { generatedAt: new Date().toISOString(), items: [
    { key: "reports", count: c.reports, title: "Reports need review", detail: "Open or reviewing member reports, across the platform.", href: "/moderation?view=reports", tone: "warning" },
    { key: "appeals", count: c.appeals, title: "Appeals await a decision", detail: "Members waiting for a moderation review.", href: "/moderation?view=appeals", tone: "warning" },
    { key: "errors", count: c.errors, title: "Application errors · 24 hours", detail: "Inspect server errors and affected routes.", href: "/platform", tone: "critical" },
    { key: "security", count: c.security, title: "Security events · 24 hours", detail: "Failed or blocked access attempts; events require review and do not by themselves establish a breach.", href: "/security", tone: "warning" },
    { key: "jobs", count: c.jobs, title: "Jobs last reported an error", detail: "Check the latest run and its diagnostic details.", href: "/platform", tone: "critical" },
    { key: "feedback", count: c.feedback, title: "New feedback to read", detail: "Bug reports and ideas from members that nobody has looked at yet.", href: "/feedback", tone: "info" },
    { key: "drafts", count: c.drafts, title: "Draft releases", detail: "Unpublished releases available for review.", href: "/releases", tone: "neutral" },
  ].filter(item => item.count > 0) };
}
