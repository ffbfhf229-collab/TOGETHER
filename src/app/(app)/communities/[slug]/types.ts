import type { Channel, CommunitySummary } from "@/lib/types";

export type CommunityDetail = CommunitySummary & { rules: string; createdAt: string; canRead: boolean; pendingRequests: number };
export type CommunityResponse = { community: CommunityDetail; channels: Channel[] };
export type CommunityMember = { id: string; nickname: string; avatarUrl: string | null; plan: "free" | "plus" | "master"; role: "owner" | "moderator" | "member"; status: string; mutedUntil: string | null; joinedAt: string };
