import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { NativeAseqActivityCatalog } from "../play/events/NativeAseqActivityRuntime.js";
import {
  buildEverydayCutsceneDescriptor,
  createEverydayAuthVignetteRuntime,
  EVERYDAY_AUTH_VIGNETTES,
} from "../play/world/EverydayAuthVignetteRuntime.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("all 4 everyday AUTH vignette manifests validate and resolve every descriptor", () => {
  const packMap = [
    ["dobuita-nightfall", EVERYDAY_AUTH_VIGNETTES.dobuitaNightfall],
    ["sakuragaoka-nightfall", EVERYDAY_AUTH_VIGNETTES.sakuragaokaNightfall],
    ["dobuita-vending-encounter", EVERYDAY_AUTH_VIGNETTES.dobuitaVendingEncounter],
    ["harbor-bus-boarding", EVERYDAY_AUTH_VIGNETTES.harborBusArrival],
  ];
  for (const [dir, entry] of packMap) {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, "play/assets/everyday", dir, "manifest.json"), "utf8"),
    );
    const catalog = new NativeAseqActivityCatalog(manifest);
    for (let i = 0; i < entry.activities.length; i += 1) {
      const cutscene = buildEverydayCutsceneDescriptor(entry, i);
      assert.equal(cutscene.everydayPresentation, true);
      assert.equal(cutscene.packageId, entry.packageId);
      assert.equal(cutscene.worldId, entry.worldId);
      const resolved = catalog.resolve(cutscene.activity);
      assert.equal(resolved.activityId, entry.activities[i].activityId);
    }
  }
});

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test("EverydayAuthVignetteRuntime triggers nightfall cues at 19:00 in Dobuita and Sakuragaoka", async () => {
  const launched = [];
  let activeWorldId = "dobuita";
  let currentDate = new Date(Date.UTC(1986, 11, 3, 18, 59, 58));
  const runtime = createEverydayAuthVignetteRuntime({
    startCutscene: async cutscene => {
      launched.push(cutscene);
    },
    canPlay: () => true,
    getGameDate: () => currentDate,
    getCharacter: () => ({ id: "char-1", playMode: "story", modeRevision: 1 }),
    getWorldId: () => activeWorldId,
  });

  // Prime clock just before 19:00, then cross 19:00 in Dobuita.
  assert.equal(runtime.updateGameDate(currentDate, activeWorldId), false);
  currentDate = new Date(Date.UTC(1986, 11, 3, 19, 0, 2));
  assert.equal(runtime.updateGameDate(currentDate, activeWorldId), true);
  await flush();
  assert.equal(launched.length, 1);
  assert.equal(launched[0].packageId, "everyday-dobuita-nightfall");
  assert.equal(launched[0].worldId, "dobuita");

  // Same day should not re-trigger.
  currentDate = new Date(Date.UTC(1986, 11, 3, 19, 0, 5));
  assert.equal(runtime.updateGameDate(currentDate, activeWorldId), false);

  // Next day in Sakuragaoka crosses 19:00 -> triggers sakuragaoka-nightfall.
  activeWorldId = "sakuragaoka";
  currentDate = new Date(Date.UTC(1986, 11, 4, 18, 59, 58));
  assert.equal(runtime.updateGameDate(currentDate, activeWorldId), false);
  currentDate = new Date(Date.UTC(1986, 11, 4, 19, 0, 2));
  assert.equal(runtime.updateGameDate(currentDate, activeWorldId), true);
  await flush();
  assert.equal(launched.length, 2);
  assert.equal(launched[1].packageId, "everyday-sakuragaoka-nightfall");
  assert.equal(launched[1].worldId, "sakuragaoka");
});

test("EverydayAuthVignetteRuntime triggers Dobuita vending encounter once per day and Harbor bus arrival", async () => {
  const launched = [];
  let activeWorldId = "dobuita";
  let currentDate = new Date(Date.UTC(1986, 11, 3, 14, 0, 0));
  let allow = true;
  const runtime = createEverydayAuthVignetteRuntime({
    startCutscene: async cutscene => {
      launched.push(cutscene);
    },
    canPlay: () => allow,
    getGameDate: () => currentDate,
    getCharacter: () => ({ id: "char-1", playMode: "free_roam", modeRevision: 1 }),
    getWorldId: () => activeWorldId,
  });

  // Non-Dobuita vending machine is ignored.
  assert.equal(runtime.onVendingPurchaseCompleted({ worldId: "sakuragaoka" }), false);
  // First Dobuita vending purchase of the day triggers DJHN_01 encounter.
  assert.equal(runtime.onVendingPurchaseCompleted({ worldId: "dobuita" }), true);
  await flush();
  assert.equal(launched.length, 1);
  assert.equal(launched[0].packageId, "everyday-dobuita-vending-encounter");
  // Second purchase same day does not spam.
  assert.equal(runtime.onVendingPurchaseCompleted({ worldId: "dobuita" }), false);

  // Next day triggers again.
  currentDate = new Date(Date.UTC(1986, 11, 4, 10, 0, 0));
  assert.equal(runtime.onVendingPurchaseCompleted({ worldId: "dobuita" }), true);
  await flush();
  assert.equal(launched.length, 2);

  // Harbor bus arrival triggers YBUS alighting vignette in mfsy.
  activeWorldId = "mfsy";
  assert.equal(
    runtime.onTransitionArrived({ id: "d000-bus-to-new-yokosuka-harbor" }, { now: () => 10_000 }),
    true,
  );
  await flush();
  assert.equal(launched.length, 3);
  assert.equal(launched[2].packageId, "everyday-harbor-bus-boarding");
  assert.match(launched[2].activity.binding.activityId, /^YBUS\/SEQDATA[9B]\.AUTH$/);

  // Blocked cleanly when gameplay is occupied (e.g. story arrival cutscene).
  allow = false;
  assert.equal(
    runtime.onTransitionArrived({ id: "d000-bus-to-new-yokosuka-harbor" }, { now: () => 20_000 }),
    false,
  );
});
