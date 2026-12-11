// Minimal client for S3-compatible object storage (Neon Object Storage,
// Cloudflare R2, Backblaze B2, Supabase Storage, MinIO, AWS S3): PUT, GET
// (with byte ranges), HEAD and DELETE of single objects, signed with AWS
// Signature Version 4. Plain JavaScript on node:crypto and fetch, so both the
// app (src/server/storage.ts) and the deploy script (scripts/render-start.mjs)
// use the same code, without an SDK dependency.
//
// Credentials stay on the server: nothing here is sent to the browser, and
// objects are never public. Members get files only through /api/media/[id],
// which checks who may see them.
import crypto from "node:crypto";

export const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => crypto.createHmac("sha256", key).update(data, "utf8").digest();
/** RFC 3986 encoding, as Signature V4 requires ("/" is handled by the caller). */
const encode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Signs one request with AWS Signature Version 4 and returns the headers to
 * send (the given ones in lower case, plus x-amz-date, x-amz-content-sha256 and
 * authorization). The URL path must already be encoded (see S3Storage#url).
 */
export function signV4({ method, url, headers = {}, payloadHash, region, service = "s3", accessKeyId, secretAccessKey, date = new Date() }) {
  const u = new URL(url);
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const all = { host: u.host, "x-amz-date": amzDate, "x-amz-content-sha256": payloadHash };
  for (const [k, v] of Object.entries(headers)) all[k.toLowerCase()] = String(v).trim().replace(/\s+/g, " ");
  const names = Object.keys(all).sort();
  const signedHeaders = names.join(";");
  const query = [...u.searchParams]
    .map(([k, v]) => [encode(k), encode(v)])
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonical = [method, u.pathname || "/", query, names.map((n) => `${n}:${all[n]}\n`).join(""), signedHeaders, payloadHash].join("\n");
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service), "aws4_request");
  const signature = crypto.createHmac("sha256", key).update(toSign, "utf8").digest("hex");
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` };
}

/**
 * Reads the storage settings. The S3_* names win; the AWS_* names that some
 * providers print (e.g. Neon: AWS_ENDPOINT_URL_S3, AWS_REGION) work too.
 */
export function s3ConfigFromEnv(env = process.env) {
  return {
    endpoint: env.S3_ENDPOINT || env.AWS_ENDPOINT_URL_S3 || "",
    region: env.S3_REGION || env.AWS_REGION || "auto",
    bucket: env.S3_BUCKET || "",
    accessKeyId: env.S3_ACCESS_KEY_ID || env.AWS_ACCESS_KEY_ID || "",
    secretAccessKey: env.S3_SECRET_ACCESS_KEY || env.AWS_SECRET_ACCESS_KEY || "",
    prefix: (env.S3_PREFIX || "").replace(/^\/+/, ""),
    // Path-style (https://endpoint/bucket/key) works with every provider above;
    // S3_FORCE_PATH_STYLE=false uses https://bucket.endpoint/key instead.
    pathStyle: env.S3_FORCE_PATH_STYLE !== "false",
  };
}

export class S3Error extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = "S3Error";
    this.status = status;
    this.code = code;
  }
}

const RETRYABLE = new Set([500, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class S3Storage {
  constructor(config) {
    const missing = ["endpoint", "bucket", "accessKeyId", "secretAccessKey"].filter((k) => !config[k]);
    if (missing.length) throw new Error(`Object storage is not fully configured (missing ${missing.join(", ")}).`);
    const endpoint = new URL(config.endpoint);
    if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)) {
      throw new Error("S3_ENDPOINT must be an https:// address.");
    }
    this.config = { ...config, endpoint };
  }

  /** The object's address: every key segment encoded once, as Signature V4 expects. */
  url(key) {
    const { endpoint, bucket, prefix, pathStyle } = this.config;
    const u = new URL(endpoint.href);
    const segments = [...(pathStyle ? [bucket] : []), ...`${prefix}${key}`.split("/")].map(encode);
    if (!pathStyle) u.hostname = `${bucket}.${u.hostname}`;
    u.pathname = `${u.pathname.replace(/\/+$/, "")}/${segments.join("/")}`;
    u.search = "";
    return u;
  }

  /**
   * One signed request. The timeout covers the wait for the response headers
   * only, so a long video can keep streaming to a slow phone afterwards.
   */
  async request(method, key, { body, headers = {}, timeoutMs = 20_000, retries = 2 } = {}) {
    const url = this.url(key);
    const payloadHash = body ? sha256(body) : EMPTY_SHA256;
    for (let attempt = 0; ; attempt++) {
      const signed = signV4({ method, url, headers, payloadHash, region: this.config.region, accessKeyId: this.config.accessKeyId, secretAccessKey: this.config.secretAccessKey });
      delete signed.host; // fetch sets it from the URL (same value)
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(new Error(`object storage did not answer within ${timeoutMs / 1000} s`)), timeoutMs);
      let res;
      try {
        res = await fetch(url, { method, headers: signed, body, signal: ctrl.signal });
      } catch (e) {
        clearTimeout(timer);
        if (attempt < retries) {
          await sleep(300 * 2 ** attempt);
          continue;
        }
        throw new S3Error(`object storage unreachable: ${e?.cause?.code || e?.message || e}`, 0, "NetworkError");
      }
      clearTimeout(timer);
      if (RETRYABLE.has(res.status) && attempt < retries) {
        await res.body?.cancel().catch(() => {});
        await sleep(300 * 2 ** attempt);
        continue;
      }
      return res;
    }
  }

  async put(key, data, contentType = "application/octet-stream") {
    const res = await this.request("PUT", key, { body: data, headers: { "content-type": contentType }, timeoutMs: 120_000 });
    if (!res.ok) return this.#fail(res, "upload");
    await res.body?.cancel().catch(() => {});
  }

  /** The whole object, or null when it does not exist. */
  async get(key) {
    const res = await this.request("GET", key);
    if (res.status === 404) return null;
    if (!res.ok) return this.#fail(res, "download");
    return Buffer.from(await res.arrayBuffer());
  }

  /** The object's size in bytes, or null when it does not exist. */
  async size(key) {
    const res = await this.request("HEAD", key);
    if (res.status === 404) return null;
    if (!res.ok) return this.#fail(res, "lookup", true);
    const n = Number(res.headers.get("content-length"));
    return Number.isFinite(n) ? n : null;
  }

  /**
   * A stream of the object (or of bytes start..end, inclusive), or null when it
   * does not exist.
   */
  async stream(key, range) {
    const res = await this.request("GET", key, range ? { headers: { range: `bytes=${range.start}-${range.end}` } } : {});
    if (res.status === 404) return null;
    if (!res.ok) return this.#fail(res, "download");
    if (range && res.status !== 206) {
      // A server that ignores Range sends everything: never pass that off as the requested part.
      await res.body?.cancel().catch(() => {});
      throw new S3Error("object storage ignored the byte range", res.status, "RangeIgnored");
    }
    return res.body;
  }

  async delete(key) {
    const res = await this.request("DELETE", key);
    if (!res.ok && res.status !== 404) return this.#fail(res, "delete");
    await res.body?.cancel().catch(() => {});
  }

  async #fail(res, what, head = false) {
    const text = head ? "" : await res.text().catch(() => "");
    const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1] ?? `HTTP${res.status}`;
    throw new S3Error(`object storage ${what} failed: ${res.status} ${code}`, res.status, code);
  }

  /**
   * Writes, reads back and deletes a small object: proves the endpoint, bucket,
   * credentials and permissions before the app starts taking uploads.
   */
  async selfTest() {
    const key = `.together-check/${crypto.randomUUID()}.txt`;
    const body = Buffer.from(`TOGETHER storage check ${new Date().toISOString()}`);
    await this.put(key, body, "text/plain");
    const back = await this.get(key);
    if (!back || !back.equals(body)) throw new S3Error("object storage returned different bytes than were written", 0, "Mismatch");
    const part = await this.stream(key, { start: 0, end: 7 });
    const partBytes = Buffer.from(await new Response(part).arrayBuffer());
    if (!partBytes.equals(body.subarray(0, 8))) throw new S3Error("object storage returned the wrong byte range", 0, "RangeMismatch");
    await this.delete(key);
    if ((await this.size(key)) !== null) throw new S3Error("object storage did not delete the test object", 0, "DeleteFailed");
  }
}
