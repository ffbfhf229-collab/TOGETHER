import "server-only";
import fs from "node:fs";
import path from "node:path";

/**
 * Desktop app downloads for the Download page.
 *
 * A build is offered only when it really exists:
 *   • an installer that `npm run desktop:build:win|mac` published into
 *     public/downloads/desktop/ (listed in its releases.json, file present), or
 *   • an https address set in the environment for a hosted copy
 *     (DESKTOP_WINDOWS_URL, DESKTOP_MAC_ARM64_URL, DESKTOP_MAC_X64_URL), e.g.
 *     a GitHub release or a storage bucket.
 * Nothing is listed otherwise: no placeholder or "coming soon" download links.
 */
export type DesktopBuild = {
  url: string;
  file: string;
  /** Bytes, when known. */
  size: number | null;
  version: string | null;
  sha256: string | null;
  /** Code-signed (Authenticode on Windows, Developer ID on macOS). */
  signed: boolean;
  builtAt: string | null;
};
export type DesktopReleases = { windows: DesktopBuild | null; macArm64: DesktopBuild | null; macX64: DesktopBuild | null };

type ManifestEntry = { appUrl?: unknown; verified?: unknown; file?: unknown; size?: unknown; sha256?: unknown; version?: unknown; builtAt?: unknown; signed?: unknown };

const FOLDER = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "downloads", "desktop");
const KEYS = { windows: "DESKTOP_WINDOWS_URL", macArm64: "DESKTOP_MAC_ARM64_URL", macX64: "DESKTOP_MAC_X64_URL" } as const;
const SAFE_FILE = /^[A-Za-z0-9._-]+\.(exe|dmg)$/;

function readManifest(): Record<string, ManifestEntry> {
  try {
    const json = JSON.parse(fs.readFileSync(path.join(FOLDER, "releases.json"), "utf8"));
    return json && typeof json === "object" ? json : {};
  } catch {
    return {};
  }
}

function hostedUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

function entry(key: keyof DesktopReleases, manifest: Record<string, ManifestEntry>): DesktopBuild | null {
  const m = manifest[key];
  const file = typeof m?.file === "string" && SAFE_FILE.test(m.file) ? m.file : null;
  const meta = {
    size: typeof m?.size === "number" ? m.size : null,
    version: typeof m?.version === "string" ? m.version : null,
    sha256: typeof m?.sha256 === "string" && /^[a-f0-9]{64}$/.test(m.sha256) ? m.sha256 : null,
    signed: m?.signed === true,
    builtAt: typeof m?.builtAt === "string" ? m.builtAt : null,
  };

  const hosted = hostedUrl(process.env[KEYS[key]]);
  if (hosted) {
    const hostedFile = decodeURIComponent(new URL(hosted).pathname.split("/").pop() ?? "") || "TOGETHER";
    // Size, version and checksum only describe the hosted file if it's the same build.
    const same = file !== null && hostedFile === file;
    return same ? { url: hosted, file: hostedFile, ...meta } : { url: hosted, file: hostedFile, size: null, version: null, sha256: null, signed: false, builtAt: null };
  }
  // Legacy local/QA installers are never public download candidates.
  const releaseOrigin = manifest.release?.appUrl;
  if (!file || typeof releaseOrigin !== "string" || !hostedUrl(releaseOrigin) || manifest.release?.verified !== true) return null;
  try {
    const stat = fs.statSync(path.join(FOLDER, file));
    if (!stat.isFile() || stat.size === 0) return null;
    return { url: `/downloads/desktop/${encodeURIComponent(file)}`, file, ...meta, size: stat.size };
  } catch {
    return null; // listed but not there (e.g. a fresh deploy without the build): don't offer it
  }
}

export function desktopReleases(): DesktopReleases {
  const manifest = readManifest();
  return { windows: entry("windows", manifest), macArm64: entry("macArm64", manifest), macX64: entry("macX64", manifest) };
}
