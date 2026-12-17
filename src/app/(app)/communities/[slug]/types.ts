import type { Channel, CommunitySummary } from "@/lib/types";
import type { Plan } from "@/lib/constants";

export type CommunityDetail = CommunitySummary & { rules: string; createdAt: string; canRead: boolean; pendingRequests: number };
export type CommunityResponse = { community: CommunityDetail; channels: Channel[] };
export type CommunityMember = { id: string; nickname: string; avatarUrl: string | null; plan: Plan; role: "owner" | "moderator" | "member"; status: string; mutedUntil: string | null; joinedAt: string };
