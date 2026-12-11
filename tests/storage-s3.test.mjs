#!/usr/bin/env node
// Tests the S3-compatible storage client (src/server/s3.mjs):
//   1. Signature V4 against the worked examples AWS publishes in the S3 API
//      reference ("Signature Calculations for the Authorization Header"), so the
//      signing is checked against an independent source;
//   2. upload, download, size, byte ranges, delete and the deploy self-test
//      against tests/support/fake-s3.mjs, which verifies every signature;
//   3. wrong credentials, wrong bucket and missing objects fail the right way.
// Needs no network and no account.   npm run test:storage
import crypto from "node:crypto";
import { signV4, EMPTY_SHA256, S3Storage, S3Error, s3ConfigFromEnv } from "../src/server/s3.mjs";
import { startFakeS3 } from "./support/fake-s3.mjs";

let pass = 0;
let fail = 0;
async function step(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } catch (e) {
    fail++;
    console.log(`  \x1b[31m✗ ${name}\x1b[0m\n      ${e?.message ?? e}`);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

console.log("\nSignature V4 (AWS published examples)");
const aws = { region: "us-east-1", accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", date: new Date("2013-05-24T00:00:00Z") };
const sigOf = (h) => /Signature=([0-9a-f]+)/.exec(h.authorization)[1];
const vectors = [
  ["GET object with a byte range", { method: "GET", url: "https://examplebucket.s3.amazonaws.com/test.txt", headers: { Range: "bytes=0-9" }, payloadHash: EMPTY_SHA256 }, "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"],
  ["PUT object", { method: "PUT", url: "https://examplebucket.s3.amazonaws.com/test%24file.text", headers: { Date: "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY" }, payloadHash: crypto.createHash("sha256").update("Welcome to Amazon S3.").digest("hex") }, "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd"],
  ["GET bucket lifecycle (query without value)", { method: "GET", url: "https://examplebucket.s3.amazonaws.com/?lifecycle", payloadHash: EMPTY_SHA256 }, "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543"],
  ["GET bucket listing (sorted query)", { method: "GET", url: "https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J", payloadHash: EMPTY_SHA256 }, "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7"],
];
for (const [name, req, want] of vectors) {
  await step(name, () => {
    const got = sigOf(signV4({ ...aws, ...req }));
    assert(got === want, `signature ${got} ≠ ${want}`);
  });
}

console.log("\nClient against a signature-checking S3 server");
const creds = { accessKeyId: "TESTKEY" + crypto.randomBytes(4).toString("hex"), secretAccessKey: crypto.randomBytes(24).toString("base64"), bucket: "together-test", region: "eu-central-1" };
const fake = await startFakeS3(creds);
const config = s3ConfigFromEnv({ S3_ENDPOINT: fake.endpoint, S3_REGION: creds.region, S3_BUCKET: creds.bucket, S3_ACCESS_KEY_ID: creds.accessKeyId, S3_SECRET_ACCESS_KEY: creds.secretAccessKey, S3_PREFIX: "uploads/" });
const store = new S3Storage(config);
const video = crypto.randomBytes(3 * 1024 * 1024 + 17);
const key = "2026/12/0f1e2d3c-aaaa-4bbb-8ccc-123456789abc.mp4";

await step("AWS_* variable names work too (Neon prints these)", () => {
  const c = s3ConfigFromEnv({ AWS_ENDPOINT_URL_S3: "https://example.test", AWS_REGION: "us-east-2", S3_BUCKET: "b", AWS_ACCESS_KEY_ID: "k", AWS_SECRET_ACCESS_KEY: "s" });
  assert(c.endpoint === "https://example.test" && c.region === "us-east-2" && c.accessKeyId === "k" && c.secretAccessKey === "s" && c.pathStyle, JSON.stringify({ ...c, secretAccessKey: "…" }));
});
await step("refuses a plain-http endpoint that is not local", () => {
  let threw = false;
  try {
    new S3Storage({ ...config, endpoint: "http://storage.example.com" });
  } catch {
    threw = true;
  }
  assert(threw, "accepted http:// for a remote endpoint");
});
await step("upload a 3 MB video", async () => {
  await store.put(key, video, "video/mp4");
  assert(fake.has(`uploads/${key}`), "object not stored under the prefix");
});
await step("size", async () => assert((await store.size(key)) === video.length, "wrong size"));
await step("download whole object", async () => assert((await store.get(key))?.equals(video), "bytes differ"));
await step("stream whole object", async () => {
  const body = Buffer.from(await new Response(await store.stream(key)).arrayBuffer());
  assert(body.equals(video), "streamed bytes differ");
});
await step("stream a byte range (video seeking)", async () => {
  const start = 1_000_000;
  const end = 1_000_000 + 2 * 1024 * 1024 - 1;
  const body = Buffer.from(await new Response(await store.stream(key, { start, end })).arrayBuffer());
  assert(body.equals(video.subarray(start, end + 1)), "range bytes differ");
});
await step("keys with special characters are signed correctly", async () => {
  const odd = "private/a b+c$(1)!.bin";
  await store.put(odd, Buffer.from("x"));
  assert((await store.get(odd))?.toString() === "x", "round trip failed");
  await store.delete(odd);
});
await step("missing object → null (not an error)", async () => {
  assert((await store.get("nope/missing.webp")) === null, "get");
  assert((await store.size("nope/missing.webp")) === null, "size");
  assert((await store.stream("nope/missing.webp")) === null, "stream");
});
await step("delete", async () => {
  await store.delete(key);
  assert((await store.size(key)) === null, "still there");
  await store.delete(key); // deleting twice is fine
});
await step("deploy self-test (write, read back, range, delete)", async () => {
  const before = fake.count();
  await store.selfTest();
  assert(fake.count() === before, "self-test left an object behind");
});
await step("wrong secret → SignatureDoesNotMatch (403)", async () => {
  const bad = new S3Storage({ ...config, secretAccessKey: "wrong" });
  try {
    await bad.put("x.bin", Buffer.from("x"));
    throw new Error("accepted");
  } catch (e) {
    assert(e instanceof S3Error && e.status === 403 && e.code === "SignatureDoesNotMatch", `${e.name} ${e.status} ${e.code}`);
  }
});
await step("wrong bucket → NoSuchBucket (404)", async () => {
  const bad = new S3Storage({ ...config, bucket: "other" });
  try {
    await bad.put("x.bin", Buffer.from("x"));
    throw new Error("accepted");
  } catch (e) {
    assert(e instanceof S3Error && e.status === 404 && e.code === "NoSuchBucket", `${e.name} ${e.status} ${e.code}`);
  }
});
// The wrong-bucket request is correctly signed (same keys): only the wrong secret is refused at the signature check.
await step("server checked every request's signature", () => assert(fake.stats.rejected === 1 && fake.stats.requests > 10, JSON.stringify(fake.stats)));
await fake.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
