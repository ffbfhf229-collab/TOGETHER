import { ownerRoute, zUuid } from "@/server/http";
import { userProfile } from "@/server/services/users";

export const GET = ownerRoute({}, async ({ params }) => userProfile(zUuid.parse(params.id)));
