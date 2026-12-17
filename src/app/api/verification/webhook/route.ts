import type { NextRequest } from "next/server";
import { handleVerificationWebhook } from "@/server/verification";
import { rateLimit } from "@/server/rate-limit";
import { clientIp, errorResponse } from "@/server/api";
import { hmac } from "@/server/crypto";

/** Signed server-to-server callback from the verification provider (see server/verification.ts). */
export async function POST(req: NextRequest) {
  try {
    await rateLimit("general", `verification-webhook:${hmac(clientIp(req)).slice(0, 24)}`);
    const raw = await req.text();
    const result = await handleVerificationWebhook(raw, req.headers.get("x-together-signature"));
    return Response.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e, req);
  }
}
