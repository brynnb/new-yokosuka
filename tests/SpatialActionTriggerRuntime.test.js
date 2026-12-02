import assert from "node:assert/strict";
import test from "node:test";

import {
  SpatialActionTriggerRuntime,
  findMatchingStairTrigger,
  spatialStairTriggersForArea,
} from "../play/world/SpatialActionTriggerRuntime.js";
import { NATIVE_SPATIAL_STAIR_TRIGGERS } from "../play/data/spatial-stair-triggers.generated.js";

test("generated 0x0181 stair trigger catalog covers all 62 unique native records across 8 areas", () => {
  const areas = Object.keys(NATIVE_SPATIAL_STAIR_TRIGGERS).sort();
  assert.deepEqual(areas, ["D000", "DMAJ", "DYKZ", "JD00", "JHD0", "JU00", "MS08", "MS8S"]);
  const total = areas.reduce(
    (sum, area) => sum + spatialStairTriggersForArea(area).length,
    0,
  );
  assert.equal(total, 62);

  // JHD0 dojo steps: native [0.4, 0, -22.5] -> browser [-0.4, 0, -22.5]
  const match = findMatchingStairTrigger("JHD0", { x: -0.4, y: 0, z: -22.5 });
  assert.ok(match, "expected JHD0 dojo bottom step match");
  assert.equal(match.direction, "up");
  assert.equal(match.stepCount, 4);
});

test("SpatialActionTriggerRuntime swaps footwear and plays flat shoe animations at JHD0 dojo threshold", () => {
  const events = [];
  let pendingComplete = null;
  let clock = 1000;
  const runtime = new SpatialActionTriggerRuntime({
    playEmote: (emote, _option, context) => {
      events.push(`emote:${emote.id}:${emote.loop}`);
      pendingComplete = context?.onComplete || null;
      return true;
    },
    setOutdoorFootwear: (enabled) => {
      events.push(`footwear:${enabled}`);
    },
    now: () => clock,
  });
  const world = { id: "exterior", nativeArea: "JHD0" };

  // Start outside dojo -> establishes baseline without triggering
  assert.equal(runtime.update(world, { x: -2, y: 0, z: -22.5 }), null);
  assert.deepEqual(events, []);

  // Step onto dojo floor -> plays flat dojoTakeOffShoes and swaps to indoor socks on completion
  const entered = runtime.update(world, { x: 2.5, y: 1.0, z: -22.5 });
  assert.equal(entered.enteredIndoor, true);
  assert.equal(entered.outdoorFootwear, false);
  assert.equal(entered.motionId, "dojoTakeOffShoes");
  pendingComplete?.({ completed: true });
  clock += 1000;

  // Staying inside does not retrigger
  assert.equal(runtime.update(world, { x: 3.0, y: 1.0, z: -22.0 }), null);

  // Step back outside dojo -> plays flat dojoPutOnShoes and swaps to outdoor shoes on completion
  const exited = runtime.update(world, { x: -1.5, y: 0, z: -22.5 });
  assert.equal(exited.enteredIndoor, false);
  assert.equal(exited.outdoorFootwear, true);
  assert.equal(exited.motionId, "dojoPutOnShoes");
  pendingComplete?.({ completed: true });

  assert.deepEqual(events, [
    "emote:dojoTakeOffShoes:AKI_AKI_NUGU_KUTU",
    "footwear:false",
    "emote:dojoPutOnShoes:AKI_HAKU_KUTU_F",
    "footwear:true",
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
