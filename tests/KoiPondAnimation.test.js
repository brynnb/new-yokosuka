import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";
import {
  createKoiSwimSchool,
  evaluateKoiRigPose,
  JHD0_KOI_POND_SPEC,
  KOI_RENDER_NODE_KEYS,
  koiForwardVector,
  koiYawForDirection,
  pondSignedClearance,
  stepKoiSwimSchool,
} from "../src/KoiPondAnimation.js";
import { InspectableInteractions } from "../play/interactions/InspectableInteractions.js";

const jhd0Placements = JSON.parse(
  fs.readFileSync(
    new URL("../play/data/jhd0-runtime-placements.json", import.meta.url),
    "utf8",
  ),
);
const AUTHORED_JHD0_KOIS = jhd0Placements.placements
  .filter((placement) => /^KOI\d$/.test(placement.runtime?.objectTag || ""))
  .map((placement) => ({
    tag: placement.runtime.objectTag,
    x: placement.position[0],
    y: placement.position[1],
    z: placement.position[2],
    yaw: (placement.rotationDegrees?.[1] || 0) * (Math.PI / 180),
    scale: placement.scale?.[0] || 2,
  }));

test("JHD0 pond geometry admits all authored koi spawns and excludes center rock and banks", () => {
  assert.equal(AUTHORED_JHD0_KOIS.length, 5);
  for (const koi of AUTHORED_JHD0_KOIS) {
    const info = pondSignedClearance(koi.x, koi.z, JHD0_KOI_POND_SPEC);
    assert.ok(
      info.clearance > 0,
      `${koi.tag} spawn (${koi.x}, ${koi.z}) should be inside pond (got ${info.clearance})`,
    );
  }
  assert.ok(pondSignedClearance(-6.5, 8.5, JHD0_KOI_POND_SPEC).clearance < -0.5);
  assert.ok(pondSignedClearance(-4.0, 8.0, JHD0_KOI_POND_SPEC).clearance < -0.5);
  assert.ok(pondSignedClearance(-8.0, 5.0, JHD0_KOI_POND_SPEC).clearance < -0.5);
});

test("koi heading math aligns local -Z nose with velocity direction", () => {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.6, -0.8]]) {
    const yaw = koiYawForDirection(dx, dz);
    const forward = koiForwardVector(yaw);
    const length = Math.hypot(dx, dz);
    assert.ok(Math.abs(forward.x - dx / length) < 1e-9);
    assert.ok(Math.abs(forward.z - dz / length) < 1e-9);
  }
});

test("koi school swims smoothly inside pond bounds without velocity spikes or rock collisions", () => {
  const school = createKoiSwimSchool(AUTHORED_JHD0_KOIS, JHD0_KOI_POND_SPEC);
  const traveled = new Array(school.fishes.length).fill(0);
  const previous = school.fishes.map((fish) => [fish.x, fish.z]);

  for (let step = 0; step < 180 * 30; step += 1) {
    stepKoiSwimSchool(school, 1 / 30);
    for (let i = 0; i < school.fishes.length; i += 1) {
      const fish = school.fishes[i];
      const stepDist = Math.hypot(fish.x - previous[i][0], fish.z - previous[i][1]);
      traveled[i] += stepDist;
      previous[i] = [fish.x, fish.z];
      assert.ok(
        stepDist * 30 < 0.65,
        `${fish.id} had unexpected step velocity ${(stepDist * 30).toFixed(3)} m/s`,
      );
      const clearance = pondSignedClearance(fish.x, fish.z, JHD0_KOI_POND_SPEC).clearance;
      assert.ok(
        clearance >= 0.05,
        `${fish.id} left safe pond water (clearance ${clearance.toFixed(3)})`,
      );
      assert.ok(
        fish.y >= JHD0_KOI_POND_SPEC.minDepthY - 1e-6
        && fish.y <= JHD0_KOI_POND_SPEC.maxDepthY + 1e-6,
        `${fish.id} depth ${fish.y} left [${JHD0_KOI_POND_SPEC.minDepthY}, ${JHD0_KOI_POND_SPEC.maxDepthY}]`,
      );
    }
  }

  for (let i = 0; i < school.fishes.length; i += 1) {
    assert.ok(
      traveled[i] > 35,
      `${school.fishes[i].id} barely moved (${traveled[i].toFixed(1)} m in 180 s)`,
    );
  }
});

test("evaluateKoiRigPose bends trailing spine segments into the turn arc", () => {
  const turningLeft = evaluateKoiRigPose({
    swimPhase: 0,
    speed: 0.3,
    baseSpeed: 0.3,
    yawRate: 1.0,
  });
  const turningRight = evaluateKoiRigPose({
    swimPhase: 0,
    speed: 0.3,
    baseSpeed: 0.3,
    yawRate: -1.0,
  });
  assert.ok(turningLeft.nodes[KOI_RENDER_NODE_KEYS.bodyMid][1] < 0);
  assert.ok(turningRight.nodes[KOI_RENDER_NODE_KEYS.bodyMid][1] > 0);
  assert.ok(
    turningLeft.nodes[KOI_RENDER_NODE_KEYS.tail][1]
    < turningRight.nodes[KOI_RENDER_NODE_KEYS.tail][1],
  );
});

test("InspectableInteractions animates registered koi roots and yields to cutscene leases", (t) => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });

  const root = new BABYLON.TransformNode("koi_root", scene);
  root.position.set(-8.39, -0.4, 8.81);
  root.scaling.setAll(2);
  root._runtimePlacementRecord = { rotationDegrees: [0, 26.5, 0] };
  root.metadata = { runtimeObject: { objectTag: "KOI0" } };
  const bodyMid = new BABYLON.TransformNode("mid", scene);
  const bodyRear = new BABYLON.TransformNode("rear", scene);
  const tail = new BABYLON.TransformNode("tail", scene);
  bodyMid.parent = root;
  bodyRear.parent = bodyMid;
  tail.parent = bodyRear;
  root._mt5Nodes = [
    { flag: KOI_RENDER_NODE_KEYS.bodyMid, mesh: bodyMid },
    { flag: KOI_RENDER_NODE_KEYS.bodyRear, mesh: bodyRear },
    { flag: KOI_RENDER_NODE_KEYS.tail, mesh: tail },
  ];

  const interactions = new InspectableInteractions({
    dom: { inspectHint: { hidden: true } },
    signedRenderKey: (node) => node.flag,
    runtimeEmotes: [],
    fallbackEmotes: [],
    playEmote: () => false,
    setMetadata: () => {},
  });
  interactions.registerAmbient(root, {
    kind: "none",
    ambientAnimation: { kind: "jhd0-koi-pond-swim", pondId: "jhd0", autoPlay: true },
  });

  const startPos = root.position.clone();
  for (let i = 0; i < 30; i += 1) interactions.update(1 / 30);
  assert.ok(BABYLON.Vector3.Distance(startPos, root.position) > 0.15);
  assert.ok(tail.rotationQuaternion !== null);

  // Leasing the root to a cutscene pauses ambient swimming immediately.
  root.metadata.nativeAseqSceneObject = "KOI0";
  const leasedPos = root.position.clone();
  for (let i = 0; i < 15; i += 1) interactions.update(1 / 30);
  assert.equal(BABYLON.Vector3.Distance(leasedPos, root.position), 0);

  interactions.clear();
  assert.equal(interactions.koiSchools.size, 0);
});
