import { handler } from "@/server/api";
import { idSchema } from "@/lib/validation";
import { ownScreenshot } from "@/server/feedback";

/** The member's own screenshot. Nobody else (apart from the team's separate console) can open it. */
export const GET = handler({ auth: "user" }, async ({ user, db, params }) => {
  const id = idSchema.parse(params.id);
  const s = await db((tx) => ownScreenshot(tx, user, id));
  return new Response(new Uint8Array(s.data), {
    headers: { "Content-Type": s.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" },
  });
});
