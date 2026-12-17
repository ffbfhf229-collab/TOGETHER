import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSound, soundAllowed, SOUND_EVENTS, SOUND_CATEGORIES } from "../src/lib/sound-policy.mjs";
test("sound policy prevents autoplay, muted playback and disabled categories", () => {
  const p = normalizeSound();
  for (const event of Object.keys(SOUND_EVENTS)) {
    assert.equal(soundAllowed(event, p, false), false);
    assert.equal(soundAllowed(event, p, true), true);
    assert.equal(soundAllowed(event, { ...p, enabled: false }, true), false);
    assert.equal(soundAllowed(event, { ...p, volume: 0 }, true), false);
    for (const category of SOUND_EVENTS[event]) assert.equal(soundAllowed(event, { ...p, categories: { ...p.categories, [category]: false } }, true), false);
  }
  assert.equal(soundAllowed("invalid", p, true), false);
});
test("sound preference normalization rejects invalid volumes and fills older preferences", () => {
  assert.equal(normalizeSound({ volume: NaN }).volume, .3);
  assert.equal(normalizeSound({ volume: 8 }).volume, 1);
  assert.equal(normalizeSound({ volume: -1 }).volume, 0);
  assert.equal(normalizeSound(null).enabled, true);
  assert.equal(normalizeSound({ categories: { calls: false } }).categories.calls, false);
  assert.deepEqual(Object.keys(normalizeSound().categories), SOUND_CATEGORIES);
});
