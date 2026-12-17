import "server-only";
import crypto from "node:crypto";
import { asSystem, type Tx } from "./db";
import { env } from "./env";
import { randomToken } from "./crypto";
import { ApiError, forbidden } from "./errors";
import { audit } from "./notify";
import type { SessionUser } from "./auth";

/**
 * Participant verification through an external identity/age provider.
 *
 * TOGETHER never sees or stores ID documents, document numbers, selfies or the
 * provider's birth date: only the outcome (verified / rejected), an age band
 * and an expiry. Nothing here can mark a member verified on its own; only a
 * correctly signed provider callback can.
 *
 * Configuration (all server-side, never sent to the browser):
 *   VERIFICATION_PROVIDER        "generic" to enable; unset = verification unavailable
 *   VERIFICATION_START_URL       the provider's hosted flow (https), opened with ?session=…&return=…
 *   VERIFICATION_WEBHOOK_SECRET  shared secret for the provider's callback signature (≥ 32 chars)
 *   VERIFICATION_PROVIDER_NAME   optional display name ("Example ID")
 *
 * Callback: POST /api/verification/webhook with JSON
 *   { "session": "<token>", "outcome": "verified" | "rejected", "ageBand": "under_16" | "16_17" | "adult",
 *     "expiresAt"?: ISO date, "reason"?: string }
 * and header `X-Together-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`.
 * Callbacks older than 5 minutes, unsigned or for unknown sessions are rejected.
 */

export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected" | "expired";
export type AgeBand = "under_16" | "16_17" | "adult";
export type ReviewStatus = "none" | "pending" | "approved" | "rejected" | "retry_requested" | "revoked";
/**
 * What a member's verification means for offline activities. A provider result alone is
 * never enough: the owner approves eligibility in TOGETHER ADMIN.
 */
export type OfflineState =
  | "NOT_VERIFIED" | "PENDING" | "PROVIDER_VERIFIED" | "ADMIN_REVIEW" | "APPROVED_FOR_OFFLINE" | "REJECTED" | "EXPIRED" | "REVOKED";

type Provider = { id: string; name: string; startUrl: string; secret: string };

export function verificationProvider(): Provider | null {
  if (process.env.VERIFICATION_PROVIDER !== "generic") return null;
  const startUrl = process.env.VERIFICATION_START_URL ?? "";
  const secret = process.env.VERIFICATION_WEBHOOK_SECRET ?? "";
  let url: URL;
  try {
    url = new URL(startUrl);
  } catch {
    return null;
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(local && process.env.NODE_ENV !== "production")) return null;
  if (secret.length < 32) return null;
  return { id: "generic", name: process.env.VERIFICATION_PROVIDER_NAME?.slice(0, 60) || "our verification partner", startUrl, secret };
}

export const UNAVAILABLE_MESSAGE =
  "Identity verification is not available on TOGETHER yet: no verification provider is connected. Offline activities that need verified participants can't be joined or organised until it is.";

export type VerificationState = {
  available: boolean;
  providerName: string | null;
  status: VerificationStatus;
  offline: OfflineState;
  /** True only when the provider verified the member and the owner approved them for offline activities. */
  approvedForOffline: boolean;
  ageBand: AgeBand | null;
  verifiedAt: string | null;
  expiresAt: string | null;
  failureReason: string | null;
  /** The owner's reason when they rejected, revoked or asked for a new attempt. */
  reviewReason: string | null;
  canStart: boolean;
  message: string | null;
};

type Row = {
  status: VerificationStatus; age_band: AgeBand | null; verified_at: Date | null; expires_at: Date | null; failure_reason: string | null;
  review_status: ReviewStatus; review_reason: string | null;
};

export function offlineStateOf(row: Pick<Row, "status" | "expires_at" | "review_status"> | undefined): OfflineState {
  if (!row || row.status === "unverified") return "NOT_VERIFIED";
  if (row.review_status === "revoked") return "REVOKED";
  if (row.status === "pending") return "PENDING";
  if (row.status === "rejected" || row.review_status === "rejected") return "REJECTED";
  if (row.status === "expired" || (row.status === "verified" && row.expires_at && row.expires_at.getTime() < Date.now())) return "EXPIRED";
  if (row.review_status === "retry_requested") return "NOT_VERIFIED";
  if (row.status === "verified" && row.review_status === "approved") return "APPROVED_FOR_OFFLINE";
  if (row.status === "verified" && row.review_status === "pending") return "ADMIN_REVIEW";
  return "PROVIDER_VERIFIED";
}

export async function verificationState(tx: Tx, userId: string): Promise<VerificationState> {
  const provider = verificationProvider();
  const [row] = await tx<Row[]>`
    select status, age_band, verified_at, expires_at, failure_reason, review_status, review_reason
      from public.participant_verifications where user_id = ${userId}`;
  const offline = offlineStateOf(row);
  let status: VerificationStatus = row?.status ?? "unverified";
  if (offline === "EXPIRED") status = "expired";
  const approved = offline === "APPROVED_FOR_OFFLINE";
  return {
    available: !!provider,
    providerName: provider?.name ?? null,
    status,
    offline,
    approvedForOffline: approved,
    ageBand: approved || offline === "ADMIN_REVIEW" ? row?.age_band ?? null : null,
    verifiedAt: row?.verified_at?.toISOString() ?? null,
    expiresAt: row?.expires_at?.toISOString() ?? null,
    failureReason: row?.failure_reason ?? null,
    reviewReason: row && ["rejected", "retry_requested", "revoked"].includes(row.review_status) ? row.review_reason : null,
    canStart: !!provider && ["NOT_VERIFIED", "REJECTED", "EXPIRED"].includes(offline),
    message: provider ? null : UNAVAILABLE_MESSAGE,
  };
}

async function logEvent(tx: Tx, userId: string, action: string, reason: string | null = null, actorId: string | null = null) {
  await tx`insert into public.verification_events (user_id, actor_id, action, reason) values (${userId}, ${actorId}, ${action}, ${reason})`;
}

/** Starts a provider session and returns the URL to send the member to. */
export async function startVerification(user: SessionUser): Promise<{ url: string }> {
  const provider = verificationProvider();
  if (!provider) throw new ApiError(503, "verification_unavailable", UNAVAILABLE_MESSAGE);
  if (user.needsGuardian) throw forbidden("Your parent or guardian needs to confirm your account before you can verify.");
  const session = randomToken(24);
  await asSystem(async (tx) => {
    const [cur] = await tx<{ status: VerificationStatus; expires_at: Date | null; review_status: ReviewStatus }[]>`
      select status, expires_at, review_status from public.participant_verifications where user_id = ${user.id} for update`;
    const state = offlineStateOf(cur);
    if (state === "REVOKED") throw forbidden("Your eligibility for offline activities was revoked. You can appeal under Trust & Safety.");
    if (state === "ADMIN_REVIEW" || state === "PROVIDER_VERIFIED") throw new ApiError(409, "in_review", "Your verification is already waiting for review.");
    if (state === "APPROVED_FOR_OFFLINE") throw new ApiError(409, "already_verified", "You're already approved for offline activities.");
    await tx`
      insert into public.participant_verifications (user_id, status, provider, provider_session, updated_at)
      values (${user.id}, 'pending', ${provider.id}, ${session}, now())
      on conflict (user_id) do update set status = 'pending', provider = excluded.provider,
        provider_session = excluded.provider_session, failure_reason = null, review_status = 'none', review_reason = null,
        reviewed_by = null, reviewed_at = null, submitted_at = null, updated_at = now()`;
    await logEvent(tx, user.id, "started", null, user.id);
    await audit(tx, user.id, "verification.start", { type: "user", id: user.id }, { provider: provider.id });
  });
  const url = new URL(provider.startUrl);
  url.searchParams.set("session", session);
  url.searchParams.set("return", `${env.appUrl}/safety`);
  return { url: url.toString() };
}

function verifySignature(secret: string, header: string | null, raw: string) {
  const parts = Object.fromEntries((header ?? "").split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > 300 || !/^[0-9a-f]{64}$/.test(parts.v1 ?? "")) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${raw}`).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(parts.v1, "hex"));
}

const AGE_BANDS: AgeBand[] = ["under_16", "16_17", "adult"];
const bandForAge = (age: number): AgeBand => (age >= 18 ? "adult" : age >= 16 ? "16_17" : "under_16");

/** Handles the provider callback. Returns the HTTP status to answer with. */
export async function handleVerificationWebhook(raw: string, signature: string | null): Promise<{ status: number; body: Record<string, unknown> }> {
  const provider = verificationProvider();
  if (!provider) return { status: 503, body: { error: "verification_unavailable" } };
  if (raw.length > 4096 || !verifySignature(provider.secret, signature, raw)) return { status: 401, body: { error: "invalid_signature" } };
  let data: { session?: unknown; outcome?: unknown; ageBand?: unknown; expiresAt?: unknown; reason?: unknown };
  try {
    data = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: "invalid_json" } };
  }
  if (typeof data.session !== "string" || data.session.length < 16 || data.session.length > 100) return { status: 400, body: { error: "invalid_session" } };
  if (data.outcome !== "verified" && data.outcome !== "rejected") return { status: 400, body: { error: "invalid_outcome" } };
  const band = AGE_BANDS.includes(data.ageBand as AgeBand) ? (data.ageBand as AgeBand) : null;
  if (data.outcome === "verified" && !band) return { status: 400, body: { error: "age_band_required" } };
  const expires = typeof data.expiresAt === "string" && !Number.isNaN(Date.parse(data.expiresAt)) ? new Date(data.expiresAt) : new Date(Date.now() + 365 * 86400_000);
  const providerReason = typeof data.reason === "string" ? data.reason.slice(0, 200) : null;

  return asSystem(async (tx) => {
    const [row] = await tx<{ user_id: string; status: VerificationStatus; age: number; needs_guardian: boolean }[]>`
      select v.user_id, v.status, m.age, m.needs_guardian
        from public.participant_verifications v join public.members m on m.id = v.user_id
       where v.provider_session = ${data.session as string} and v.provider = ${provider.id}
       for update of v`;
    if (!row) return { status: 404, body: { error: "unknown_session" } };
    if (row.status !== "pending") return { status: 200, body: { ok: true, unchanged: true } };

    // Age eligibility: the provider's age band must match the age on the account.
    let status: VerificationStatus = data.outcome === "verified" ? "verified" : "rejected";
    let reason: string | null = status === "rejected" ? providerReason ?? "The provider could not verify you." : null;
    if (status === "verified" && band !== bandForAge(row.age)) {
      status = "rejected";
      reason = "The verified age doesn't match the birth date on your account. Our team will look at it.";
      await tx`
        insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason, details, priority)
        values (null, 'user', ${row.user_id}, ${row.user_id}, 'underage', 'Participant verification: provider age band does not match the account birth date.', 1)`;
    }
    if (status === "verified" && row.needs_guardian) {
      status = "rejected";
      reason = "A parent or guardian must confirm your account first.";
    }
    await tx`
      update public.participant_verifications
         set status = ${status}, age_band = ${status === "verified" ? band : null}, failure_reason = ${reason},
             verified_at = ${status === "verified" ? new Date() : null}, expires_at = ${status === "verified" ? expires : null},
             provider_session = null, review_status = ${status === "verified" ? "pending" : "none"},
             submitted_at = ${status === "verified" ? new Date() : null}, updated_at = now()
       where user_id = ${row.user_id}`;
    // The provider confirmed identity and age: the owner still decides eligibility for offline activities.
    await logEvent(tx, row.user_id, status === "verified" ? "provider_verified" : "provider_rejected", reason);
    if (status === "verified") await tx`update public.users set age_verified = true where id = ${row.user_id}`;
    await audit(tx, null, `verification.${status}`, { type: "user", id: row.user_id }, { provider: provider.id });
    return { status: 200, body: { ok: true } };
  });
}

/**
 * Gate for offline activities (attending or organising). Requires a provider result the
 * owner approved, the right age band and, for members under 18, a guardian's consent to
 * offline activities. Always checked on the server.
 */
export async function assertVerifiedParticipant(tx: Tx, user: SessionUser, opts: { adultsOnly?: boolean; minorsOnly?: boolean; organiser?: boolean } = {}) {
  const state = await verificationState(tx, user.id);
  const who = opts.organiser ? "Organising offline activities" : "Offline activities";
  if (!state.available && !state.approvedForOffline) throw forbidden(UNAVAILABLE_MESSAGE);
  if (!state.approvedForOffline) {
    const why: Record<OfflineState, string> = {
      NOT_VERIFIED: `${who} need a verified identity. Verify once under Trust & Safety; the TOGETHER team then approves you.`,
      PENDING: "Your identity check hasn't finished yet.",
      PROVIDER_VERIFIED: "Your identity was verified and is waiting for approval by the TOGETHER team.",
      ADMIN_REVIEW: "Your identity was verified and is waiting for approval by the TOGETHER team.",
      APPROVED_FOR_OFFLINE: "",
      REJECTED: "Your verification wasn't approved. You can try again under Trust & Safety.",
      EXPIRED: "Your verification has expired. Verify again under Trust & Safety.",
      REVOKED: "Your eligibility for offline activities was revoked. You can appeal under Trust & Safety.",
    };
    throw forbidden(why[state.offline]);
  }
  if (opts.adultsOnly && state.ageBand !== "adult") throw forbidden("This activity is for verified adults only.");
  if (opts.minorsOnly && state.ageBand === "adult" && !opts.organiser) throw forbidden("This activity is for members under 18.");
  if (user.isMinor) {
    const [g] = await tx<{ ok: boolean }[]>`select guardian_offline_consent_at is not null as ok from public.users where id = ${user.id}`;
    if (!g?.ok) throw forbidden("A parent or guardian needs to allow offline activities first. Ask them under Trust & Safety.");
  }
}

/** Organisers can only require verification when members are actually able to verify. */
export function assertVerificationRequirable() {
  if (!verificationProvider()) {
    throw new ApiError(400, "verification_unavailable", "Participant verification isn't available on this TOGETHER server yet, so it can't be required.");
  }
}

/** The adult supervising a teen meetup: approved for offline activities and verified as an adult. */
export async function assertSupervisor(tx: Tx, userId: string) {
  const state = await verificationState(tx, userId);
  if (!state.approvedForOffline || state.ageBand !== "adult") {
    throw forbidden("The supervisor must be an adult approved for offline activities.");
  }
}
