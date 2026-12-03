import assert from "node:assert/strict";
import test from "node:test";

import {
  createNativeAseqPresentationRuntime,
} from "../play/events/NativeAseqPresentationRuntime.js";
import { WorldMapLayerState } from "../src/rendering/WorldMapLayerState.js";

function curve(value) {
  return Object.freeze({
    times: Object.freeze([0]),
    values: Object.freeze([value]),
    tangents: Object.freeze([0]),
  });
}

function harness(overrides = {}) {
  const calls = [];
  const runtime = createNativeAseqPresentationRuntime({
    actors: {
      begin: (_owner, actors) => (calls.push(["actors-begin", actors]), true),
      applyTransform: (_owner, actor, pose) => (
        calls.push(["transform", actor, pose]), true
      ),
      applyMotion: (_owner, actor, motion) => (
        calls.push(["motion", actor, motion]), true
      ),
      end: (_owner, reason) => (calls.push(["actors-end", reason]), true),
    },
    camera: {
      begin: () => (calls.push(["camera-begin"]), true),
      apply: (_owner, pose) => (calls.push(["camera", pose]), true),
      end: (_owner, reason) => (calls.push(["camera-end", reason]), true),
    },
    audio: {
      begin: () => (calls.push(["audio-begin"]), true),
      play: (_owner, command) => (calls.push(["audio", command.name]), true),
      end: (_owner, reason) => (calls.push(["audio-end", reason]), true),
    },
    ...overrides,
  });
  return { runtime, calls };
}

test("AUTH presentation reset clears retained cross-shot actor state", () => {
  const calls = [];
  const { runtime } = harness();
  runtime.actors.resetPresentationState = () => (
    calls.push("actors-reset"), true
  );
  assert.equal(runtime.reset(), true);
  assert.deepEqual(calls, ["actors-reset"]);
});

test("AUTH keeps an owner-hidden reference actor invisible without discarding its motion", () => {
  const { runtime, calls } = harness();
  const visibility = [];
  runtime.actors.activeActor = () => ({ root: { setEnabled: value => visibility.push(value) } });
  const owner = runtime.beginActivity({ activityId: "TEST/HIDDEN.AUTH", actors: ["AKIR"], hiddenActors: ["AKIR"], initialFrames: [] });
  assert.deepEqual(visibility, [false]);
  assert.deepEqual(calls[0], ["actors-begin", ["AKIR"]]);
  assert.equal(runtime.endActivity({ owner, reason: "cancelled" }), true);
  assert.ok(calls.some(([call]) => call === "actors-end"), "normal actor cleanup restores the borrowed root");
  assert.throws(() => runtime.beginActivity({ activityId: "TEST/BAD.AUTH", actors: ["AKIR"], hiddenActors: ["SORY"], initialFrames: [] }), /outside this activity/);
  assert.equal(runtime.active, null);
});

test("preparation settles sibling resource loaders before exposing failure", async () => {
  const gate = Promise.withResolvers();
  const failure = new Error("FACE inventory mismatch");
  const calls = [];
  const adapter = prepare => ({
    prepare, begin: () => true, play: () => true,
    apply: () => true, end: () => true,
  });
  const { runtime } = harness({
    faces: adapter(() => { throw failure; }),
    hands: adapter(async () => {
      calls.push("hand-loading");
      await gate.promise;
      calls.push("hand-loaded");
      return true;
    }),
  });
  const pending = runtime.prepare({ actors: ["AKIR"] }).catch(error => {
    calls.push("rejected");
    return error;
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["hand-loading"]);
  gate.resolve();
  assert.equal(await pending, failure);
  assert.deepEqual(calls, ["hand-loading", "hand-loaded", "rejected"]);
  runtime.faces.prepare = () => true;
  assert.equal(await runtime.prepare({ actors: ["AKIR"] }), true);
});

test("continuous AUTH programs retain detailed FACE ownership across shots", () => {
  const faceCalls = [];
  const faces = {
    prepare: () => true,
    beginProgram: (owner, actorTags) => (
      faceCalls.push(["program-begin", owner, actorTags]), true
    ),
    endProgram: owner => (faceCalls.push(["program-end", owner]), true),
    begin: (owner, actorTags) => (
      faceCalls.push(["activity-begin", owner, actorTags]), true
    ),
    play: () => true,
    apply: () => true,
    end: owner => (faceCalls.push(["activity-end", owner]), true),
  };
  const { runtime } = harness({ faces });
  const programOwner = {};
  assert.equal(runtime.beginProgram(programOwner, {
    continuousActivities: true,
    actorTags: ["SINF"],
  }), true);
  const firstOwner = runtime.beginActivity({
    activityId: "TEST/SHOT-1.AUTH",
    actors: ["SINF"],
    initialFrames: [],
  });
  assert.equal(runtime.endActivity({ owner: firstOwner, reason: "complete" }), true);
  const secondOwner = runtime.beginActivity({
    activityId: "TEST/SHOT-2.AUTH",
    actors: ["SINF"],
    initialFrames: [],
  });
  assert.equal(runtime.endActivity({ owner: secondOwner, reason: "complete" }), true);
  assert.equal(runtime.endProgram(programOwner), true);
  assert.deepEqual(faceCalls.map(([kind]) => kind), [
    "program-begin",
    "activity-begin",
    "activity-end",
    "activity-begin",
    "activity-end",
    "program-end",
  ]);
});

test("AUTH presentation applies authored frame time, command order, and motion phase", async () => {
  const { runtime, calls } = harness();
  const owner = await runtime.beginActivity({
    activityId: "TEST/ACTIVITY.AUTH",
    actors: ["AKIR", "SMTH"],
    initialFrames: [],
  });
  const movement = {
    channels: Object.fromEntries([
      ["x", 1], ["y", 2], ["z", 3],
      ["rotationX", 4], ["rotationY", 5], ["rotationZ", 6],
      ["faceX", 7], ["faceY", 8], ["faceZ", 9],
    ].map(([name, value]) => [name, curve(value)])),
  };
  const camera = {
    channels: Object.fromEntries([
      ["positionX", 10], ["positionY", 11], ["positionZ", 12],
      ["targetX", 13], ["targetY", 14], ["targetZ", 15],
      ["roll", 16], ["perspective", 55],
    ].map(([name, value]) => [name, curve(value)])),
  };
  const sequence = Object.freeze({ valid: true, valueData: { complete: true } });
  assert.equal(runtime.advanceActivity({
    owner,
    previousFrame: 0,
    currentFrame: 1,
    frames: [{
      frame: 1,
      commands: [
        { name: "camera", camera },
        { name: "move", actorTag: "AKIR", movement },
        {
          name: "motion",
          actorTag: "AKIR",
          motion: { sequence },
          startFrame: 26,
          endFrame: 140,
        },
        { name: "sound", audio: { assetUrl: "/sound.wav" } },
      ],
    }],
  }), true);
  assert.deepEqual(
    calls.find(call => call[0] === "transform").slice(1, 3),
    ["AKIR", {
      x: 1, y: 2, z: 3,
      rotationX: 4, rotationY: 5, rotationZ: 6,
      faceX: 7, faceY: 8, faceZ: 9,
    }],
  );
  assert.equal(calls.find(call => call[0] === "motion")[2].frame, 25);
  assert.equal(calls.find(call => call[0] === "camera")[1].perspective, 55);
  assert.ok(calls.find(call => call[0] === "audio"));

  assert.equal(runtime.advanceActivity({
    owner,
    previousFrame: 1,
    currentFrame: 2,
    frames: [],
  }), true);
  assert.equal(calls.filter(call => call[0] === "motion").at(-1)[2].frame, 26);
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
  assert.deepEqual(calls.slice(-3).map(call => call[0]), [
    "audio-end", "camera-end", "actors-end",
  ]);
});

test("authored lead-in holds its pose until the original motion replaces it", () => {
  const { runtime, calls } = harness();
  const owner = runtime.beginActivity({ activityId: "TEST/HELD.AUTH", actors: ["AKIR"], initialFrames: [] });
  const motion = { name: "motion", actorTag: "AKIR", startFrame: 5, endFrame: 30,
    motion: { sequence: { valid: true } } };
  runtime.advanceActivity({ owner, previousFrame: 0, currentFrame: 1,
    frames: [{ frame: 1, commands: [{ ...motion, hold: true }] }] });
  const heldFrame = calls.filter(call => call[0] === "motion").at(-1)[2].frame;
  for (let frame = 2; frame <= 40; frame++) {
    runtime.advanceActivity({ owner, previousFrame: frame - 1, currentFrame: frame, frames: [] });
    assert.equal(calls.filter(call => call[0] === "motion").at(-1)[2].frame, heldFrame);
  }
  runtime.advanceActivity({ owner, previousFrame: 40, currentFrame: 41,
    frames: [{ frame: 41, commands: [motion] }] });
  runtime.advanceActivity({ owner, previousFrame: 41, currentFrame: 42, frames: [] });
  assert.equal(calls.filter(call => call[0] === "motion").at(-1)[2].frame, heldFrame + 1);
  runtime.endActivity({ owner, reason: "complete" });
});

test("AUTH presentation samples a rebased clip without changing its cue lifetime", () => {
  const { runtime, calls } = harness();
  const owner = runtime.beginActivity({ activityId: "TEST/REBASED.AUTH", actors: ["AKIR"], initialFrames: [] });
  runtime.advanceActivity({
    owner, previousFrame: 0, currentFrame: 1,
    frames: [{ frame: 1, commands: [{
      name: "motion", actorTag: "AKIR", startFrame: 612, endFrame: 691,
      motion: { sequence: { valid: true }, sampleFrameOffset: 611 },
    }] }],
  });
  assert.equal(calls.filter(call => call[0] === "motion").at(-1)[2].frame, 0);
  for (let currentFrame = 2; currentFrame <= 70; currentFrame += 1) {
    assert.equal(runtime.advanceActivity({ owner, previousFrame: currentFrame - 1, currentFrame, frames: [] }), true);
  }
  assert.equal(calls.filter(call => call[0] === "motion").at(-1)[2].frame, 69);
  runtime.endActivity({ owner, reason: "complete" });
});

test("AUTH presentation applies primed visual tracks before its first render", () => {
  const { runtime, calls } = harness();
  const movement = {
    channels: Object.fromEntries([
      ["x", 1], ["y", 2], ["z", 3],
      ["rotationX", 4], ["rotationY", 5], ["rotationZ", 6],
      ["faceX", 7], ["faceY", 8], ["faceZ", 9],
    ].map(([name, value]) => [name, curve(value)])),
  };
  const camera = {
    channels: Object.fromEntries([
      ["positionX", 10], ["positionY", 11], ["positionZ", 12],
      ["targetX", 13], ["targetY", 14], ["targetZ", 15],
      ["roll", 16], ["perspective", 55],
    ].map(([name, value]) => [name, curve(value)])),
  };
  const owner = runtime.beginActivity({
    activityId: "TEST/PRIMED.AUTH",
    actors: ["HAWK", "AKIR"],
    initialFrames: [],
    primedFrames: [{
      frame: 1,
      commands: [
        { name: "camera", camera },
        { name: "move", actorTag: "HAWK", movement },
      ],
    }],
  });
  assert.ok(calls.some(([kind]) => kind === "camera"));
  assert.ok(calls.some(([kind, actor]) => (
    kind === "transform" && actor === "HAWK"
  )));
  assert.equal(calls.some(([kind]) => kind === "audio"), false);
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
});

test("AUTH presentation routes native type-4 effects through FACE/CLIP", async () => {
  const calls = [];
  const { runtime } = harness({
    faces: {
      prepare: () => true,
      begin: () => true,
      play: (_owner, command) => (calls.push(command), true),
      apply: () => true,
      end: () => true,
    },
  });
  const owner = await runtime.beginActivity({
    activityId: "TEST/FACE-EFFECT.AUTH",
    actors: ["AKIR"],
    initialFrames: [],
  });
  assert.equal(runtime.advanceActivity({
    owner,
    previousFrame: 0,
    currentFrame: 1,
    frames: [{ frame: 1, commands: [{
      name: "effect",
      actorTag: "AKIR",
      effectType: 6,
      pattern: 2,
      speed: 0,
    }] }],
  }), true);
  assert.deepEqual(calls, [{
    name: "face-clip",
    actorTag: "AKIR",
    clipGroup: 6,
    selector: 2,
    durationNativeTicks: 1,
  }]);
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
});

test("AUTH presentation routes generic FACE controller and detailed HAND defaults", async () => {
  const calls = [];
  const { runtime } = harness({
    faces: {
      prepare: () => true,
      begin: () => true,
      play: (_owner, command) => (calls.push(["face", command]), true),
      apply: () => true,
      end: () => true,
    },
    hands: {
      prepare: () => true,
      begin: () => true,
      play: (_owner, command) => (calls.push(["hand", command]), true),
      apply: () => true,
      end: () => true,
    },
  });
  const owner = runtime.beginActivity({
    activityId: "TEST/NATIVE-CONTROLLERS.AUTH",
    actors: ["FUKU"],
    initialFrames: [{
      frame: 0,
      commands: [{
        name: "detailed-hand-default",
        actorTag: "FUKU",
        sides: ["left", "right"],
      }],
    }],
  });
  assert.equal(runtime.advanceActivity({
    owner,
    previousFrame: 0,
    currentFrame: 1,
    frames: [{ frame: 1, commands: [{
      name: "face-controller",
      actorTag: "FUKU",
      mode: 1,
      intervalNativeTicks: 2,
      parameter: 0,
    }] }],
  }), true);
  assert.deepEqual(calls.map(([adapter, command]) => [adapter, command.name]), [
    ["hand", "detailed-hand-default"],
    ["face", "face-controller"],
  ]);
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
});

test("AUTH presentation consumes FACE/CLIP effects when no verified face surface is available", async () => {
  const { runtime } = harness();
  const owner = await runtime.beginActivity({
    activityId: "TEST/FACE-EFFECT-WITHOUT-SURFACE.AUTH",
    actors: ["SINF"],
    initialFrames: [],
  });
  assert.equal(runtime.advanceActivity({
    owner,
    previousFrame: 0,
    currentFrame: 1,
    frames: [{ frame: 1, commands: [{
      name: "effect",
      actorTag: "SINF",
      effectType: 6,
      pattern: 0,
      speed: 1,
    }] }],
  }), true);
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
});

test("AUTH presentation still fails closed for an unknown command", async () => {
  const { runtime } = harness();
  const owner = await runtime.beginActivity({
    activityId: "TEST/UNSUPPORTED.AUTH",
    actors: ["AKIR"],
    initialFrames: [],
  });
  assert.throws(() => runtime.advanceActivity({
    owner,
    previousFrame: 0,
    currentFrame: 1,
    frames: [{ frame: 1, commands: [{ name: "unknown-command" }] }],
  }), /unsupported/);
  assert.equal(runtime.endActivity({ owner, reason: "presentation-failed" }), true);
});

test("AUTH presentation owns detailed faces and hands around body motion", async () => {
  const calls = [];
  const runtime = createNativeAseqPresentationRuntime({
    actors: {
      begin: () => (calls.push("actors-begin"), true),
      applyTransform: () => true,
      applyMotion: () => (calls.push("body-motion"), true),
      end: () => (calls.push("actors-end"), true),
    },
    faces: {
      prepare: ({ actors }) => (calls.push(["faces-prepare", actors]), true),
      begin: () => (calls.push("faces-begin"), true),
      play: () => (calls.push("faces-voice"), true),
      apply: () => (calls.push("faces-apply"), true),
      end: () => (calls.push("faces-end"), true),
    },
    hands: {
      prepare: ({ actors }) => (calls.push(["hands-prepare", actors]), true),
      begin: () => (calls.push("hands-begin"), true),
      play: () => (calls.push("hands-pose"), true),
      apply: () => (calls.push("hands-apply"), true),
      end: () => (calls.push("hands-end"), true),
    },
    secondaryMotion: {
      begin: () => (calls.push("secondary-begin"), true),
      apply: () => (calls.push("secondary-apply"), true),
      end: () => (calls.push("secondary-end"), true),
    },
    cloth: {
      begin: () => (calls.push("cloth-begin"), true),
      apply: () => (calls.push("cloth-apply"), true),
      end: () => (calls.push("cloth-end"), true),
    },
    camera: {
      begin: () => true,
      apply: () => true,
      end: () => true,
    },
    audio: {
      begin: () => true,
      play: () => (calls.push("audio-voice"), true),
      end: () => true,
    },
  });
  assert.equal(await runtime.prepare({ actors: ["AKIR"] }), true);
  const owner = runtime.beginActivity({
    activityId: "TEST/FACE.AUTH",
    actors: ["AKIR"],
    initialFrames: [{
      frame: 0,
      commands: [{
        name: "motion",
        actorTag: "AKIR",
        motion: { sequence: {} },
        startFrame: 1,
        endFrame: 2,
      }, {
        name: "voice",
        actorTag: "AKIR",
        durationSeconds: 1,
      }, {
        name: "hand-pose",
        actorTag: "AKIR",
        side: "left",
        durationNativeTicks: 1,
        vectors: Array.from({ length: 19 }, () => [0, 0, 0]),
      }],
    }],
  });
  assert.ok(owner);
  assert.deepEqual(calls.slice(0, 2), [
    ["faces-prepare", ["AKIR"]],
    ["hands-prepare", ["AKIR"]],
  ]);
  assert.ok(calls.indexOf("actors-begin") < calls.indexOf("hands-begin"));
  assert.ok(calls.indexOf("actors-begin") < calls.indexOf("secondary-begin"));
  assert.ok(calls.indexOf("secondary-begin") < calls.indexOf("hands-begin"));
  assert.ok(calls.indexOf("secondary-begin") < calls.indexOf("cloth-begin"));
  assert.ok(calls.indexOf("hands-begin") < calls.indexOf("faces-begin"));
  assert.ok(calls.indexOf("actors-begin") < calls.indexOf("faces-begin"));
  assert.ok(calls.indexOf("audio-voice") < calls.indexOf("faces-apply"));
  assert.equal(calls.includes("faces-voice"), false, "speech is sampled from the audio session, not started twice");
  assert.ok(calls.indexOf("hands-pose") < calls.indexOf("hands-apply"));
  assert.ok(calls.indexOf("body-motion") < calls.indexOf("faces-apply"));
  assert.ok(calls.indexOf("body-motion") < calls.indexOf("hands-apply"));
  assert.ok(calls.indexOf("hands-apply") < calls.indexOf("secondary-apply"));
  assert.ok(calls.indexOf("secondary-apply") < calls.indexOf("cloth-apply"));
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
  assert.ok(calls.indexOf("faces-end") < calls.indexOf("actors-end"));
  assert.ok(calls.indexOf("hands-end") < calls.indexOf("actors-end"));
  assert.ok(calls.indexOf("hands-end") < calls.indexOf("secondary-end"));
  assert.ok(calls.indexOf("cloth-end") < calls.indexOf("secondary-end"));
  assert.ok(calls.indexOf("secondary-end") < calls.indexOf("actors-end"));
});

test("AUTH presentation delegates seek and voice identity to its audio session", () => {
  const calls = [];
  const voiceCues = new Map([["AKIR", { positionSeconds: 1 }]]);
  const runtime = createNativeAseqPresentationRuntime({
    actors: {
      begin: () => true,
      applyTransform: () => true,
      applyMotion: () => true,
      end: () => true,
    },
    faces: {
      prepare: () => true,
      begin: () => true,
      play: (_owner, command) => (calls.push(["face", command.name]), true),
      apply: (_owner, detail) => (calls.push(["face-cues", detail.voiceCues]), true),
      end: () => true,
    },
    camera: { begin: () => true, apply: () => true, end: () => true },
    audio: {
      begin: () => true,
      play: (_owner, command) => (calls.push(["audio", command.name]), true),
      end: () => true,
      setSeeking: (_owner, seeking) => (calls.push(["seek", seeking]), true),
      voiceCues: () => voiceCues,
    },
  });
  const owner = runtime.beginActivity({
    activityId: "TEST/SEEK.AUTH",
    actors: ["AKIR"],
    initialFrames: [{
      frame: 0,
      commands: [{ name: "voice", actorTag: "AKIR" }],
    }],
  });
  assert.deepEqual(calls, [["audio", "voice"], ["face-cues", voiceCues]]);
  assert.equal(runtime.setSeeking(true), true);
  assert.equal(runtime.setSeeking(false), true);
  assert.deepEqual(calls.slice(-2), [["seek", true], ["seek", false]]);
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
});

test("AUTH motion renders single-frame holds, inclusive final frames, and avoids frame-0/1 duplication", () => {
  const { runtime, calls } = harness();
  const sequence = Object.freeze({ valid: true, durationFrames: 3 });
  const primedMotion = {
    name: "motion", actorTag: "AKIR", startFrame: 1, endFrame: 3,
    motion: { sequence },
  };
  const owner = runtime.beginActivity({
    activityId: "TEST/INCLUSIVE.AUTH",
    actors: ["AKIR", "HOLD"],
    initialFrames: [],
    primedFrames: [{
      frame: 1,
      commands: [
        { ...primedMotion, presentationPrime: true },
        {
          name: "motion", actorTag: "HOLD", startFrame: 2, endFrame: 2,
          motion: { sequence }, presentationPrime: true,
        },
      ],
    }],
  });
  const framesFor = tag => calls.filter(c => c[0] === "motion" && c[1] === tag).map(c => c[2].frame);
  assert.deepEqual(framesFor("AKIR"), [0]);
  assert.deepEqual(framesFor("HOLD"), [1]);
  runtime.advanceActivity({
    owner, previousFrame: 0, currentFrame: 1,
    frames: [{
      frame: 1,
      commands: [
        primedMotion,
        { name: "motion", actorTag: "HOLD", startFrame: 2, endFrame: 2, motion: { sequence } },
      ],
    }],
  });
  assert.deepEqual(framesFor("AKIR"), [0, 1]);
  assert.deepEqual(framesFor("HOLD"), [1]);
  runtime.advanceActivity({ owner, previousFrame: 1, currentFrame: 2, frames: [] });
  runtime.advanceActivity({ owner, previousFrame: 2, currentFrame: 3, frames: [] });
  assert.deepEqual(framesFor("AKIR"), [0, 1, 2]);
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
});

test("AUTH presentation runs standalone 0x002e screen fades and 0x0098 map layers with rollback", () => {
  const fadeCalls = [];
  const layerValues = new Map([[10, 1]]);
  const runtime = createNativeAseqPresentationRuntime({
    actors: { begin: () => true, applyTransform: () => true, applyMotion: () => true, end: () => true },
    camera: { begin: () => true, apply: () => true, end: () => true },
    audio: { begin: () => true, play: () => true, end: () => true },
    screenFade: {
      present: (owner, alpha, rgb) => fadeCalls.push(["present", alpha, rgb]),
      release: () => fadeCalls.push(["release"]),
    },
    mapLayers: {
      scriptState: layer => layerValues.get(layer) ?? 0,
      setScriptState: (layer, value) => layerValues.set(layer, value),
    },
  });
  const owner = runtime.beginActivity({
    activityId: "TEST/STANDALONE-FADE-LAYER.AUTH",
    actors: ["AKIR"],
    initialFrames: [{
      frame: 0,
      commands: [
        { name: "screen-fade", durationNativeTicks: 4, endpoints: [[0, 0, 0, 0], [255, 255, 255, 255]] },
        { name: "map-layer", layer: 10, value: 0 },
      ],
    }],
  });
  assert.equal(layerValues.get(10), 0);
  assert.deepEqual(fadeCalls[0], ["present", 0, [0, 0, 0]]);
  runtime.advanceActivity({ owner, previousFrame: 0, currentFrame: 1, frames: [] });
  assert.deepEqual(fadeCalls[1], ["present", 128, [128, 128, 128]]);
  runtime.advanceActivity({ owner, previousFrame: 1, currentFrame: 2, frames: [] });
  assert.deepEqual(fadeCalls[2], ["present", 255, [255, 255, 255]]);
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
  assert.deepEqual(fadeCalls[3], ["release"]);
  assert.equal(layerValues.get(10), 1, "map layer restores prior state on cleanup");
});

test("AUTH presentation clears programScreenFade adapters between sequential activities", () => {
  let activeOwner = null;
  let alpha = 0;
  const screenFade = {
    present(owner, nextAlpha) {
      if (activeOwner && activeOwner !== owner) {
        throw new Error("Story screen fade lost its viewport");
      }
      activeOwner = owner;
      alpha = nextAlpha;
    },
    clear(owner) {
      if (activeOwner === owner) {
        activeOwner = null;
        alpha = 0;
      }
    },
  };
  const runtime = createNativeAseqPresentationRuntime({
    actors: { begin: () => true, applyTransform: () => true, applyMotion: () => true, end: () => true },
    camera: { begin: () => true, apply: () => true, end: () => true },
    audio: { begin: () => true, play: () => true, end: () => true },
    screenFade,
  });
  for (const activityId of ["MS8A/SEQDATA4.AUTH", "MS8A/SEQDATA7.AUTH"]) {
    const owner = runtime.beginActivity({
      activityId,
      actors: ["AKIR"],
      initialFrames: [{
        frame: 0,
        commands: [{ name: "screen-fade", durationNativeTicks: 2, endpoints: [[0, 0, 0, 0], [255, 0, 0, 0]] }],
      }],
    });
    runtime.advanceActivity({ owner, previousFrame: 0, currentFrame: 1, frames: [] });
    assert.equal(alpha, 255);
    assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
    assert.equal(activeOwner, null, `${activityId} releases fade ownership on end`);
    assert.equal(alpha, 0, `${activityId} clears fade alpha on end`);
  }
});

test("AUTH presentation restores WorldMapLayerState scriptState snapshots without throwing", () => {
  const mapLayers = new WorldMapLayerState();
  mapLayers.setScriptState(11, 2);
  const runtime = createNativeAseqPresentationRuntime({
    actors: { begin: () => true, applyTransform: () => true, applyMotion: () => true, end: () => true },
    camera: { begin: () => true, apply: () => true, end: () => true },
    audio: { begin: () => true, play: () => true, end: () => true },
    mapLayers,
  });
  const owner = runtime.beginActivity({
    activityId: "CHAIAUTH/SEQDATA4.AUTH",
    actors: ["AKIR"],
    initialFrames: [{
      frame: 0,
      commands: [
        { name: "map-layer", layer: 10, value: 1 },
        { name: "map-layer", layer: 11, value: 0 },
      ],
    }],
  });
  assert.deepEqual(mapLayers.scriptState(10), { present: true, value: 1 });
  assert.deepEqual(mapLayers.scriptState(11), { present: true, value: 0 });
  assert.equal(runtime.endActivity({ owner, reason: "complete" }), true);
  assert.deepEqual(mapLayers.scriptState(10), { present: false, value: null });
  assert.deepEqual(mapLayers.scriptState(11), { present: true, value: 2 });
});

test("AUTH presentation crossfades between motion sequences and emits surface sound cues", () => {
  const applied = [];
  const soundCues = [];
  const seqA = { name: "SEQ_A", durationFrames: 30 };
  const seqB = {
    name: "SEQ_B",
    durationFrames: 30,
    actionMetadata: {
      surfaceSoundCues: [{ frame: 1, soundId: 7 }],
    },
  };
  const runtime = createNativeAseqPresentationRuntime({
    actors: {
      begin: () => true,
      applyTransform: () => true,
      applyMotion: (_owner, actorTag, motion) => {
        applied.push({ actorTag, ...motion });
        return true;
      },
      end: () => true,
    },
    camera: { begin: () => true, apply: () => true, end: () => true },
    audio: { begin: () => true, play: () => true, end: () => true },
    onMotionSoundCue: (event) => soundCues.push(event),
  });
  const owner = runtime.beginActivity({
    activityId: "TEST/SEQDATA1.AUTH",
    actors: ["AKIR"],
    initialFrames: [{
      frame: 0,
      commands: [{
        name: "motion",
        actorTag: "AKIR",
        startFrame: 1,
        endFrame: 20,
        motion: { sequence: seqA },
      }],
    }],
  });
  runtime.advanceActivity({
    owner,
    previousFrame: 0,
    currentFrame: 1,
    frames: [{
      frame: 1,
      commands: [{
        name: "motion",
        actorTag: "AKIR",
        startFrame: 1,
        endFrame: 20,
        motion: { sequence: seqB },
      }],
    }],
  });
  runtime.advanceActivity({
    owner,
    previousFrame: 1,
    currentFrame: 2,
    frames: [],
  });
  assert.equal(applied[0].sequence, seqA);
  assert.equal(applied[0].blendFrom, undefined);
  assert.equal(applied[1].sequence, seqB);
  assert.equal(applied[1].blendFrom.sequence, seqA);
  assert.equal(applied[1].blendFrom.frame, 0);
  assert.ok(applied[1].blendFrom.alpha > 0 && applied[1].blendFrom.alpha < 1);
  assert.equal(applied[2].blendFrom.alpha > applied[1].blendFrom.alpha, true);
  assert.equal(soundCues.length, 1);
  assert.equal(soundCues[0].actorTag, "AKIR");
  assert.equal(soundCues[0].frame, 1);
  assert.equal(soundCues[0].cue.soundId, 7);
  runtime.endActivity({ owner, reason: "complete" });
});

test("AUTH presentation snaps without motion crossfade across camera cuts or actor teleports", () => {
  const applied = [];
  const seqA = { name: "SHOT_A", durationFrames: 30 };
  const seqB = { name: "SHOT_B", durationFrames: 30 };
  const stepCurve = (v0, v1) => ({
    times: [0, 1 / 30],
    values: [v0, v1],
    tangents: [0, 0],
    interpolation: "linear",
  });
  const flatCurve = (v) => ({ times: [0, 1], values: [v, v], tangents: [0, 0], interpolation: "linear" });
  const cameraTrack = {
    channels: {
      positionX: stepCurve(0, 5),
      positionY: flatCurve(1.6),
      positionZ: flatCurve(0),
      targetX: flatCurve(0),
      targetY: flatCurve(1.4),
      targetZ: flatCurve(-3),
      roll: flatCurve(0),
      perspective: flatCurve(45),
    },
  };
  const runtime = createNativeAseqPresentationRuntime({
    actors: {
      begin: () => true,
      applyTransform: () => true,
      applyMotion: (_owner, actorTag, motion) => {
        applied.push({ actorTag, ...motion });
        return true;
      },
      end: () => true,
    },
    camera: { begin: () => true, apply: () => true, end: () => true },
    audio: { begin: () => true, play: () => true, end: () => true },
  });
  const owner = runtime.beginActivity({
    activityId: "OP00/SEQDATA4.AUTH",
    actors: ["SORY"],
    initialFrames: [{
      frame: 0,
      commands: [
        { name: "camera", camera: cameraTrack },
        { name: "motion", actorTag: "SORY", startFrame: 1, endFrame: 20, motion: { sequence: seqA } },
      ],
    }],
  });
  runtime.advanceActivity({
    owner,
    previousFrame: 0,
    currentFrame: 1,
    frames: [{
      frame: 1,
      commands: [
        { name: "motion", actorTag: "SORY", startFrame: 1, endFrame: 20, motion: { sequence: seqB } },
      ],
    }],
  });
  assert.equal(applied[1].sequence, seqB);
  assert.equal(applied[1].blendFrom, undefined, "camera cut must suppress motion crossfade");
  runtime.endActivity({ owner, reason: "complete" });
});
