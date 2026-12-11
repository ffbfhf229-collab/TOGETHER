// A small S3-compatible server for tests (path-style, PUT/GET/HEAD/DELETE,
// byte ranges). Unlike a plain mock it CHECKS every request's Signature V4,
// date and payload hash, and refuses anything else with S3-style XML errors,
// so a wrongly wired client fails here as it would against a real provider.
//
//   import { startFakeS3 } from "./support/fake-s3.mjs"   (in-process, for tests)
//   node tests/support/fake-s3.mjs --port 9100 --dir <folder>
//        (standalone; FAKE_S3_KEY, FAKE_S3_SECRET, FAKE_S3_BUCKET from the environment;
//         with --dir the objects survive a restart of the app)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { signV4 } from "../../src/server/s3.mjs";

const xmlError = (res, status, code, message) => {
  res.writeHead(status, { "Content-Type": "application/xml" });
  res.end(`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${message}</Message></Error>`);
};

export function startFakeS3({ accessKeyId, secretAccessKey, bucket, region = "auto", dir = null, port = 0 }) {
  const objects = new Map(); // key -> { body, type }
  const stats = { requests: 0, rejected: 0, put: 0, get: 0, head: 0, del: 0, ranged: 0 };
  const file = (key) => path.join(dir, Buffer.from(key).toString("base64url"));
  const load = (key) => {
    if (!dir) return objects.get(key) ?? null;
    try {
      return { body: fs.readFileSync(file(key)), type: fs.readFileSync(file(key) + ".type", "utf8") };
    } catch {
      return null;
    }
  };
  const save = (key, obj) => {
    if (!dir) return void objects.set(key, obj);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file(key), obj.body);
    fs.writeFileSync(file(key) + ".type", obj.type);
  };
  const remove = (key) => {
    if (!dir) return void objects.delete(key);
    fs.rmSync(file(key), { force: true });
    fs.rmSync(file(key) + ".type", { force: true });
  };

  const server = http.createServer(async (req, res) => {
    stats.requests++;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);

    // ── Signature V4 check ──
    const auth = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([a-z0-9;-]+), ?Signature=([0-9a-f]{64})$/.exec(req.headers.authorization ?? "");
    const amzDate = String(req.headers["x-amz-date"] ?? "");
    const payloadHash = String(req.headers["x-amz-content-sha256"] ?? "");
    const reject = (code, msg) => {
      stats.rejected++;
      xmlError(res, 403, code, msg);
    };
    if (!auth) return reject("AccessDenied", "missing or malformed Authorization");
    const [, keyId, day, reqRegion, signedNames, signature] = auth;
    if (keyId !== accessKeyId) return reject("InvalidAccessKeyId", "unknown access key");
    if (reqRegion !== region && region !== "*") return reject("AuthorizationHeaderMalformed", `region must be ${region}`);
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(amzDate);
    if (!m || amzDate.slice(0, 8) !== day) return reject("AccessDenied", "bad x-amz-date");
    const when = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    if (Math.abs(Date.now() - when.getTime()) > 15 * 60_000) return reject("RequestTimeTooSkewed", "clock skew");
    const actual = crypto.createHash("sha256").update(body).digest("hex");
    if (payloadHash !== "UNSIGNED-PAYLOAD" && payloadHash !== actual) return reject("XAmzContentSHA256Mismatch", "payload hash mismatch");
    const names = signedNames.split(";");
    for (const required of ["host", "x-amz-date", "x-amz-content-sha256"]) if (!names.includes(required)) return reject("AccessDenied", `${required} not signed`);
    const extra = Object.fromEntries(names.filter((n) => !["host", "x-amz-date", "x-amz-content-sha256"].includes(n)).map((n) => [n, String(req.headers[n] ?? "")]));
    const expected = signV4({ method: req.method, url: `http://${req.headers.host}${req.url}`, headers: extra, payloadHash, region: reqRegion, accessKeyId, secretAccessKey, date: when });
    const want = /Signature=([0-9a-f]{64})/.exec(expected.authorization)[1];
    if (!crypto.timingSafeEqual(Buffer.from(want), Buffer.from(signature))) return reject("SignatureDoesNotMatch", "signature mismatch");

    // ── Object operations (path-style: /bucket/key) ──
    const url = new URL(req.url, "http://x");
    const parts = url.pathname.split("/").slice(1).map(decodeURIComponent);
    if (parts[0] !== bucket) return xmlError(res, 404, "NoSuchBucket", "no such bucket");
    const key = parts.slice(1).join("/");
    if (!key) return xmlError(res, 400, "InvalidRequest", "object key required");

    if (req.method === "PUT") {
      stats.put++;
      save(key, { body, type: String(req.headers["content-type"] ?? "application/octet-stream") });
      res.writeHead(200, { ETag: `"${crypto.createHash("md5").update(body).digest("hex")}"` });
      return res.end();
    }
    if (req.method === "DELETE") {
      stats.del++;
      remove(key);
      res.writeHead(204);
      return res.end();
    }
    const obj = load(key);
    if (req.method === "HEAD") {
      stats.head++;
      if (!obj) {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, { "Content-Length": obj.body.length, "Content-Type": obj.type, "Accept-Ranges": "bytes" });
      return res.end();
    }
    if (req.method === "GET") {
      stats.get++;
      if (!obj) return xmlError(res, 404, "NoSuchKey", "The specified key does not exist.");
      const range = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ""));
      if (range) {
        stats.ranged++;
        const start = Number(range[1]);
        const end = Math.min(Number(range[2]), obj.body.length - 1);
        if (start > end) return xmlError(res, 416, "InvalidRange", "range not satisfiable");
        res.writeHead(206, { "Content-Type": obj.type, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${obj.body.length}` });
        return res.end(obj.body.subarray(start, end + 1));
      }
      res.writeHead(200, { "Content-Type": obj.type, "Content-Length": obj.body.length });
      return res.end(obj.body);
    }
    xmlError(res, 405, "MethodNotAllowed", "method not allowed");
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: actualPort } = server.address();
      resolve({
        endpoint: `http://127.0.0.1:${actualPort}`,
        stats,
        count: () => (dir ? (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => !f.endsWith(".type")).length : 0) : objects.size),
        has: (key) => load(key) !== null,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

// Standalone mode.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const s = await startFakeS3({
    accessKeyId: process.env.FAKE_S3_KEY || "test-key",
    secretAccessKey: process.env.FAKE_S3_SECRET || "test-secret",
    bucket: process.env.FAKE_S3_BUCKET || "together-test",
    region: process.env.FAKE_S3_REGION || "auto",
    dir: arg("--dir") ?? null,
    port: Number(arg("--port") ?? 9100),
  });
  console.log(`fake S3 listening on ${s.endpoint}`);
  setInterval(() => console.log(`fake S3 stats ${JSON.stringify(s.stats)}`), 60_000).unref?.();
  process.on("SIGINT", () => process.exit(0));
  process.on("SIGTERM", () => process.exit(0));
}
