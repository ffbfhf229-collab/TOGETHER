import { APP_NAME } from "@/lib/constants";
import { APP_ICON_KEYS, type AppIcon } from "@/lib/preferences";

/**
 * Web app manifest. The icon follows Settings → Appearance → App icon
 * (?icon=…): browsers read it when TOGETHER is installed, so the chosen icon
 * is the one the installed app gets. Operating systems don't let a web app
 * change the icon of an app that is already installed.
 */
export function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("icon");
  const icon: AppIcon = raw && (APP_ICON_KEYS as string[]).includes(raw) ? (raw as AppIcon) : "original";
  const manifest = {
    name: APP_NAME,
    short_name: APP_NAME,
    description: "Find friends, teammates, verified clubs, communities and events near you.",
    id: "/home",
    start_url: "/home",
    scope: "/",
    display: "standalone",
    background_color: "#5a14fb",
    theme_color: "#5a14fb",
    icons: [
      { src: `/icons/app-${icon}-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: `/icons/app-${icon}.svg`, sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: `/icons/app-${icon}-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/icons/app-${icon}-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" },
  });
}
