import * as BABYLON from "@babylonjs/core";
import state from "./state.js";
import {
  timeOfDayPresets,
  DEFAULT_LIGHTING,
  seasonPresets,
} from "./constants.js";
import {
  interpolateClearColors,
  interpolateLightingPresets,
  weatherSkyBrightness,
} from "./LightingInterpolation.js";
import { SceneStandardMaterial } from "./rendering/SceneStandardMaterial.js";
import {
  applyAtmosphericSkyUniforms,
  createAtmosphericSkyDome,
  resolveAtmosphericSkyState,
} from "./rendering/AtmosphericSkyDome.js";
import { graphicsPreferences } from "./rendering/GraphicsPreferences.js";

// Preserve authored material values across mode, world and cinematic changes.
const storyAmbientMaterials = new WeakMap();

function updateStoryAmbient(material, ambientColor, fill) {
  if (!(material instanceof SceneStandardMaterial)) return;
  let owned = storyAmbientMaterials.get(material);
  // A different owner may deliberately change the material while Story is
  // active. Relinquish the lease instead of restoring over its newer value.
  if (owned && !material.ambientColor.equals(owned.applied)) {
    storyAmbientMaterials.delete(material);
    owned = null;
  }
  if (!(fill > 0)) {
    if (owned) {
      material.ambientColor = owned.original;
      storyAmbientMaterials.delete(material);
    }
    return;
  }
  // Nonblack values are authored by the material and must not be replaced.
  if (!owned) {
    if (!material.ambientColor.equalsFloats(0, 0, 0)) return;
    owned = { original: material.ambientColor.clone(), applied: null };
    storyAmbientMaterials.set(material, owned);
  }
  const coefficient = value => value > 0 ? Math.min(1, fill / value) : 0;
  const [r, g, b] = ambientColor.map(coefficient);
  if (!material.ambientColor.equalsFloats(r, g, b)) {
    material.ambientColor = new BABYLON.Color3(r, g, b);
    owned.applied = material.ambientColor.clone();
  } else if (!owned.applied) {
    owned.applied = material.ambientColor.clone();
  }
}

export function clearStoryAmbientFill() {
  for (const material of state.scene?.materials || []) updateStoryAmbient(material, [], 0);
}

const WEATHER_LIGHT_FACTORS = Object.freeze({
  clear: Object.freeze({ hemi: 1, sky: 1, direct: 1, fill: 1 }),
  overcast: Object.freeze({ hemi: 0.82, sky: 0.62, direct: 0.52, fill: 0.78 }),
  rain: Object.freeze({ hemi: 0.72, sky: 0.5, direct: 0.38, fill: 0.7 }),
  snow: Object.freeze({ hemi: 0.88, sky: 0.7, direct: 0.58, fill: 0.82 }),
});

function weatherLightFactors() {
  return WEATHER_LIGHT_FACTORS[state.currentWeather]
    || WEATHER_LIGHT_FACTORS.clear;
}

export function skyTextureForPreset(
  presetIndex,
  seasonIndex = state.currentSeason,
) {
  const preset = timeOfDayPresets[presetIndex];
  if (!preset) return null;
  const isWinter = seasonPresets[seasonIndex]?.index === 1;
  if (isWinter && presetIndex === 0) {
    return "/textures/sky/air07.png";
  }
  return preset.texture;
}

export function clearColorForPreset(
  presetIndex,
  seasonIndex = state.currentSeason,
) {
  const preset = timeOfDayPresets[presetIndex];
  if (!preset) return null;
  const isWinter = seasonPresets[seasonIndex]?.index === 1;
  return isWinter && presetIndex === 0
    ? [0.5, 0.55, 0.65, 1]
    : preset.clearColor;
}

const CLASSIC_SKY_VERTEX_SHADER = `
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  uniform mat4 worldViewProjection;
  varying vec2 vUV;

  void main(void) {
    gl_Position = worldViewProjection * vec4(position, 1.0);
    vUV = uv;
  }
`;

const CLASSIC_SKY_FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 vUV;
  uniform sampler2D fromTexture;
  uniform sampler2D toTexture;
  uniform float blendAmount;
  uniform float brightness;

  void main(void) {
    vec4 fromColor = texture2D(fromTexture, vUV);
    vec4 toColor = texture2D(toTexture, vUV);
    vec4 color = mix(fromColor, toColor, blendAmount);
    gl_FragColor = vec4(color.rgb * brightness, color.a);
  }
`;

const classicSkyTextureCache = new Map();
let lastSkyBlendArgs = null;

function isEnhancedGraphicsMode() {
  return graphicsPreferences.getState().graphicsMode !== "classic";
}

function cachedClassicSkyTexture(url) {
  if (!url) return null;
  let texture = classicSkyTextureCache.get(url);
  if (!texture || texture.isDisposed || texture.getScene?.() !== state.scene) {
    texture = new BABYLON.Texture(url, state.scene);
    texture.vScale = 1;
    classicSkyTextureCache.set(url, texture);
  }
  return texture;
}

function createClassicSkyDome(scene) {
  const skyDome = BABYLON.MeshBuilder.CreateSphere(
    "skyDome",
    {
      diameter: 8000,
      slice: 0.5,
      sideOrientation: BABYLON.Mesh.BACKSIDE,
    },
    scene,
  );
  const material = new BABYLON.ShaderMaterial(
    "skyBlendMaterial",
    scene,
    {
      vertexSource: CLASSIC_SKY_VERTEX_SHADER,
      fragmentSource: CLASSIC_SKY_FRAGMENT_SHADER,
    },
    {
      attributes: ["position", "uv"],
      uniforms: ["worldViewProjection", "blendAmount", "brightness"],
      samplers: ["fromTexture", "toTexture"],
    },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  skyDome.material = material;
  skyDome.renderingGroupId = 0;
  skyDome.infiniteDistance = true;
  skyDome.isPickable = false;
  skyDome.applyFog = false;
  skyDome.rotation.y = Math.PI;
  skyDome.metadata = {
    ...(skyDome.metadata || {}),
    blendedSkyDome: true,
    classicSkyDome: true,
  };
  return skyDome;
}

function disposeSkyDome({ clearState = true } = {}) {
  if (clearState) lastSkyBlendArgs = null;
  if (!state.currentSkybox) return;
  const material = state.currentSkybox.material;
  state.currentSkybox.dispose(false, false);
  material?.dispose?.();
  state.currentSkybox = null;
}

function ensureSkyDome(enhanced = isEnhancedGraphicsMode()) {
  if (state.isInteriorScene || !state.scene) {
    disposeSkyDome();
    return null;
  }
  const existing = state.currentSkybox;
  if (existing && !existing.isDisposed()) {
    const matches = enhanced
      ? Boolean(existing.metadata?.atmosphericSky)
      : Boolean(existing.metadata?.classicSkyDome);
    if (matches) return existing;
  }

  const preservedEnabled = existing && !existing.isDisposed()
    ? existing.isEnabled()
    : true;
  const preservedPosition = existing && !existing.isDisposed()
    ? existing.position.clone()
    : state.scene.activeCamera?.position?.clone() || null;

  if (existing) {
    disposeSkyDome({ clearState: false });
  }
  const skyDome = enhanced
    ? createAtmosphericSkyDome(state.scene)
    : createClassicSkyDome(state.scene);
  if (preservedPosition) skyDome.position.copyFrom(preservedPosition);
  skyDome.setEnabled(preservedEnabled);
  state.currentSkybox = skyDome;
  return skyDome;
}

function applySkyBlend(fromIndex, toIndex, progress, skyTextureUrl = null, brightness = 1) {
  const fromUrl = skyTextureUrl ?? skyTextureForPreset(fromIndex);
  const toUrl = skyTextureUrl ?? skyTextureForPreset(toIndex);
  if (!fromUrl || !toUrl || state.isInteriorScene) {
    disposeSkyDome();
    return;
  }
  lastSkyBlendArgs = { fromIndex, toIndex, progress, skyTextureUrl, brightness };
  const enhanced = isEnhancedGraphicsMode();
  const skyDome = ensureSkyDome(enhanced);
  if (!skyDome) return;
  if (enhanced) {
    const skyState = resolveAtmosphericSkyState({
      fromIndex,
      toIndex,
      progress,
      seasonIndex: state.currentSeason,
      weather: state.currentWeather,
      skyTextureUrl,
      brightness,
    });
    applyAtmosphericSkyUniforms(skyDome, skyState);
    return;
  }
  const material = skyDome.material;
  if (!material) return;
  material.setTexture("fromTexture", cachedClassicSkyTexture(fromUrl));
  material.setTexture("toTexture", cachedClassicSkyTexture(toUrl));
  material.setFloat(
    "blendAmount",
    Math.min(1, Math.max(0, Number(progress) || 0)),
  );
  material.setFloat("brightness", brightness);
}

export function refreshSkyboxForGraphicsMode() {
  if (!lastSkyBlendArgs || state.isInteriorScene || !state.scene || state.scene.isDisposed) {
    return;
  }
  const { fromIndex, toIndex, progress, skyTextureUrl, brightness } = lastSkyBlendArgs;
  applySkyBlend(fromIndex, toIndex, progress, skyTextureUrl, brightness);
}

graphicsPreferences.subscribe(() => {
  refreshSkyboxForGraphicsMode();
});

export function createLights(scene) {
  state.hemiLight = new BABYLON.HemisphericLight(
    "light",
    new BABYLON.Vector3(0, 1, 0),
    scene,
  );
  state.hemiLight.intensity = 1.2;
  state.hemiLight.groundColor = new BABYLON.Color3(0.1, 0.1, 0.15); // Slight bluish bounce

  // Primary Sunlight (Top-down)
  state.skyLight = new BABYLON.DirectionalLight(
    "skyLight",
    new BABYLON.Vector3(0, -1, 0),
    scene,
  );
  state.skyLight.intensity = 1.5;

  state.directLight = new BABYLON.DirectionalLight(
    "dirLight",
    new BABYLON.Vector3(-1, -2, -1),
    scene,
  );
  state.directLight.position = new BABYLON.Vector3(20, 60, 20);
  state.directLight.intensity = 1.0;

  // Fill light
  state.fillLight = new BABYLON.PointLight(
    "fillLight",
    new BABYLON.Vector3(-20, 20, -20),
    scene,
  );
  state.fillLight.intensity = 0.8;
}

export function applyLightingPreset(L, storyAmbientFill = 0) {
  const { hemiLight, skyLight, directLight, fillLight, scene } = state;
  if (!hemiLight || !skyLight || !directLight || !fillLight) return;
  const weather = weatherLightFactors();

  scene.ambientColor = new BABYLON.Color3(...L.ambientColor);
  hemiLight.intensity = L.hemiIntensity * weather.hemi;
  hemiLight.diffuse = new BABYLON.Color3(...L.hemiDiffuse);
  hemiLight.groundColor = new BABYLON.Color3(...L.hemiGround);
  hemiLight.direction.y = L.hemiDirY;
  skyLight.intensity = L.skyIntensity * weather.sky;
  skyLight.diffuse = new BABYLON.Color3(...L.skyDiffuse);
  directLight.intensity = L.dirIntensity * weather.direct;
  directLight.diffuse = new BABYLON.Color3(...L.dirDiffuse);
  directLight.direction = new BABYLON.Vector3(...L.dirDirection);
  fillLight.intensity = L.fillIntensity * weather.fill;
  fillLight.diffuse = new BABYLON.Color3(...L.fillDiffuse);

  // Apply emissive to all loaded materials
  const emissive = new BABYLON.Color3(...L.emissive);
  scene.materials.forEach((m) => {
    updateStoryAmbient(m, L.ambientColor, storyAmbientFill);
    if (m.emissiveColor && m.metadata?.preserveEmissive !== true) {
      m.emissiveColor = emissive;
    }
  });
}

export function applyTimeOfDayLighting({
  fromIndex,
  toIndex,
  progress,
  lightingOverride = null,
  skyTextureUrl = null,
  skyWeatherTexture = false,
  storyAmbientFill = 0,
}) {
  const from = timeOfDayPresets[fromIndex];
  const to = timeOfDayPresets[toIndex];
  if (!from || !to) return;
  const lighting = {
    ...interpolateLightingPresets(
      from.lighting || DEFAULT_LIGHTING,
      to.lighting || DEFAULT_LIGHTING,
      progress,
    ),
    ...lightingOverride,
  };
  applyLightingPreset(lighting, storyAmbientFill);
  const [r, g, b, a] = interpolateClearColors(
    clearColorForPreset(fromIndex),
    clearColorForPreset(toIndex),
    progress,
  );
  state.scene.clearColor = new BABYLON.Color4(r, g, b, a);
  applySkyBlend(fromIndex, toIndex, progress, skyTextureUrl,
    weatherSkyBrightness(lighting, skyWeatherTexture));
}

// Apply sky/time-of-day preset
// NOTE: Caller is responsible for calling updateModelVisibility() after this
export function applyTimeOfDay(presetIndex, { showSky = true } = {}) {
  const preset = timeOfDayPresets[presetIndex];

  // Apply lighting preset (or restore defaults for Day)
  applyLightingPreset(preset.lighting || DEFAULT_LIGHTING);

  const clearColor = clearColorForPreset(presetIndex);

  if (showSky) applySkyBlend(presetIndex, presetIndex, 0);
  else disposeSkyDome();

  // Set clear color
  const [r, g, b, a] = clearColor;
  state.scene.clearColor = new BABYLON.Color4(r, g, b, a);
}
