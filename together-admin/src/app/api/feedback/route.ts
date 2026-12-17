import { ownerRoute } from "@/server/http";
import { feedbackQuery, listFeedback } from "@/server/services/feedback";

export const GET = ownerRoute({ query: feedbackQuery }, async ({ query }) => listFeedback(query));
