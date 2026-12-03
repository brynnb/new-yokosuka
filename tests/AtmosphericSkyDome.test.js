import assert from "node:assert/strict";
import test from "node:test";

import {
  SKY_MODE_PRESETS,
  UE_SKY_TEXTURES,
  interpolateSkyModeParams,
  resolveAtmosphericSkyState,
  skyModeForPreset,
  skyModeForTextureUrl,
} from "../src/rendering/AtmosphericSkyDome.js";

test("all canonical sky mode presets define normalized directions and finite RGB parameters", () => {
  const expectedModes = [
    "dawn",
    "day",
    "sunset",
    "evening",
    "night",
    "overcast",
    "storm",
    "snow",
  ];
  assert.deepEqual(Object.keys(SKY_MODE_PRESETS), expectedModes);

  for (const [name, preset] of Object.entries(SKY_MODE_PRESETS)) {
    const sunLen = Math.hypot(...preset.sunDirection);
    const moonLen = Math.hypot(...preset.moonDirection);
    assert.ok(Math.abs(sunLen - 1) < 0.02, `${name} sunDirection should be unit length`);
    assert.ok(Math.abs(moonLen - 1) < 0.02, `${name} moonDirection should be unit length`);
    assert.ok(preset.cloudCoverage >= 0 && preset.cloudCoverage <= 1, `${name} cloudCoverage in [0,1]`);
    assert.ok(preset.cloudOpacity >= 0 && preset.cloudOpacity <= 1, `${name} cloudOpacity in [0,1]`);
    assert.ok(Number.isFinite(preset.starIntensity) && preset.starIntensity >= 0);
  }
  assert.equal(UE_SKY_TEXTURES.clouds, "/textures/sky/ue/ue-sky-clouds.webp");
  assert.equal(UE_SKY_TEXTURES.stars, "/textures/sky/ue/ue-sky-stars.png");
  assert.equal(UE_SKY_TEXTURES.weather, "/textures/sky/ue/ue-cloud-weather.webp");
});

test("legacy Shenmue and Story WAIR sky URLs map to their exact atmospheric modes", () => {
  assert.equal(skyModeForTextureUrl("/textures/sky/air60.png"), "dawn");
  assert.equal(skyModeForTextureUrl("/textures/sky/air00.png"), "day");
  assert.equal(skyModeForTextureUrl("/textures/sky/air61.png"), "day");
  assert.equal(skyModeForTextureUrl("/textures/sky/air18.png"), "sunset");
  assert.equal(skyModeForTextureUrl("/textures/sky/air66.png"), "sunset");
  assert.equal(skyModeForTextureUrl("/textures/sky/air65.png"), "overcast");
  assert.equal(skyModeForTextureUrl("/textures/sky/air07.png", { weather: "clear" }), "storm");
  assert.equal(skyModeForTextureUrl("/textures/sky/air64.png", { weather: "rain" }), "storm");
  assert.equal(skyModeForTextureUrl("/textures/sky/air64.png", { weather: "snow" }), "snow");
  assert.equal(skyModeForTextureUrl("/textures/sky/air25.png", { presetIndex: 2 }), "evening");
  assert.equal(skyModeForTextureUrl("/textures/sky/air25.png", { presetIndex: 3 }), "night");
  assert.equal(skyModeForTextureUrl("/textures/sky/air63.png", { presetIndex: 3 }), "night");
  assert.equal(skyModeForTextureUrl("/textures/sky/unknown.png"), null);
});

test("Free Roam preset resolver matches summer, winter, weather, and time-of-day vibes", () => {
  assert.equal(skyModeForPreset(0, { seasonIndex: 0, weather: "clear" }), "day");
  assert.equal(skyModeForPreset(0, { seasonIndex: 1, weather: "clear" }), "storm");
  assert.equal(skyModeForPreset(0, { seasonIndex: 0, weather: "overcast" }), "overcast");
  assert.equal(skyModeForPreset(0, { seasonIndex: 0, weather: "rain" }), "storm");
  assert.equal(skyModeForPreset(0, { seasonIndex: 1, weather: "snow" }), "snow");
  assert.equal(skyModeForPreset(1, { seasonIndex: 0, weather: "clear" }), "sunset");
  assert.equal(skyModeForPreset(2, { seasonIndex: 0, weather: "clear" }), "evening");
  assert.equal(skyModeForPreset(3, { seasonIndex: 0, weather: "clear" }), "night");
});

test("interpolateSkyModeParams preserves endpoints and blends smoothly with re-normalized directions", () => {
  const start = interpolateSkyModeParams("day", "sunset", 0);
  const end = interpolateSkyModeParams("day", "sunset", 1);
  const mid = interpolateSkyModeParams("day", "sunset", 0.5);

  assert.deepEqual(start.zenithColor, SKY_MODE_PRESETS.day.zenithColor);
  assert.deepEqual(end.zenithColor, SKY_MODE_PRESETS.sunset.zenithColor);
  assert.ok(mid.zenithColor[0] > SKY_MODE_PRESETS.day.zenithColor[0]);
  assert.ok(mid.zenithColor[0] < SKY_MODE_PRESETS.sunset.zenithColor[0]);
  assert.ok(Math.abs(Math.hypot(...mid.sunDirection) - 1) < 1e-6);
  assert.ok(Math.abs(Math.hypot(...mid.moonDirection) - 1) < 1e-6);
});

test("Story weather skies retain cloud coverage while tinting smoothly at sunset and night", () => {
  const dayOvercast = resolveAtmosphericSkyState({
    fromIndex: 0,
    toIndex: 0,
    progress: 0,
    weather: "overcast",
    skyTextureUrl: "/textures/sky/air65.png",
    brightness: 1,
  });
  assert.equal(dayOvercast.fromMode, "overcast");
  assert.equal(dayOvercast.brightness, 1);
  assert.equal(dayOvercast.params.cloudCoverage, SKY_MODE_PRESETS.overcast.cloudCoverage);

  const sunsetOvercast = resolveAtmosphericSkyState({
    fromIndex: 1,
    toIndex: 1,
    progress: 0,
    weather: "overcast",
    skyTextureUrl: "/textures/sky/air65.png",
    brightness: 0.4,
  });
  assert.equal(sunsetOvercast.params.cloudCoverage, SKY_MODE_PRESETS.overcast.cloudCoverage);
  assert.equal(sunsetOvercast.params.sunDiscIntensity, 0);
  assert.ok(
    sunsetOvercast.params.horizonColor[0] >= dayOvercast.params.horizonColor[0],
    "sunset overcast horizon warms slightly compared to midday",
  );

  const nightStorm = resolveAtmosphericSkyState({
    fromIndex: 3,
    toIndex: 3,
    progress: 0,
    weather: "rain",
    skyTextureUrl: "/textures/sky/air64.png",
    brightness: 0.2 / 1.5,
  });
  assert.equal(nightStorm.fromMode, "storm");
  assert.ok(nightStorm.brightness >= 0.11 && nightStorm.brightness < 0.2);
  assert.ok(
    nightStorm.params.zenithColor[0] < SKY_MODE_PRESETS.storm.zenithColor[0],
    "night storm shifts cooler and darker than midday storm",
  );
});
