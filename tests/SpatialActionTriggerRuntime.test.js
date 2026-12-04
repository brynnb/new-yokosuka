import assert from "node:assert/strict";
import test from "node:test";

import {
  SpatialActionTriggerRuntime,
  expectedOutdoorFootwearForWorldPosition,
} from "../play/world/SpatialActionTriggerRuntime.js";

test("expectedOutdoorFootwearForWorldPosition keeps JHD0 yard in shoes and dojo veranda/interior in socks", () => {
  const jhd0 = { id: "exterior", nativeArea: "JHD0" };
  const jomo = { id: "interior", nativeArea: "JOMO" };
  const dobuita = { id: "dobuita", nativeArea: "D000" };

  assert.equal(expectedOutdoorFootwearForWorldPosition(jhd0, { x: -2.0, y: 0.1, z: -22.45 }), true);
  assert.equal(expectedOutdoorFootwearForWorldPosition(jhd0, { x: 0.3, y: 0.774, z: -22.45 }), true);
  assert.equal(expectedOutdoorFootwearForWorldPosition(jhd0, { x: 0.8, y: 1.0, z: -22.45 }), false);
  assert.equal(expectedOutdoorFootwearForWorldPosition(jhd0, { x: 4.6, y: 0.96, z: -22.45 }), false);
  assert.equal(expectedOutdoorFootwearForWorldPosition(jhd0, { x: 9.5, y: 0.96, z: -22.5 }), false);
  assert.equal(expectedOutdoorFootwearForWorldPosition(jomo, { x: -14.84, y: 0, z: 2.0 }), false);
  assert.equal(expectedOutdoorFootwearForWorldPosition(dobuita, { x: 0, y: 0, z: 0 }), true);
});

test("SpatialActionTriggerRuntime stages JHD0 dojo Step 3 take-off and veranda put-on identically to house genkan", async () => {
  const events = [];
  let wearingOutdoorShoes = true;
  let pendingComplete = null;
  let clock = 1000;
  const runtime = new SpatialActionTriggerRuntime({
    approach: async (pose) => {
      events.push(`approach:${pose.position.join(",")}:${pose.yaw.toFixed(2)}`);
    },
    playEmote: (emote, _option, context) => {
      events.push(`emote:${emote.id}:${emote.loop}`);
      pendingComplete = context?.onComplete || null;
      return true;
    },
    setOutdoorFootwear: (enabled) => {
      wearingOutdoorShoes = enabled;
      events.push(`footwear:${enabled}`);
    },
    isOutdoorFootwear: () => wearingOutdoorShoes,
    acquireMovementLock: () => {
      events.push("lock:acquire");
      return () => events.push("lock:release");
    },
    onFootwearChanged: (outdoor, details) => {
      events.push(`floorShoesVisible:${!outdoor}:turn=${Boolean(details?.animateShoeTurn)}`);
    },
    now: () => clock,
  });
  const world = { id: "exterior", nativeArea: "JHD0" };

  // Start in yard -> baseline, no trigger.
  assert.equal(runtime.update(world, { x: -2, y: 0.1, z: -22.45 }, { yawRadians: Math.PI / 2, moving: true }), null);
  assert.deepEqual(events, []);

  // Standing still on Step 3 does not prematurely trigger.
  assert.equal(runtime.update(world, { x: 0.3, y: 0.774, z: -22.45 }, { yawRadians: Math.PI / 2, moving: false }), null);

  // Walking up onto Step 3 facing +X into the dojo -> approaches Step 3 (0.27, 0.774, -22.45, yaw=PI/2), plays 225D take-off.
  const entered = runtime.update(world, { x: 0.3, y: 0.774, z: -22.45 }, { yawRadians: Math.PI / 2, moving: true });
  assert.equal(entered.thresholdId, "jhd0-dojo-footwear-threshold");
  assert.equal(entered.enteredIndoor, true);
  assert.equal(entered.outdoorFootwear, false);
  assert.equal(entered.motionId, "genkanTakeOffShoes");
  assert.equal(entered.approaching, true);

  await new Promise(resolve => setTimeout(resolve, 0));
  pendingComplete?.({ completed: true });
  assert.equal(wearingOutdoorShoes, false);
  assert.equal(runtime.active, false);

  // After cooldown, walking further onto veranda and into dojo (+X) MUST NOT trigger put-on.
  clock += 1000;
  assert.equal(runtime.update(world, { x: 0.76, y: 1.0, z: -22.45 }, { yawRadians: Math.PI / 2, moving: true }), null);
  assert.equal(runtime.update(world, { x: 2.5, y: 1.06, z: -22.45 }, { yawRadians: Math.PI / 2, moving: true }), null);

  // Turning toward stairs on veranda without moving yet MUST NOT trigger prematurely.
  assert.equal(runtime.update(world, { x: 0.76, y: 1.0, z: -22.45 }, { yawRadians: -Math.PI / 2, moving: false }), null);

  // Walking back toward the stairs (-X) -> approaches veranda lip (0.68, 1, -22.45, yaw=-PI/2), plays 225D put-on.
  const exited = runtime.update(world, { x: 0.76, y: 1.0, z: -22.45 }, { yawRadians: -Math.PI / 2, moving: true });
  assert.equal(exited.enteredIndoor, false);
  assert.equal(exited.outdoorFootwear, true);
  assert.equal(exited.motionId, "genkanPutOnShoes");
  assert.equal(exited.approaching, true);

  await new Promise(resolve => setTimeout(resolve, 0));
  pendingComplete?.({ completed: true });
  assert.equal(wearingOutdoorShoes, true);
  assert.equal(runtime.active, false);

  // Continuing down the stairs (-X) after cooldown MUST NOT retrigger take-off.
  clock += 1000;
  assert.equal(runtime.update(world, { x: 0.29, y: 0.774, z: -22.45 }, { yawRadians: -Math.PI / 2, moving: true }), null);

  assert.deepEqual(events, [
    "lock:acquire",
    "approach:0.27,0.774,-22.45:1.57",
    "emote:genkanTakeOffShoes:AKI_NUGU_KUTU_225D_F",
    "footwear:false",
    "floorShoesVisible:true:turn=true",
    "lock:release",
    "lock:acquire",
    "approach:0.68,1,-22.45:-1.57",
    "emote:genkanPutOnShoes:AKI_HAKU_KUTU_225D_F",
    "footwear:true",
    "floorShoesVisible:false:turn=false",
    "lock:release",
  ]);
});

test("SpatialActionTriggerRuntime stages JOMO genkan approach, avoids post-put-on retrigger, and unlocks on emote completion", async () => {
  const events = [];
  let wearingOutdoorShoes = false;
  let pendingComplete = null;
  let clock = 1000;
  const runtime = new SpatialActionTriggerRuntime({
    approach: async (pose) => {
      events.push(`approach:${pose.position.join(",")}:${pose.yaw.toFixed(2)}`);
    },
    playEmote: (emote, _option, context) => {
      events.push(`emote:${emote.id}:${emote.loop}`);
      pendingComplete = context?.onComplete || null;
      return true;
    },
    setOutdoorFootwear: (enabled) => {
      wearingOutdoorShoes = enabled;
      events.push(`footwear:${enabled}`);
    },
    isOutdoorFootwear: () => wearingOutdoorShoes,
    acquireMovementLock: () => {
      events.push("lock:acquire");
      return () => events.push("lock:release");
    },
    onFootwearChanged: (outdoor) => {
      events.push(`floorShoesVisible:${!outdoor}`);
    },
    now: () => clock,
  });
  const world = { id: "interior", nativeArea: "JOMO" };

  // Start in bedroom/hallway -> indoor baseline, no trigger.
  assert.equal(runtime.update(world, { x: -14.84, y: 0, z: 2.5 }, { yawRadians: 0, moving: true }), null);
  assert.deepEqual(events, []);

  // Standing still on doormat while turning does not prematurely trigger.
  assert.equal(runtime.update(world, { x: -14.84, y: 0, z: 2.8 }, { yawRadians: 0, moving: false }), null);

  // Walk toward front door dor0 -> acquires lock, approaches upper lip (-14.84, 0, 2.86, yaw=0), then plays put-on emote.
  const putOn = runtime.update(world, { x: -14.84, y: 0, z: 2.8 }, { yawRadians: 0, moving: true });
  assert.equal(putOn.thresholdId, "jomo-genkan-footwear-threshold");
  assert.equal(putOn.enteredIndoor, false);
  assert.equal(putOn.outdoorFootwear, true);
  assert.equal(putOn.motionId, "genkanPutOnShoes");
  assert.equal(putOn.approaching, true);
  assert.equal(runtime.approaching, true);

  // Let approach promise settle -> starts emote.
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(runtime.approaching, false);
  assert.equal(runtime.active, true);
  assert.equal(wearingOutdoorShoes, false, "footwear waits until emote completes");

  // Complete put-on emote -> swaps footwear, hides LKUT/RKUT, releases lock immediately.
  pendingComplete?.({ completed: true });
  assert.equal(runtime.active, false);
  assert.equal(wearingOutdoorShoes, true);

  // After cooldown, continuing forward toward dor0 (yaw=0) on lower genkan MUST NOT trigger take-off or freeze.
  clock += 1000;
  assert.equal(runtime.update(world, { x: -14.84, y: -0.225, z: 3.25 }, { yawRadians: 0, moving: true }), null);
  assert.equal(runtime.update(world, { x: -14.84, y: -0.225, z: 3.4 }, { yawRadians: 0, moving: true }), null);

  // Turning 180 deg in place without moving yet MUST NOT trigger until walking back toward the house.
  assert.equal(runtime.update(world, { x: -14.84, y: -0.225, z: 3.35 }, { yawRadians: Math.PI, moving: false }), null);

  // Walk back toward the house (yaw=PI, moving=true) -> approaches (-14.84, -0.225, 3.35, yaw=PI) and plays take-off emote.
  const takeOff = runtime.update(world, { x: -14.84, y: -0.225, z: 3.35 }, { yawRadians: Math.PI, moving: true });
  assert.equal(takeOff.enteredIndoor, true);
  assert.equal(takeOff.outdoorFootwear, false);
  assert.equal(takeOff.motionId, "genkanTakeOffShoes");
  assert.equal(takeOff.approaching, true);

  await new Promise(resolve => setTimeout(resolve, 0));
  pendingComplete?.({ completed: true });
  assert.equal(wearingOutdoorShoes, false);
  assert.equal(runtime.active, false);

  // Walking deeper into the house (yaw=PI) after cooldown MUST NOT retrigger put-on.
  clock += 1000;
  assert.equal(runtime.update(world, { x: -14.84, y: 0, z: 2.86 }, { yawRadians: Math.PI, moving: true }), null);

  assert.deepEqual(events, [
    "lock:acquire",
    "approach:-14.84,0,2.86:0.00",
    "emote:genkanPutOnShoes:AKI_HAKU_KUTU_225D_F",
    "footwear:true",
    "floorShoesVisible:false",
    "lock:release",
    "lock:acquire",
    "approach:-14.84,-0.225,3.35:3.14",
    "emote:genkanTakeOffShoes:AKI_NUGU_KUTU_225D_F",
    "footwear:false",
    "floorShoesVisible:true",
    "lock:release",
  ]);
});

test("SpatialActionTriggerRuntime acquires and releases third-person camera detour on start/finish and cancel", async () => {
  const events = [];
  let pendingComplete = null;
  let clock = 10_000;
  const runtime = new SpatialActionTriggerRuntime({
    isOutdoorFootwear: () => false,
    setOutdoorFootwear: () => {},
    now: () => clock,
    retriggerCooldownMs: 0,
    acquireThirdPersonView: () => {
      events.push("view:acquire");
      return () => events.push("view:release");
    },
    playEmote: (_emote, _option, { onComplete }) => {
      pendingComplete = onComplete;
      return true;
    },
  });

  const world = { id: "interior", nativeArea: "JOMO" };
  runtime.update(world, { x: -14.84, y: 0, z: 2.5 }, { yawRadians: 0, moving: true });
  const started = runtime.update(world, { x: -14.84, y: 0, z: 2.8 }, { yawRadians: 0, moving: true });
  assert.ok(started);
  assert.deepEqual(events, ["view:acquire"]);

  pendingComplete?.({ completed: true });
  assert.deepEqual(events, ["view:acquire", "view:release"]);

  // Cancellation also releases the third-person view.
  clock += 1000;
  runtime.update(world, { x: -14.84, y: 0, z: 2.8 }, { yawRadians: 0, moving: true });
  runtime.cancelActiveSequence();
  assert.deepEqual(events, ["view:acquire", "view:release", "view:acquire", "view:release"]);
});

test("leaving the dojo never immediately retriggers take-off if Ryo stays near the veranda lip or walks outward", async () => {
  let wearingOutdoorShoes = false;
  let pendingComplete = null;
  let clock = 5000;
  const runtime = new SpatialActionTriggerRuntime({
    approach: async () => {},
    playEmote: (_emote, _option, context) => {
      pendingComplete = context?.onComplete || null;
      return true;
    },
    setOutdoorFootwear: (enabled) => { wearingOutdoorShoes = enabled; },
    isOutdoorFootwear: () => wearingOutdoorShoes,
    now: () => clock,
  });
  const world = { id: "exterior", nativeArea: "JHD0" };

  // Baseline inside dojo.
  assert.equal(runtime.update(world, { x: 2.0, y: 1.0, z: -22.45 }, { yawRadians: -Math.PI / 2, moving: true }), null);

  // Trigger put-on while leaving the dojo.
  const putOn = runtime.update(world, { x: 0.76, y: 1.0, z: -22.45 }, {
    yawRadians: -Math.PI / 2,
    moving: true,
    movementVector: { x: -1, z: 0 },
  });
  assert.equal(putOn.motionId, "genkanPutOnShoes");

  await new Promise(resolve => setTimeout(resolve, 0));
  pendingComplete?.({ completed: true });
  assert.equal(wearingOutdoorShoes, true);

  // Even after cooldown, if collider is still at x >= 0.52 (veranda lip) while facing outward or standing still,
  // forcedByDepth MUST NOT spin Ryo around into takeOff.
  clock += 1500;
  assert.equal(runtime.update(world, { x: 0.58, y: 0.9, z: -22.45 }, {
    yawRadians: -Math.PI / 2,
    moving: false,
  }), null);
  assert.equal(runtime.update(world, { x: 0.55, y: 0.85, z: -22.45 }, {
    yawRadians: -Math.PI / 2,
    moving: true,
    movementVector: { x: -1, z: 0 },
  }), null);
  // Sideways grazing movement on Step 3 MUST NOT retrigger takeOff either.
  assert.equal(runtime.update(world, { x: 0.30, y: 0.774, z: -22.45 }, {
    yawRadians: 0.25,
    moving: true,
    movementVector: { x: 0.2, z: 0.98 },
  }), null);

  // Deliberately turning straight toward the dojo and walking back in DOES trigger takeOff.
  const takeOff = runtime.update(world, { x: 0.30, y: 0.774, z: -22.45 }, {
    yawRadians: Math.PI / 2,
    moving: true,
    movementVector: { x: 1, z: 0 },
  });
  assert.equal(takeOff?.motionId, "genkanTakeOffShoes");
});
