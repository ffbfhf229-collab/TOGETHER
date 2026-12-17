import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import sharp from "sharp";
import { env } from "./env";
import { badRequest } from "./errors";
import { encrypt, decrypt } from "./crypto";
import type { Tx } from "./db";
import { S3Storage, s3ConfigFromEnv } from "./s3.mjs";
import { CloudinaryStorage } from './cloudinary.mjs';
import { UPLOAD_LIMITS } from "@/lib/constants";

// Small hosts (e.g. 512 MB on Render's free plan): no libvips cache, one image at a time.
if (process.env.LOW_MEMORY_MODE === "1") {
  sharp.cache(false);
  sharp.concurrency(1);
}

/**
 * Where the bytes live. STORAGE_DRIVER=local (default): DATA_DIR/storage on this
 * computer. STORAGE_DRIVER=s3: an S3-compatible bucket (needed on hosts whose
 * disk is temporary, such as Render). Either way files are only reachable
 * through /api/media/[id], which checks access.
 */
let bucket: S3Storage | CloudinaryStorage | null = null;
function objectStore(): S3Storage | CloudinaryStorage | null {
  if (!['s3', 'cloudinary'].includes(process.env.STORAGE_DRIVER || '')) return null;
  bucket ??= process.env.STORAGE_DRIVER === 'cloudinary' ? new CloudinaryStorage() : new S3Storage(s3ConfigFromEnv());
  return bucket;
}

function localPath(key: string) {
  const full = path.join(env.storageDir, key);
  if (!full.startsWith(env.storageDir + path.sep)) throw new Error("invalid key");
  return full;
}

async function writeObject(key: string, data: Buffer, contentType: string) {
  const store = objectStore();
  if (store) return store.put(key, data, contentType);
  const full = localPath(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, data, { flag: "wx" });
}

/**
 * File uploads. Every file is identified by its bytes (magic numbers), never by
 * the name or the browser's claimed type. Images are decoded and re-encoded
 * (which removes EXIF/GPS metadata and anything hidden in the file); videos
 * have their GPS atoms blanked; verification documents are encrypted at rest
 * and stored outside any public folder.
 */

export type Purpose =
  | "avatar" | "cover" | "post" | "message" | "voice" | "club_logo" | "club_cover" | "club_photo" | "community_avatar" | "event_cover" | "verification";

const IMAGE_ONLY: Purpose[] = ["avatar", "cover", "club_logo", "club_cover", "club_photo", "community_avatar", "event_cover", "message"];

type Sniffed = { kind: "image" | "video" | "audio" | "document"; mime: string; ext: string };

/**
 * Voice messages recorded in the browser: WebM/Opus (Chrome, Firefox, Edge),
 * MP4/AAC (Safari) or Ogg/Opus. Files that contain a video track are refused.
 */
function sniffVoice(b: Buffer): Sniffed | null {
  const head = b.subarray(0, Math.min(b.length, 256 * 1024));
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    if (["V_VP8", "V_VP9", "V_AV1", "V_MPEG4", "V_MPEGH"].some((c) => head.includes(Buffer.from(c, "ascii")))) return null;
    return { kind: "audio", mime: "audio/webm", ext: "webm" };
  }
  if (b.toString("ascii", 0, 4) === "OggS") return { kind: "audio", mime: "audio/ogg", ext: "ogg" };
  if (b.toString("ascii", 4, 8) === "ftyp") {
    if (head.includes(Buffer.from("vide", "ascii"))) return null;
    return { kind: "audio", mime: "audio/mp4", ext: "m4a" };
  }
  return null;
}

export function sniff(buf: Buffer): Sniffed | null {
  const b = buf;
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: "image", mime: "image/png", ext: "png" };
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return { kind: "image", mime: "image/webp", ext: "webp" };
  if (b.toString("ascii", 0, 6) === "GIF87a" || b.toString("ascii", 0, 6) === "GIF89a") return { kind: "image", mime: "image/gif", ext: "gif" };
  if (b.toString("ascii", 4, 8) === "ftyp") {
    const brand = b.toString("ascii", 8, 12);
    if (/^(heic|heix|hevc|mif1|msf1|avif)$/.test(brand)) return { kind: "image", mime: brand === "avif" ? "image/avif" : "image/heic", ext: brand === "avif" ? "avif" : "heic" };
    if (brand === "qt  ") return { kind: "video", mime: "video/quicktime", ext: "mov" };
    return { kind: "video", mime: "video/mp4", ext: "mp4" };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: "video", mime: "video/webm", ext: "webm" };
  if (b.toString("ascii", 0, 5) === "%PDF-") return { kind: "document", mime: "application/pdf", ext: "pdf" };
  return null;
}

/** Blanks QuickTime/MP4 location atoms (©xyz) so videos don't leak where they were filmed. */
function stripVideoLocation(buf: Buffer) {
  const marker = Buffer.from([0xa9, 0x78, 0x79, 0x7a]);
  let i = buf.indexOf(marker);
  while (i !== -1) {
    const size = buf.readUInt32BE(i - 4);
    if (size > 8 && size < 512 && i - 4 + size <= buf.length) buf.fill(0x20, i + 4, i - 4 + size);
    i = buf.indexOf(marker, i + 4);
  }
  const loci = Buffer.from("loci", "ascii");
  i = buf.indexOf(loci);
  while (i !== -1) {
    const size = buf.readUInt32BE(i - 4);
    if (size > 8 && size < 1024 && i - 4 + size <= buf.length) buf.fill(0, i + 4, i - 4 + size);
    i = buf.indexOf(loci, i + 4);
  }
}

const IMAGE_SIZES: Record<Purpose, { w: number; h: number; fit: "inside" | "cover" }> = {
  avatar: { w: 512, h: 512, fit: "cover" },
  community_avatar: { w: 512, h: 512, fit: "cover" },
  club_logo: { w: 512, h: 512, fit: "cover" },
  cover: { w: 1800, h: 900, fit: "inside" },
  club_cover: { w: 1800, h: 900, fit: "inside" },
  event_cover: { w: 1800, h: 1200, fit: "inside" },
  post: { w: 2048, h: 2048, fit: "inside" },
  message: { w: 1600, h: 1600, fit: "inside" },
  voice: { w: 1, h: 1, fit: "inside" },
  club_photo: { w: 2048, h: 2048, fit: "inside" },
  verification: { w: 2400, h: 2400, fit: "inside" },
};

export type StoredMedia = { id: string; kind: string; mime: string; width: number | null; height: number | null; size: number };

export async function saveUpload(tx: Tx, file: File, purpose: Purpose, ownerId: string, opts: { durationMs?: number | null } = {}): Promise<StoredMedia> {
  if (!(file instanceof File) || file.size === 0) throw badRequest("Choose a file to upload.");
  const maxAny = Math.max(UPLOAD_LIMITS.image, UPLOAD_LIMITS.video, UPLOAD_LIMITS.document);
  if (file.size > maxAny) throw badRequest("This file is too large.");
  const input = Buffer.from(await file.arrayBuffer());
  const type = purpose === "voice" ? sniffVoice(input) : sniff(input);
  if (!type) {
    throw badRequest(purpose === "voice" ? "This recording could not be read. Try again." : "This file type is not supported. Use JPG, PNG, WebP, GIF, MP4, WebM, MOV or PDF.");
  }

  if (purpose === "verification") {
    if (type.kind === "video") throw badRequest("Upload a PDF or a photo of the document.");
  } else if (IMAGE_ONLY.includes(purpose) && type.kind !== "image") {
    throw badRequest("Please upload an image (JPG, PNG, WebP or GIF).");
  } else if (purpose === "post" && type.kind === "document") {
    throw badRequest("Posts can contain photos or videos.");
  }
  if (input.length > UPLOAD_LIMITS[type.kind]) {
    throw badRequest(`This ${type.kind} is too large (max ${Math.round(UPLOAD_LIMITS[type.kind] / 1024 / 1024)} MB).`);
  }

  let out = input;
  let mime = type.mime;
  let ext = type.ext;
  let width: number | null = null;
  let height: number | null = null;

  if (type.kind === "image") {
    const size = IMAGE_SIZES[purpose];
    try {
      const animated = type.mime === "image/gif" && purpose !== "verification";
      const img = sharp(input, { failOn: "error", limitInputPixels: 60_000_000, animated }).rotate();
      const result = await img
        .resize({ width: size.w, height: size.h, fit: size.fit, withoutEnlargement: true })
        .webp({ quality: purpose === "verification" ? 90 : 82, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      out = result.data;
      width = result.info.width;
      height = animated && result.info.pageHeight ? result.info.pageHeight : result.info.height;
      mime = "image/webp";
      ext = "webp";
    } catch {
      throw badRequest("This image could not be read. Try a different file.");
    }
  } else if (type.kind === "video") {
    stripVideoLocation(out);
  }

  const id = crypto.randomUUID();
  const now = new Date();
  const dir = purpose === "verification" ? "private" : `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const encrypted = purpose === "verification";
  if (process.env.STORAGE_DRIVER === 'cloudinary' && out.length > 10 * 1024 * 1024) {
    throw badRequest('This server accepts media up to 10 MB per file. Compress the file and try again.');
  }
  const key = `${dir}/${id}.${encrypted ? "bin" : ext}`;
  await writeObject(key, encrypted ? encrypt(out) : out, encrypted ? "application/octet-stream" : mime);
  const duration = type.kind === "audio" && opts.durationMs ? Math.max(0, Math.min(600_000, Math.round(opts.durationMs))) : null;

  try {
    await tx`
      insert into public.media (id, owner_id, purpose, kind, mime, size_bytes, width, height, storage_key, encrypted, is_private, duration_ms)
      values (${id}, ${ownerId}, ${purpose}, ${type.kind}, ${mime}, ${out.length}, ${width}, ${height}, ${key}, ${encrypted}, ${encrypted}, ${duration})`;
  } catch (e) {
    await deleteStored([key]);
    throw e;
  }
  return { id, kind: type.kind, mime, width, height, size: out.length };
}

export async function readStored(key: string, encrypted: boolean): Promise<Buffer> {
  const store = objectStore();
  const data = store ? await store.get(key) : await fs.readFile(localPath(key));
  if (!data) throw new Error(`stored file missing: ${key}`);
  return encrypted ? decrypt(data) : data;
}

/** Size in bytes of a stored file, or null when it is missing. */
export async function storedSize(key: string): Promise<number | null> {
  const store = objectStore();
  if (store) return store.size(key);
  try {
    const st = await fs.stat(localPath(key));
    return st.isFile() ? st.size : null;
  } catch {
    return null;
  }
}

/** The stored file (or bytes start..end, inclusive) as a stream, or null when it is missing. */
export async function streamStored(key: string, range?: { start: number; end: number }): Promise<ReadableStream | null> {
  const store = objectStore();
  if (store) return store.stream(key, range);
  try {
    const handle = await fs.open(localPath(key));
    return Readable.toWeb(handle.createReadStream(range ? { start: range.start, end: range.end } : {})) as ReadableStream;
  } catch {
    return null;
  }
}

export async function deleteStored(keys: string[]) {
  const store = objectStore();
  // A few at a time: deleting an account can remove hundreds of files.
  for (let i = 0; i < keys.length; i += 8) {
    await Promise.all(
      keys.slice(i, i + 8).map((k) =>
        (store ? store.delete(k) : fs.rm(localPath(k), { force: true })).catch((e) => {
          console.error(`[storage] could not delete ${k}: ${e instanceof Error ? e.message : e}`);
        }),
      ),
    );
  }
}

export const mediaUrl = (id: string | null | undefined) => (id ? `/api/media/${id}` : null);
