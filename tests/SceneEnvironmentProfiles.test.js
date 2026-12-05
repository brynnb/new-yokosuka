import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { DEFAULT_LIGHTING, timeOfDayPresets } from "../src/constants.js";
import { validateLightingOverride } from "../src/LightingInterpolation.js";
import {
  resolveSceneLightingOverride,
  sceneEnvironmentProfile,
  sceneWaterHeight,
  shenmue2LightingProfile,
  shenmue2LightingRegion,
} from "../src/rendering/SceneEnvironmentProfiles.js";
import { WORLDS } from "../play/config/worlds.js";
import { WorldEnvironmentRuntime } from "../play/world/WorldEnvironmentRuntime.js";

test("Shenmue I harbor water policy and lighting profile remain unchanged", () => {
  for (const area of ["MFSY", "MKSG", "MFBT", "MA00", "MEND"]) {
    assert.equal(sceneWaterHeight(area), -2);
    assert.equal(sceneWaterHeight(area, "shenmue"), -2);
    assert.equal(sceneWaterHeight(area, "shenmue2"), undefined);
  }
  const dobuita = sceneEnvironmentProfile({
    area: "D000",
    prefix: "S1_D000",
    game: "shenmue",
  });
  assert.equal(dobuita.nativeArea, "D000");
  assert.equal(dobuita.nativePointLightingArea, "D000");
  assert.equal(dobuita.waterHeight, undefined);
  assert.equal(dobuita.lightingProfile, undefined);
});

test("Aberdeen waterfront areas use grounded native Shenmue II water heights", () => {
  const expectedHeights = {
    AR01: 96.93,
    AR02: 95.68,
    AR03: 95.68,
    AK00: 95.68,
    AB00: 92.53,
  };
  for (const [area, expected] of Object.entries(expectedHeights)) {
    assert.equal(sceneWaterHeight(area, "shenmue2"), expected, area);
    assert.equal(sceneWaterHeight(area), expected, area);
    assert.equal(sceneWaterHeight(area, "shenmue"), undefined, area);
    const profile = sceneEnvironmentProfile({
      area,
      prefix: `S2DC_D1_${area}_MPK00`,
      game: "shenmue2",
      interior: false,
    });
    assert.equal(profile.waterHeight, expected, area);
    assert.equal(profile.nativePointLightingArea, undefined, area);
    assert.ok(profile.lightingProfile, area);
  }

  for (const area of ["WB00", "WE00", "WK00", "WN00", "WR00", "WS00", "WT00"]) {
    assert.equal(sceneWaterHeight(area, "shenmue2"), undefined, area);
  }
  assert.equal(
    sceneEnvironmentProfile({
      area: "AR02",
      prefix: "S2DC_D1_AR02_MPK00",
      game: "shenmue2",
      interior: true,
    }).waterHeight,
    undefined,
  );
});

test("Disc 1 and Disc 2 Aberdeen pier worlds in WORLDS expose live water below deck", () => {
  const expectedWorlds = {
    s2ar01: 96.93,
    s2ar02: 95.68,
    s2ar03: 95.68,
    s2ak00: 95.68,
    s2d2ar02: 95.68,
    s2d2ar03: 95.68,
    s2d2ak00: 95.68,
    s2d2ab00: 92.53,
    s2d4ab00: 92.53,
  };
  for (const [worldId, expectedWaterHeight] of Object.entries(expectedWorlds)) {
    const world = WORLDS[worldId];
    assert.ok(world, worldId);
    assert.equal(world.waterHeight, expectedWaterHeight, worldId);
    assert.ok(
      world.waterHeight < world.spawn.y,
      `${worldId} waterHeight (${world.waterHeight}) must sit below spawn Y (${world.spawn.y})`,
    );
    assert.equal(world.lightingProfile?.kind, "outdoor", worldId);
  }

  assert.equal(WORLDS.s2wb00.waterHeight, undefined);
  assert.equal(WORLDS.s2aka3.waterHeight, undefined);
  assert.equal(WORLDS.s2aka3.lightingProfile?.kind, "interior");
  assert.equal(WORLDS.s2wesm.lightingProfile?.kind, "interior");
});

test("Shenmue II outdoor lighting profile tunes dusk, evening, night, and transitions", () => {
  const outdoor = shenmue2LightingProfile({ interior: false });
  assert.equal(
    resolveSceneLightingOverride(outdoor, { fromIndex: 0, toIndex: 0, progress: 0 }),
    undefined,
  );

  const evening = resolveSceneLightingOverride(outdoor, {
    fromIndex: 2,
    toIndex: 2,
    progress: 0,
  });
  const night = resolveSceneLightingOverride(outdoor, {
    fromIndex: 3,
    toIndex: 3,
    progress: 0,
  });
  assert.ok(evening);
  assert.ok(night);
  assert.doesNotThrow(() => validateLightingOverride(evening));
  assert.doesNotThrow(() => validateLightingOverride(night));
  assert.ok(evening.hemiIntensity > timeOfDayPresets[2].lighting.hemiIntensity);
  assert.ok(night.hemiIntensity > timeOfDayPresets[3].lighting.hemiIntensity);
  assert.ok(night.emissive[0] > 0);

  const duskTransition = resolveSceneLightingOverride(outdoor, {
    fromIndex: 0,
    toIndex: 1,
    progress: 0.5,
  });
  assert.ok(duskTransition);
  assert.doesNotThrow(() => validateLightingOverride(duskTransition));
  assert.ok(duskTransition.hemiIntensity < DEFAULT_LIGHTING.hemiIntensity);

  const eveningToNight = resolveSceneLightingOverride(outdoor, {
    fromIndex: 2,
    toIndex: 3,
    progress: 0.5,
  });
  assert.ok(eveningToNight);
  assert.ok(
    eveningToNight.hemiIntensity < evening.hemiIntensity
      && eveningToNight.hemiIntensity > night.hemiIntensity,
  );
});

test("Shenmue II interior lighting profile provides balanced warm indoor lighting", () => {
  const interior = shenmue2LightingProfile({ interior: true });
  const override = resolveSceneLightingOverride(interior, {
    fromIndex: 0,
    toIndex: 0,
    progress: 0,
  });
  assert.ok(override);
  assert.doesNotThrow(() => validateLightingOverride(override));
  assert.ok(override.skyIntensity < DEFAULT_LIGHTING.skyIntensity);
  assert.ok(override.hemiDiffuse[0] > override.hemiDiffuse[2]);
  assert.deepEqual(
    resolveSceneLightingOverride(interior, { fromIndex: 3, toIndex: 3, progress: 0 }),
    override,
  );
});

test("WorldEnvironmentRuntime applies Shenmue II lighting profiles during synchronization", () => {
  const applied = [];
  const sceneState = {
    currentSeason: 0,
    currentWeather: "clear",
    currentWeatherIndex: 0,
    currentTimeOfDay: 0,
  };
  let activeWorld = WORLDS.s2ar02;
  let activeBlend = { fromIndex: 3, toIndex: 3, progress: 0, presetIndex: 3 };
  const runtime = new WorldEnvironmentRuntime({
    clock: {
      debugHour: null,
      environmentState: () => ({
        seasonIndex: 0,
        weather: "clear",
        weatherIndex: 0,
        precipitation: "clear",
      }),
      lightingState: () => ({
        serverDate: new Date("1987-02-23T22:00:00Z"),
        date: new Date("1987-02-23T22:00:00Z"),
        blend: activeBlend,
      }),
    },
    weather: { setOccluders: () => {}, apply: () => {}, clear: () => {} },
    sceneState,
    getWorld: () => activeWorld,
    getReady: () => true,
    isSwitching: () => false,
    getWater: () => null,
    getMeshes: () => ["mesh"],
    getCutsceneLightingPreset: () => null,
    dailyMusicCue: { update: () => {} },
    setWorldDate: () => {},
    updateDebugClock: () => {},
    showDayRollover: () => {},
    acquireMovementLock: () => () => {},
    updateSceneLighting: () => {},
    applyTimeOfDay: () => {},
    updateModelVisibility: () => {},
    updateMapLayer: () => {},
    applyTimeOfDayLighting: (blend) => applied.push(blend),
    applyWaterTimeOfDay: () => {},
  });

  runtime.synchronize();
  assert.deepEqual(
    applied.at(-1).lightingOverride,
    resolveSceneLightingOverride(WORLDS.s2ar02.lightingProfile, activeBlend),
  );

  activeWorld = WORLDS.s2aka3;
  activeBlend = { fromIndex: 0, toIndex: 0, progress: 0, presetIndex: 0 };
  runtime.synchronize();
  assert.deepEqual(
    applied.at(-1).lightingOverride,
    resolveSceneLightingOverride(WORLDS.s2aka3.lightingProfile, activeBlend),
  );

  activeWorld = WORLDS.s2d3q100;
  activeBlend = { fromIndex: 2, toIndex: 2, progress: 0, presetIndex: 2 };
  runtime.synchronize();
  assert.deepEqual(
    applied.at(-1).lightingOverride,
    resolveSceneLightingOverride(WORLDS.s2d3q100.lightingProfile, activeBlend),
  );

  activeWorld = WORLDS.s2d4krh1;
  activeBlend = { fromIndex: 1, toIndex: 1, progress: 0, presetIndex: 1 };
  runtime.synchronize();
  assert.deepEqual(
    applied.at(-1).lightingOverride,
    resolveSceneLightingOverride(WORLDS.s2d4krh1.lightingProfile, activeBlend),
  );
});

function minimumWalkableFloorY(area) {
  const data = JSON.parse(
    fs.readFileSync(`public/data/native-collisions/${area}.json`, "utf8"),
  );
  const field = Object.values(data.variants)[0].fields[0];
  let minFloorY = Infinity;
  for (const face of field.faces) {
    const p0 = field.vertices[face[4]];
    const p1 = field.vertices[face[5]];
    const p2 = field.vertices[face[6]];
    if (!p0 || !p1 || !p2) continue;
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz);
    if (len <= 1e-6 || Math.abs(ny / len) <= 0.5) continue;
    const pts = [p0, p1, p2];
    if (face[7] != null && field.vertices[face[7]]) {
      pts.push(field.vertices[face[7]]);
    }
    for (const pt of pts) {
      if (pt[1] < minFloorY) minFloorY = pt[1];
    }
  }
  return minFloorY;
}

test("Disc 4 Guilin water heights match native river planes without flooding walkable terrain", () => {
  const expectedGuilinWater = {
    s2d4kwm1: { area: "KWM1", waterHeight: 99.06 },
    s2d4krm3: { area: "KRM3", waterHeight: 99.14 },
    s2d4krc1: { area: "KRC1", waterHeight: 67.92 },
    s2d4ksh1: { area: "KSH1", waterHeight: 59.8 },
  };
  for (const [worldId, { area, waterHeight }] of Object.entries(expectedGuilinWater)) {
    assert.equal(sceneWaterHeight(area, "shenmue2"), waterHeight, area);
    assert.equal(sceneWaterHeight(area, "shenmue"), undefined, area);
    const world = WORLDS[worldId];
    assert.ok(world, worldId);
    assert.equal(world.waterHeight, waterHeight, worldId);
    assert.ok(
      waterHeight < world.spawn.y,
      `${worldId} waterHeight (${waterHeight}) must sit below spawn Y (${world.spawn.y})`,
    );
    const minFloorY = minimumWalkableFloorY(area);
    assert.ok(
      waterHeight < minFloorY,
      `${area} waterHeight (${waterHeight}) must sit strictly below min walkable floor Y (${minFloorY})`,
    );
  }

  // KRH1 walkable path dips to Y = 96.31 below its Y = 99.17 bounded MT7 river mesh;
  // KWW1 has no native water plane; Kowloon areas are dry inland urban districts.
  for (const worldId of ["s2d4krh1", "s2d4kww1", "s2d3q100", "s2d3q200", "s2d3q300", "s2d3qr00", "s2d3qb00", "s2d3qd00", "s2d3qe00", "s2d3qfrr"]) {
    const world = WORLDS[worldId];
    assert.ok(world, worldId);
    assert.equal(world.waterHeight, undefined, worldId);
  }
});

test("Disc 3 Kowloon and Disc 4 Guilin lighting profiles are distinct and valid", () => {
  assert.equal(shenmue2LightingRegion("AR02"), "hong_kong");
  assert.equal(shenmue2LightingRegion("WB00"), "hong_kong");
  assert.equal(shenmue2LightingRegion("Q100"), "kowloon");
  assert.equal(shenmue2LightingRegion("QFRR"), "kowloon");
  assert.equal(shenmue2LightingRegion("KRH1"), "guilin");
  assert.equal(shenmue2LightingRegion("KSH1"), "guilin");

  const hkOutdoor = shenmue2LightingProfile({ area: "AR02", interior: false });
  const kowloonOutdoor = shenmue2LightingProfile({ area: "Q100", interior: false });
  const kowloonInterior = shenmue2LightingProfile({ area: "QDKJ", interior: true });
  const guilinOutdoor = shenmue2LightingProfile({ area: "KRH1", interior: false });
  const guilinInterior = shenmue2LightingProfile({ area: "KSH1", interior: true });

  assert.equal(hkOutdoor.region, "hong_kong");
  assert.equal(kowloonOutdoor.region, "kowloon");
  assert.equal(kowloonInterior.region, "kowloon");
  assert.equal(guilinOutdoor.region, "guilin");
  assert.equal(guilinInterior.region, "guilin");

  // Kowloon worlds in WORLDS resolve Kowloon profile; Guilin worlds resolve Guilin profile.
  for (const worldId of ["s2d3q100", "s2d3q200", "s2d3q300", "s2d3qr00", "s2d3qb00", "s2d3qd00", "s2d3qe00", "s2d3qfrr"]) {
    assert.equal(WORLDS[worldId].lightingProfile?.region, "kowloon", worldId);
  }
  for (const worldId of ["s2d4krh1", "s2d4kwm1", "s2d4kww1", "s2d4krc1", "s2d4krm3", "s2d4ksh1"]) {
    assert.equal(WORLDS[worldId].lightingProfile?.region, "guilin", worldId);
  }

  // Validate all presets and mid-point transitions for both Kowloon and Guilin.
  for (const profile of [kowloonOutdoor, guilinOutdoor]) {
    for (let i = 0; i < 4; i++) {
      const preset = resolveSceneLightingOverride(profile, { fromIndex: i, toIndex: i, progress: 0 });
      assert.ok(preset, `${profile.region} preset ${i}`);
      assert.doesNotThrow(() => validateLightingOverride(preset));
      if (i < 3) {
        const blend = resolveSceneLightingOverride(profile, { fromIndex: i, toIndex: i + 1, progress: 0.5 });
        assert.ok(blend, `${profile.region} blend ${i}->${i + 1}`);
        assert.doesNotThrow(() => validateLightingOverride(blend));
      }
    }
  }

  // Kowloon neon evening/night has stronger emissive lift and cooler sky than Hong Kong.
  const hkEvening = resolveSceneLightingOverride(hkOutdoor, { fromIndex: 2, toIndex: 2, progress: 0 });
  const klEvening = resolveSceneLightingOverride(kowloonOutdoor, { fromIndex: 2, toIndex: 2, progress: 0 });
  const klNight = resolveSceneLightingOverride(kowloonOutdoor, { fromIndex: 3, toIndex: 3, progress: 0 });
  assert.ok(klEvening.emissive[0] > hkEvening.emissive[0]);
  assert.ok(klNight.skyDiffuse[2] > klNight.skyDiffuse[0]);
  assert.doesNotThrow(() => validateLightingOverride(kowloonInterior.interior));
  assert.notDeepEqual(kowloonInterior.interior, shenmue2LightingProfile({ interior: true }).interior);

  // Guilin daylight has luminous verdant bounce and sunset has rich golden warmth.
  const glDay = resolveSceneLightingOverride(guilinOutdoor, { fromIndex: 0, toIndex: 0, progress: 0 });
  const glSunset = resolveSceneLightingOverride(guilinOutdoor, { fromIndex: 1, toIndex: 1, progress: 0 });
  assert.ok(glDay.hemiIntensity > DEFAULT_LIGHTING.hemiIntensity);
  assert.ok(glDay.hemiGround[1] > glDay.hemiGround[0]);
  assert.ok(glSunset.dirDiffuse[0] > glSunset.dirDiffuse[2]);
  assert.ok(glSunset.dirIntensity > hkOutdoor.presets[1].dirIntensity);
  assert.doesNotThrow(() => validateLightingOverride(guilinInterior.interior));
});
