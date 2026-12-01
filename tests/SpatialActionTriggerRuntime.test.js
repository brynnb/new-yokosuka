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
