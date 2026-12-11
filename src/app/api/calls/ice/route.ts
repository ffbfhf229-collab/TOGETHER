import crypto from "node:crypto";
import { handler } from "@/server/api";
import { env } from "@/server/env";

type IceServer = { urls: string[]; username?: string; credential?: string };

/**
 * ICE servers for calls and voice rooms. TURN uses the coturn REST scheme
 * ("use-auth-secret"): a username that expires in an hour, signed with
 * TURN_SECRET. Without STUN/TURN, calls still work on the same network.
 */
export const GET = handler({ auth: "member" }, async ({ user }) => {
  const iceServers: IceServer[] = [];
  if (env.rtc.stunUrls.length) iceServers.push({ urls: env.rtc.stunUrls });
  const relay = env.rtc.turnUrls.length > 0 && !!env.rtc.turnSecret;
  if (relay) {
    const username = `${Math.floor(Date.now() / 1000) + 3600}:${user.id}`;
    const credential = crypto.createHmac("sha1", env.rtc.turnSecret).update(username).digest("base64");
    iceServers.push({ urls: env.rtc.turnUrls, username, credential });
  }
  return { iceServers, relay };
});
