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

test("SpatialActionTriggerRuntime swaps footwear and plays shoe animations at JHD0 dojo threshold", () => {
  const events = [];
  const runtime = new SpatialActionTriggerRuntime({
    playEmote: (emote) => {
      events.push(`emote:${emote.id}:${emote.loop}`);
      return true;
    },
    setOutdoorFootwear: (enabled) => {
      events.push(`footwear:${enabled}`);
    },
  });
  const world = { id: "exterior", nativeArea: "JHD0" };

  // Start outside dojo -> establishes baseline without triggering
  assert.equal(runtime.update(world, { x: -2, y: 0, z: -22.5 }), null);
  assert.deepEqual(events, []);

  // Step onto dojo floor -> removes shoes (YKB -> YKC)
  const entered = runtime.update(world, { x: 2.5, y: 1.0, z: -22.5 });
  assert.equal(entered.enteredIndoor, true);
  assert.equal(entered.outdoorFootwear, false);
  assert.equal(entered.motionId, "genkanTakeOffShoes");

  // Staying inside does not retrigger
  assert.equal(runtime.update(world, { x: 3.0, y: 1.0, z: -22.0 }), null);

  // Step back outside dojo -> puts on shoes (YKC -> YKB)
  const exited = runtime.update(world, { x: -1.5, y: 0, z: -22.5 });
  assert.equal(exited.enteredIndoor, false);
  assert.equal(exited.outdoorFootwear, true);
  assert.equal(exited.motionId, "genkanPutOnShoes");

  assert.deepEqual(events, [
    "footwear:false",
    "emote:genkanTakeOffShoes:AKI_NUGU_KUTU_225D_F",
    "footwear:true",
    "emote:genkanPutOnShoes:AKI_HAKU_KUTU_225D_F",
  ]);
});

test("SpatialActionTriggerRuntime stops Ryo for JOMO genkan shoe-putting-on and removal vignettes", () => {
  const events = [];
  let wearingOutdoorShoes = false;
  const runtime = new SpatialActionTriggerRuntime({
    playEmote: (emote) => {
      events.push(`emote:${emote.id}:${emote.loop}`);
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
  });
  const world = { id: "interior", nativeArea: "JOMO" };

  // Start in bedroom/hallway -> indoor baseline, no trigger.
  assert.equal(runtime.update(world, { x: -14.8, y: 0, z: 2.5 }), null);
  assert.deepEqual(events, []);

  // Walk past genkan step toward front door dor0 -> locks movement, puts on shoes, hides floor shoes.
  const putOn = runtime.update(world, { x: -14.8, y: -0.22, z: 3.3 });
  assert.equal(putOn.thresholdId, "jomo-genkan-footwear-threshold");
  assert.equal(putOn.enteredIndoor, false);
  assert.equal(putOn.outdoorFootwear, true);
  assert.equal(putOn.motionId, "genkanPutOnShoes");

  // Step back onto wooden hallway -> removes shoes and restores floor shoes.
  const takeOff = runtime.update(world, { x: -14.8, y: 0, z: 2.6 });
  assert.equal(takeOff.enteredIndoor, true);
  assert.equal(takeOff.outdoorFootwear, false);
  assert.equal(takeOff.motionId, "genkanTakeOffShoes");

  runtime.releaseActiveLock();

  assert.deepEqual(events, [
    "footwear:true",
    "floorShoesVisible:false",
    "emote:genkanPutOnShoes:AKI_HAKU_KUTU_225D_F",
    "lock:acquire",
    "footwear:false",
    "floorShoesVisible:true",
    "emote:genkanTakeOffShoes:AKI_NUGU_KUTU_225D_F",
    "lock:release",
    "lock:acquire",
    "lock:release",
  ]);
});
