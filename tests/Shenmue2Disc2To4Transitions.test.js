import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import explorationCatalog from "../play/data/shenmue2-exploration-worlds.json" with {
  type: "json",
};
import { WORLDS } from "../play/config/worlds.js";
import {
  BoundaryTransitionDetector,
  SHENMUE2_OUTDOOR_BOUNDARY_TRANSITIONS,
} from "../src/BoundaryTransitions.js";
import { floorAtEntry } from "../tools/worlds/build_shenmue2_play_worlds.mjs";

const explorationById = new Map(
  explorationCatalog.worlds.map((world) => [world.id, world]),
);
const collisionDir = new URL("../public/data/native-collisions/", import.meta.url);
const collisionFieldCache = new Map();

function collisionFieldForWorld(world) {
  const key = `${world.disc}:${world.area}:${world.nativeCollisionField}`;
  if (collisionFieldCache.has(key)) return collisionFieldCache.get(key);
  const filePath = path.join(collisionDir.pathname, `${world.area}.json`);
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const variant = parsed.variants[parsed.discVariants[world.disc]];
  const field = variant?.fields.find((item) => item.id === world.nativeCollisionField)
    || variant?.fields[0]
    || null;
  collisionFieldCache.set(key, field);
  return field;
}

const disc2To4Transitions = SHENMUE2_OUTDOOR_BOUNDARY_TRANSITIONS.filter(
  (transition) => /^s2d[234]/.test(transition.source.worldId),
);

test("Disc 2, Disc 3 (Kowloon), and Disc 4 (Guilin) transitions are populated", () => {
  const disc2 = disc2To4Transitions.filter((t) => t.source.worldId.startsWith("s2d2"));
  const disc3 = disc2To4Transitions.filter((t) => t.source.worldId.startsWith("s2d3"));
  const disc4 = disc2To4Transitions.filter((t) => t.source.worldId.startsWith("s2d4"));
  assert.ok(disc2.length > 50, `expected >50 Disc 2 transitions, got ${disc2.length}`);
  assert.ok(disc3.length > 40, `expected >40 Disc 3 Kowloon transitions, got ${disc3.length}`);
  assert.ok(disc4.length >= 16, `expected >=16 Disc 4 transitions, got ${disc4.length}`);
});

test("every Disc 2-4 transition resolves source and destination to registered worlds", () => {
  for (const transition of disc2To4Transitions) {
    const srcId = transition.source.worldId;
    const dstId = transition.destination.worldId;
    assert.ok(WORLDS[srcId], `${transition.id}: unregistered source world ${srcId}`);
    assert.ok(WORLDS[dstId], `${transition.id}: unregistered destination world ${dstId}`);
    assert.ok(explorationById.has(srcId), `${transition.id}: source ${srcId} missing from exploration catalog`);
    assert.ok(explorationById.has(dstId), `${transition.id}: destination ${dstId} missing from exploration catalog`);
    assert.equal(
      explorationById.get(srcId).disc,
      explorationById.get(dstId).disc,
      `${transition.id}: cross-disc transition ${srcId} -> ${dstId}`,
    );
    assert.notEqual(srcId, dstId, `${transition.id}: self-loop on ${srcId}`);
  }
});

test("every Disc 2-4 transition has collision-grounded source approach and destination spawn", () => {
  for (const transition of disc2To4Transitions) {
    const srcWorld = explorationById.get(transition.source.worldId);
    const dstWorld = explorationById.get(transition.destination.worldId);
    const srcField = collisionFieldForWorld(srcWorld);
    const dstField = collisionFieldForWorld(dstWorld);
    assert.ok(srcField, `${transition.id}: missing source collision field`);
    assert.ok(dstField, `${transition.id}: missing destination collision field`);

    const srcGrounded = floorAtEntry(srcField, {
      position: transition.source.shape.approach,
      yaw: 0,
    });
    assert.ok(
      srcGrounded,
      `${transition.id}: source approach ${JSON.stringify(transition.source.shape.approach)} not grounded in ${srcWorld.id}`,
    );

    const dstGrounded = floorAtEntry(dstField, {
      position: transition.destination.browserSpawn.position,
      yaw: transition.destination.browserSpawn.yaw,
    });
    assert.ok(
      dstGrounded,
      `${transition.id}: destination spawn ${JSON.stringify(transition.destination.browserSpawn.position)} not grounded in ${dstWorld.id}`,
    );
  }
});

test("Kowloon Disc 3 quarters and buildings are bidirectionally walkable", () => {
  const hasRoute = (from, to) => disc2To4Transitions.some(
    (t) => t.source.worldId === from && t.destination.worldId === to,
  );
  const bidirectionalPairs = [
    ["s2d3q100", "s2d3q200"],
    ["s2d3q100", "s2d3q300"],
    ["s2d3q200", "s2d3q300"],
    ["s2d3q100", "s2d3qr00"],
    ["s2d3q100", "s2d3qb00"],
    ["s2d3qb00", "s2d3qbaa"],
    ["s2d3qr00", "s2d3qrr0"],
    ["s2d3qr00", "s2d3qrc0"],
    ["s2d3qc00", "s2d3qd00"],
    ["s2d3qd00", "s2d3qe00"],
    ["s2d3qf39", "s2d3qf40"],
    ["s2d3q100", "s2d3qcae"],
  ];
  for (const [a, b] of bidirectionalPairs) {
    assert.ok(hasRoute(a, b), `expected Kowloon route ${a} -> ${b}`);
    assert.ok(hasRoute(b, a), `expected Kowloon route ${b} -> ${a}`);
  }
});

test("Guilin Disc 4 trails and Shenhua's House form a bidirectional walkable chain", () => {
  const chain = [
    "s2d4krh1",
    "s2d4kwm1",
    "s2d4krm3",
    "s2d4kww1",
    "s2d4krc1",
    "s2d4ksh1",
  ];
  const hasCrossing = (from, to) => disc2To4Transitions.some(
    (t) => t.activation === "crossing"
      && t.source.worldId === from
      && t.destination.worldId === to,
  );
  for (let i = 0; i < chain.length - 1; i += 1) {
    const from = chain[i];
    const to = chain[i + 1];
    assert.ok(hasCrossing(from, to), `expected Guilin forward crossing ${from} -> ${to}`);
    assert.ok(hasCrossing(to, from), `expected Guilin return crossing ${to} -> ${from}`);
  }
});

test("spawning at any Disc 2-4 destination does not immediately trigger a return crossing", () => {
  const detector = new BoundaryTransitionDetector(SHENMUE2_OUTDOOR_BOUNDARY_TRANSITIONS);
  for (const transition of disc2To4Transitions) {
    const arrival = transition.destination.browserSpawn.position;
    detector.reset(transition.destination.worldId, arrival);
    assert.equal(
      detector.update(transition.destination.worldId, arrival),
      null,
      `${transition.id}: immediate re-trigger at arrival in ${transition.destination.worldId}`,
    );
  }
});
