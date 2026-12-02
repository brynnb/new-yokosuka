import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "@babylonjs/core";

import {
  GENKAN_SHOE_ANGLE_DOORWARD,
  GENKAN_SHOE_ANGLE_INWARD,
  GenkanShoeChoreography,
  resolveGenkanShoeStage,
} from "../play/world/GenkanShoeChoreography.js";

function makeShoeRoot(tag, pos) {
  let enabled = true;
  return {
    metadata: { runtimeObject: { objectTag: tag } },
    position: new Vector3(...pos),
    rotationQuaternion: Quaternion.Identity(),
    setEnabled(value) {
      enabled = Boolean(value);
    },
    isEnabled() {
      return enabled;
    },
  };
}

test("GenkanShoeChoreography swaps right then left foot on take-off (facing -Z) and rotates floor shoes 180 deg to face the door (+Z) over 1s", () => {
  const lkut = makeShoeRoot("LKUT", [-14.7317, -0.2442, 3.2782]);
  const rkut = makeShoeRoot("RKUT", [-14.9429, -0.2492, 3.2643]);
  const footwearStates = [];
  const choreography = new GenkanShoeChoreography({
    getWorld: () => ({ id: "interior", nativeArea: "JOMO" }),
    getMeshes: () => [lkut, rkut],
    setFootwearState: state => footwearStates.push({ ...state }),
    turnDurationSeconds: 1.0,
  });

  // Start of take-off: Ryo wears both shoes, floor shoes hidden.
  choreography.updatePose({ state: "genkanTakeOffShoes:loop", tick: 10 });
  assert.deepEqual(footwearStates.at(-1), { left: true, right: true });
  assert.equal(lkut.isEnabled(), false);
  assert.equal(rkut.isEnabled(), false);

  // Tick 39: right foot lifts out onto doormat -> right sock on Ryo, RKUT stays on stone floor facing -Z at -14.9429.
  choreography.updatePose({ state: "genkanTakeOffShoes:loop", tick: 39 });
  assert.deepEqual(footwearStates.at(-1), { left: true, right: false });
  assert.equal(lkut.isEnabled(), false);
  assert.equal(rkut.isEnabled(), true);
  assert.ok(Math.abs(rkut.position.x - (-14.9429)) < 1e-3);
  assert.ok(Math.abs(rkut.position.z - 3.2643) < 1e-3);

  // Tick 52: left foot lifts out onto doormat -> both socks on Ryo, LKUT stays on stone floor facing -Z at -14.7317.
  choreography.updatePose({ state: "genkanTakeOffShoes:loop", tick: 52 });
  assert.deepEqual(footwearStates.at(-1), { left: false, right: false });
  assert.equal(lkut.isEnabled(), true);
  assert.equal(rkut.isEnabled(), true);
  assert.ok(Math.abs(lkut.position.x - (-14.7317)) < 1e-3);
  assert.ok(Math.abs(lkut.position.z - 3.2782) < 1e-3);

  // On completion: trigger 1.0s smooth turnaround from inward (0) -> doorward (PI).
  choreography.syncFloorShoes(false, { animateShoeTurn: true });
  assert.ok(choreography.turnAnimation);
  assert.ok(Math.abs(rkut.position.x - (-14.9429)) < 1e-3, "starts facing inward at native pose");

  // At 0.5s (midpoint = PI/2), shoes are midway around their pair center and keep constant spacing.
  for (let i = 0; i < 10; i += 1) choreography.update(0.05);
  const midDist = Math.hypot(lkut.position.x - rkut.position.x, lkut.position.z - rkut.position.z);
  const restDist = Math.hypot(-14.7317 - (-14.9429), 3.2782 - 3.2643);
  assert.ok(Math.abs(midDist - restDist) < 1e-4, "pair spacing stays constant throughout rotation");
  assert.ok(Math.abs(lkut.position.x - (-14.8373)) < 0.02, "midway at 90 deg rotation");

  // Finish remaining 0.5s -> settled facing +Z toward the front door (LKUT at -14.9429, RKUT at -14.7317).
  for (let i = 0; i < 10; i += 1) choreography.update(0.05);
  assert.equal(choreography.turnAnimation, null);
  assert.ok(Math.abs(lkut.position.x - (-14.9429)) < 1e-4);
  assert.ok(Math.abs(lkut.position.z - 3.2643) < 1e-4);
  assert.ok(Math.abs(rkut.position.x - (-14.7317)) < 1e-4);
  assert.ok(Math.abs(rkut.position.z - 3.2782) < 1e-4);
});

test("GenkanShoeChoreography swaps left then right foot during put-on (facing +Z) and snaps mid-turn shoes before approach", () => {
  const lkut = makeShoeRoot("LKUT", [-14.7317, -0.2442, 3.2782]);
  const rkut = makeShoeRoot("RKUT", [-14.9429, -0.2492, 3.2643]);
  const footwearStates = [];
  const choreography = new GenkanShoeChoreography({
    getWorld: () => ({ id: "interior", nativeArea: "JOMO" }),
    getMeshes: () => [lkut, rkut],
    setFootwearState: state => footwearStates.push({ ...state }),
  });

  // Start a turnaround, then interrupt with put-on approach -> snaps straight to door-facing (+Z) pose.
  choreography.syncFloorShoes(false, { animateShoeTurn: true });
  choreography.update(0.2);
  choreography.prepareForSequence("genkanPutOnShoes");
  assert.equal(choreography.turnAnimation, null);
  assert.ok(Math.abs(lkut.position.x - (-14.9429)) < 1e-4);

  choreography.updatePose({ state: "genkanPutOnShoes:loop", tick: 10 });
  assert.deepEqual(footwearStates.at(-1), { left: false, right: false });
  assert.equal(lkut.isEnabled(), true);
  assert.equal(rkut.isEnabled(), true);

  // Tick 25: left foot lands inside LKUT (doorward at -14.9429).
  choreography.updatePose({ state: "genkanPutOnShoes:loop", tick: 25 });
  assert.deepEqual(footwearStates.at(-1), { left: true, right: false });
  assert.equal(lkut.isEnabled(), false);
  assert.equal(rkut.isEnabled(), true);

  // Tick 40: right foot lands inside RKUT (doorward at -14.7317).
  choreography.updatePose({ state: "genkanPutOnShoes:loop", tick: 40 });
  assert.deepEqual(footwearStates.at(-1), { left: true, right: true });
  assert.equal(lkut.isEnabled(), false);
  assert.equal(rkut.isEnabled(), false);

  // Allowance variant cues resolve cleanly as well.
  assert.equal(resolveGenkanShoeStage("genkanTakeOffShoes:loop", 39).angle, GENKAN_SHOE_ANGLE_INWARD);
  assert.equal(resolveGenkanShoeStage("genkanPutOnShoesAllowance:loop", 82).angle, GENKAN_SHOE_ANGLE_DOORWARD);
  assert.deepEqual(resolveGenkanShoeStage("genkanPutOnShoesAllowance:loop", 82).ryo, { left: true, right: false });
  assert.deepEqual(resolveGenkanShoeStage("genkanPutOnShoesAllowance:loop", 104).ryo, { left: true, right: true });
});
