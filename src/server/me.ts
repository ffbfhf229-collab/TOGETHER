import "server-only";
import type { SessionUser } from "./auth";
import { mediaUrl } from "./storage";
import type { Me } from "@/lib/types";

/** The signed-in member as the browser sees them. */
export function toMe(user: SessionUser): Me {
  return {
    id: user.id,
    email: user.email,
    nickname: user.nickname,
    displayName: user.displayName,
    avatarUrl: mediaUrl(user.avatarId),
    role: user.role,
    plan: user.plan,
    status: user.status,
    suspendedUntil: user.suspendedUntil,
    isMinor: user.isMinor,
    age: user.age,
    needsGuardian: user.needsGuardian,
    emailVerified: user.emailVerified,
    onboarded: user.onboarded,
  };
}
