import assert from "node:assert/strict";
import test from "node:test";

import { NativeCutsceneDirector } from "../play/cutscenes/NativeCutsceneDirector.js";
import { NativeCutscenePackageRegistry } from "../play/cutscenes/NativeCutscenePackageRegistry.js";
import { NativeCutscenePackageRuntime } from "../play/cutscenes/NativeCutscenePackageRuntime.js";
import { createNativeAseqAudioPresentation } from "../play/events/NativeAseqAudioPresentation.js";
import { createNativeAseqDialoguePresentation } from "../play/events/NativeAseqDialoguePresentation.js";
import { createNativeAseqPresentationRuntime } from "../play/events/NativeAseqPresentationRuntime.js";

function fakeElement() {
  return {
    hidden: false,
    textContent: "",
    attributes: {},
    children: ["stale"],
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    replaceChildren() {
      this.children = [];
    },
  };
}

function createDialogueDom() {
  return {
    root: fakeElement(),
    speaker: fakeElement(),
    sourceText: fakeElement(),
    japaneseText: fakeElement(),
    options: fakeElement(),
  };
}

function createFakeAudio(source) {
  return {
    source,
    muted: false,
    volume: 1,
    paused: false,
    currentTime: 0,
    duration: 10,
    listeners: new Map(),
    addEventListener(name, listener) {
      this.listeners.set(name, listener);
    },
    removeEventListener(name, listener) {
      if (this.listeners.get(name) === listener) this.listeners.delete(name);
    },
    removeAttribute() {},
    play() {
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    },
  };
}

function assertSubtitleCleared(dom) {
  assert.equal(dom.root.hidden, true);
  assert.equal(dom.root.attributes["aria-hidden"], "true");
  assert.equal(dom.speaker.textContent, "");
  assert.equal(dom.sourceText.textContent, "");
  assert.equal(dom.japaneseText.textContent, "");
  assert.equal(dom.japaneseText.hidden, true);
  assert.equal(dom.options.hidden, true);
  assert.deepEqual(dom.options.children, []);
}

function zhoushanVoiceCommand() {
  return {
    name: "voice",
    actorTag: "SOS_",
    audio: {
      kind: "voice",
      speakerId: "SOS_",
      speakerName: "Zhoushan (SOS)",
      displayText: "Huh?",
      assetUrl: "/zhoushan-huh.wav",
    },
  };
}

function fakeVector() {
  return {
    x: 0,
    y: 0,
    z: 0,
    clone() { return fakeVector(); },
    copyFrom() { return this; },
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; },
  };
}

function packageRuntimeHarness(dom) {
  const runtime = new NativeCutscenePackageRuntime({
    definition: {
      id: "s2-zhoushan",
      worldId: "hk-harbor",
      game: "s2",
      actorDefinitions: [{ actorCode: "SOS_", label: "Zhoushan (SOS)" }],
      actorTags: ["SOS_"],
      assets: {},
      playback: {
        manifest: {
          schema: "new-yokosuka-s2-aseq-activity-pack-v1",
          activities: [
            {
              slot: 0,
              activityId: "zhoushan-shot-1",
              assetPath: "zhoushan.auth",
              binding: { kind: "map-embedded-slot", activityId: "zhoushan-shot-1" },
            },
          ],
        },
      },
    },
    scene: {},
    camera: {
      position: fakeVector(),
      rotation: fakeVector(),
      upVector: fakeVector(),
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
    motionRuntime: { applyActivitySequence: () => true },
    audioPreferences: {
      getState: () => ({ overallVolume: 1, effectsVolume: 1 }),
      subscribe: () => () => {},
    },
    dialogueAudio: { attach() {}, detach() {} },
    dialogueDom: dom,
    musicControls: {
      playTemporaryTrack: () => false,
      setPlaybackPaused: () => true,
      stopTemporaryTrack: () => true,
    },
    fetchArrayBuffer: async () => new ArrayBuffer(0),
    onComplete() {},
    onStopped() {},
  });
  runtime.audio.audioFactory = createFakeAudio;
  const yes = () => true;
  const presentation = createNativeAseqPresentationRuntime({
    audio: runtime.audio,
    actors: { begin: yes, end: yes, applyTransform: yes, applyMotion: yes },
    camera: { begin: yes, end: yes, apply: yes },
  });
  Object.assign(runtime, {
    presentation,
    activityRuntime: {
      active: null,
      rollbackActivity: () => true,
    },
    playback: {
      active: null,
      pendingStart: null,
      stop: () => true,
    },
    music: {
      reset() {},
      clear() {},
      endActivity() {},
    },
  });
  return { runtime, audio: runtime.audio, presentation };
}

test("NativeAseqDialoguePresentation clears DOM text and hides on end, reset, and hide", () => {
  const dom = createDialogueDom();
  const presentation = createNativeAseqDialoguePresentation(dom);
  const owner = {};

  presentation.begin(owner);
  presentation.play(owner, { command: zhoushanVoiceCommand() });
  assert.equal(dom.root.hidden, false);
  assert.equal(dom.speaker.textContent, "Zhoushan (SOS)");
  assert.equal(dom.sourceText.textContent, "Huh?");

  presentation.end(owner);
  assertSubtitleCleared(dom);

  presentation.begin(owner);
  presentation.play(owner, { command: zhoushanVoiceCommand() });
  assert.equal(dom.root.hidden, false);

  presentation.reset();
  assertSubtitleCleared(dom);
});

test("non-complete activity end inside a program immediately clears active subtitles", () => {
  const dom = createDialogueDom();
  const { presentation } = packageRuntimeHarness(dom);
  const programOwner = { id: "program" };

  presentation.beginProgram(programOwner);
  const activityOwner = presentation.beginActivity({
    activityId: "zhoushan-shot-1",
    actors: [],
    initialFrames: [{ frame: 0, commands: [zhoushanVoiceCommand()] }],
  });
  assert.equal(dom.root.hidden, false);
  assert.equal(dom.speaker.textContent, "Zhoushan (SOS)");
  assert.equal(dom.sourceText.textContent, "Huh?");

  presentation.endActivity({ owner: activityOwner, reason: "user-cancelled" });
  assertSubtitleCleared(dom);

  assert.equal(presentation.endProgram(programOwner), true);
  assertSubtitleCleared(dom);
});

test("NativeCutscenePackageRuntime stop and dispose clear active subtitles even on partial teardown", () => {
  const dom = createDialogueDom();
  const { runtime, audio } = packageRuntimeHarness(dom);
  const owner = { id: "orphan-session" };

  audio.begin(owner);
  audio.play(owner, zhoushanVoiceCommand());
  assert.equal(dom.root.hidden, false);
  assert.equal(dom.sourceText.textContent, "Huh?");

  runtime.stop("user-cancelled");
  assertSubtitleCleared(dom);

  audio.begin(owner);
  audio.play(owner, zhoushanVoiceCommand());
  assert.equal(dom.root.hidden, false);

  runtime.playback.stop = () => {
    throw new Error("stop failed");
  };
  assert.throws(() => runtime.dispose(), /stop failed/);
  assertSubtitleCleared(dom);
});

test("NativeCutsceneDirector clears active subtitles on skip (end), stop, complete, and dispose", async () => {
  const dom = createDialogueDom();
  const registry = new NativeCutscenePackageRegistry([
    {
      id: "zhoushan-pkg",
      worldId: "hk-harbor",
      actorDefinitions: [{ actorCode: "SOS_", label: "Zhoushan (SOS)" }],
      actorTags: ["SOS_"],
      assets: { "play/test.bin": "/test.bin" },
      playback: {
        manifest: {},
        binding: { slot: 0, primaryPointer: 1, secondaryPointer: 2 },
      },
    },
  ]);

  let currentRuntime = null;
  let fadeResolve = null;
  const director = new NativeCutsceneDirector({
    registry,
    packageRuntimeOptions: { dialogueDom: dom },
    beforeComplete: () => new Promise(resolve => { fadeResolve = resolve; }),
    acquireGameplay: () => () => {},
    onComplete() {},
    onStopped() {},
    createPackageRuntime: ({ definition, onComplete, onStopped }) => {
      const voicePresentation = createNativeAseqDialoguePresentation({
        ...dom,
        speakerNameForId: id => (id === "SOS_" ? "Zhoushan (SOS)" : null),
      });
      const owner = {};
      currentRuntime = {
        id: definition.id,
        active: false,
        ownsPresentation: false,
        loadWorld() {},
        clearWorld() {},
        showSubtitle() {
          voicePresentation.begin(owner);
          voicePresentation.play(owner, { command: zhoushanVoiceCommand() });
        },
        clearSubtitles() {
          voicePresentation.reset();
        },
        async start() {
          this.active = true;
          this.ownsPresentation = true;
          this.showSubtitle();
          return true;
        },
        update() {},
        stop(reason) {
          this.active = false;
          this.ownsPresentation = false;
          onStopped(reason, "zhoushan-scene");
          return true;
        },
        complete() {
          this.active = false;
          this.ownsPresentation = false;
          onComplete("zhoushan-scene");
        },
        dispose() {
          this.clearSubtitles();
        },
        transportState: () => ({ active: this.active, paused: false }),
        setPaused: () => true,
        seekBySeconds: () => true,
        nativeActivityAdapter: () => ({
          acceptsActivity: () => true,
          startActivity: async () => ({ activityId: "a", durationFrames: 10 }),
          updateActivity: () => true,
          stopActivity: () => true,
          rollbackActivity: () => true,
        }),
      };
      return currentRuntime;
    },
  });

  await director.loadWorld("hk-harbor", []);
  const cutscene = {
    id: "zhoushan-scene",
    worldId: "hk-harbor",
    packageId: "zhoushan-pkg",
    activity: { slot: 0, binding: { primaryPointer: 1, secondaryPointer: 2 } },
  };

  // 1. Skipping via end("user-cancelled") (KeyX) clears subtitle immediately,
  //    even before the fade-to-black barrier finishes.
  await director.start(cutscene);
  assert.equal(dom.root.hidden, false);
  assert.equal(dom.speaker.textContent, "Zhoushan (SOS)");
  assert.equal(dom.sourceText.textContent, "Huh?");

  const ending = director.end("user-cancelled");
  assertSubtitleCleared(dom);
  fadeResolve();
  await ending;
  assertSubtitleCleared(dom);

  // 2. Stopping directly clears active subtitles.
  await director.start(cutscene);
  assert.equal(dom.root.hidden, false);
  director.stop("cancelled");
  assertSubtitleCleared(dom);

  // 3. Natural completion clears active subtitles.
  await director.start(cutscene);
  assert.equal(dom.root.hidden, false);
  currentRuntime.complete();
  assertSubtitleCleared(dom);

  // 4. Disposing while a subtitle is visible clears active subtitles.
  await director.start(cutscene);
  assert.equal(dom.root.hidden, false);
  director.dispose();
  assertSubtitleCleared(dom);
});
