import type { MetadataRoute } from "next";
import { env } from "@/server/env";

/**
 * Search engines may index the public pages only. Member areas need a sign-in
 * anyway, and member content (profiles, posts, chats) is never listed here.
 * APP_URL must be set before `next build` (it is baked into this file).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/download", "/signup", "/login", "/legal/"],
        disallow: [
          "/api/",
          "/admin",
          "/home",
          "/friends",
          "/chats",
          "/clubs",
          "/communities",
          "/events",
          "/create",
          "/post/",
          "/u/",
          "/profile",
          "/settings",
          "/notifications",
          "/premium",
          "/onboarding",
          "/guardian-consent",
          "/verify-email",
          "/reset-password",
          "/forgot-password",
          "/dashboard",
          "/discover",
          "/activities",
          "/assistant",
          "/questions",
          "/safety",
          "/shop",
          "/feedback",
        ],
      },
    ],
    sitemap: `${env.appUrl}/sitemap.xml`,
  };
}
