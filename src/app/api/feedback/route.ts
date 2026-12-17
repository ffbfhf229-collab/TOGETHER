import { handler } from "@/server/api";
import { feedbackSchema } from "@/lib/validation";
import { listFeedback, readScreenshot, submitFeedback } from "@/server/feedback";
import { badRequest } from "@/server/errors";

/** The member's own feedback with its status and the team's answers. */
export const GET = handler({ auth: "user" }, async ({ user, db, query }) => db((tx) => listFeedback(tx, user, { before: query.get("cursor") })));

/** Sends feedback (multipart/form-data, with an optional `screenshot`). */
export const POST = handler({ auth: "user", limit: ["feedback", "feedbackDay"] }, async ({ req, user, db }) => {
  if (Number(req.headers.get("content-length") ?? 0) > 10 * 1024 * 1024) throw badRequest("The screenshot is too large (max 8 MB).");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest("Send the feedback as multipart/form-data.");
  }
  const text = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const input = feedbackSchema.parse({ category: text("category"), title: text("title"), description: text("description"), page: text("page") });
  const file = form.get("screenshot");
  const screenshot = file instanceof File && file.size > 0 ? await readScreenshot(file) : null;
  return { item: await db((tx) => submitFeedback(tx, user, input, screenshot, req.headers.get("user-agent") ?? "")) };
});
