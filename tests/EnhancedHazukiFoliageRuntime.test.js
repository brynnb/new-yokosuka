import assert from "node:assert/strict";
import test from "node:test";

import hazukiManifestData from "../play/data/hazuki-enhanced-foliage.json" with { type: "json" };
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
