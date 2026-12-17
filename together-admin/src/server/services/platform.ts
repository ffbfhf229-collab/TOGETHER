import "server-only";
import { z } from "zod";
import { sql, tx, json } from "../db";
import { audit } from "../audit";
import { AdminError, conflict, notFound, zReason } from "../http";

/**
 * Config and content updates (type A): registrations, maintenance mode, feature
 * flags, in-app announcements and release notes. They take effect in the app
 * within PLATFORM_CACHE_MS (10 s by default) without a deploy. Every change is
 * validated here and written to the audit log with a before/after.
 */

type Actor = { adminId: string; ip: string };

/** What each flag switches off in the app (mirrors GATES in src/server/platform.ts). */
export const FLAG_EFFECTS: Record<string, string> = {
  assistant: "AI assistant API (/api/assistant)",
  planet: "Planet map API (/api/planet)",
  calls: "Voice and video calls (/api/calls, /api/voice)",
  events_create: "Creating events (POST /api/events)",
  communities_create: "Creating communities (POST /api/communities)",
  clubs_create: "Creating clubs (POST /api/clubs)",
  premium_checkout: "New checkouts (POST /api/billing/checkout, /api/billing/promote)",
  invites: "Creating invite links (POST /api/invites)",
};

export async function platformOverview() {
  const s = sql();
  const [[settings], flags, announcements, releases] = await Promise.all([
    s<{ registrations_open: boolean; maintenance_mode: boolean; maintenance_message: string; updated_at: Date }[]>`
      select registrations_open, maintenance_mode, maintenance_message, updated_at from public.platform_settings where id = 1`,
    s<{ key: string; label: string; description: string; enabled: boolean; updated_at: Date }[]>`
      select key, label, description, enabled, updated_at from public.feature_flags order by key`,
    listAnnouncements(),
    listReleases(),
  ]);
  return {
    settings: settings ?? { registrations_open: true, maintenance_mode: false, maintenance_message: "", updated_at: null },
    flags: flags.map((f) => ({ ...f, effect: FLAG_EFFECTS[f.key] ?? "Not read by the app yet" })),
    announcements,
    releases,
    cacheSeconds: Math.round(Number(process.env.PLATFORM_CACHE_MS ?? 10_000) / 1000),
  };
}

// ------------------------------------------------------------------ settings
export const settingsBody = z
  .object({
    registrationsOpen: z.boolean().optional(),
    maintenanceMode: z.boolean().optional(),
    maintenanceMessage: z.string().trim().max(300, "At most 300 characters.").optional(),
    reason: zReason,
  })
  .strict()
  .refine((b) => b.registrationsOpen !== undefined || b.maintenanceMode !== undefined || b.maintenanceMessage !== undefined, { message: "Nothing to change." });

export async function updateSettings(body: z.infer<typeof settingsBody>, actor: Actor) {
  return tx(async (t) => {
    await t`insert into public.platform_settings (id) values (1) on conflict (id) do nothing`;
    const [before] = await t<{ registrations_open: boolean; maintenance_mode: boolean; maintenance_message: string }[]>`
      select registrations_open, maintenance_mode, maintenance_message from public.platform_settings where id = 1 for update`;
    const after = {
      registrations_open: body.registrationsOpen ?? before.registrations_open,
      maintenance_mode: body.maintenanceMode ?? before.maintenance_mode,
      maintenance_message: body.maintenanceMessage ?? before.maintenance_message,
    };
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter((k) => after[k] !== before[k]);
    if (!changed.length) throw conflict("These settings are already in place.", "unchanged");
    await t`update public.platform_settings set registrations_open = ${after.registrations_open}, maintenance_mode = ${after.maintenance_mode},
            maintenance_message = ${after.maintenance_message}, updated_at = now() where id = 1`;
    await audit(t, {
      adminId: actor.adminId,
      action: "platform.settings_update",
      targetType: "platform_settings",
      targetId: "1",
      reason: body.reason,
      metadata: { changed, before: pick(before, changed), after: pick(after, changed) },
      ip: actor.ip,
    });
    return after;
  });
}

function pick<T extends object>(o: T, keys: (keyof T)[]) {
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}

// ------------------------------------------------------------------ feature flags
export const flagKey = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, "Invalid flag.");
export const flagBody = z
  .object({
    enabled: z.boolean().optional(),
    label: z.string().trim().min(2).max(60).optional(),
    description: z.string().trim().max(300).optional(),
    reason: zReason,
  })
  .strict();

export async function updateFlag(key: string, body: z.infer<typeof flagBody>, actor: Actor) {
  return tx(async (t) => {
    const [before] = await t<{ enabled: boolean; label: string; description: string }[]>`
      select enabled, label, description from public.feature_flags where key = ${key} for update`;
    if (!before) throw notFound("This feature flag does not exist.");
    const after = { enabled: body.enabled ?? before.enabled, label: body.label ?? before.label, description: body.description ?? before.description };
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter((k) => after[k] !== before[k]);
    if (!changed.length) throw conflict("Nothing changed.", "unchanged");
    await t`update public.feature_flags set enabled = ${after.enabled}, label = ${after.label}, description = ${after.description}, updated_at = now() where key = ${key}`;
    await audit(t, { adminId: actor.adminId, action: "platform.flag_update", targetType: "feature_flag", targetId: key, reason: body.reason, metadata: { changed, before: pick(before, changed), after: pick(after, changed) }, ip: actor.ip });
    return { key, ...after };
  });
}

// ------------------------------------------------------------------ announcements
export async function listAnnouncements() {
  const rows = await sql()<{ id: string; title: string; body: string; level: string; release_id: string | null; published_at: Date | null; expires_at: Date | null; archived_at: Date | null; created_at: Date }[]>`
    select id, title, body, level, release_id, published_at, expires_at, archived_at, created_at from public.announcements
    order by coalesce(published_at, created_at) desc limit 200`;
  const now = Date.now();
  return rows.map((a) => ({
    ...a,
    state: a.archived_at ? "archived" : !a.published_at ? "draft" : a.expires_at && a.expires_at.getTime() <= now ? "expired" : a.published_at.getTime() > now ? "scheduled" : "live",
  }));
}

const futureDate = z
  .string()
  .datetime({ offset: true, message: "Invalid date." })
  .refine((v) => Date.parse(v) > Date.now(), "Choose a time in the future.")
  .refine((v) => Date.parse(v) < Date.now() + 366 * 86_400_000, "At most a year ahead.");

export const announcementBody = z
  .object({
    title: z.string().trim().min(3, "At least 3 characters.").max(120, "At most 120 characters."),
    body: z.string().trim().max(1000, "At most 1000 characters.").default(""),
    level: z.enum(["info", "success", "warning", "critical"]).default("info"),
    expiresAt: futureDate.nullable().optional(),
    publish: z.boolean().default(false),
    releaseId: z.uuid().nullable().optional(),
    reason: zReason.optional(),
  })
  .strict();

export async function createAnnouncement(body: z.infer<typeof announcementBody>, actor: Actor) {
  return tx(async (t) => {
    if (body.releaseId) {
      const [r] = await t`select 1 from public.app_releases where id = ${body.releaseId}`;
      if (!r) throw notFound("That release does not exist.");
    }
    const [a] = await t<{ id: string }[]>`
      insert into public.announcements (title, body, level, release_id, published_at, expires_at)
      values (${body.title}, ${body.body}, ${body.level}, ${body.releaseId ?? null}, ${body.publish ? new Date() : null}, ${body.expiresAt ?? null})
      returning id`;
    await audit(t, {
      adminId: actor.adminId,
      action: body.publish ? "announcement.publish" : "announcement.create",
      targetType: "announcement",
      targetId: a.id,
      reason: body.reason ?? null,
      metadata: { title: body.title, level: body.level, expiresAt: body.expiresAt ?? null, releaseId: body.releaseId ?? null },
      ip: actor.ip,
    });
    return a;
  });
}

export const announcementAction = z
  .object({ action: z.enum(["publish", "unpublish", "archive"]), reason: zReason })
  .strict();

export async function changeAnnouncement(id: string, body: z.infer<typeof announcementAction>, actor: Actor) {
  return tx(async (t) => {
    const [a] = await t<{ published_at: Date | null; archived_at: Date | null; title: string }[]>`
      select published_at, archived_at, title from public.announcements where id = ${id} for update`;
    if (!a) throw notFound("This announcement does not exist.");
    if (a.archived_at) throw conflict("This announcement is archived.", "archived");
    if (body.action === "publish") {
      if (a.published_at) throw conflict("Already published.", "unchanged");
      await t`update public.announcements set published_at = now() where id = ${id}`;
    } else if (body.action === "unpublish") {
      if (!a.published_at) throw conflict("Not published.", "unchanged");
      await t`update public.announcements set published_at = null where id = ${id}`;
    } else {
      await t`update public.announcements set archived_at = now() where id = ${id}`;
    }
    await audit(t, { adminId: actor.adminId, action: `announcement.${body.action}`, targetType: "announcement", targetId: id, reason: body.reason, metadata: { title: a.title }, ip: actor.ip });
    return { id, action: body.action };
  });
}

// ------------------------------------------------------------------ releases
export async function listReleases() {
  return sql()<{ id: string; version: string; title: string; description: string; notes: string[]; kind: "content" | "source"; status: "draft" | "published"; published_at: Date | null; created_at: Date; updated_at: Date; deploys: number }[]>`
    select r.id, r.version, r.title, r.description, r.notes, r.kind, r.status, r.published_at, r.created_at, r.updated_at,
           (select count(*)::int from owner_admin.deployments d where d.release_id = r.id) as deploys
    from public.app_releases r order by r.created_at desc limit 200`;
}

const semver = z.string().trim().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.-]{1,30})?$/, "Use a version like 1.4.0 or 1.4.0-beta.1.");
const notes = z.array(z.string().trim().min(1).max(300, "Each note: at most 300 characters.")).max(40, "At most 40 notes.").default([]);

export const releaseBody = z
  .object({
    version: semver,
    title: z.string().trim().min(3, "At least 3 characters.").max(120, "At most 120 characters."),
    description: z.string().trim().max(2000, "At most 2000 characters.").default(""),
    notes,
    kind: z.enum(["content", "source"]).default("content"),
  })
  .strict();

export async function createRelease(body: z.infer<typeof releaseBody>, actor: Actor) {
  return tx(async (t) => {
    const [dup] = await t`select 1 from public.app_releases where version = ${body.version}`;
    if (dup) throw new AdminError(409, "duplicate", "This version already exists.", { version: "Already used" });
    const [r] = await t<{ id: string }[]>`
      insert into public.app_releases (version, title, description, notes, kind)
      values (${body.version}, ${body.title}, ${body.description}, ${json(body.notes)}, ${body.kind}) returning id`;
    await audit(t, { adminId: actor.adminId, action: "release.create", targetType: "release", targetId: r.id, reason: null, metadata: { version: body.version, kind: body.kind, title: body.title }, ip: actor.ip });
    return r;
  });
}

export const releaseUpdate = z
  .object({
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    notes: notes.optional(),
  })
  .strict();

export async function updateRelease(id: string, body: z.infer<typeof releaseUpdate>, actor: Actor) {
  return tx(async (t) => {
    const [r] = await t<{ status: string; version: string }[]>`select status, version from public.app_releases where id = ${id} for update`;
    if (!r) throw notFound("This release does not exist.");
    if (r.status !== "draft") throw conflict("A published release can't be edited. Create a new version instead.", "published");
    await t`update public.app_releases set
              title = coalesce(${body.title ?? null}, title),
              description = coalesce(${body.description ?? null}, description),
              notes = coalesce(${body.notes ? json(body.notes) : null}::jsonb, notes),
              updated_at = now()
            where id = ${id}`;
    await audit(t, { adminId: actor.adminId, action: "release.update", targetType: "release", targetId: id, reason: null, metadata: { version: r.version, fields: Object.keys(body) }, ip: actor.ip });
    return { id };
  });
}

export const releasePublish = z
  .object({
    announce: z.boolean().default(true),
    level: z.enum(["info", "success", "warning", "critical"]).default("info"),
    confirm: z.string(),
    reason: zReason,
  })
  .strict();

export async function publishRelease(id: string, body: z.infer<typeof releasePublish>, actor: Actor) {
  return tx(async (t) => {
    const [r] = await t<{ status: string; version: string; title: string; description: string; kind: string }[]>`
      select status, version, title, description, kind from public.app_releases where id = ${id} for update`;
    if (!r) throw notFound("This release does not exist.");
    if (r.status === "published") throw conflict("Already published.", "unchanged");
    if (body.confirm !== r.version) throw new AdminError(400, "confirm_mismatch", `Type ${r.version} to confirm.`, { confirm: "Does not match" });
    await t`update public.app_releases set status = 'published', published_at = now(), updated_at = now() where id = ${id}`;
    let announcementId: string | null = null;
    if (body.announce) {
      const [a] = await t<{ id: string }[]>`
        insert into public.announcements (title, body, level, release_id, published_at)
        values (${`What's new in ${r.version}: ${r.title}`.slice(0, 120)}, ${r.description.slice(0, 1000)}, ${body.level}, ${id}, now()) returning id`;
      announcementId = a.id;
    }
    await audit(t, {
      adminId: actor.adminId,
      action: "release.publish",
      targetType: "release",
      targetId: id,
      reason: body.reason,
      metadata: { version: r.version, kind: r.kind, announcementId },
      ip: actor.ip,
    });
    return { id, announcementId };
  });
}
