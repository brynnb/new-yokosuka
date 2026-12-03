import assert from "node:assert/strict";
import { test } from "node:test";
import { StoryCutsceneReviewRuntime } from "../play/cutscenes/StoryCutsceneReviewRuntime.js";

const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture({ voiced = true, failUpdate = false } = {}) {
  const calls = [];
  const abort = new AbortController();
  const stage = { lastCameraPose: {}, actorsBegun: true, elapsed: 0, durationSeconds: 2 };
  const runtime = new StoryCutsceneReviewRuntime({
    presentation: {
      begin: ({ area }) => { stage.elapsed = 0; calls.push(area); },
      execute: async request => calls.push(request.arguments[0].value),
      update: delta => { stage.elapsed += delta; return !failUpdate; },
      rollback: () => calls.push("rollback"),
    },
    dialogue: { show: (line, options) => {
      calls.push(line.text);
      if (options.voiceStartSeconds != null) calls.push(["voice-offset", options.voiceStartSeconds]);
    }, hide: () => calls.push("hide") },
    voiceLines: { LINE: { text: "Speaker: Test line" } },
    getStage: () => stage,
    setActive: active => calls.push(active),
    cover: async () => calls.push("cover"),
  });
  const ready = runtime.start({
    review: { area:"TATQ", sequenceIds:["stage.start"], voiceIds:voiced ? ["LINE"] : [] },
  }, {
    signal:abort.signal, onComplete:() => calls.push("complete"),
    onError:error => calls.push(error.message),
  });
  return { runtime, calls, ready, abort };
}

test("a review plays presentation and dialogue but rolls back instead of committing", async () => {
  const {runtime,calls,ready} = fixture();
  await ready;
  assert.ok(calls.includes("Speaker: Test line"));
  assert.equal(runtime.advance(), true);
  await flush();
  runtime.update(3);
  await flush();
  assert.deepEqual(calls.slice(-5), ["cover", "hide", "rollback", false, "complete"]);
  assert.equal(runtime.active, null);
});

test("a saved cue jumps forward to the exact authored timestamp and restores its voice offset", async () => {
  const {runtime,calls,ready,abort} = fixture();
  await ready;
  runtime.update(0.4);
  const cue = { lineIndex: 0, lineStartSeconds: 0, voiceSeconds: 0.75 };
  runtime.setPaused(true);
  const jumped = runtime.seekToReviewTime(1.25, cue);
  runtime.update(0.016);
  assert.equal(await jumped, true);
  await flush();
  assert.equal(runtime.transportState().elapsedSeconds, 1.25);
  assert.equal(runtime.transportState().paused, true);
  assert.ok(calls.some(call => Array.isArray(call) && call[0] === "voice-offset" && call[1] === 0.75));
  abort.abort();
});

test("cancellation releases the same presentation and never completes the scene", async () => {
  const {runtime,calls,ready,abort} = fixture();
  await ready;
  abort.abort();
  await flush();
  assert.equal(runtime.active, null);
  assert.equal(calls.filter(call => call === "rollback").length, 1);
  assert.ok(!calls.includes("complete"));
});

test("a failed armature update cleans up and reports the error after reveal", async () => {
  const {runtime,calls,ready} = fixture({failUpdate:true});
  await ready;
  runtime.update(1);
  await flush();
  assert.equal(runtime.active, null);
  assert.ok(calls.includes("rollback"));
  assert.ok(calls.includes("Story preview stopped updating."));
});

test("authored review holds its timestamp when paused then rewinds by reconstructing the scene", async () => {
  const {runtime,calls,ready,abort} = fixture({voiced:false});
  await ready;
  runtime.update(1);
  assert.equal(runtime.setPaused(true), true);
  runtime.update(2);
  assert.equal(runtime.transportState().elapsedSeconds, 1);
  const rewound = runtime.seekBySeconds(-0.6);
  assert.equal(runtime.transportState().seeking, true);
  runtime.update(0.01);
  assert.equal(await rewound, true);
  assert.ok(Math.abs(runtime.transportState().elapsedSeconds - 0.4) < 0.001);
  assert.equal(runtime.transportState().paused, true);
  assert.equal(calls.filter(call => call === "rollback").length, 1);
  assert.equal(calls.filter(call => call === "stage.start").length, 2);
  abort.abort();
});

test("authored review updates dialogue lip-sync each frame and plays embedded scene dialogueCues", async () => {
  const calls = [];
  const abort = new AbortController();
  const stage = {
    lastCameraPose: {},
    actorsBegun: true,
    elapsed: 0,
    durationSeconds: 3,
    scene: { id: "s1.test", dialogueCues: [{ voiceId: "CUE1", atSeconds: 0.5 }] },
  };
  const runtime = new StoryCutsceneReviewRuntime({
    presentation: {
      begin: () => {},
      execute: async () => {},
      update: delta => { stage.elapsed += delta; return true; },
      rollback: () => {},
    },
    dialogue: {
      show: (line, options) => { calls.push(["show", line.text]); options.onAdvance(); },
      update: delta => calls.push(["dialogue-update", delta]),
      hide: () => calls.push(["hide"]),
    },
    voiceLines: { CUE1: { text: "Speaker: Embedded cue" } },
    getStage: () => stage,
    setActive: () => {},
    cover: async () => {},
  });
  const ready = runtime.start({
    review: { area: "D000", sequenceIds: ["s1.test.start"], voiceIds: [] },
  }, {
    signal: abort.signal,
    onComplete: () => calls.push(["complete"]),
    onError: error => { throw error; },
  });
  await ready;
  runtime.update(0.6);
  await flush();
  runtime.update(3);
  await flush();
  assert.ok(calls.some(([kind, delta]) => kind === "dialogue-update" && delta === 0.6));
  assert.ok(calls.some(([kind, text]) => kind === "show" && text === "Speaker: Embedded cue"));
  assert.ok(calls.some(([kind]) => kind === "complete"));
});
