import assert from "node:assert/strict";
import { test } from "node:test";
import { getReviewReviewerId, hasReviewDeletionReceipt, readReviewComments, removeReviewComment, storeReviewComment } from "../play/ui/react/cutsceneReviewComments.js";

test("the random reviewer ID persists in one browser storage and differs in another", () => {
  function browser(values = new Map()) {
    return { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  }
  const persisted = new Map();
  const id = getReviewReviewerId(browser(persisted));
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.equal(getReviewReviewerId(browser(persisted)), id);
  assert.notEqual(getReviewReviewerId(browser()), id);
  const denied = { getItem: () => { throw Error("Unavailable"); } };
  assert.equal(getReviewReviewerId(denied), getReviewReviewerId(denied));
});

test("local review notes are durable, ordered and scoped to a scene", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  const later = { id: "later", positionMs: 2400, comment: "Later" };
  const earlier = { id: "earlier", positionMs: 1200, comment: "Earlier", cue: { lineIndex: 0, voiceSeconds: 1.2 }, receiptId: 42, deleteToken: "ab".repeat(32) };
  storeReviewComment("dojo", later, storage);
  assert.deepEqual(storeReviewComment("dojo", earlier, storage), [earlier, later]);
  assert.deepEqual(readReviewComments("dojo", storage), [earlier, later]);
  assert.deepEqual(readReviewComments("opening", storage), []);
  assert.equal(hasReviewDeletionReceipt(earlier), true);
  assert.equal(hasReviewDeletionReceipt(later), false);
  storeReviewComment("opening", earlier, storage);
  removeReviewComment("dojo", earlier.id, storage);
  assert.deepEqual(readReviewComments("dojo", storage), [later]);
  assert.deepEqual(readReviewComments("opening", storage), [earlier]);
});

test("invalid or inaccessible browser storage does not block scene playback", () => {
  assert.deepEqual(readReviewComments("dojo", { getItem: () => "{broken" }), []);
  assert.deepEqual(readReviewComments("dojo", { getItem: () => { throw Error("Unavailable"); } }), []);
});
