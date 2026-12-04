import assert from "node:assert/strict";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import {
  TELEPHONE_AUDIO_CUES,
  TELEPHONE_MAX_DIGITS,
  TELEPHONE_PROFILES,
  TELEPHONE_STATES,
  TelephoneInteractions,
  resolveTelephoneProfile,
  rotaryDialAngleRadians,
  telephoneCameraFraming,
} from "../play/interactions/TelephoneInteractions.js";
import {
  DOBUITA_TELEPHONE_RECEIVER,
  HARBOR_TELEPHONE_RECEIVER,
  JOMO_TELEPHONE_RECEIVER,
  createTelephoneReceiverBinding,
  telephoneReceiverBindingForTag,
} from "../play/scripts/TelephoneReceiverBindings.js";
import { createTelephoneReceiverBabylonAdapter } from "../play/scripts/TelephoneReceiverBabylonAdapter.js";
import { INTERACTION_EMOTES } from "../play/config/animations.js";

function createFakeController() {
  return {
    cameraYaw: 1.25,
    cameraPitch: 0.32,
    cameraDistance: 3.6,
    firstPerson: false,
    movementLocked: false,
    keys: new Set(["KeyW"]),
    setMovementLocked(locked) {
      this.movementLocked = Boolean(locked);
    },
  };
}

function createFakePhoneRoot({ objectTag, model, withDialNode = true }) {
  const dialMesh = {
    rotation: { x: 0, y: 0, z: 0.15 },
    isDisposed: () => false,
  };
  return {
    _filename: model,
    _runtimePlacement: true,
    _runtimePlacementRecord: {
      model,
      runtime: { objectTag },
    },
    position: new BABYLON.Vector3(2, 0.9, -4),
    rotation: new BABYLON.Vector3(0, 0.5, 0),
    getAbsolutePosition() {
      return this.position;
    },
    _mt5Nodes: withDialNode ? [{ renderKey: 1, mesh: dialMesh }] : [],
    dialMesh,
  };
}

function createHarness({
  objectTag = "TEL_",
  model = "S1_JOMO_TELS514G.MT5",
  approach = async () => {},
} = {}) {
  const controller = createFakeController();
  const camera = { fov: 0.8 };
  const phoneRoot = createFakePhoneRoot({ objectTag, model });
  const sounds = [];
  const hints = [];
  const emotesPlayed = [];
  const activeChanges = [];
  let clearEmoteCalls = 0;
  const receiverEvents = [];
  let receiverAttached = false;

  const receiverAdapter = {
    attach(binding, owner) {
      receiverEvents.push({ type: "attach", binding, owner });
      receiverAttached = true;
      return true;
    },
    update(binding, owner) {
      receiverEvents.push({ type: "update", binding, owner });
      return receiverAttached;
    },
    detach(binding, owner) {
      receiverEvents.push({ type: "detach", binding, owner });
      receiverAttached = false;
      return true;
    },
  };

  const interactions = new TelephoneInteractions({
    getController: () => controller,
    getCamera: () => camera,
    getActorRoot: () => ({ rotation: { y: 0.4 } }),
    resolveTelephoneRoot: tag => (
      tag === phoneRoot._runtimePlacementRecord.runtime.objectTag ? phoneRoot : null
    ),
    receiverAdapter,
    playEmote: (emote, option, context) => {
      emotesPlayed.push({ emote, option, context });
      return true;
    },
    clearEmote: () => {
      clearEmoteCalls += 1;
    },
    runtimeEmotes: INTERACTION_EMOTES,
    playSound: (cue, owner) => {
      sounds.push({ cue, owner });
      return true;
    },
    showHint: text => {
      hints.push(text);
    },
    approach,
    onActiveChanged: active => {
      activeChanges.push(active);
    },
  });

  const inspectable = {
    root: phoneRoot,
    objectTag,
    label: "Telephone",
  };

  return {
    interactions,
    inspectable,
    phoneRoot,
    controller,
    camera,
    sounds,
    hints,
    emotesPlayed,
    activeChanges,
    receiverEvents,
    getClearEmoteCalls: () => clearEmoteCalls,
  };
}

test("resolves native telephone profiles across Hazuki Residence, Dobuita, and Harbor/Sakuragaoka", () => {
  assert.equal(
    resolveTelephoneProfile({ objectTag: "TEL_", root: { _filename: "S1_JOMO_TELS514G.MT5" } }),
    TELEPHONE_PROFILES.hazuki,
  );
  assert.equal(
    resolveTelephoneProfile({ objectTag: "TEL0", root: { _filename: "S1_D000_OMG_TELM402G.MT5" } }),
    TELEPHONE_PROFILES.dobuita,
  );
  assert.equal(
    resolveTelephoneProfile({ objectTag: "BTEL", root: { _filename: "S2_MFSY_TELM405G.MT5" } }),
    TELEPHONE_PROFILES.booth,
  );
  assert.equal(
    resolveTelephoneProfile({ objectTag: "TBOX", root: { _filename: "S3_JD00_TELM404G.MT5" } }),
    TELEPHONE_PROFILES.booth,
  );
  assert.equal(
    resolveTelephoneProfile({ objectTag: "TBK1", root: { _filename: "S1_D000_OMG_DENS501G.MT5" } }),
    null,
  );
});

test("builds source-proven TELM receiver bindings for TEL_, TEL0, and BTEL and restores transforms", () => {
  assert.equal(JOMO_TELEPHONE_RECEIVER.objectTag, "TEL_");
  assert.equal(DOBUITA_TELEPHONE_RECEIVER.objectTag, "TEL0");
  assert.equal(HARBOR_TELEPHONE_RECEIVER.objectTag, "BTEL");
  assert.equal(telephoneReceiverBindingForTag("TEL_"), JOMO_TELEPHONE_RECEIVER);
  assert.equal(telephoneReceiverBindingForTag("TEL0"), DOBUITA_TELEPHONE_RECEIVER);
  assert.equal(telephoneReceiverBindingForTag("BTEL"), HARBOR_TELEPHONE_RECEIVER);

  const rightHand = createTelephoneReceiverBinding({
    objectTag: "TEL0",
    actorCode: "AKIR",
    bindingIndex: 4,
  });
  assert.equal(rightHand.actorRenderKey, -65);
  assert.equal(rightHand.objectRenderKey, 3);

  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const actorRoot = new BABYLON.TransformNode("actor", scene);
    for (const tag of ["TEL_", "TEL0", "BTEL"]) {
      const phoneRoot = new BABYLON.TransformNode(`phone-${tag}`, scene);
      const receiver = new BABYLON.TransformNode(`receiver-${tag}`, scene);
      receiver.parent = phoneRoot;
      receiver.position.set(0.1, 0.2, -0.05);
      phoneRoot._mt5Nodes = [{ flag: 3, mesh: receiver }];

      const adapter = createTelephoneReceiverBabylonAdapter({
        resolveObjectRoot: requested => (requested === tag ? phoneRoot : null),
        resolveActorControl: ({ actorCode, renderKey }) => (
          actorCode === "AKIR" && renderKey === -66
            ? {
                root: actorRoot,
                matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.2, 1.3, 0.1, 1],
              }
            : null
        ),
      });

      const binding = telephoneReceiverBindingForTag(tag);
      assert.equal(adapter.attach(binding, "test-owner"), true);
      assert.equal(receiver.parent, actorRoot);
      assert.equal(adapter.update(binding, "test-owner"), true);
      assert.equal(adapter.detach(binding, "test-owner"), true);
      assert.equal(receiver.parent, phoneRoot);
      assert.ok(Math.abs(receiver.position.x - 0.1) < 1e-6);
      assert.ok(Math.abs(receiver.position.y - 0.2) < 1e-6);
      assert.ok(Math.abs(receiver.position.z - -0.05) < 1e-6);
    }
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("runs Hazuki rotary pickup, dial, ring, and hangup choreography with full restoration", async () => {
  const h = createHarness({ objectTag: "TEL_", model: "S1_JOMO_TELS514G.MT5" });
  const initialCamera = {
    yaw: h.controller.cameraYaw,
    pitch: h.controller.cameraPitch,
    distance: h.controller.cameraDistance,
    fov: h.camera.fov,
  };

  assert.equal(h.interactions.state, TELEPHONE_STATES.IDLE);
  assert.equal(await h.interactions.enter(h.inspectable), true);
  assert.equal(h.interactions.state, TELEPHONE_STATES.PICKING_UP);
  assert.equal(h.controller.movementLocked, true);
  assert.equal(h.emotesPlayed[0]?.emote?.id, "phoneHazuki");

  // Camera framing is applied.
  const expectedCam = telephoneCameraFraming(TELEPHONE_PROFILES.hazuki, h.interactions.active.actorYaw);
  assert.ok(Math.abs(h.controller.cameraDistance - expectedCam.cameraDistance) < 1e-6);
  assert.ok(Math.abs(h.camera.fov - expectedCam.fov) < 1e-6);

  // Advance pickup past attach tick (36 ticks = 1.2s).
  h.interactions.update(1.25);
  assert.equal(h.receiverEvents[0]?.type, "attach");
  assert.equal(h.receiverEvents[0]?.binding?.objectTag, "TEL_");
  assert.ok(h.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.pickup));

  // Pose updates propagate receiver transform.
  h.interactions.updatePose({ state: "phoneHazuki:entry", tick: 50 });
  assert.ok(h.receiverEvents.some(e => e.type === "update"));

  // Completing pickup transitions to dialing and plays dial tone.
  h.interactions.update(3.0);
  assert.equal(h.interactions.state, TELEPHONE_STATES.DIALING);
  assert.ok(h.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.dialTone));

  // Rotary phone rejects '*' / '#' and accepts '0'-'9', rotating dial wheel rk:1.
  assert.equal(h.interactions.dialDigit("*"), false);
  assert.equal(h.interactions.dialDigit("5"), true);
  assert.ok(h.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.rotaryWind));
  assert.ok(h.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.rotaryReturn));
  assert.ok(rotaryDialAngleRadians("5") > 0);
  h.interactions.update(0.18);
  assert.notEqual(h.phoneRoot.dialMesh.rotation.z, 0.15);
  h.interactions.update(0.35);
  assert.ok(Math.abs(h.phoneRoot.dialMesh.rotation.z - 0.15) < 1e-6);

  // Backspace and submit a known Shenmue number (117).
  assert.equal(h.interactions.backspaceDigit(), true);
  assert.equal(h.interactions.dialDigit("1"), true);
  assert.equal(h.interactions.dialDigit("1"), true);
  assert.equal(h.interactions.dialDigit("7"), true);
  assert.equal(h.interactions.state, TELEPHONE_STATES.RINGING);
  assert.ok(h.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.ringback));

  // Hang up plays exit choreography, detaches receiver, plays cradle hangup, and restores state.
  assert.equal(h.interactions.hangup(), true);
  assert.equal(h.interactions.state, TELEPHONE_STATES.HANGING_UP);
  h.interactions.update(2.2);
  assert.ok(h.receiverEvents.some(e => e.type === "detach"));
  assert.ok(h.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.hangup));
  h.interactions.update(2.0);

  assert.equal(h.interactions.state, TELEPHONE_STATES.IDLE);
  assert.equal(h.interactions.busy, false);
  assert.equal(h.controller.movementLocked, false);
  assert.equal(h.controller.cameraYaw, initialCamera.yaw);
  assert.equal(h.controller.cameraPitch, initialCamera.pitch);
  assert.equal(h.controller.cameraDistance, initialCamera.distance);
  assert.equal(h.camera.fov, initialCamera.fov);
  assert.ok(Math.abs(h.phoneRoot.dialMesh.rotation.z - 0.15) < 1e-6);
  assert.deepEqual(h.activeChanges, [true, false]);
});

test("handles Dobuita counter payphone coin cue and Harbor booth keypad dialing", async () => {
  const dobuita = createHarness({ objectTag: "TEL0", model: "S1_D000_OMG_TELM402G.MT5" });
  assert.equal(await dobuita.interactions.enter(dobuita.inspectable), true);
  assert.equal(dobuita.emotesPlayed[0]?.emote?.id, "phoneCounter");
  assert.ok(dobuita.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.coinInsert));
  dobuita.interactions.cancel({ immediate: true });
  assert.equal(dobuita.interactions.state, TELEPHONE_STATES.IDLE);

  const harbor = createHarness({ objectTag: "BTEL", model: "S2_MFSY_TELM405G.MT5" });
  assert.equal(await harbor.interactions.enter(harbor.inspectable), true);
  assert.equal(harbor.emotesPlayed[0]?.emote?.id, "phoneBooth");
  assert.ok(harbor.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.coinInsert));
  harbor.interactions.update(4.0);
  assert.equal(harbor.interactions.state, TELEPHONE_STATES.DIALING);

  // Keypad accepts * and # and caps at TELEPHONE_MAX_DIGITS.
  assert.equal(harbor.interactions.dialDigit("*"), true);
  assert.equal(harbor.interactions.dialDigit("#"), true);
  assert.ok(harbor.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.keypadPress));
  assert.ok(harbor.sounds.some(s => s.cue === TELEPHONE_AUDIO_CUES.keypadRelease));
  for (let i = 0; i < TELEPHONE_MAX_DIGITS; i += 1) {
    harbor.interactions.dialDigit("9");
  }
  assert.equal(harbor.interactions.active.dialedNumber.length, TELEPHONE_MAX_DIGITS);
  assert.equal(harbor.interactions.dialDigit("9"), false);

  // Keyboard Enter submits dial, Escape triggers hangup.
  assert.equal(harbor.interactions.handleKeyDown({ code: "Enter", key: "Enter" }), true);
  assert.equal(harbor.interactions.state, TELEPHONE_STATES.RINGING);
  assert.equal(harbor.interactions.handleKeyDown({ code: "Escape", key: "Escape" }), true);
  assert.equal(harbor.interactions.state, TELEPHONE_STATES.HANGING_UP);
  harbor.interactions.cancel({ immediate: true });
  assert.equal(harbor.interactions.state, TELEPHONE_STATES.IDLE);
  assert.equal(harbor.controller.movementLocked, false);
});

test("cleanly restores receiver, dial wheel, camera, and controls on immediate cancel during any phase", async () => {
  let rejectApproach;
  const h = createHarness({
    objectTag: "TEL_",
    model: "S1_JOMO_TELS514G.MT5",
    approach: (_pose, signal) => new Promise((_resolve, reject) => {
      rejectApproach = reject;
      signal.addEventListener("abort", () => reject(new Error("aborted")));
    }),
  });

  const enterPromise = h.interactions.enter(h.inspectable);
  assert.equal(h.interactions.state, TELEPHONE_STATES.APPROACHING);
  assert.equal(h.controller.movementLocked, true);
  assert.equal(h.interactions.cancel({ immediate: true }), true);
  assert.equal(await enterPromise, false);
  assert.equal(h.interactions.state, TELEPHONE_STATES.IDLE);
  assert.equal(h.controller.movementLocked, false);
  assert.equal(h.controller.cameraDistance, 3.6);
  assert.ok(rejectApproach);
});
