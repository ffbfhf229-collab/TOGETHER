import { desktopReleases } from "@/server/releases";

// Which desktop builds can be downloaded (the Download page and the desktop
// app's "Check for updates" read this). Only builds that exist are listed.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(desktopReleases(), { headers: { "Cache-Control": "no-store" } });
}
