import assert from "node:assert/strict";
import test from "node:test";

import hazukiManifestData from "../play/data/hazuki-enhanced-foliage.json" with { type: "json" };
import yamanoseManifestData from "../play/data/yamanose-enhanced-foliage.json" with { type: "json" };
import sakuragaokaManifestData from "../play/data/sakuragaoka-enhanced-foliage.json" with { type: "json" };
import dobuitaManifestData from "../play/data/dobuita-enhanced-foliage.json" with { type: "json" };
import { resolveSeasonalFoliageConfig } from "../src/rendering/EnhancedHazukiFoliageRuntime.js";

test("resolveSeasonalFoliageConfig keeps cherry_00 in summer and falls back to OG cherry tree in winter", () => {
  const summer = resolveSeasonalFoliageConfig(hazukiManifestData, false);
  assert.ok(summer.placements.some((p) => p.id === "cherry_00"));
  assert.ok(summer.replacedHashPrefixes.has("abafc2539968"));
  assert.ok(summer.replacedHashPrefixes.has("828daa64a545"));
  assert.ok(summer.replacedMaterialNames.includes("prepared_99"));

  const winter = resolveSeasonalFoliageConfig(hazukiManifestData, true);
  assert.equal(winter.placements.some((p) => p.id === "cherry_00"), false);
  assert.equal(winter.replacedHashPrefixes.has("abafc2539968"), false);
  assert.equal(winter.replacedHashPrefixes.has("828daa64a545"), false);
  assert.equal(winter.replacedMaterialNames.includes("prepared_99"), false);
  // Other trees and bushes remain active in winter.
  assert.equal(winter.placements.length, summer.placements.length - 1);
  assert.ok(winter.placements.some((p) => p.category === "conifer"));
  assert.ok(winter.replacedHashPrefixes.has("63665a9363b5"));
});

test("winter manifests include winter classic foliage hashes across Yamanose, Sakuragaoka, and Dobuita", () => {
  const yamanoseWinter = resolveSeasonalFoliageConfig(yamanoseManifestData, true);
  for (const hash of ["225f6b40fa7b", "1d6fc2e94a5b", "1bbdcf5d9c6c", "503522f74fdd", "eddc5cde62fc"]) {
    assert.ok(yamanoseWinter.replacedHashPrefixes.has(hash), `Yamanose missing winter hash ${hash}`);
  }

  const sakuragaokaWinter = resolveSeasonalFoliageConfig(sakuragaokaManifestData, true);
  for (const hash of [
    "225f6b40fa7b",
    "f26c7c784f29",
    "b2d67c690a5c",
    "212664fb5bad",
    "75013ddf7a00",
    "84bb89332b79",
    "562b4b69e392",
    "cb9e2d0fc54b",
    "eddc5cde62fc",
    "811c09e7e8c3",
  ]) {
    assert.ok(sakuragaokaWinter.replacedHashPrefixes.has(hash), `Sakuragaoka missing winter hash ${hash}`);
  }

  const dobuitaWinter = resolveSeasonalFoliageConfig(dobuitaManifestData, true);
  for (const hash of ["9a77ac379812", "b23c4392ad90"]) {
    assert.ok(dobuitaWinter.replacedHashPrefixes.has(hash), `Dobuita missing winter hash ${hash}`);
  }
});
