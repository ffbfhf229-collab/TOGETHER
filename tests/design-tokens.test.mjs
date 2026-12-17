import assert from "node:assert/strict";
import test from "node:test";
import { cn } from "../src/lib/cn.ts";

test("named type sizes do not erase semantic text colors", () => {
  for (const size of ["display", "title-1", "title-2", "title-3", "body", "callout", "caption", "micro", "overline"]) {
    assert.equal(cn("text-white", `text-${size}`), `text-white text-${size}`);
    assert.equal(cn(`text-${size}`, "text-fg-2"), `text-${size} text-fg-2`);
  }
  assert.equal(cn("text-caption text-body"), "text-body");
  assert.equal(cn("text-white text-fg"), "text-fg");
});
