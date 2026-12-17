import { ownerRoute } from "@/server/http";
import { listUsers, userListQuery } from "@/server/services/users";

export const GET = ownerRoute({ query: userListQuery }, async ({ query }) => listUsers(query));
