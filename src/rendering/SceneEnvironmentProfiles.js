import {
  DEFAULT_LIGHTING,
  ZONE_VARIANTS,
  timeOfDayPresets,
} from "../constants.js";
import {
  interpolateLightingPresets,
  validateLightingOverride,
} from "../LightingInterpolation.js";
import { timedMapLayersForSource } from "../SceneCompositions.js";
import nativeLights from "../../play/data/shenmue1-native-lights.json" with { type: "json" };

const SHENMUE1_HARBOR_AREAS = new Set(["MFSY", "MKSG", "MFBT", "MA00", "MEND"]);

// Grounded Shenmue II water surface heights from native MT7 water planes and
// FLDD walkable floor datums. Each height sits strictly below every walkable
// collision floor in its area so the global water plane never floods dry terrain:
// - Aberdeen Harbor: pier decks at Y ≈ 100.0–100.3, lowest pier stairs at
//   Y = 96.85 in AR02/AR03/AK00, wharf deck at Y = 94.25 in AB00.
// - Guilin: KWM1 (min floor 99.19), KRM3 (min floor 100.00), KRC1 (min floor
//   94.62), and KSH1 (min floor 90.55). KRH1 (Langhuishan) is intentionally
//   omitted because its walkable path dips to Y = 96.31 below its Y = 99.17
//   bounded MT7 river mesh; KWW1 has no native water plane.
const SHENMUE2_WATER_HEIGHTS = Object.freeze({
  AR01: 96.93, // S2DC_D1_AR01_MPK00_MAP09.MT7 ocean plane
  AR02: 95.68, // S2DC_D1/D2_AR02_MPK00_MAP16.MT7 ocean plane
  AR03: 95.68, // Shared Aberdeen pier datum with AR02/AK00 (stairs down to Y = 96.85)
  AK00: 95.68, // S2DC_D1/D2_AK00_MPK00_MAP04.MT7 ocean plane
  AB00: 92.53, // S2DC_D2_AB00_MPK00_MAP03.MT7 ocean plane (Beverly Hills Wharf)
  KWM1: 99.06, // S2DC_D4_KWM1_MPK00_MAP01.MT7 stream datum (min floor Y = 99.19)
  KRM3: 99.14, // S2DC_D4_KRM3_MPK00_MAP01.MT7 river plane (min floor Y = 100.00)
  KRC1: 67.92, // S2DC_D4_KRC1_MPK00_MAP06/07/08.MT7 canyon river (min floor Y = 94.62)
  KSH1: 59.8, // S2DC_D4_KSH1_MPK01_MAP04.MT7 valley river below Shenhua's House (min floor Y = 90.55)
});

// Shenmue II does not have a native LGHT point-light catalog yet. Tune its
// interior and dusk/evening/night lighting profiles so Hong Kong districts and
// indoor spaces stay atmospheric and legible without altering Shenmue I.
const SHENMUE2_INTERIOR_LIGHTING = validateLightingOverride({
  ambientColor: [0.34, 0.31, 0.27],
  hemiIntensity: 0.92,
  hemiDiffuse: [1, 0.96, 0.88],
  hemiGround: [0.24, 0.2, 0.17],
  hemiDirY: 1,
  skyIntensity: 0.65,
  skyDiffuse: [1, 0.95, 0.86],
  dirIntensity: 0.45,
  dirDiffuse: [1, 0.93, 0.82],
  fillIntensity: 0.55,
  fillDiffuse: [1, 0.9, 0.76],
  emissive: [0.06, 0.055, 0.048],
});

const SHENMUE2_OUTDOOR_PRESET_OVERRIDES = Object.freeze([
  null, // Day: preserve default Hong Kong daylight
  validateLightingOverride({
    hemiIntensity: 0.72,
    skyIntensity: 0.38,
    skyDiffuse: [0.42, 0.32, 0.62],
    dirIntensity: 0.22,
    dirDiffuse: [1, 0.78, 0.54],
    fillIntensity: 0.32,
    fillDiffuse: [1, 0.85, 0.68],
    emissive: [0.02, 0.015, 0.01],
  }),
  validateLightingOverride({
    ambientColor: [0.18, 0.2, 0.34],
    hemiIntensity: 0.44,
    hemiDiffuse: [0.95, 0.86, 0.72],
    hemiGround: [0.42, 0.34, 0.28],
    skyIntensity: 0.28,
    skyDiffuse: [0.38, 0.42, 0.58],
    dirIntensity: 0.26,
    dirDiffuse: [0.96, 0.82, 0.64],
    fillIntensity: 0.42,
    fillDiffuse: [0.62, 0.54, 0.72],
    emissive: [0.05, 0.045, 0.04],
  }),
  validateLightingOverride({
    ambientColor: [0.22, 0.25, 0.42],
    hemiIntensity: 0.34,
    hemiDiffuse: [0.88, 0.8, 0.68],
    hemiGround: [0.34, 0.28, 0.24],
    skyIntensity: 0.26,
    skyDiffuse: [0.3, 0.34, 0.52],
    dirIntensity: 0.22,
    dirDiffuse: [0.9, 0.78, 0.62],
    fillIntensity: 0.38,
    fillDiffuse: [0.48, 0.46, 0.68],
    emissive: [0.045, 0.04, 0.038],
  }),
]);

const SHENMUE2_INTERIOR_PROFILE = Object.freeze({
  game: "shenmue2",
  region: "hong_kong",
  kind: "interior",
  interior: SHENMUE2_INTERIOR_LIGHTING,
  presets: Object.freeze([null, null, null, null]),
});

const SHENMUE2_OUTDOOR_PROFILE = Object.freeze({
  game: "shenmue2",
  region: "hong_kong",
  kind: "outdoor",
  interior: null,
  presets: SHENMUE2_OUTDOOR_PRESET_OVERRIDES,
});

// Disc 3 Kowloon: denser neon-urban atmosphere with cooler indigo-cyan sky,
// magenta/amber street bounce, and higher emissive lift in evening/night, plus
// grittier fluorescent/tungsten indoor corridors.
const SHENMUE2_KOWLOON_INTERIOR_LIGHTING = validateLightingOverride({
  ambientColor: [0.28, 0.29, 0.31],
  hemiIntensity: 0.84,
  hemiDiffuse: [0.92, 0.94, 0.88],
  hemiGround: [0.22, 0.2, 0.22],
  hemiDirY: 1,
  skyIntensity: 0.48,
  skyDiffuse: [0.84, 0.9, 0.96],
  dirIntensity: 0.42,
  dirDiffuse: [0.96, 0.88, 0.74],
  fillIntensity: 0.52,
  fillDiffuse: [0.74, 0.84, 0.88],
  emissive: [0.07, 0.068, 0.062],
});

const SHENMUE2_KOWLOON_OUTDOOR_PRESET_OVERRIDES = Object.freeze([
  validateLightingOverride({
    hemiIntensity: 1.08,
    hemiGround: [0.22, 0.2, 0.18],
    skyIntensity: 1.28,
    dirIntensity: 0.88,
    dirDiffuse: [0.98, 0.95, 0.9],
    fillIntensity: 0.74,
  }),
  validateLightingOverride({
    ambientColor: [0.26, 0.2, 0.28],
    hemiIntensity: 0.64,
    hemiDiffuse: [0.96, 0.8, 0.68],
    hemiGround: [0.34, 0.24, 0.24],
    skyIntensity: 0.34,
    skyDiffuse: [0.46, 0.26, 0.56],
    dirIntensity: 0.24,
    dirDiffuse: [1, 0.68, 0.44],
    fillIntensity: 0.38,
    fillDiffuse: [0.88, 0.54, 0.7],
    emissive: [0.04, 0.032, 0.038],
  }),
  validateLightingOverride({
    ambientColor: [0.16, 0.2, 0.36],
    hemiIntensity: 0.42,
    hemiDiffuse: [0.86, 0.78, 0.96],
    hemiGround: [0.42, 0.28, 0.36],
    skyIntensity: 0.24,
    skyDiffuse: [0.24, 0.34, 0.58],
    dirIntensity: 0.24,
    dirDiffuse: [0.98, 0.72, 0.56],
    fillIntensity: 0.48,
    fillDiffuse: [0.46, 0.64, 0.86],
    emissive: [0.075, 0.06, 0.08],
  }),
  validateLightingOverride({
    ambientColor: [0.18, 0.22, 0.42],
    hemiIntensity: 0.34,
    hemiDiffuse: [0.78, 0.74, 0.94],
    hemiGround: [0.36, 0.24, 0.34],
    skyIntensity: 0.2,
    skyDiffuse: [0.16, 0.22, 0.44],
    dirIntensity: 0.2,
    dirDiffuse: [0.92, 0.66, 0.58],
    fillIntensity: 0.44,
    fillDiffuse: [0.36, 0.58, 0.84],
    emissive: [0.07, 0.058, 0.078],
  }),
]);

const SHENMUE2_KOWLOON_INTERIOR_PROFILE = Object.freeze({
  game: "shenmue2",
  region: "kowloon",
  kind: "interior",
  interior: SHENMUE2_KOWLOON_INTERIOR_LIGHTING,
  presets: Object.freeze([null, null, null, null]),
});

const SHENMUE2_KOWLOON_OUTDOOR_PROFILE = Object.freeze({
  game: "shenmue2",
  region: "kowloon",
  kind: "outdoor",
  interior: null,
  presets: SHENMUE2_KOWLOON_OUTDOOR_PRESET_OVERRIDES,
});

// Disc 4 Guilin: luminous mountain/forest daylight with verdant ground bounce,
// warm golden-hour sunset over karst valleys, and crisp moonlit evening/night.
const SHENMUE2_GUILIN_INTERIOR_LIGHTING = validateLightingOverride({
  ambientColor: [0.36, 0.3, 0.23],
  hemiIntensity: 0.9,
  hemiDiffuse: [1, 0.92, 0.78],
  hemiGround: [0.26, 0.2, 0.15],
  hemiDirY: 1,
  skyIntensity: 0.58,
  skyDiffuse: [0.98, 0.9, 0.78],
  dirIntensity: 0.46,
  dirDiffuse: [1, 0.88, 0.7],
  fillIntensity: 0.54,
  fillDiffuse: [0.98, 0.84, 0.66],
  emissive: [0.065, 0.052, 0.038],
});

const SHENMUE2_GUILIN_OUTDOOR_PRESET_OVERRIDES = Object.freeze([
  validateLightingOverride({
    ambientColor: [0.32, 0.35, 0.33],
    hemiIntensity: 1.24,
    hemiDiffuse: [1, 0.99, 0.94],
    hemiGround: [0.2, 0.26, 0.18],
    hemiDirY: 1,
    skyIntensity: 1.56,
    skyDiffuse: [0.94, 0.98, 1],
    dirIntensity: 1.06,
    dirDiffuse: [1, 0.97, 0.88],
    fillIntensity: 0.78,
    fillDiffuse: [0.88, 0.95, 0.9],
    emissive: [0.06, 0.065, 0.06],
  }),
  validateLightingOverride({
    ambientColor: [0.42, 0.31, 0.22],
    hemiIntensity: 0.8,
    hemiDiffuse: [1, 0.86, 0.62],
    hemiGround: [0.38, 0.29, 0.2],
    hemiDirY: 0.55,
    skyIntensity: 0.48,
    skyDiffuse: [0.92, 0.54, 0.42],
    dirIntensity: 0.48,
    dirDiffuse: [1, 0.76, 0.44],
    fillIntensity: 0.38,
    fillDiffuse: [0.94, 0.74, 0.56],
    emissive: [0.03, 0.022, 0.014],
  }),
  validateLightingOverride({
    ambientColor: [0.16, 0.22, 0.32],
    hemiIntensity: 0.42,
    hemiDiffuse: [0.82, 0.88, 0.96],
    hemiGround: [0.2, 0.26, 0.24],
    skyIntensity: 0.3,
    skyDiffuse: [0.34, 0.44, 0.62],
    dirIntensity: 0.22,
    dirDiffuse: [0.84, 0.88, 0.98],
    fillIntensity: 0.36,
    fillDiffuse: [0.54, 0.66, 0.78],
    emissive: [0.035, 0.038, 0.042],
  }),
  validateLightingOverride({
    ambientColor: [0.16, 0.2, 0.34],
    hemiIntensity: 0.32,
    hemiDiffuse: [0.76, 0.84, 0.98],
    hemiGround: [0.16, 0.2, 0.22],
    skyIntensity: 0.26,
    skyDiffuse: [0.24, 0.32, 0.54],
    dirIntensity: 0.22,
    dirDiffuse: [0.78, 0.86, 1],
    fillIntensity: 0.32,
    fillDiffuse: [0.44, 0.54, 0.74],
    emissive: [0.03, 0.034, 0.04],
  }),
]);

const SHENMUE2_GUILIN_INTERIOR_PROFILE = Object.freeze({
  game: "shenmue2",
  region: "guilin",
  kind: "interior",
  interior: SHENMUE2_GUILIN_INTERIOR_LIGHTING,
  presets: Object.freeze([null, null, null, null]),
});

const SHENMUE2_GUILIN_OUTDOOR_PROFILE = Object.freeze({
  game: "shenmue2",
  region: "guilin",
  kind: "outdoor",
  interior: null,
  presets: SHENMUE2_GUILIN_OUTDOOR_PRESET_OVERRIDES,
});

export function shenmue2LightingRegion(area) {
  const code = String(area || "").trim().toUpperCase();
  if (code.startsWith("Q")) return "kowloon";
  if (code.startsWith("K")) return "guilin";
  return "hong_kong";
}

// Existing /play exclusions: these rooms use their authored emissive/arcade
// lighting rather than the generic point-light pass.
export function nativeLightingArea(area) {
  return !["DGCT", "DSUS"].includes(area) && nativeLights.areas[area] ? area : undefined;
}

// Existing harbor water plane policy, shared by both consumers.
export function sceneWaterHeight(area, game) {
  if (game === "shenmue2") {
    return Object.hasOwn(SHENMUE2_WATER_HEIGHTS, area)
      ? SHENMUE2_WATER_HEIGHTS[area]
      : undefined;
  }
  if (SHENMUE1_HARBOR_AREAS.has(area)) return -2;
  if (game === undefined && Object.hasOwn(SHENMUE2_WATER_HEIGHTS, area)) {
    return SHENMUE2_WATER_HEIGHTS[area];
  }
  return undefined;
}

export function shenmue2LightingProfile({ area, interior = false } = {}) {
  const region = shenmue2LightingRegion(area);
  if (region === "kowloon") {
    return interior
      ? SHENMUE2_KOWLOON_INTERIOR_PROFILE
      : SHENMUE2_KOWLOON_OUTDOOR_PROFILE;
  }
  if (region === "guilin") {
    return interior
      ? SHENMUE2_GUILIN_INTERIOR_PROFILE
      : SHENMUE2_GUILIN_OUTDOOR_PROFILE;
  }
  return interior ? SHENMUE2_INTERIOR_PROFILE : SHENMUE2_OUTDOOR_PROFILE;
}

export function resolveSceneLightingOverride(
  lightingProfile,
  { fromIndex = 0, toIndex = fromIndex, progress = 0 } = {},
) {
  if (!lightingProfile) return undefined;
  if (lightingProfile.interior) return lightingProfile.interior;
  const fromOverride = lightingProfile.presets?.[fromIndex] ?? null;
  const toOverride = lightingProfile.presets?.[toIndex] ?? null;
  if (!fromOverride && !toOverride) return undefined;

  const amount = Math.min(1, Math.max(0, Number(progress) || 0));
  if (fromIndex === toIndex || amount <= 0) {
    return fromOverride || undefined;
  }
  if (amount >= 1) {
    return toOverride || undefined;
  }

  const fromBase = timeOfDayPresets[fromIndex]?.lighting || DEFAULT_LIGHTING;
  const toBase = timeOfDayPresets[toIndex]?.lighting || DEFAULT_LIGHTING;
  const keys = new Set([
    ...Object.keys(fromOverride || {}),
    ...Object.keys(toOverride || {}),
  ]);
  const fromFull = {};
  const toFull = {};
  for (const key of keys) {
    fromFull[key] = fromOverride?.[key] ?? fromBase[key];
    toFull[key] = toOverride?.[key] ?? toBase[key];
  }
  return interpolateLightingPresets(fromFull, toFull, amount);
}

export function sceneEnvironmentProfile({area, prefix, game, interior = false}) {
  return {
    nativeArea: game === "shenmue2" ? undefined : area,
    nativePointLightingArea: game === "shenmue2" ? undefined : nativeLightingArea(area),
    waterHeight: interior ? undefined : sceneWaterHeight(area, game),
    interior,
    lightingProfile: game === "shenmue2"
      ? shenmue2LightingProfile({ area, interior })
      : undefined,
    timedMapLayers: game === "shenmue2"
      ? shenmue2TimedMapLayers(area, prefix)
      : timedMapLayersForSource(area),
  };
}

function timedMapLayers(
  modelPrefix,
  pairs = [],
  nightOnlyLayers = [],
) {
  return Object.freeze({
    modelPrefix,
    dayEveningPairs: Object.freeze(
      pairs.map((pair) => Object.freeze([...pair])),
    ),
    nightOnlyLayers: Object.freeze([...nightOnlyLayers]),
  });
}

function mapLayerNumber(stem) {
  const match = String(stem || "").match(/^MAP(\d{2})$/i);
  return match ? Number.parseInt(match[1], 10) : null;
}

export function shenmue2TimedMapLayers(area, modelPrefix) {
  const pairs = [];
  const nightOnlyLayers = [];
  for (const group of ZONE_VARIANTS[area]?.groups || []) {
    if (group.type !== "time") continue;
    const dayLayer = mapLayerNumber(group.variants?.[0]);
    const eveningLayer = mapLayerNumber(group.variants?.[2]);
    if (dayLayer !== null && eveningLayer !== null) {
      if (dayLayer !== eveningLayer) pairs.push([dayLayer, eveningLayer]);
    } else if (eveningLayer !== null) {
      nightOnlyLayers.push(eveningLayer);
    }
  }
  if (pairs.length === 0 && nightOnlyLayers.length === 0) return undefined;
  return timedMapLayers(modelPrefix, pairs, nightOnlyLayers);
}
