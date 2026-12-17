import { ownerRoute } from "@/server/http";
import { announcementBody, createAnnouncement, listAnnouncements } from "@/server/services/platform";

export const GET = ownerRoute({}, async () => ({ items: await listAnnouncements() }));
export const POST = ownerRoute({ body: announcementBody, limit: 30 }, async ({ body, adminId, ip }) => createAnnouncement(body, { adminId, ip }));
