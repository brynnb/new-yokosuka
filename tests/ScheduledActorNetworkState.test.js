import test from "node:test";
import assert from "node:assert/strict";
import {
  ScheduledActorNetworkState,
} from "../play/characters/ScheduledActorNetworkState.js";

function sampleState(overrides = {}) {
  return {
    id: "YMO_001",
    actorCode: "YMO1",
    worldId: "dobuita",
    x: 10,
    y: 0,
    z: 20,
    yaw: 0,
    mode: "walking",
    routeId: "route-1",
    routeDistance: 0,
    routeLength: 50,
    speedPerGameSecond: 0.1,
    avoidancePhase: "none",
    revision: 1,
    updatedAt: 1000,
    ...overrides,
  };
}

test("interpolates smoothly between consecutive 10 Hz server ticks", () => {
  let now = 1000;
  const network = new ScheduledActorNetworkState({
    getServerWallTimeMs: () => now,
  });

  assert.equal(network.upsert(sampleState({ x: 10, z: 20, yaw: 0, revision: 1, updatedAt: 1000 })), true);

  now = 1100;
  assert.equal(network.upsert(sampleState({ x: 10.2, z: 20.4, yaw: Math.PI / 2, routeDistance: 0.44, revision: 2, updatedAt: 1100 })), true);

  // Halfway through the 100ms interpolation segment
  now = 1150;
  const mid = network.stateFor("YMO_001");
  assert.ok(Math.abs(mid.x - 10.1) < 1e-6);
  assert.ok(Math.abs(mid.z - 20.2) < 1e-6);
  assert.ok(Math.abs(mid.yaw - Math.PI / 4) < 1e-6);
  assert.ok(Math.abs(mid.routeDistance - 0.22) < 1e-6);

  // At or past segment end, holds exact authoritative server pose without extrapolating past it
  now = 1250;
  const end = network.stateFor("YMO_001");
  assert.equal(end.x, 10.2);
  assert.equal(end.z, 20.4);
  assert.equal(end.yaw, Math.PI / 2);
});

test("snaps immediately on teleports or large schedule discontinuities", () => {
  let now = 1000;
  const network = new ScheduledActorNetworkState({
    getServerWallTimeMs: () => now,
  });

  network.upsert(sampleState({ x: 10, z: 20, revision: 1, updatedAt: 1000 }));
  now = 1100;
  network.upsert(sampleState({
    x: 80,
    z: 90,
    revision: 2,
    updatedAt: 1100,
    transitionKind: "teleport",
  }));

  const snapped = network.stateFor("YMO_001");
  assert.equal(snapped.x, 80);
  assert.equal(snapped.z, 90);
});

test("rejects stale revisions and supports world-scoped snapshots and removals", () => {
  let now = 1000;
  const network = new ScheduledActorNetworkState({
    getServerWallTimeMs: () => now,
  });

  network.replaceSnapshot("dobuita", [
    sampleState({ id: "A", actorCode: "ACTA", revision: 5, updatedAt: 1000, visual: { actorQueryState: 3 } }),
  ]);
  assert.equal(network.upsert(sampleState({ id: "A", revision: 4, updatedAt: 1100 })), false);
  assert.equal(network.actorQueryStateForActorCode("ACTA", "dobuita"), 3);
  assert.equal(network.remove("A", "dobuita", 5), true);
  assert.equal(network.stateFor("A"), null);
});
