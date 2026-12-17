import assert from "node:assert/strict";
import test from "node:test";
import { adminDestination } from "../src/server/admin-destination.mjs";

const prod = { production: true, appUrl: "https://together.example" };
test("console launcher accepts only a separate configured HTTPS origin in production", () => {
  assert.equal(adminDestination("https://admin.example", prod), "https://admin.example/");
  for (const invalid of [undefined, "", "http://admin.example", "javascript:alert(1)", "//evil.example", "https://owner:secret@admin.example", "https://admin.example/?next=https://evil.example", "https://admin.example/#token", "https://admin.example/login", "https://together.example", "https://localhost:3100"]) assert.equal(adminDestination(invalid, prod), null, String(invalid));
});
test("loopback default is available only for local development", () => {
  assert.equal(adminDestination(undefined, { appUrl: "http://localhost:3000" }), "http://127.0.0.1:3100/");
  assert.equal(adminDestination(undefined, { appUrl: "https://together.example" }), null);
  assert.equal(adminDestination("http://remote.example", { appUrl: "http://localhost:3000" }), null);
  assert.equal(adminDestination("http://127.0.0.1:3100", { appUrl: "http://localhost:3000" }), "http://127.0.0.1:3100/");
});
