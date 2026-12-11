import type { MetadataRoute } from "next";
import { env } from "@/server/env";

/** Public pages only. No member data is ever published in the sitemap. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = env.appUrl;
  const page = (path: string, priority: number, changeFrequency: "weekly" | "monthly" | "yearly"): MetadataRoute.Sitemap[number] => ({
    url: `${base}${path}`,
    changeFrequency,
    priority,
  });
  return [
    page("/", 1, "weekly"),
    page("/download", 0.8, "monthly"),
    page("/signup", 0.7, "monthly"),
    page("/login", 0.4, "yearly"),
    page("/legal/guidelines", 0.4, "monthly"),
    page("/legal/privacy", 0.3, "monthly"),
    page("/legal/terms", 0.3, "monthly"),
    page("/legal/imprint", 0.2, "yearly"),
    page("/legal/credits", 0.1, "yearly"),
  ];
}
