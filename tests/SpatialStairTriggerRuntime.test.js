import assert from "node:assert/strict";
import test from "node:test";

import { NATIVE_SPATIAL_STAIR_TRIGGERS } from "../play/data/spatial-stair-triggers.generated.js";
import {
  buildPairedStairCatalog,
  createSpatialStairTriggerRuntime,
} from "../play/world/SpatialStairTriggerRuntime.js";

test("buildPairedStairCatalog pairs native OP 0x0181 anchors across all 9 areas", () => {
  const paired = buildPairedStairCatalog(NATIVE_SPATIAL_STAIR_TRIGGERS);
  assert.equal(paired.size, Object.keys(NATIVE_SPATIAL_STAIR_TRIGGERS).length);
  let totalAnchors = 0;
  let pairedAnchors = 0;
  for (const entries of paired.values()) {
    totalAnchors += entries.length;
    pairedAnchors += entries.filter(entry => entry.end !== null).length;
  }
  assert.equal(totalAnchors, 62);
  assert.ok(pairedAnchors >= 54, `Expected >= 54 paired stair anchors, got ${pairedAnchors}`);
});

test("SpatialStairTriggerRuntime traverses a paired D000 staircase and releases lock cleanly", () => {
  const poses = [];
  let lockCount = 0;
  const runtime = createSpatialStairTriggerRuntime({
    acquireMovementLock: () => {
      lockCount += 1;
      return () => {
        lockCount -= 1;
      };
    },
    applyPose: pose => poses.push(pose),
  });

  // First D000 stair anchor: [-120.7995, -1.573, 78.3143] -> browser x = +120.7995
  const first = NATIVE_SPATIAL_STAIR_TRIGGERS.D000[0];
  const startPos = { x: -first.position[0], y: first.position[1], z: first.position[2] };
  const facing = (first.requiredFacingRaw * Math.PI * 2) / 65536;

  // Standing still does not trigger
  assert.equal(runtime.update({
    area: "D000",
    position: startPos,
    yawRadians: facing,
    movingForward: false,
    deltaSeconds: 1 / 30,
  }), null);

  // Walking forward starts traversal and locks movement
  const started = runtime.update({
    area: "D000",
    position: startPos,
    yawRadians: facing,
    movingForward: true,
    deltaSeconds: 1 / 30,
  });
  assert.equal(started.status, "started");
  assert.equal(started.direction, "up");
  assert.equal(lockCount, 1);
  assert.equal(runtime.traversing, true);

  // Advance until completion
  let result = null;
  for (let i = 0; i < 80; i += 1) {
    result = runtime.update({
      area: "D000",
      position: startPos,
      yawRadians: facing,
      movingForward: true,
      deltaSeconds: 0.05,
    });
    if (result?.status === "completed") break;
  }
  assert.equal(result?.status, "completed");
  assert.equal(lockCount, 0);
  assert.equal(runtime.traversing, false);
  assert.ok(poses.length > 0);
  assert.ok(poses[poses.length - 1].y > startPos.y + 1.0);
});
