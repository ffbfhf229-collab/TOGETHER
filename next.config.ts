import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";
const https = !dev && (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "").startsWith("https://");

/**
 * Content Security Policy. Everything (fonts, media, API, realtime stream) is
 * served by this app itself; Stripe Checkout and the billing portal are full
 * page redirects, so no third-party origin is needed. Next.js injects inline
 * bootstrap scripts, hence 'unsafe-inline' for scripts; development additionally
 * needs eval and the hot-reload websocket.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "font-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

/**
 * Identifies this build, so open pages can tell when a newer one has been
 * deployed (/api/version, "A new version is available" in components/install.tsx).
 * Set TOGETHER_BUILD (e.g. a release number or commit) to choose it yourself.
 */
const build = process.env.TOGETHER_BUILD || new Date().toISOString();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Keep one-time authentication links out of Next dev request logs.
  logging: { incomingRequests: { ignore: [/[?&](?:token|oobCode|key|api_?key|(?:new|current)?password|access_token|id_token|refresh_token)=/i] } },
  env: { TOGETHER_BUILD: build },
  // Development only: also serve the dev server on the loopback IP (handy for testing a second signed-in account).
  allowedDevOrigins: ["127.0.0.1"],
  // Native/stream-heavy server libraries stay outside the bundle.
  serverExternalPackages: ["postgres", "nodemailer", "sharp"],
  async headers() {
    return [
      {
        // The service worker must always be re-checked so updates reach members quickly.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          // Calls and voice rooms need camera/microphone; the distance filter needs location.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()" },
          // HTTPS only once the site runs on https (APP_URL at build time); never on localhost.
          ...(https ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
        ],
      },
    ];
  },
};

export default nextConfig;
