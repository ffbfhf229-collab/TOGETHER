import { ownerRoute, zUuid } from "@/server/http";
import { announcementAction, changeAnnouncement } from "@/server/services/platform";

/** Publish, unpublish or archive. Announcements are never deleted. */
export const POST = ownerRoute({ body: announcementAction, limit: 60 }, async ({ params, body, adminId, ip }) => changeAnnouncement(zUuid.parse(params.id), body, { adminId, ip }));
