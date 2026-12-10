import assert from "node:assert/strict";
import test from "node:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import { Scene } from "@babylonjs/core/scene.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { createCombatActorAdapter } from "../play/combat/CombatActorAdapter.js";
import {
  createCombatRootMotionApplier,
} from "../play/combat/CombatRootMotion.js";

test("combat positions refresh within one render frame, including Story model yaw offsets", () => {
  const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode("fighter",scene);
  const actor=createCombatActorAdapter({root,animation:{},getController:()=>null,yawOffset:Math.PI});
  actor.position();root.position.set(3,0,80);actor.setYaw(Math.PI/2);
  assert.deepEqual(actor.position().asArray(),[3,0,80]);
  actor.moveFacing(2);assert.deepEqual(actor.position().asArray(),[5,0,80]);
  assert.equal(actor.yaw(),Math.PI/2);
  scene.dispose();engine.dispose();
});

test("combat root motion maps authored -Z travel into actor forward", () => {
  const root = {
    position: { x: 3, z: 5 },
    rotation: { y: Math.PI / 2 },
  };
  const moved = [];
  const apply = createCombatRootMotionApplier(
    root,
    (position) => moved.push({ ...position }),
  );
  apply({
    playbackRevision: 1,
    generation: 0,
    translation: [0.25, 0, -0.5],
  });
  apply({
    playbackRevision: 1,
    generation: 0,
    translation: [0.75, 0, -2.5],
  });
  assert.ok(Math.abs(root.position.x - 5) < 1e-10);
  assert.ok(Math.abs(root.position.z - 4.5) < 1e-10);
  assert.equal(moved.length, 2);
});

test("a new playback or rebase starts root motion at the current position", () => {
  const root = {
    position: { x: 0, z: 0 },
    rotation: { y: 0 },
  };
  const apply = createCombatRootMotionApplier(root);
  apply({
    playbackRevision: 1,
    generation: 0,
    translation: [0, 0, 0],
  });
  apply({
    playbackRevision: 1,
    generation: 0,
    translation: [0, 0, -1],
  });
  assert.deepEqual(root.position, { x: 0, z: 1 });

  root.position.x = 4;
  root.position.z = 7;
  apply({
    playbackRevision: 1,
    generation: 1,
    translation: [0, 0, -1],
  });
  assert.deepEqual(root.position, { x: 4, z: 7 });
  apply({
    playbackRevision: 1,
    generation: 1,
    translation: [0, 0, -1.5],
  });
  assert.deepEqual(root.position, { x: 4, z: 7.5 });

  apply({
    playbackRevision: 2,
    generation: 0,
    translation: [0.2, 0, -0.2],
  });
  assert.deepEqual(root.position, { x: 4, z: 7.5 });
});

test("a paired victim using attacker yaw crosses over the thrower's shoulder", () => {
  const root = {
    // Victim begins to the right of a thrower at x=0.
    position: { x: 1, z: 0 },
    // Both paired clips use the thrower's right-facing authored orientation.
    rotation: { y: Math.PI / 2 },
  };
  const apply = createCombatRootMotionApplier(root);
  apply({
    playbackRevision: 1,
    generation: 0,
    translation: [-0.006191253662109375, 0, -0.92236328125],
  });
  apply({
    playbackRevision: 1,
    generation: 0,
    translation: [-0.06591796875, 0, 1.5078125],
  });

  assert.ok(root.position.x < 0, "victim finishes left of the thrower");
  assert.ok(
    Math.abs(root.position.x - -1.43017578125) < 1e-10,
    "victim preserves Overthrow's extracted 2.43-unit trajectory",
  );
});

test("collision-aware combat root motion and actor moveBy/strafe clamp against walls", () => {
  const root = { position: { x: 0, z: 0 }, rotation: { y: 0 } };
  const resolveWall = (pos, dx, dz) => {
    const nextZ = pos.z + dz;
    if (nextZ > 1.25) {
      return { x: pos.x + dx, z: 1.25, hitWall: true, wallNormalX: 0, wallNormalZ: -1 };
    }
    return { x: pos.x + dx, z: nextZ, hitWall: false, wallNormalX: 0, wallNormalZ: 0 };
  };
  const apply = createCombatRootMotionApplier(root, () => {}, () => 0, resolveWall);
  apply({ playbackRevision: 1, generation: 0, translation: [0, 0, 0] });
  apply({ playbackRevision: 1, generation: 0, translation: [0, 0, -2.5] });
  assert.equal(root.position.z, 1.25, "root motion cannot push actor through wall");

  const adapterRoot = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { y: 0 },
    getAbsolutePosition() { return this.position; },
  };
  const actor = createCombatActorAdapter({
    root: adapterRoot,
    animation: {},
    getController: () => null,
    resolveMove: resolveWall,
  });
  const hit = actor.moveBy(0, 2.0);
  assert.equal(hit.hitWall, true);
  assert.equal(hit.wallNormalZ, -1);
  assert.equal(adapterRoot.position.z, 1.25);
  actor.strafe(0.5);
  assert.ok(Math.abs(adapterRoot.position.x - 0.5) < 1e-10);
});
