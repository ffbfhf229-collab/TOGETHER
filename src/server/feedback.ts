import "server-only";
import sharp from "sharp";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { badRequest, conflict, notFound } from "./errors";
import { sniff } from "./storage";
import { FEEDBACK_SCREENSHOT_MAX_MB, type FeedbackEvent, type FeedbackItem } from "@/lib/feedback";
import type { FeedbackInput } from "@/lib/validation";

/**
 * Feedback Center. Members see only their own submissions and the team's
 * public replies (Row Level Security enforces both); the team works with them
 * in TOGETHER ADMIN → Feedback.
 */

const SCREENSHOT_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Re-encodes a screenshot: only real images get through, without metadata or hidden payloads. */
export async function readScreenshot(file: File) {
  if (file.size > FEEDBACK_SCREENSHOT_MAX_MB * 1024 * 1024) {
    throw badRequest(`The screenshot is too large (max ${FEEDBACK_SCREENSHOT_MAX_MB} MB).`, { screenshot: "Too large" });
  }
  const input = Buffer.from(await file.arrayBuffer());
  const type = sniff(input);
  if (!type || !SCREENSHOT_MIMES.has(type.mime)) throw badRequest("Attach the screenshot as PNG, JPG or WebP.", { screenshot: "Unsupported file" });
  try {
    const { data, info } = await sharp(input, { failOn: "error", limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, mime: "image/webp" };
  } catch {
    throw badRequest("This screenshot could not be read. Try a different file.", { screenshot: "Unreadable file" });
  }
}

type Row = {
  id: string; category: FeedbackItem["category"]; title: string | null; description: string; status: FeedbackItem["status"];
  useful: boolean; has_screenshot: boolean; created_at: Date; updated_at: Date;
  events: { id: number; kind: FeedbackEvent["kind"]; to_status: FeedbackItem["status"] | null; message: string; created_at: string }[] | null;
};

const toItem = (r: Row): FeedbackItem => ({
  id: r.id,
  category: r.category,
  title: r.title,
  description: r.description,
  status: r.status,
  useful: r.useful,
  hasScreenshot: r.has_screenshot,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  events: (r.events ?? []).map((e) => ({ id: String(e.id), kind: e.kind, toStatus: e.to_status, message: e.message, createdAt: new Date(e.created_at).toISOString() })),
});

const PAGE = 20;

export async function listFeedback(
  tx: Tx,
  user: SessionUser,
  opts: { before?: string | null; id?: string } = {},
): Promise<{ items: FeedbackItem[]; nextCursor: string | null }> {
  const before = opts.before && !Number.isNaN(Date.parse(opts.before)) ? new Date(opts.before) : null;
  const rows = await tx<Row[]>`
    select f.id, f.category, f.title, f.description, f.status, f.useful_at is not null as useful, f.created_at, f.updated_at,
           exists (select 1 from public.feedback_screenshots s where s.feedback_id = f.id) as has_screenshot,
           (select json_agg(json_build_object('id', e.id, 'kind', e.kind, 'to_status', e.to_status, 'message', e.message, 'created_at', e.created_at) order by e.id)
              from public.feedback_events e where e.feedback_id = f.id and not e.internal) as events
      from public.feedback_submissions f
     where f.user_id = ${user.id}
       ${opts.id ? tx`and f.id = ${opts.id}` : tx``}
       ${before ? tx`and f.created_at < ${before}` : tx``}
     order by f.created_at desc limit ${PAGE + 1}`;
  const page = rows.slice(0, PAGE);
  return { items: page.map(toItem), nextCursor: rows.length > PAGE ? page[page.length - 1].created_at.toISOString() : null };
}

export async function submitFeedback(
  tx: Tx,
  user: SessionUser,
  input: FeedbackInput,
  screenshot: Awaited<ReturnType<typeof readScreenshot>> | null,
  userAgent: string,
): Promise<FeedbackItem> {
  // The same text again within a week is almost always a double submit.
  const [again] = await tx`
    select 1 from public.feedback_submissions
     where user_id = ${user.id} and lower(btrim(description)) = lower(btrim(${input.description})) and created_at > now() - interval '7 days'`;
  if (again) throw conflict("You already sent this. You can follow it under Your feedback.");
  const [f] = await tx<{ id: string }[]>`
    insert into public.feedback_submissions (user_id, category, title, description, page, user_agent)
    values (${user.id}, ${input.category}, ${input.title || null}, ${input.description}, ${input.page}, ${userAgent.slice(0, 300)})
    returning id`;
  if (screenshot) {
    await tx`
      insert into public.feedback_screenshots (feedback_id, mime, width, height, size_bytes, data)
      values (${f.id}, ${screenshot.mime}, ${screenshot.width}, ${screenshot.height}, ${screenshot.data.length}, ${screenshot.data})`;
  }
  await tx`insert into public.feedback_events (feedback_id, kind, to_status) values (${f.id}, 'submitted', 'received')`;
  return (await listFeedback(tx, user, { id: f.id })).items[0];
}

export async function ownScreenshot(tx: Tx, user: SessionUser, feedbackId: string) {
  const [s] = await tx<{ mime: string; data: Buffer }[]>`
    select s.mime, s.data from public.feedback_screenshots s join public.feedback_submissions f on f.id = s.feedback_id
     where s.feedback_id = ${feedbackId} and f.user_id = ${user.id}`;
  if (!s) throw notFound("This screenshot doesn't exist.");
  return s;
}
