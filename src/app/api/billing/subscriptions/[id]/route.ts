import { z } from "zod";
import { handler } from "@/server/api";
import { setCancelAtPeriodEnd } from "@/server/billing";

const schema = z.object({ action: z.enum(["cancel", "resume"]) });

export const PATCH = handler({ auth: "user", body: schema }, async ({ user, body, params }) => {
  const { id } = (await params) as { id: string };
  await setCancelAtPeriodEnd(user, id, body.action === "cancel");
  return { ok: true };
});
