import type { NextRequest } from "next/server";
import { stripe, handleStripeEvent, billingConfigured } from "@/server/billing";
import { env } from "@/server/env";

/**
 * Stripe → TOGETHER. The signature is checked against the raw body with
 * STRIPE_WEBHOOK_SECRET, so nobody else can fake a payment.
 */
export async function POST(req: NextRequest) {
  if (!billingConfigured() || !env.stripe.webhookSecret) {
    return Response.json({ error: "Stripe webhooks are not configured on this server." }, { status: 503 });
  }
  const signature = req.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "Missing signature." }, { status: 400 });
  const raw = await req.text();
  let event;
  try {
    event = stripe().webhooks.constructEvent(raw, signature, env.stripe.webhookSecret);
  } catch (e) {
    console.warn("[stripe] webhook signature check failed:", (e as Error).message);
    return Response.json({ error: "Invalid signature." }, { status: 400 });
  }
  try {
    const result = await handleStripeEvent(event);
    return Response.json({ received: true, ...result });
  } catch (e) {
    console.error(`[stripe] failed to process ${event.type} ${event.id}:`, e);
    // 500 makes Stripe retry later.
    return Response.json({ error: "Processing failed." }, { status: 500 });
  }
}
