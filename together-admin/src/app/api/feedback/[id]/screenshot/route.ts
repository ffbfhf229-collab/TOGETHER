import { imageResponse, ownerRoute, zUuid } from "@/server/http";
import { feedbackScreenshot } from "@/server/services/feedback";

export const GET = ownerRoute({}, async ({ params }) => imageResponse(await feedbackScreenshot(zUuid.parse(params.id))));
