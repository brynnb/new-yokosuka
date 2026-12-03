import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";
import {NativeAseqSceneObjectRuntime} from "../play/events/NativeAseqSceneObjectRuntime.js";
import { createNativeScrollSpritePresentation } from "../play/events/NativeScrollSpritePresentation.js";

import {
  NativeCutscenePackageRuntime,
} from "../play/cutscenes/NativeCutscenePackageRuntime.js";
import {
  createNativeSceneGameplayState,
} from "../play/events/NativeSceneGameplayState.js";
import {
  createNativeAseqActivityRuntime,
} from "../play/events/NativeAseqActivityRuntime.js";
import {
  createNativeCutsceneMusicRuntime,
} from "../play/cutscenes/NativeCutsceneMusicRuntime.js";

const activityManifest = JSON.parse(readFileSync(
  "play/assets/dobuita/drauth/manifest.json",
  "utf8",
));

function deferred() {
  let resolve;
  const promise = new Promise((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

function resource(name, calls, load) {
  return {
    loaded: false,
    async load(...args) {
      calls.push([`${name}:load`, ...args]);
      await load?.(this);
      this.loaded = true;
      return true;
    },
    clear() {
      calls.push([`${name}:clear`]);
      this.loaded = false;
    },
  };
}

function mapResource(calls, load = null) {
  return {
    loaded: false,
    load(...args) {
      calls.push(["maps:load", ...args]);
      load?.(this);
      this.loaded = true;
      return true;
    },
    clear() {
      calls.push(["maps:clear"]);
      this.loaded = false;
    },
  };
}

function runtimeWith(resources) {
  const runtime = Object.create(NativeCutscenePackageRuntime.prototype);
  Object.assign(runtime, resources);
  return runtime;
}

test("standalone package seek suppresses intermediate audio and restores music on errors", () => {
  for (const fails of [false, true]) {
    const calls = [];
    const runtime = runtimeWith({
      activityRuntime: { active: { currentFrame: 150 } },
      playback: { transportState: () => ({ active: true, paused: false }), seekBySeconds: seconds => {
        calls.push(["seek", seconds]); if (fails) throw Error("presentation failed"); return true;
      } },
      presentation: { setSeeking: value => calls.push(["seeking", value]) },
      music: { setPaused: value => calls.push(["paused", value]) },
    });
    if (fails) assert.throws(() => runtime.seekBySeconds(5), /presentation failed/);
    else assert.equal(runtime.seekBySeconds(5), true);
    assert.deepEqual(calls, [["paused", true], ["seeking", true], ["seek", 5], ["seeking", false], ["paused", false]]);
  }
});

test("package telephone follows accepted frames and releases before borrowed scenery", () => {
  const calls=[],runtime=programRuntimeWith({calls:[]});
  Object.assign(runtime,{activityRuntime:{active:{currentFrame:521}},attachedObjects:null,
    playback:{update:()=>calls.push("pose"),transportState:()=>({active:true}),seekBySeconds:()=>true,stop:()=>true},
    presentation:{setSeeking:()=>{}},music:{setPaused:()=>{},reset:()=>{}},
    telephone:{setFrame:(owner,frame)=>{assert.equal(owner,runtime);calls.push(frame);return true;},cancel:()=>calls.push("detach")},
    telephoneReceiver:{restoreActive:()=>calls.push("restore")},sceneObjects:{releaseStandaloneObjects:()=>calls.push("scenery")},
  });
  runtime.update(1/30); assert.deepEqual(calls,["pose",521]);
  runtime.seekBySeconds(1);assert.equal(calls.at(-1),521);
  runtime.activityRuntime.active=null;runtime.stop("cancelled");
  assert.deepEqual(calls.slice(-3),["detach","restore","scenery"]);
});

test("standalone package stop and failed start release prepared room visibility", async t => {
  const engine=new BABYLON.NullEngine(),scene=new BABYLON.Scene(engine);
  t.after(()=>{scene.dispose();engine.dispose();});
  const room=new BABYLON.TransformNode("room",scene);room._filename="ROOM.MAPM";
  const sceneObjects=new NativeAseqSceneObjectRuntime({definitions:{ROOM:{model:"ROOM",browserFilename:room._filename,
    lifecycle:{kind:"room-script-persistent"},initialPresentation:{position:[0,0,0],rotationDegrees:[0,0,0],scale:[1,1,1]}}}});
  await sceneObjects.load([room]);
  const runtime=programRuntimeWith({calls:[]});
  Object.assign(runtime,{sceneObjects,playback:{stop:()=>true,start:async()=>{throw Error("prepare failed");}}});
  const prepare=()=>sceneObjects.prepareActivity({activityId:"room",nativeSceneObjectStates:[{actorTag:"ROOM",presented:true}]});
  prepare();assert.equal(room.isEnabled(),true);runtime.stop("cancelled");assert.equal(room.isEnabled(),false);
  prepare();await assert.rejects(runtime.start({id:"retry",activity:{}}),/prepare failed/);assert.equal(room.isEnabled(),false);
});

test("standalone AUTH owns the shared scroll renderer across failure, cancellation and replay", async t => {
  const engine=new BABYLON.NullEngine(),scene=new BABYLON.Scene(engine);
  t.after(()=>{scene.dispose();engine.dispose();});
  const sprite=createNativeScrollSpritePresentation({scene,
    definitions:[{path:"SCROLL67.SCR0"}],
    loadAsset:async()=>readFileSync("play/assets/introduction/op02/SCROLL67.SCR0"),
  });
  await sprite.load();
  const runtime=programRuntimeWith({calls:[]});
  let failure=true;
  Object.assign(runtime,{scrollSprites:sprite,playback:{stop:()=>true,start:async()=>{
    assert.equal(sprite.owner,runtime);
    assert.equal(sprite.beginActivity(),true);
    assert.equal(sprite.resources[0].layer.isEnabled,true);
    if(failure)throw Error("prepare failed");
  }},music:{reset:()=>{},beginActivity:()=>{}}});
  await assert.rejects(runtime.start({id:"failed",activity:{}}),/prepare failed/);
  assert.equal(sprite.owner,null);assert.equal(sprite.resources[0].layer.isEnabled,false);
  failure=false;
  for(let i=0;i<2;i++){
    await runtime.start({id:`replay-${i}`,activity:{}});
    runtime.stop("cancelled");
    assert.equal(sprite.owner,null);assert.equal(sprite.resources[0].layer.isEnabled,false);
  }
  const programOwner={};sprite.begin(programOwner,createNativeSceneGameplayState());
  runtime.stop("unrelated-standalone-cleanup");
  assert.equal(sprite.owner,programOwner,"standalone cleanup cannot release a program's backdrop");
  sprite.clear();
});

test("standalone attached objects use the accepted AUTH frame and reject failed presentation", () => {
  const calls=[],activityRuntime={active:{currentFrame:0}};
  const runtime=runtimeWith({activityRuntime,
    definition:{id:"frame-owned"},
    playback:{update:dt=>{calls.push(["advance",dt]);activityRuntime.active.currentFrame=350;}},
    attachedObjects:{update:frame=>{calls.push(["props",frame]);return true;}},
  });
  runtime.update(1/30);
  assert.deepEqual(calls,[["advance",1/30],["props",350]]);
  runtime.attachedObjects.update=()=>false;
  runtime.stop=reason=>calls.push(["stop",reason]);
  assert.throws(()=>runtime.update(1/30),/rejected attached objects at frame 350/);
  assert.deepEqual(calls.at(-1),["stop","attachment-presentation-failed"]);
  activityRuntime.updateActivity=()=>true;
  assert.throws(()=>runtime.nativeActivityAdapter().updateActivity({currentFrame:350}),/rejected attached objects at frame 350/);
  // Completion has already cleaned the activity. Do not reapply frame zero
  // or resurrect its hidden props after the terminal callback.
  activityRuntime.active=null;runtime.playback.update=()=>{};
  runtime.attachedObjects.update=()=>{throw Error("must not update a completed activity");};
  runtime.update(1/30);
});

function programRuntimeWith({
  calls,
  actors = null,
  recordedActivity = null,
}) {
  const vector = () => ({
    x: 0,
    y: 0,
    z: 0,
    copyFrom() {},
    set() {},
  });
  const domNode = () => ({
    hidden: true,
    replaceChildren() {},
    setAttribute() {},
    textContent: "",
  });
  const runtime = new NativeCutscenePackageRuntime({
    definition: {
      id: "composite-package",
      worldId: "street",
      actorDefinitions: [],
      actorTags: recordedActivity?.manifest.actorTags || ["AKIR"],
      assets: {},
      actors: { requirePlayer: false },
      playback: {
        manifest: recordedActivity?.manifest || activityManifest,
        audioManifest: recordedActivity?.audioManifest,
      },
    },
    scene: {},
    camera: {
      position: vector(),
      rotation: vector(),
      upVector: vector(),
      fov: 1,
      minZ: 0.1,
      setTarget() {},
    },
    getPlayerModel: () => null,
    syncPlayerTransform() {},
    scheduledActors: {
      activityActor: () => null,
      beginActivityActors: () => [],
      endActivityActors: () => true,
    },
    motionRuntime: {
      applyActivitySequence: () => true,
    },
    audioPreferences: {
      getState: () => ({}),
      subscribe: () => () => {},
    },
    dialogueAudio: {
      attach() {},
      detach() {},
    },
    dialogueDom: {
      root: domNode(),
      speaker: domNode(),
      sourceText: domNode(),
      japaneseText: domNode(),
      options: domNode(),
    },
    musicControls: {
      playTemporaryTrack: () => false,
      setPlaybackPaused: () => true,
      stopTemporaryTrack: () => true,
    },
    fetchArrayBuffer: async () => new ArrayBuffer(0),
    onComplete() {},
    onStopped() {},
  });
  Object.assign(runtime, {
    activityRuntime: recordedActivity ? runtime.activityRuntime : null,
    activeCutsceneId: null,
    programLease: null,
    compositeProgramPresentation: null,
    createCompositeProgramPresentation: () => ({
      begin(owner, actorTags) {
        calls.push(["composite:begin", owner, actorTags]);
        return true;
      },
      update(owner) {
        calls.push(["composite:update", owner]);
        return 0;
      },
      end(owner) {
        calls.push(["composite:end", owner]);
        return true;
      },
    }),
    playback: recordedActivity ? runtime.playback : { active: false },
    presentation: {
      active: false,
      beginProgram(owner, options) {
        calls.push(["presentation:begin", owner, options]);
        return true;
      },
      endProgram() {
        calls.push(["presentation:end"]);
        return true;
      },
      reset() {
        calls.push(["presentation:reset"]);
        return true;
      },
    },
    actors: actors || {
      ownsPlayerProgram: true,
      programActor: () => ({ actorCode: "AKIR" }),
      programActors: () => [{
        actorCode: "AKIR",
        root: {
          position: { x: 0, y: 0, z: 0, set() {} },
          rotation: { x: 0, y: 0, z: 0, set() {} },
          scaling: { x: 1, y: 1, z: 1, set() {} },
          rotationQuaternion: null,
          isEnabled: () => true,
          setEnabled() {},
          getDescendants: () => [],
          computeWorldMatrix() {},
        },
      }],
      syncProgramActorTransform: () => true,
      beginProgram(owner, actorTags) {
        calls.push(["actors:begin", owner, actorTags]);
        return true;
      },
      endProgram(owner, reason) {
        calls.push(["actors:end", owner, reason]);
        return true;
      },
    },
    mapLayers: {
      end() {
        calls.push(["maps:end"]);
      },
    },
    attachedObjects: {
      endTrack() {
        calls.push(["attached:end"]);
      },
    },
    music: {
      reset() {
        calls.push(["music:reset"]);
      },
    },
  });
  return runtime;
}

test("package world load waits for concurrent work before rolling back", async () => {
  const calls = [];
  const actorGate = deferred();
  const sceneObjects = resource("scene", calls, async () => {
    throw new Error("scene load failed");
  });
  const packageActors = resource("actors", calls, async () => {
    await actorGate.promise;
  });
  const mapLayers = mapResource(calls);
  const attachedObjects = resource("attached", calls);
  const runtime = runtimeWith({
    sceneObjects,
    packageActors,
    mapLayers,
    attachedObjects,
  });

  const loading = runtime.loadWorld(["world-root"]);
  await new Promise(resolve => setImmediate(resolve));

  assert.deepEqual(calls.slice(0, 2), [
    ["scene:load", ["world-root"]],
    ["actors:load", ["world-root"]],
  ]);
  assert.equal(packageActors.loaded, false);
  assert.equal(calls.some(([kind]) => kind.endsWith(":clear")), false);

  actorGate.resolve();
  await assert.rejects(loading, /scene load failed/);

  assert.equal(packageActors.loaded, false);
  assert.equal(mapLayers.loaded, false);
  assert.equal(attachedObjects.loaded, false);
  assert.deepEqual(
    calls.filter(([kind]) => kind.endsWith(":clear")).map(([kind]) => kind),
    ["attached:clear", "scene:clear", "actors:clear", "maps:clear"],
  );
});

for (const failure of ["actors", "maps", "attached"]) {
  test(`package world load rolls every resource back when ${failure} fails`, async () => {
    const calls = [];
    const fail = async (state) => {
      state.loaded = true;
      throw new Error(`${failure} load failed`);
    };
    const sceneObjects = resource("scene", calls);
    const packageActors = resource(
      "actors",
      calls,
      failure === "actors" ? fail : null,
    );
    const mapLayers = mapResource(
      calls,
      failure === "maps"
        ? (state) => {
            state.loaded = true;
            throw new Error("maps load failed");
          }
        : null,
    );
    const attachedObjects = resource(
      "attached",
      calls,
      failure === "attached" ? fail : null,
    );
    const runtime = runtimeWith({
      sceneObjects,
      packageActors,
      mapLayers,
      attachedObjects,
    });

    await assert.rejects(
      runtime.loadWorld(["world-root"]),
      new RegExp(`${failure} load failed`),
    );

    assert.deepEqual(
      [sceneObjects, packageActors, mapLayers, attachedObjects]
        .map(value => value.loaded),
      [false, false, false, false],
    );
    assert.deepEqual(
      calls.filter(([kind]) => kind.endsWith(":clear")).map(([kind]) => kind),
      ["attached:clear", "scene:clear", "actors:clear", "maps:clear"],
    );
  });
}

test("package world loading is separate from selected-program preparation", async () => {
  const calls = [];
  const selected = [{ slot: 1, binding: { primaryPointer: 2, secondaryPointer: 3 } }];
  const program = { id: "selected-owner" };
  const signal = new AbortController().signal;
  const runtime = runtimeWith({
    definition: { actorTags: ["AKIR", "TEST"] },
    sceneObjects: resource("scene", calls),
    packageActors: resource("actors", calls),
    scrollSprites: resource("scroll", calls),
    mapLayers: mapResource(calls),
    attachedObjects: resource("attached", calls),
    presentation: {
      async prepareProgramAssets() {
        calls.push(["presentation:prewarm"]);
        return true;
      },
      async prepareActors(detail, options) {
        assert.deepEqual(detail.actors, ["AKIR", "TEST"]);
        assert.equal(options.signal, signal);
        calls.push(["actors:prewarm-program"]);
        return true;
      },
    },
    activityRuntime: {
      catalog: {
        selectionsForProgram(value, entry) {
          assert.equal(value, program);
          assert.equal(entry, "entry");
          return selected;
        },
      },
      async prepareActivities(value, options) {
        assert.deepEqual(value, selected);
        assert.equal(options.signal, signal);
        calls.push(["activities:prewarm-selected"]);
        return true;
      },
    },
  });

  await runtime.loadWorld(["world-root"]);

  assert.deepEqual(calls.map(([kind]) => kind), [
    "scene:load",
    "actors:load",
    "scroll:load",
    "maps:load",
    "attached:load",
  ]);

  await runtime.prepareCutscene({ program: { entryFunction: "entry" } }, { program, signal });
  assert.deepEqual(calls.slice(-3).map(([kind]) => kind), [
    "presentation:prewarm",
    "activities:prewarm-selected",
    "actors:prewarm-program",
  ]);
});

test("package selection prepares standalone activities and checks cancellation between stages", async () => {
  const controller = new AbortController();
  const activity = { slot: 1, binding: { primaryPointer: 2, secondaryPointer: 3 } };
  const prepared = [];
  let cancel = true;
  const runtime = runtimeWith({
    presentation: {
      async prepareProgramAssets() {
        if (cancel) controller.abort();
      },
    },
    activityRuntime: {
      async prepareActivities(selections) { prepared.push(selections); },
    },
  });
  await assert.rejects(runtime.prepareCutscene({ activity }, { signal: controller.signal }), {
    name: "AbortError",
  });
  assert.deepEqual(prepared, []);
  cancel = false;
  await runtime.prepareCutscene({ activity });
  assert.deepEqual(prepared, [[activity]]);
});

test("cancelled world preparation settles loaders before clearing their resources", async () => {
  const controller = new AbortController();
  const pending = deferred();
  const calls = [];
  const sceneObjects = resource("scene", calls, () => pending.promise);
  const runtime = runtimeWith({ sceneObjects, mapLayers: mapResource(calls) });
  const loading = runtime.loadWorld([], { signal: controller.signal });
  controller.abort();
  pending.resolve();
  await assert.rejects(loading, { name: "AbortError" });
  assert.equal(sceneObjects.loaded, false);
  assert.equal(calls.some(([kind]) => kind === "maps:load"), false);
});

test("program acquisition leaves package ownership closed when actors fail", () => {
  const calls = [];
  const actors = {
    beginProgram(owner, actorTags) {
      calls.push(["actors:begin", owner]);
      assert.deepEqual(actorTags, ["AKIR"]);
      throw new Error("actor lease failed");
    },
  };
  const runtime = programRuntimeWith({ calls, actors });

  assert.throws(
    () => runtime.beginProgram({ program: { id: "owner-program" } }),
    /actor lease failed/,
  );

  assert.equal(runtime.programLease, null);
  assert.deepEqual(calls.map(([kind]) => kind), ["actors:begin"]);
});

test("program acquisition treats an explicit actor rejection as failure", () => {
  const calls = [];
  const actors = {
    beginProgram(owner, actorTags) {
      calls.push(["actors:begin", owner]);
      assert.deepEqual(actorTags, ["AKIR"]);
      return false;
    },
  };
  const runtime = programRuntimeWith({ calls, actors });

  assert.throws(
    () => runtime.beginProgram({ program: { id: "owner-program" } }),
    /native program ownership/,
  );

  assert.equal(runtime.programLease, null);
  assert.deepEqual(calls.map(([kind]) => kind), ["actors:begin"]);
});

test("exact multi-activity programs retain camera ownership between activities", () => {
  const calls = [];
  const runtime = programRuntimeWith({ calls });
  const owner = runtime.beginProgram({
    program: {
      id: "sequence-program",
      preview: { kind: "exact-auth-activity-sequence-v1" },
    },
    sceneState: createNativeSceneGameplayState(),
  });

  assert.deepEqual(
    calls.find(([kind]) => kind === "presentation:begin")[2],
    { continuousActivities: true, actorTags: ["AKIR"] },
  );
  runtime.rollbackProgram(owner, "test-complete");
});

test("package programs release embedded AUTH slots for immediate replay", () => {
  const calls = [];
  const runtime = programRuntimeWith({ calls });
  const binding = { slot: 0, activityId: "OP02/SEQDATA0.AUTH" };
  runtime.activityRuntime = {
    active: false,
    embeddedBindings: () => [binding],
  };
  const sceneState = createNativeSceneGameplayState();
  const detail = {
    program: { id: "sequence-program" },
    sceneState,
  };

  const firstOwner = runtime.beginProgram(detail);
  assert.deepEqual(sceneState.readNativeOperation013eSlot(0), {
    kind: "map-embedded-slot",
    activityId: binding.activityId,
  });
  assert.equal(runtime.completeProgram(firstOwner), true);
  assert.equal(sceneState.readNativeOperation013eSlot(0), null);

  const replayOwner = runtime.beginProgram(detail);
  assert.equal(runtime.completeProgram(replayOwner), true);
  assert.equal(sceneState.readNativeOperation013eSlot(0), null);
});

test("program release resets package state even when actor cleanup fails", () => {
  const calls = [];
  const actors = {
    beginProgram(owner) {
      calls.push(["actors:begin", owner]);
      return true;
    },
    endProgram(owner, reason) {
      calls.push(["actors:end", owner, reason]);
      throw new Error("actor release failed");
    },
    programActor: () => ({ actorCode: "AKIR" }),
    programActors: () => [{
      actorCode: "AKIR",
      root: {
        position: { x: 0, y: 0, z: 0, set() {} },
        rotation: { x: 0, y: 0, z: 0, set() {} },
        scaling: { x: 1, y: 1, z: 1, set() {} },
        rotationQuaternion: null,
        isEnabled: () => true,
        setEnabled() {},
        getDescendants: () => [],
        computeWorldMatrix() {},
      },
    }],
    syncProgramActorTransform: () => true,
  };
  const runtime = programRuntimeWith({ calls, actors });
  const owner = runtime.beginProgram({
    program: { id: "owner-program" },
    sceneState: createNativeSceneGameplayState(),
  });

  assert.throws(
    () => runtime.rollbackProgram(owner, "script-failed"),
    error => (
      error instanceof AggregateError
      && error.errors.length === 1
      && /cleanup failed/.test(error.message)
    ),
  );

  assert.equal(runtime.programLease, null);
  assert.equal(runtime.completeProgram(owner), false);
  assert.deepEqual(calls.map(([kind]) => kind), [
    "actors:begin",
    "presentation:begin",
    "composite:begin",
    "composite:end",
    "presentation:end",
    "actors:end",
    "maps:end",
    "attached:end",
    "music:reset",
    "presentation:reset",
  ]);
});

test("program presentation flushes before a nested AUTH activity starts", async () => {
  const calls = [];
  const runtime = programRuntimeWith({ calls });
  const owner = runtime.beginProgram({
    program: { id: "owner-program" },
    sceneState: createNativeSceneGameplayState(),
  });
  runtime.activityRuntime = {
    active: false,
    acceptsActivity: () => true,
    async startActivity() {
      calls.push(["activity:start"]);
      return { activityId: "embedded", durationFrames: 1 };
    },
  };
  runtime.attachedObjects = null;
  runtime.music.beginActivity = () => calls.push(["music:begin"]);
  calls.length = 0;

  await runtime.nativeActivityAdapter().startActivity({ slot: 0 });

  assert.deepEqual(calls.map(([kind]) => kind), [
    "composite:update",
    "activity:start",
    "music:begin",
  ]);
  runtime.activityRuntime.active = false;
  runtime.presentation.active = false;
  runtime.rollbackProgram(owner, "test-complete");
});

test("completed program shots keep their surfaces until replacement or covered program release", async () => {
  const calls = [];
  const runtime = programRuntimeWith({ calls });
  const owner = runtime.beginProgram({
    program: { id: "owner-program" },
    sceneState: createNativeSceneGameplayState(),
  });
  runtime.activityRuntime = {
    active: null,
    acceptsActivity: () => true,
    async startActivity(detail) {
      this.active = detail;
      calls.push(["activity:start", detail.activityId]);
      return detail;
    },
    stopActivity(detail) {
      calls.push(["activity:stop", detail.activity.activityId]);
      this.active = null;
      return true;
    },
  };
  runtime.music.beginActivity = () => true;
  runtime.music.endActivity = () => true;
  const adapter = runtime.nativeActivityAdapter();
  const first = { activityId: "first" };
  const last = { activityId: "last" };
  await adapter.startActivity(first);
  adapter.stopActivity({ reason: "complete", activity: first });
  assert.equal(runtime.activityRuntime.active, first);
  assert.equal(calls.some(([kind]) => kind === "activity:stop"), false);
  await adapter.startActivity(last);
  adapter.stopActivity({ reason: "complete", activity: last });
  assert.equal(runtime.activityRuntime.active, last);
  runtime.completeProgram(owner);
  assert.deepEqual(calls.filter(([kind]) => kind.startsWith("activity:")), [
    ["activity:start", "first"], ["activity:stop", "first"],
    ["activity:start", "last"], ["activity:stop", "last"],
  ]);
});

test("a cancelled nested AUTH begin releases its late owner without starting music", async () => {
  const calls = [];
  const runtime = programRuntimeWith({ calls });
  const controller = new AbortController();
  const entered = deferred();
  const pending = deferred();
  const presentationOwner = {};
  const released = [];
  runtime.activityRuntime = createNativeAseqActivityRuntime({
    manifest: activityManifest,
    audioManifest: JSON.parse(readFileSync("public/audio/world/drauth/manifest.json", "utf8")),
    loadAsset: path => readFileSync(path),
    presentation: {
      async beginActivity() {
        entered.resolve();
        await pending.promise;
        return presentationOwner;
      },
      advanceActivity() { return true; },
      endActivity(detail) { released.push(detail.owner); return true; },
    },
  });
  runtime.music.beginActivity = () => calls.push(["music:begin"]);
  const record = activityManifest.activities[0];
  const starting = runtime.nativeActivityAdapter().startActivity({
    slot: record.slot,
    binding: { primaryPointer: record.primaryPointer, secondaryPointer: record.secondaryPointer },
  }, { signal: controller.signal });
  await entered.promise;
  controller.abort();
  pending.resolve();
  await assert.rejects(starting, { name: "AbortError" });
  assert.deepEqual(released, [presentationOwner]);
  assert.equal(runtime.activityRuntime.active, null);
  assert.equal(calls.some(([kind]) => kind === "music:begin"), false);
});

for (const exit of ["complete", "cancel", "start-failure"]) {
  test(`nested AUTH soundtrack continues until program ${exit}, then permits replay`, async () => {
    const calls = [];
    const runtime = programRuntimeWith({ calls });
    runtime.attachedObjects = null;
    runtime.music = createNativeCutsceneMusicRuntime({
      cues: [{ startActivity: true, trackId: "soundtrack", loop: true }],
    }, {
      playTemporaryTrack: track => (calls.push(["play", track]), true),
      stopTemporaryTrack: track => (calls.push(["stop", track]), true),
      setPlaybackPaused() {},
    });
    runtime.activityRuntime = {
      active: false,
      async startActivity(detail) { this.active = true; return detail; },
      stopActivity() { this.active = false; return true; },
      rollbackActivity() { this.active = false; return true; },
    };
    const adapter = runtime.nativeActivityAdapter();
    const detail = {
      program: { id: "preview-program", preview: { kind: "exact-auth-activity-sequence-v1" } },
      sceneState: createNativeSceneGameplayState(),
    };
    const owner = runtime.beginProgram(detail);
    await adapter.startActivity({ slot: 0 });
    adapter.stopActivity({});
    assert.equal(calls.filter(([kind]) => kind === "stop").length, 0);
    assert.equal(calls.filter(([kind]) => kind === "maps:end").length, 0);
    await adapter.startActivity({ slot: 0 });
    assert.equal(calls.filter(([kind]) => kind === "play").length, 1);
    if (exit === "complete") {
      adapter.stopActivity({});
      runtime.completeProgram(owner);
    } else if (exit === "cancel") {
      adapter.rollbackActivity("cancelled");
      runtime.rollbackProgram(owner, "cancelled");
    } else {
      adapter.stopActivity({});
      // Preparation now runs inside the activity runtime before presentation.
      // Fail that boundary; this fixture replaces it and cannot invoke the
      // real attached-object preparation hook itself.
      const startActivity = runtime.activityRuntime.startActivity;
      runtime.activityRuntime.startActivity = async () => { throw new Error("activity preparation failed"); };
      await assert.rejects(adapter.startActivity({ slot: 0 }), /activity preparation failed/);
      runtime.activityRuntime.startActivity = startActivity;
      runtime.rollbackProgram(owner, "start-failed");
    }
    assert.equal(calls.filter(([kind]) => kind === "stop").length, 1);
    assert.ok(calls.some(([kind]) => kind === "maps:end"));
    runtime.attachedObjects = null;
    const replayOwner = runtime.beginProgram(detail);
    await adapter.startActivity({ slot: 0 });
    assert.equal(calls.filter(([kind]) => kind === "play").length, 2);
    adapter.stopActivity({});
    runtime.completeProgram(replayOwner);
    assert.equal(calls.filter(([kind]) => kind === "stop").length, 2);
  });
}

test("program ownership acquires and releases native scroll sprites transactionally", () => {
  const calls = [];
  const runtime = programRuntimeWith({ calls });
  runtime.scrollSprites = {
    begin(owner, sceneState) {
      calls.push(["scroll:begin", owner, sceneState]);
      return true;
    },
    end(owner) {
      calls.push(["scroll:end", owner]);
      return true;
    },
  };
  const sceneState = createNativeSceneGameplayState();
  const owner = runtime.beginProgram({
    program: { id: "owner-program" },
    sceneState,
  });
  runtime.rollbackProgram(owner, "test-complete");

  assert.deepEqual(calls.map(([kind]) => kind), [
    "actors:begin",
    "presentation:begin",
    "scroll:begin",
    "composite:begin",
    "composite:end",
    "scroll:end",
    "presentation:end",
    "actors:end",
    "maps:end",
    "attached:end",
    "music:reset",
    "presentation:reset",
  ]);
  assert.equal(calls.find(([kind]) => kind === "scroll:begin")[2], sceneState);
});

test("program context exposes FACE-table state only for owned facial actors", () => {
  const actor = { actorCode: "AKID" };
  const runtime = runtimeWith({
    definition: { music: { cues: [] } },
    programLease: { programId: "owner" },
    programFaceTable: new Map([["AKID", Object.freeze({
      actorTag: "AKID",
      activity: 1,
      refreshCount: 0,
    })]]),
    actors: {
      programActor: actorTag => actorTag === "AKID" ? actor : null,
    },
    presentation: { applyNodeMotionResource: () => false },
  });
  const context = runtime.programContext();

  assert.equal(context.resolveNativeFaceTableActor("AKID"), actor);
  assert.equal(context.resolveNativeFaceTableActor("SINF"), null);
  assert.deepEqual(context.refreshNativeFaceTable({ actorTag: "AKID", actor }), {
    actorTag: "AKID",
    activity: 1,
    refreshCount: 1,
  });
  assert.equal(context.queryNativeFaceActorActivity({ actorTag: "AKID", actor }), 1);
});

test("an individual EVSN Story confrontation owns the original visibility and hand callbacks and releases them on cancellation and replay", async () => {
  const manifest = JSON.parse(readFileSync("play/assets/sakuragaoka/evsn/manifest.json"));
  const audioManifest = JSON.parse(readFileSync("public/audio/world/evsn/manifest.json"));
  const calls = [], handFrames = [];
  const runtime = programRuntimeWith({calls, recordedActivity:{manifest,audioManifest}});
  const cast = manifest.actorTags.map(actorCode => ({actorCode,root:{}}));
  runtime.actors.programActors = () => cast;
  runtime.actors.programActor = runtime.actors.activeActor = tag => cast.find(actor=>actor.actorCode===tag);
  runtime.mapLayers = runtime.attachedObjects = null;
  runtime.music.beginActivity = () => {};
  runtime.activityRuntime.loadAsset = asset => readFileSync(asset);
  runtime.activityRuntime.presentation = {
    beginActivity: () => ({}),
    advanceActivity({frames}) {
      for (const frame of frames) {
        for (const cue of frame.commands) {
          if (cue.name === "hand-pose") handFrames.push([frame.frame,cue.actorTag,cue.side]);
        }
      }
      return true;
    },
    endActivity: () => true,
  };
  const slot = manifest.activities.find(activity=>activity.slot===1);
  const cutscene = {id:"park-story-confrontation",activityProgramPresentation:true,
    activity:{slot:slot.slot,binding:{primaryPointer:slot.primaryPointer,secondaryPointer:slot.secondaryPointer}}};
  await runtime.start(cutscene);
  const first = runtime.programSceneState;
  assert.ok(first);
  assert.equal(first.readObjectPresentationFlag("AKIR"),false);
  assert.equal(first.readObjectPresentationFlag("HRSK"),true);
  for (let frame=1;frame<=1400;frame++) runtime.update(1/30);
  assert.equal(first.readObjectPresentationFlag("AKIR"),true);
  assert.equal(first.readObjectPresentationFlag("HRSK"),false);
  assert.ok(handFrames.some(([frame,tag,side])=>frame===944 && tag==="ENKI" && side==="right"));
  runtime.stop("cancelled");
  assert.equal(runtime.programLease,null);
  assert.equal(runtime.standaloneProgramLease,null);
  await runtime.start(cutscene);
  assert.notEqual(runtime.programSceneState,first);
  assert.equal(runtime.programSceneState.readObjectPresentationFlag("AKIR"),false);
  for (let frame=0;frame<=slot.durationFrames;frame++) runtime.update(1/30);
  assert.equal(runtime.programLease,null);
  assert.equal(runtime.activeCutsceneId,null);
  assert.equal(calls.filter(([operation])=>operation==="actors:begin").length,2);
  assert.equal(calls.filter(([operation])=>operation==="actors:end").length,2);

  // Cancelling after a nested AUTH borrowed its actors but before its async
  // begin resolves must release the outer cast only after the inner rollback.
  const entered = deferred(), resume = deferred();
  runtime.activityRuntime.presentation.beginActivity = async () => {
    runtime.presentation.active = true;
    entered.resolve();
    await resume.promise;
    return {};
  };
  runtime.activityRuntime.presentation.endActivity = () => {
    runtime.presentation.active = false;
    return true;
  };
  const pending = runtime.start(cutscene);
  await entered.promise;
  assert.equal(runtime.stop("cancel-during-prepare"),true);
  assert.ok(runtime.programLease);
  resume.resolve();
  await assert.rejects(pending, {name:"AbortError"});
  assert.equal(runtime.programLease,null);
  assert.equal(runtime.standaloneProgramLease,null);
  assert.equal(runtime.activeCutsceneId,null);

  runtime.activityRuntime.presentation.beginActivity = async () => {throw Error("failed AUTH setup");};
  await assert.rejects(runtime.start(cutscene), /failed AUTH setup/);
  assert.equal(runtime.programLease,null);
  assert.equal(calls.filter(([operation])=>operation==="actors:end").length,4);
});

test("native program presentation renders 0x002e screen fades and 0x0098 map layers and restores them on end", () => {
  const calls = [];
  const fadeEvents = [];
  const layerState = new Map([[3, 1]]);
  const runtime = programRuntimeWith({ calls });
  runtime.programScreenFade = {
    present: (owner, alpha, rgb) => fadeEvents.push(["present", Boolean(owner), alpha, rgb]),
    clear: owner => fadeEvents.push(["clear", Boolean(owner)]),
  };
  runtime.worldMapLayerState = {
    scriptState: layer => layerState.get(layer),
    setScriptState: (layer, value) => layerState.set(layer, value),
    restoreScriptState: (layer, previous) => {
      if (previous === undefined) layerState.delete(layer);
      else layerState.set(layer, previous);
    },
  };
  const sceneState = createNativeSceneGameplayState();
  const lease = runtime.beginProgram({ program: { id: "fade-layer-test" }, sceneState });
  sceneState.writeSceneEightChannelTransition({
    duration: 2,
    endpoints: [[0, 255, 255, 255], [255, 255, 255, 255]],
  });
  sceneState.advanceSceneEightChannelTransition();
  sceneState.nativeNumberedMapLayerState.write(3, 0);
  sceneState.nativeNumberedMapLayerState.write(7, 1);
  assert.equal(runtime.updateProgramPresentation(lease), true);
  assert.deepEqual(fadeEvents, [["present", true, 127, [255, 255, 255]]]);
  assert.equal(layerState.get(3), 0);
  assert.equal(layerState.get(7), 1);
  assert.equal(runtime.rollbackProgram(lease, "cancelled"), true);
  assert.deepEqual(fadeEvents.at(-1), ["clear", true]);
  assert.equal(layerState.get(3), 1);
  assert.equal(layerState.has(7), false);
});
