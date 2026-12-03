import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  createNativeAseqActivityRuntime,
  NativeAseqActivityCatalog,
} from "../play/events/NativeAseqActivityRuntime.js";
import {
  enrichNativeAseqActivityFrames,
  validateNativeAseqActivityMetadata,
} from "../play/events/NativeAseqActivityCommands.js";
import {
  createNativeAseqPresentationRuntime,
} from "../play/events/NativeAseqPresentationRuntime.js";

const manifest = JSON.parse(
  fs.readFileSync("play/assets/dobuita/drauth/manifest.json", "utf8"),
);
const audioManifest = JSON.parse(
  fs.readFileSync("public/audio/world/drauth/manifest.json", "utf8"),
);
const busManifest = JSON.parse(
  fs.readFileSync("play/assets/dobuita/buss/manifest.json", "utf8"),
);
const busAudioManifest = JSON.parse(
  fs.readFileSync("public/audio/world/buss/manifest.json", "utf8"),
);
const op02Manifest = JSON.parse(
  fs.readFileSync("play/assets/introduction/op02/manifest.json", "utf8"),
);

test("reviewed AUTH motion substitution reaches playback and rejects missing target clips", async()=>{
  const arrival=JSON.parse(fs.readFileSync("play/assets/harbor/bus-arrival/manifest.json","utf8"));
  const audio=JSON.parse(fs.readFileSync("public/audio/world/harbor-bus-arrival/manifest.json","utf8"));
  const runtimeFor=manifest=>createNativeAseqActivityRuntime({manifest,audioManifest:audio,loadAsset:path=>fs.readFileSync(path),presentation:{beginActivity:()=>({}),advanceActivity:()=>true,endActivity:()=>true}});
  const nativeRuntime=runtimeFor(arrival),nativeRecord=nativeRuntime.catalog.resolve({slot:0,binding:{kind:"map-embedded-slot",activityId:"YBUSFLY/SEQDATAD.AUTH"}}),nativePrepared=await nativeRuntime.prepare(nativeRecord);
  const bank2Walks=nativePrepared.motions.filter(m=>m.actorTag==="EXT1"&&m.motionBank===2&&m.sequenceIndex===222);
  assert.ok(bank2Walks.length>10&&bank2Walks.every(m=>m.motionName==="AKI_AKI_WALK_SP1_LP"),"bank 2 resolves natively via sourceSequenceBase 512");
  const substituted=structuredClone(arrival);
  substituted.activities[0].authoredMotionSubstitutions=[{actorTag:"EXT1",sourceBank:2,sourceIndex:222,targetBank:0,targetIndex:101,reason:"Test authored motion substitution"}];
  const runtime=runtimeFor(substituted),record=runtime.catalog.resolve({slot:0,binding:{kind:"map-embedded-slot",activityId:"YBUSFLY/SEQDATAD.AUTH"}}),prepared=await runtime.prepare(record);
  const changed=prepared.motions.filter(m=>m.authoredMotionSubstitution);
  assert.ok(changed.length>10);assert.ok(changed.every(m=>m.actorTag==="EXT1"&&m.motionName==="AKI_AKI_WALK_LP"&&m.authoredMotionSubstitution.sourceIndex===222));
  assert.ok(prepared.sequence.motions.some(m=>m.actorTag==="EXT1"&&m.motionBank===2&&m.sequenceIndex===222),"source AUTH remains unchanged");
  const invalid=structuredClone(substituted);invalid.activities[0].authoredMotionSubstitutions[0].targetIndex=9999;
  const bad=runtimeFor(invalid),badRecord=bad.catalog.resolve({slot:0,binding:{kind:"map-embedded-slot",activityId:"YBUSFLY/SEQDATAD.AUTH"}});
  await assert.rejects(bad.prepare(badRecord),/unresolved motion/);
});

function harness({ rejectFrame = null } = {}) {
  const calls = [];
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset: path => fs.readFileSync(path),
    presentation: {
      prepare: detail => {
        calls.push(["prepare", detail]);
        return true;
      },
      beginActivity: detail => {
        calls.push(["begin", detail]);
        return Object.freeze({ owner: detail.activityId });
      },
      advanceActivity: detail => {
        calls.push(["advance", detail]);
        return detail.currentFrame !== rejectFrame;
      },
      endActivity: detail => {
        calls.push(["end", detail]);
        return true;
      },
    },
  });
  return { runtime, calls };
}

test("canonical AUTH activities enrich every native presentation cue", () => {
  const vectors = Array.from({ length: 19 }, (_, index) => [index, 0, 0]);
  const metadata = validateNativeAseqActivityMetadata({
    actorTags: ["AKIR", "IWAO"],
    nativeHandPoseTables: { "0x100": { vectors } },
  });
  const frames = enrichNativeAseqActivityFrames({
    record: {
      activityId: "OP00/SEQDATA0.AUTH",
      durationFrames: 10,
      nativeHandPoseCues: [{
        frame: 1, actorTag: "AKIR", side: "right", durationNativeTicks: 2,
        poseTableOffset: "0x100", callFileOffset: "0x10",
      }],
      nativeBodyHandPoseCues: [{
        frame: 2, actorTag: "AKIR", channel: 1, targetIndex: 3,
        durationNativeTicks: 4, callFileOffset: "0x20",
      }],
      nativeDetailedHandDefaults: [{
        actorTag: "AKIR", sides: ["left", "right"],
        sourceFunction: "0x100", ownerCallFileOffset: "0x200",
      }],
      nativeFaceClipCues: [{
        frame: 3, actorTag: "IWAO", clipGroup: 2, selector: 1,
        durationNativeTicks: 5, callFileOffset: "0x30",
      }],
      nativeFaceControllerCues: [{
        frame: 3, actorTag: "IWAO", mode: 1,
        intervalNativeTicks: 2, parameter: 0, callFileOffset: "0x35",
      }],
      nativeFaceGazeCues: [{
        frame: 4, actorTag: "AKIR", mode: 2, durationNativeTicks: 6,
        target: {
          kind: "actor-component", actorTag: "IWAO", selector: -1,
          associated: true, offset: [0, 1, 0],
        },
        callFileOffset: "0x40",
      }, {
        frame: 10, actorTag: "AKIR", mode: 0, durationNativeTicks: 1,
        callFileOffset: "0x50",
      }],
    },
    sequence: { actors: ["AKIR"] },
    frames: [{ frame: 1, commands: [{ name: "camera" }] }],
    metadata,
  });
  assert.deepEqual(frames.map(frame => frame.frame), [0, 1, 2, 3, 4, 10]);
  assert.deepEqual(
    frames.flatMap(frame => frame.commands).map(command => command.name),
    [
      "detailed-hand-default", "camera", "hand-pose", "body-hand-pose",
      "face-clip", "face-controller", "face-gaze", "face-gaze",
    ],
  );
  assert.equal(frames[1].commands[1].vectors, vectors);
  assert.equal(frames.at(-1).commands[0].mode, 0);
});

test("same-frame detailed and body hand cues retain their native call order", () => {
  const vectors = Array.from({ length: 19 }, () => [0, 0, 0]);
  const frames = enrichNativeAseqActivityFrames({
    record: { activityId: "mixed-hands", durationFrames: 10,
      nativeHandPoseCues: [{ frame: 0, actorTag: "AKIR", side: "right",
        durationNativeTicks: 1, poseTableOffset: "0x100", sourceOrder: 1 }],
      nativeBodyHandPoseCues: [{ frame: 0, actorTag: "AKIR", channel: 2,
        targetIndex: 8, durationNativeTicks: 16, releaseDetailed: true, sourceOrder: 0 }],
    },
    sequence: { actors: ["AKIR"] }, frames: [{ frame: 0, commands: [{ name: "camera" }] }],
    metadata: validateNativeAseqActivityMetadata({ actorTags: ["AKIR"],
      nativeHandPoseTables: { "0x100": { vectors } } }),
  });
  assert.deepEqual(frames[0].commands.map(command => command.name), ["camera", "body-hand-pose", "hand-pose"]);
  assert.equal(frames[0].commands[1].releaseDetailed, true);
});

test("AUTH activity lifecycle hooks bracket presentation ownership", async () => {
  const order = [];
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset: path => fs.readFileSync(path),
    onActivityPreparing(record) {
      order.push(["activity-preparing", record.activityId]);
      return true;
    },
    onActivityStarted(record) {
      order.push(["activity-started", record.activityId]);
      return true;
    },
    onActivityAdvanced(record, frame) {
      order.push(["activity-advanced", record.activityId, frame]);
      return true;
    },
    onActivityStopped(record, reason) {
      order.push(["activity-stopped", record.activityId, reason]);
      return true;
    },
    presentation: {
      prepare() { order.push(["presentation-prepare"]); return true; },
      beginActivity() { order.push(["presentation-begin"]); return {}; },
      advanceActivity() {
        assert.equal(order.at(-1)[0], "activity-advanced", "parameter writes precede presentation");
        return true;
      },
      endActivity() { return true; },
    },
  });
  const activity = await runtime.startActivity({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  });
  assert.deepEqual(order.map(([kind]) => kind), [
    "activity-preparing",
    "presentation-prepare",
    "presentation-begin",
    "activity-started",
  ]);
  assert.equal(runtime.updateActivity({
    ...activity,
    previousFrame: 0,
    currentFrame: 1,
  }), true);
  assert.deepEqual(order.at(-1), [
    "activity-advanced",
    activity.activityId,
    1,
  ]);
  assert.equal(runtime.stopActivity({ reason: "complete", activity }), true);
  assert.deepEqual(order.at(-1), [
    "activity-stopped",
    activity.activityId,
    "complete",
  ]);
});

test("AUTH activity primes frame-one visual tracks without consuming audio", async () => {
  const { runtime, calls } = harness();
  await runtime.startActivity({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  });
  const detail = calls.find(([kind]) => kind === "begin")[1];
  assert.equal(detail.primedFrames.length, 1);
  assert.equal(detail.primedFrames[0].frame, 1);
  assert.ok(detail.primedFrames[0].commands.some(command => (
    command.name === "camera"
  )));
  assert.equal(detail.primedFrames[0].commands.every(command => (
    command.name === "camera"
    || command.name === "move"
    || command.name === "motion"
  )), true);
  assert.equal(detail.primedFrames[0].commands.some(command => (
    command.name === "voice" || command.name === "sound"
  )), false);
});

test("AUTH activity packages prewarm every shot before playback", async () => {
  const loaded = [];
  const prepared = [];
  const hooks = [];
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset(path) {
      loaded.push(path);
      return fs.readFileSync(path);
    },
    onActivityPreparing(record) {
      hooks.push(record.activityId);
      return true;
    },
    presentation: {
      prepare(detail) {
        prepared.push(detail.activityId);
        return true;
      },
      beginActivity() { return {}; },
      advanceActivity() { return true; },
      endActivity() { return true; },
    },
  });

  assert.equal(await runtime.prepareAllActivities(), true);
  assert.deepEqual(
    prepared,
    manifest.activities.map(activity => activity.activityId),
  );
  assert.deepEqual(hooks, []);
  const loadedBeforePlayback = [...loaded];

  const selected = manifest.activities[1];
  await runtime.startActivity({
    slot: selected.slot,
    binding: {
      primaryPointer: selected.primaryPointer,
      secondaryPointer: selected.secondaryPointer,
    },
  });

  assert.deepEqual(loaded, loadedBeforePlayback);
  assert.equal(
    prepared.filter(activityId => activityId === selected.activityId).length,
    1,
  );
  assert.deepEqual(hooks, [selected.activityId]);
});

function selectionFor(record) {
  return {
    slot: record.slot,
    binding: { primaryPointer: record.primaryPointer, secondaryPointer: record.secondaryPointer },
  };
}

test("cached AUTH assets still prepare world-owned actors before each replay", async () => {
  const { runtime, calls } = harness();
  const actorPreparations = [];
  runtime.presentation.prepareActors = (detail, { signal }) => {
    actorPreparations.push({ actors: detail.actors, signal });
    return true;
  };
  const selected = selectionFor(manifest.activities[0]);
  const signal = new AbortController().signal;
  await runtime.prepareActivities([selected], { signal });
  await runtime.startActivity(selected, { signal });
  runtime.rollbackActivity("test-replay");
  await runtime.startActivity(selected, { signal });
  runtime.rollbackActivity("test-complete");
  assert.equal(actorPreparations.length, 3);
  assert.ok(actorPreparations.every(record => record.signal === signal));
  assert.deepEqual(actorPreparations[0].actors, manifest.activities[0].actors);
  assert.equal(calls.filter(([kind]) => kind === "prepare").length, 1);
});

test("actor preparation cancellation never acquires AUTH presentation", async () => {
  const { runtime, calls } = harness();
  const controller = new AbortController();
  runtime.presentation.prepareActors = () => { controller.abort(); return true; };
  await assert.rejects(runtime.startActivity(selectionFor(manifest.activities[0]), {
    signal: controller.signal,
  }), { name: "AbortError" });
  assert.equal(calls.some(([kind]) => kind === "begin"), false);
  assert.equal(runtime.active, null);
});

test("selected AUTH preparation ignores unrelated missing shots but rejects and retries required ones", async () => {
  const loaded = [];
  const warmed = [];
  const unavailablePath = `play/assets/dobuita/drauth/${manifest.activities[1].archiveMember}`;
  let unavailable = true;
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset(path) {
      loaded.push(path);
      if (unavailable && path === unavailablePath) throw new Error("required AUTH download failed");
      return fs.readFileSync(path);
    },
    presentation: {
      prepare(detail) { warmed.push(detail.activityId); return true; },
      beginActivity() { return {}; },
      advanceActivity() { return true; },
      endActivity() { return true; },
    },
  });
  const selections = manifest.activities.map(selectionFor);
  await runtime.prepareActivities([selections[0]]);
  assert.equal(loaded.includes(unavailablePath), false);
  assert.deepEqual(warmed, [manifest.activities[0].activityId]);
  await assert.rejects(runtime.prepareActivities(selections), /required AUTH download failed/);
  assert.equal(runtime.active, null);
  unavailable = false;
  await runtime.prepareActivities(selections);
  assert.deepEqual(warmed, manifest.activities.map(record => record.activityId));
  assert.equal(loaded.filter(path => path === unavailablePath).length, 2);
});

test("AUTH cancellation prevents further parsing and presentation and allows a clean retry", async () => {
  const controller = new AbortController();
  let complete;
  let pending = true;
  const loaded = [];
  const warmed = [];
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset(path, { signal }) {
      loaded.push(path);
      if (pending) {
        assert.equal(signal, controller.signal);
        return new Promise(resolve => { complete = () => resolve(fs.readFileSync(path)); });
      }
      return fs.readFileSync(path);
    },
    presentation: {
      prepare(detail) { warmed.push(detail.activityId); return true; },
      beginActivity() { return {}; },
      advanceActivity() { return true; },
      endActivity() { return true; },
    },
  });
  const selections = [selectionFor(manifest.activities[0])];
  const loading = runtime.prepareActivities(selections, { signal: controller.signal });
  controller.abort();
  complete();
  await assert.rejects(loading, { name: "AbortError" });
  assert.equal(loaded.length, 1);
  assert.deepEqual(warmed, []);
  assert.equal(runtime.prepared.size, 0);
  pending = false;
  await runtime.prepareActivities(selections);
  assert.deepEqual(warmed, [manifest.activities[0].activityId]);
});

test("selected programs preserve complete OP00 and OP02 shot dependencies", () => {
  const pack = JSON.parse(fs.readFileSync("play/data/events/nativeEventPrograms.generated.json", "utf8"));
  for (const [previewId, ownerId, file, count] of [
    ["preview-s1-000", "S1-OP00-A0114", "play/assets/introduction/op00/manifest.json", 25],
    ["preview-s1-op02-00", "S1-OP02-00", "play/assets/introduction/op02/manifest.json", 7],
  ]) {
    const catalog = new NativeAseqActivityCatalog(JSON.parse(fs.readFileSync(file, "utf8")));
    const preview = catalog.selectionsForProgram(pack.programs.find(program => program.id === previewId));
    const owner = catalog.selectionsForProgram(pack.programs.find(program => program.id === ownerId));
    assert.equal(preview.length, count);
    assert.equal(owner.length, count);
    assert.deepEqual(new Set(owner.map(value => catalog.resolve(value).activityId)),
      new Set(preview.map(value => catalog.resolve(value).activityId)));
  }
});

test("owner dependency preparation follows all child branches without unrelated room entries", () => {
  const catalog = new NativeAseqActivityCatalog(manifest);
  const binding = (record, call) => ({ ...selectionFor(record).binding, slot: record.slot, callFileOffsets: [call] });
  const program = {
    id: "room-owner",
    entryFunction: "entry",
    operation013eStaticBindings: [
      binding(manifest.activities[0], "first"),
      binding(manifest.activities[1], "second"),
      { slot: 90, primaryPointer: 1, secondaryPointer: 2, callFileOffsets: ["unrelated"] },
    ],
    functions: [
      { id: "entry", blocks: [{ actions: [{ kind: "childCoroutineLaunch", targetFileOffsets: ["left", "right"] }] }] },
      { id: "left", blocks: [{ actions: [{ callFileOffset: "first" }] }] },
      { id: "right", blocks: [{ actions: [{ callFileOffset: "second" }] }] },
      { id: "unrelated", blocks: [{ actions: [{ callFileOffset: "unrelated" }] }] },
    ],
  };
  assert.deepEqual(new Set(catalog.selectionsForProgram(program).map(value => catalog.resolve(value).activityId)),
    new Set(manifest.activities.map(record => record.activityId)));
  program.functions[0].blocks[0].actions.push({
    operationId: 0x0050, callFileOffset: "dynamic-start", arguments: [{ kind: "frame-field", offset: 0 }],
  });
  assert.throws(() => catalog.selectionsForProgram(program), /unresolved activity dependencies at dynamic-start/);
});

test("owner dependencies preserve exact embedded resource identity when slots are reused", () => {
  const multiple = structuredClone(op02Manifest);
  multiple.activities[1].slot = multiple.activities[0].slot;
  const catalog = new NativeAseqActivityCatalog(multiple);
  const chosen = multiple.activities[0];
  const program = {
    id: "embedded-owner", entryFunction: "entry",
    authResourceSelection: { ownerCalls: [{ slot: chosen.slot, callFileOffset: "start", resource: { sha256: chosen.sha256 } }] },
    functions: [{ id: "entry", blocks: [{ actions: [{
      operationId: 0x0050, callFileOffset: "start", arguments: [{ kind: "constant", value: chosen.slot }],
    }] }] }],
  };
  assert.deepEqual(catalog.selectionsForProgram(program).map(value => catalog.resolve(value).activityId), [chosen.activityId]);
  delete program.authResourceSelection;
  assert.throws(() => catalog.selectionsForProgram(program), /has no exact resource selection/);
});

test("AUTH activity cleans acquired presentation when its started hook rejects", async () => {
  const ended = [];
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset: path => fs.readFileSync(path),
    onActivityStarted: () => false,
    presentation: {
      beginActivity() { return {}; },
      advanceActivity() { return true; },
      endActivity(detail) { ended.push(detail); return true; },
    },
  });
  await assert.rejects(() => runtime.startActivity({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  }), /start was rejected/);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].reason, "activity-start-failed");
});

test("AUTH cancellation after presentation acquisition releases that owner before activation", async () => {
  const controller = new AbortController();
  const owner = {};
  const ended = [];
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset: path => fs.readFileSync(path),
    presentation: {
      beginActivity() { controller.abort(); return owner; },
      advanceActivity() { return true; },
      endActivity(detail) { ended.push(detail); return true; },
    },
  });
  await assert.rejects(runtime.startActivity(selectionFor(manifest.activities[0]), {
    signal: controller.signal,
  }), { name: "AbortError" });
  assert.equal(runtime.active, null);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].owner, owner);
});

test("AUTH activity catalog resolves only the exact native slot and pointer pair", () => {
  const catalog = new NativeAseqActivityCatalog(manifest);
  assert.equal(catalog.has({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  }), true);
  assert.equal(catalog.has({
    slot: 0,
    binding: { primaryPointer: 0xb1392, secondaryPointer: 0xb1399 },
  }), false);
  assert.equal(catalog.has({ slot: 0, binding: null }), false);
  assert.equal(catalog.resolve({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  }).activityId, "DRAUTH/SEQDATA1.AUTH");
  assert.throws(() => catalog.resolve({
    slot: 0,
    binding: { primaryPointer: 0xb1392, secondaryPointer: 0xb1399 },
  }), /not catalogued/);
});

test("AUTH activity catalog resolves exact map-embedded slot identities", () => {
  const catalog = new NativeAseqActivityCatalog(op02Manifest);
  const binding = {
    kind: "map-embedded-slot",
    activityId: "OP02/SEQDATA0.AUTH",
  };
  assert.equal(catalog.has({ slot: 0, binding }), true);
  assert.equal(catalog.has({ slot: 1, binding }), false);
  assert.equal(catalog.resolve({ slot: 0, binding }).sourceOffset, 0x2894);
  assert.deepEqual(catalog.embeddedBindings()[0], {
    slot: 0,
    activityId: "OP02/SEQDATA0.AUTH",
  });
});

test("AUTH activity runtime loads exact resources and advances authored frames", async () => {
  const { runtime, calls } = harness();
  const started = await runtime.startActivity({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  });
  assert.deepEqual(started, {
    activityId: "DRAUTH/SEQDATA1.AUTH",
    actors: ["AKIR", "SMTH", "HARY", "TONY", "SERA", "JONZ"],
    slot: 0,
    binding: {
      primaryPointer: 0xb138a,
      secondaryPointer: 0xb1391,
    },
    durationFrames: 1330,
  });
  assert.equal(calls[0][0], "prepare");
  assert.equal(calls[1][0], "begin");
  assert.deepEqual(calls[1][1].actors, [
    "AKIR", "SMTH", "HARY", "TONY", "SERA", "JONZ",
  ]);
  assert.equal(calls[1][1].prepared.motions.length, 9);
  assert.ok(calls[1][1].prepared.motions.every(motion => motion.motionValid));

  assert.equal(runtime.updateActivity({
    ...started,
    slot: 0,
    previousFrame: 0,
    currentFrame: 1,
  }), true);
  const firstFrame = calls.find(([kind]) => kind === "advance")[1];
  assert.deepEqual(firstFrame.frames.map(frame => frame.frame), [1]);
  assert.deepEqual(
    firstFrame.frames[0].commands.map(command => command.name),
    ["camera", "move", "move", "move", "move", "move", "move", "motion", "motion"],
  );
  assert.ok(firstFrame.frames[0].commands.find(command => command.name === "camera").camera);
  assert.ok(firstFrame.frames[0].commands.find(command => command.name === "move").movement);
  assert.ok(firstFrame.frames[0].commands.find(command => command.name === "motion").motion.motionName);
  for (let frame = 2; frame <= 35; frame += 1) {
    assert.equal(runtime.updateActivity({
      ...started,
      slot: 0,
      previousFrame: frame - 1,
      currentFrame: frame,
    }), true);
  }
  const audioCommands = calls
    .filter(([kind]) => kind === "advance")
    .flatMap(([, detail]) => detail.frames)
    .flatMap(frame => frame.commands)
    .filter(command => command.name === "sound" || command.name === "voice");
  assert.deepEqual(audioCommands.map(command => command.audio.kind), [
    "sound", "sound", "voice",
  ]);
  assert.ok(audioCommands.every(command => command.audio.assetUrl.startsWith("/audio/")));
  assert.equal(runtime.stopActivity({ reason: "complete", activity: started }), true);
  assert.equal(calls.at(-1)[0], "end");
  assert.equal(calls.at(-1)[1].reason, "complete");
});

test("AUTH activity runtime fails closed and cleans presentation on a rejected frame", async () => {
  const { runtime, calls } = harness({ rejectFrame: 1 });
  const started = await runtime.startActivity({
    slot: 1,
    binding: { primaryPointer: 0xb1392, secondaryPointer: 0xb1399 },
  });
  assert.equal(runtime.updateActivity({
    ...started,
    slot: 1,
    previousFrame: 0,
    currentFrame: 1,
  }), false);
  assert.equal(calls.at(-1)[0], "end");
  assert.equal(calls.at(-1)[1].reason, "presentation-failed");
  assert.match(runtime.lastUpdateError?.message, /rejected a frame/);
  assert.equal(runtime.rollbackActivity(), true);
});

test("AUTH activity runtime rejects same-length modified source assets", async () => {
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset: path => {
      const bytes = fs.readFileSync(path);
      if (path.endsWith("SEQDATA1.AUTH")) bytes[100] ^= 1;
      return bytes;
    },
    presentation: {
      beginActivity() { return {}; },
      advanceActivity() { return true; },
      endActivity() { return true; },
    },
  });
  await assert.rejects(() => runtime.startActivity({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  }), /SHA-256 changed/);
});

test("AUTH activity runtime selects audio catalogs by native activity slot", async () => {
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifests: [{ activitySlot: 0, manifest: audioManifest }],
    loadAsset: path => fs.readFileSync(path),
    presentation: {
      beginActivity() { return {}; },
      advanceActivity() { return true; },
      endActivity() { return true; },
    },
  });
  const activity = await runtime.startActivity({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  });
  assert.equal(activity.activityId, "DRAUTH/SEQDATA1.AUTH");
  assert.equal(runtime.stopActivity({ reason: "complete", activity }), true);
  await assert.rejects(() => runtime.startActivity({
    slot: 1,
    binding: { primaryPointer: 0xb1392, secondaryPointer: 0xb1399 },
  }), /audio catalog is unavailable/);
});

test("AUTH activity runtime rollback ends the exact owned presentation", async () => {
  const { runtime, calls } = harness();
  await runtime.startActivity({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  });
  assert.equal(runtime.rollbackActivity("event-cancelled"), true);
  assert.equal(calls.at(-1)[1].reason, "event-cancelled");
});

test("the complete first DRAUTH sequence crosses the reusable presentation boundary", async () => {
  const counts = { transforms: 0, motions: 0, cameras: 0, audio: 0, hands: 0 };
  const presentation = createNativeAseqPresentationRuntime({
    hands: { prepare: () => true, begin: () => true, apply: () => true, end: () => true,
      play: () => (counts.hands += 1, true) },
    actors: {
      begin: () => true,
      applyTransform: () => (counts.transforms += 1, true),
      applyMotion: () => (counts.motions += 1, true),
      end: () => true,
    },
    camera: {
      begin: () => true,
      apply: () => (counts.cameras += 1, true),
      end: () => true,
    },
    audio: {
      begin: () => true,
      play: () => (counts.audio += 1, true),
      end: () => true,
    },
  });
  const runtime = createNativeAseqActivityRuntime({
    manifest,
    audioManifest,
    loadAsset: path => fs.readFileSync(path),
    presentation,
  });
  const activity = await runtime.startActivity({
    slot: 0,
    binding: { primaryPointer: 0xb138a, secondaryPointer: 0xb1391 },
  });
  for (let frame = 1; frame <= activity.durationFrames; frame += 1) {
    assert.equal(runtime.updateActivity({
      ...activity,
      slot: 0,
      previousFrame: frame - 1,
      currentFrame: frame,
    }), true, `frame ${frame}`);
  }
  assert.equal(runtime.stopActivity({ reason: "complete", activity }), true);
  assert.equal(counts.transforms, activity.durationFrames * 6 + 6);
  assert.equal(counts.cameras, activity.durationFrames + 1);
  assert.ok(counts.motions > activity.durationFrames);
  assert.equal(counts.audio, 44);
  const record = manifest.activities.find(activity => activity.slot === 0);
  assert.equal(counts.hands, (record.nativeHandPoseCues?.length || 0)
    + (record.nativeBodyHandPoseCues?.length || 0) + (record.nativeHandComponentCues?.length || 0));
});

test("all BUSS branches resolve shared motion, sound-only audio, and cleanup", async () => {
  for (const expected of busManifest.activities) {
    const calls = [];
    const runtime = createNativeAseqActivityRuntime({
      manifest: busManifest,
      audioManifest: busAudioManifest,
      loadAsset: sourcePath => (
        sourcePath === "/motion/MOTION.BIN"
          ? fs.readFileSync(".disc-work/runtime-motion/MOTION.BIN")
          : fs.readFileSync(sourcePath)
      ),
      presentation: {
        prepare(detail) { calls.push(["prepare", detail]); return true; },
        beginActivity(detail) { calls.push(["begin", detail]); return {}; },
        advanceActivity(detail) { calls.push(["advance", detail]); return true; },
        endActivity(detail) { calls.push(["end", detail]); return true; },
      },
    });
    const activity = await runtime.startActivity({
      slot: expected.slot,
      binding: {
        primaryPointer: expected.primaryPointer,
        secondaryPointer: expected.secondaryPointer,
      },
    });
    for (let frame = 1; frame <= activity.durationFrames; frame += 1) {
      assert.equal(runtime.updateActivity({
        ...activity,
        slot: expected.slot,
        previousFrame: frame - 1,
        currentFrame: frame,
      }), true, `${expected.archiveMember} frame ${frame}`);
    }
    assert.equal(runtime.stopActivity({ reason: "complete", activity }), true);
    const begin = calls.find(([kind]) => kind === "begin")[1];
    assert.ok(begin.prepared.motions.every(motion => motion.motionValid));
    const audio = calls.filter(([kind]) => kind === "advance")
      .flatMap(([, detail]) => detail.frames)
      .flatMap(frame => frame.commands)
      .filter(command => command.name === "sound");
    assert.equal(audio.length, expected.commandCounts.sound);
    assert.ok(audio.every(command => command.audio.assetUrl.startsWith("/audio/")));
    assert.equal(calls.at(-1)[0], "end");
    assert.equal(calls.at(-1)[1].reason, "complete");
  }
});
