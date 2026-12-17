import type { NextConfig } from "next";
import path from "node:path";

/**
 * TOGETHER ADMIN runs as its own Next.js app (port 3100 locally) and uses the
 * packages installed in the parent folder (04_APP/node_modules), so the
 * workspace root is the parent. The Content Security Policy is set per request
 * in src/proxy.ts (it carries a nonce); everything else is static here.
 */
const root = path.resolve(process.cwd(), "..");
const https = (process.env.ADMIN_URL || "").startsWith("https://");

const nextConfig: NextConfig = {
  output: process.env.ADMIN_DESKTOP_BUILD === "1" ? "standalone" : undefined,
  poweredByHeader: false,
  reactStrictMode: true,
  turbopack: { root },
  outputFileTracingRoot: root,
  // Shared configuration is supplied at runtime, never copied from local secrets.
  outputFileTracingExcludes: {
    "/*": ["../.env*", "./.env*"],
    "next-server": ["../.env*", "./.env*"],
  },
  allowedDevOrigins: ["127.0.0.1"],
  serverExternalPackages: ["postgres", "stripe"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
          ...(https ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
        ],
      },
    ];
  },
};

export default nextConfig;
