import assert from "node:assert/strict";
import test from "node:test";

import { WorldRuntime } from "../play/world/WorldRuntime.js";

function world(id) {
  return {
    id,
    yaw: id === "next" ? 2 : 1,
    spawn: {
      id: `${id}-spawn`,
      clone() { return { ...this }; },
    },
  };
}

function createRuntime(overrides = {}) {
  const log = [];
  const controller = {
    captureTravelState: () => (log.push("capture"), { run: true }),
    restoreTravelState: state => log.push(["restore", state]),
  };
  const runtime = new WorldRuntime({
    initialWorld: world("initial"),
    initialSpawn: { id: "initial-spawn" },
    invalidatePendingLoads: () => log.push("invalidate"),
    isCancellation: (_error, signal) => signal.aborted,
    createCancellationError: () => new Error("cancelled"),
    vectorFromArray: values => ({ values }),
    leaveRaceWorld: value => log.push(["leave-race", value.id]),
    hasPendingTransition: () => false,
    collapseSidebar: () => log.push("collapse"),
    beginLoading: value => log.push(["begin", value.id]),
    clearWorld: snapshot => log.push(["clear", snapshot.world.id]),
    loadWorldAssets: async value => {
      log.push(["assets", value.id]);
      return {
        environment: { weather: "clear" },
        loaded: { raycastIndex: "raycast", water: "water" },
      };
    },
    initializeWorld: ({ world: value }) => {
      log.push(["initialize", value.id, runtime.activeWorld.id]);
    },
    ensurePlayerLoaded: () => log.push("player"),
    getController: () => controller,
    resetPlayer: (position, yaw) => log.push(["reset", position.id, yaw]),
    leaveServerWorld: () => log.push("leave-server"),
    clearRemotePlayers: () => log.push("clear-remotes"),
    clearCollisionDebug: () => log.push("clear-debug"),
    syncAnimationMenu: () => log.push("sync-menu"),
    syncCombat: () => log.push("sync-combat"),
    advanceLoading: () => log.push("advance"),
    finishLoading: () => log.push("finish"),
    showLoadingError: message => log.push(["error", message]),
    persistLocation: () => log.push("persist"),
    markPresenceDirty: () => log.push("dirty"),
    exitCinemaSeat: () => log.push("exit-seat"),
    ...overrides,
  });
  return { controller, log, runtime };
}

test("world loading carries exact door arrivals, including re-entry into the same world", async () => {
  const arrivals = [];
  const { runtime } = createRuntime({ initializeWorld: detail => arrivals.push(detail.nativeArrival) });
  const destination = { scene: 1, area: "JOMO", entry: 1 };
  await runtime.select(world("next"), { transition: { destination } });
  assert.deepEqual(arrivals, [destination]);
  const second = { scene: 2, area: "JOMO", entry: 0 };
  await runtime.select(runtime.activeWorld, { transition: { destination: second } });
  assert.deepEqual(arrivals, [destination, second]);
  await runtime.initialize(world("initial"), { nativeArrival: destination });
  assert.deepEqual(arrivals.at(-1), destination);
  await runtime.select(world("next"), { transition: { destination: { disc: 2, area: "AK00" } } });
  assert.equal(arrivals.at(-1), null, "S2 disc metadata must not be reinterpreted as an S1 arrival");
  await runtime.select(world("bus"), { transition: { destination: {scene:2,area:"MFSY",entry:null,browserSpawn:{position:[130.5,0,140.6],yaw:Math.PI}} } });
  assert.equal(arrivals.at(-1),null,"explicit browser-only travel must not invent a native entry word");
});

test("failed world reveal cannot remain ready for gameplay",async()=>{
  const {runtime}=createRuntime({finishLoading:async()=>{throw Error("reveal failed");}});
  assert.equal(await runtime.select(world("next")),false);
  assert.equal(runtime.ready,false);
});

test("world selection owns clear-load-initialize-reveal ordering and state", async () => {
  const { log, runtime } = createRuntime();
  const next = world("next");

  assert.equal(await runtime.select(next), true);
  assert.equal(runtime.activeWorld, next);
  assert.deepEqual(runtime.spawn, next.spawn);
  assert.equal(runtime.spawnYaw, 2);
  assert.equal(runtime.raycastIndex, "raycast");
  assert.equal(runtime.water, "water");
  assert.equal(runtime.ready, true);
  assert.deepEqual(log, [
    ["leave-race", "next"],
    "capture",
    "collapse",
    "leave-server",
    "clear-remotes",
    "clear-debug",
    ["begin", "next"],
    ["clear", "initial"],
    ["assets", "next"],
    ["initialize", "next", "next"],
    "player",
    ["reset", "next-spawn", 2],
    "sync-menu",
    "dirty",
    "advance",
    "finish",
    "sync-combat",
    ["restore", { run: true }],
    "persist",
  ]);
});

test("selecting the active world resets without rebuilding its scene", async () => {
  const { log, runtime } = createRuntime();
  runtime.ready = true;

  assert.equal(await runtime.select(runtime.activeWorld), true);
  assert.deepEqual(log, [
    ["leave-race", "initial"],
    "capture",
    "exit-seat",
    ["reset", "initial-spawn", 0],
    ["restore", { run: true }],
    "sync-combat",
    "persist",
    "dirty",
  ]);
});

test("selecting the active world with forceReload rebuilds the scene at debugSpawn", async () => {
  const { log, runtime } = createRuntime();
  runtime.ready = true;

  assert.equal(
    await runtime.select(runtime.activeWorld, {
      forceReload: true,
      debugSpawn: { position: [1, 2, 3], yaw: 1.5 },
    }),
    true,
  );
  assert.ok(log.some(entry => Array.isArray(entry) && entry[0] === "assets" && entry[1] === "initial"));
  assert.ok(log.some(entry => Array.isArray(entry) && entry[0] === "reset" && entry[2] === 1.5));
});

for (const savedPosition of [null, { id: "saved-position" }]) {
  test(`initialization places an existing controller before reveal (${savedPosition ? "saved" : "world spawn"})`, async () => {
    const { runtime, log } = createRuntime();
    await runtime.initialize(world("next"), { savedPosition, savedYaw: 3 });
    const reset = log.findIndex(call => Array.isArray(call) && call[0] === "reset");
    assert.deepEqual(log[reset], ["reset", savedPosition?.id || "next-spawn", savedPosition ? 3 : 2]);
    assert.ok(reset > log.indexOf("player"));
    assert.ok(reset < log.indexOf("finish"));
  });
}

test("world teardown waits for the cover, and a cinematic can retain it after readiness", async () => {
  let black;
  const { runtime, log } = createRuntime({ beginLoading: () => new Promise(resolve => { black = resolve; }) });
  const selected = runtime.select(world("next"), { reveal: false });
  assert.equal(log.some(call => Array.isArray(call) && call[0] === "clear"), false);
  black();
  assert.equal(await selected, true);
  assert.equal(runtime.ready, true);
  assert.equal(log.includes("finish"), false, "cutscene owner reveals only after its director has started");
});

test("world initialization and selection forward cinematic captions without inheriting them for gameplay", async () => {
  const seen = [];
  const { runtime } = createRuntime({ beginLoading: (_world, _signal, presentation) => seen.push(presentation) });
  const presentation = { label: "Yokosuka", dateTime: "1986-11-29T16:00:00Z" };
  await runtime.initialize(world("intro"), { loadingPresentation: presentation });
  await runtime.select(world("next"), { loadingPresentation: presentation });
  await runtime.select(world("gameplay"));
  assert.deepEqual(seen, [presentation, presentation, null]);
});
