import { handler } from "@/server/api";
import { saveUpload, mediaUrl, type Purpose } from "@/server/storage";
import { badRequest, forbidden } from "@/server/errors";
import { hasProfileExtras } from "@/lib/constants";

const PURPOSES: Purpose[] = ["avatar", "cover", "post", "message", "voice", "club_logo", "club_cover", "club_photo", "community_avatar", "event_cover", "verification"];

export const POST = handler({ auth: "user", limit: "upload" }, async ({ req, user, db }) => {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > 52 * 1024 * 1024) throw badRequest("This file is too large (max 50 MB).");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest("Upload a file using multipart/form-data.");
  }
  const purpose = String(form.get("purpose") ?? "") as Purpose;
  if (!PURPOSES.includes(purpose)) throw badRequest("Unknown upload purpose.");
  if (purpose !== "avatar" && !user.onboarded) throw forbidden("Finish setting up your profile first.");
  if (purpose === "cover" && !hasProfileExtras(user.plan)) throw forbidden("Profile covers are a TOGETHER PREMIUM feature.");
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Choose a file to upload.");
  const durationMs = Number(form.get("durationMs") ?? 0) || null;
  const media = await db((tx) => saveUpload(tx, file, purpose, user.id, { durationMs }));
  return { media: { ...media, url: mediaUrl(media.id) } };
});
