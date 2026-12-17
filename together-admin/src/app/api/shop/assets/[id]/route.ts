import { imageResponse, ownerRoute, zUuid } from "@/server/http";
import { readAsset } from "@/server/services/shop";

export const GET = ownerRoute({}, async ({ params }) => imageResponse(await readAsset(zUuid.parse(params.id))));
