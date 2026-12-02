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
  let unfrozen = 0;
  let computed = 0;
  const child = {
    unfreezeWorldMatrix() { unfrozen += 1; },
    computeWorldMatrix() { computed += 1; },
  };
  return {
    metadata: { runtimeObject: { objectTag: tag } },
    position: new Vector3(...pos),
    rotationQuaternion: Quaternion.Identity(),
    getDescendants() { return [child]; },
    unfreezeWorldMatrix() { unfrozen += 1; },
    computeWorldMatrix() { computed += 1; },
    getMatrixSyncStats() { return { unfrozen, computed }; },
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

test("GenkanShoeChoreography places JHD0 dojo shoes on Step 3, hides while outdoors, swaps per foot, and rotates 180 deg outward over 1s", () => {
  // JHD0 loads LKUT/RKUT at parking coordinates; choreography must relocate and hide them when outdoors.
  const lkut = makeShoeRoot("LKUT", [-14.714, -0.224, 3.205]);
  const rkut = makeShoeRoot("RKUT", [-14.932, -0.232, 3.196]);
  let outdoor = true;
  const footwearStates = [];
  const choreography = new GenkanShoeChoreography({
    getWorld: () => ({ id: "exterior", nativeArea: "JHD0" }),
    getMeshes: () => [lkut, rkut],
    setFootwearState: state => footwearStates.push({ ...state }),
    isOutdoorFootwear: () => outdoor,
    turnDurationSeconds: 1.0,
  });

  // Initial update hides shoes while Ryo is outdoors and places them on Step 3 facing outward (-X).
  choreography.update(0.016);
  assert.equal(lkut.isEnabled(), false);
  assert.equal(rkut.isEnabled(), false);
  assert.ok(lkut.getMatrixSyncStats().unfrozen >= 2, "unfreezes shoe root and child world matrices");
  assert.ok(lkut.getMatrixSyncStats().computed >= 2, "refreshes shoe root and child world matrices");
  assert.ok(Math.abs(lkut.position.y - 0.778) < 1e-4);
  assert.ok(Math.abs(lkut.position.x - 0.455) < 1e-3);

  // Take off entering dojo (facing +X -> inwardAngle = -PI/2): right lifts tick 39, left lifts tick 52.
  choreography.updatePose({ state: "genkanTakeOffShoes:loop", tick: 39 });
  assert.deepEqual(footwearStates.at(-1), { left: true, right: false });
  assert.equal(lkut.isEnabled(), false);
  assert.equal(rkut.isEnabled(), true);
  assert.ok(Math.abs(rkut.position.x - 0.215) < 1e-3);
  assert.ok(Math.abs(rkut.position.z - (-22.555)) < 1e-3, "RKUT sits on Ryo's right (-Z) when facing +X");

  choreography.updatePose({ state: "genkanTakeOffShoes:loop", tick: 52 });
  assert.deepEqual(footwearStates.at(-1), { left: false, right: false });
  assert.equal(lkut.isEnabled(), true);
  assert.equal(rkut.isEnabled(), true);
  assert.ok(Math.abs(lkut.position.z - (-22.345)) < 1e-3, "LKUT sits on Ryo's left (+Z) when facing +X");

  // Completion starts 1s turnaround from inward (-PI/2) to outward (+PI/2) around (0.335, 0.778, -22.45).
  outdoor = false;
  choreography.syncFloorShoes(false, { animateShoeTurn: true });
  for (let i = 0; i < 20; i += 1) choreography.update(0.05);
  assert.equal(choreography.turnAnimation, null);
  assert.ok(Math.abs(lkut.position.x - 0.455) < 1e-3);
  assert.ok(Math.abs(lkut.position.z - (-22.555)) < 1e-3, "LKUT now sits on Ryo's left (-Z) when facing -X");
  assert.ok(Math.abs(rkut.position.z - (-22.345)) < 1e-3, "RKUT now sits on Ryo's right (+Z) when facing -X");

  // Put on leaving dojo (facing -X -> outwardAngle = +PI/2): left tick 25, right tick 40.
  choreography.updatePose({ state: "genkanPutOnShoes:loop", tick: 25 });
  assert.deepEqual(footwearStates.at(-1), { left: true, right: false });
  assert.equal(lkut.isEnabled(), false);
  assert.equal(rkut.isEnabled(), true);

  choreography.updatePose({ state: "genkanPutOnShoes:loop", tick: 40 });
  assert.deepEqual(footwearStates.at(-1), { left: true, right: true });
  assert.equal(lkut.isEnabled(), false);
  assert.equal(rkut.isEnabled(), false);
});
