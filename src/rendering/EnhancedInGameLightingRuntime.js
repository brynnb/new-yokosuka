import * as BABYLON from "./babylonCore.js";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator.js";
import { invalidateStaticActiveMeshCandidates } from "./ActiveMeshCandidateCache.js";
import state from "../state.js";
import { isMobileTouchDevice } from "./GraphicsPreferences.js";
import {
  freezeMaterialsInScene,
  markMaterialsDirtyInScene,
} from "./SceneResources.js";

const PRACTICAL_LIGHT_POOL_SIZE = isMobileTouchDevice() ? 2 : 6;
const PRACTICAL_LIGHT_MAX_RANGE = 34;
const PRACTICAL_LIGHT_MIN_SPACING = 5.2;
const CONTACT_SHADOW_NPC_POOL_SIZE = isMobileTouchDevice() ? 4 : 8;
const CONTACT_SHADOW_MAX_RANGE = isMobileTouchDevice() ? 14 : 22;

// Subtle warm-balanced filmic grading for Enhanced interior scenes (Classic remains untouched).
const ENHANCED_INTERIOR_GRADING = Object.freeze({
  exposure: 1.03,
  contrast: 1.09,
  highlightsHue: 34,
  highlightsDensity: 8,
  highlightsSaturation: 8,
  shadowsHue: 225,
  shadowsDensity: 8,
  shadowsSaturation: 6,
  bloomThreshold: 0.92,
  bloomWeight: 0.14,
});

// Time-of-day Enhanced visual targets indexed by timeOfDayPresets:
// 0 = Day, 1 = Sunset, 2 = Evening, 3 = Night
const ENHANCED_TOD_PROFILES = Object.freeze([
  // 0: Day — crisp natural sunlight with balanced sky/ground bounce so dark materials stay readable
  {
    dirTint: [1.0, 0.97, 0.91],
    dirBoost: 1.12,
    minDirIntensity: 0.92,
    hemiTint: [0.84, 0.91, 1.0],
    hemiGroundLift: [0.36, 0.34, 0.31],
    hemiBoost: 1.10,
    fillScale: 0.94,
    fogColor: [0.68, 0.78, 0.92],
    fogDensity: 0.0014,
    shadowDarkness: 0.62,
    nightFactor: 0.0,
    grading: {
      exposure: 1.06,
      contrast: 1.02,
      highlightsHue: 36,
      highlightsDensity: 4,
      highlightsSaturation: 4,
      shadowsHue: 220,
      shadowsDensity: 2,
      shadowsSaturation: 2,
      bloomThreshold: 0.94,
      bloomWeight: 0.14,
    },
  },
  // 1: Sunset — rich warm golden-amber key vs. soft twilight fill
  {
    dirTint: [1.0, 0.66, 0.38],
    dirBoost: 1.24,
    minDirIntensity: 1.0,
    hemiTint: [0.74, 0.64, 0.80],
    hemiGroundLift: [0.28, 0.22, 0.20],
    hemiBoost: 1.0,
    fillScale: 0.80,
    fogColor: [0.82, 0.50, 0.36],
    fogDensity: 0.0022,
    shadowDarkness: 0.60,
    nightFactor: 0.52,
    grading: {
      exposure: 1.07,
      contrast: 1.05,
      highlightsHue: 26,
      highlightsDensity: 10,
      highlightsSaturation: 12,
      shadowsHue: 268,
      shadowsDensity: 6,
      shadowsSaturation: 6,
      bloomThreshold: 0.88,
      bloomWeight: 0.22,
    },
  },
  // 2: Evening — deep indigo dusk with warm practical streetlamps & porch lights waking up
  {
    dirTint: [0.58, 0.66, 0.94],
    dirBoost: 0.92,
    minDirIntensity: 0.36,
    hemiTint: [0.46, 0.54, 0.84],
    hemiGroundLift: [0.12, 0.13, 0.19],
    hemiBoost: 0.98,
    fillScale: 0.60,
    fogColor: [0.15, 0.19, 0.36],
    fogDensity: 0.0026,
    shadowDarkness: 0.72,
    nightFactor: 0.90,
    grading: {
      exposure: 1.07,
      contrast: 1.05,
      highlightsHue: 32,
      highlightsDensity: 8,
      highlightsSaturation: 10,
      shadowsHue: 235,
      shadowsDensity: 8,
      shadowsSaturation: 8,
      bloomThreshold: 0.84,
      bloomWeight: 0.26,
    },
  },
  // 3: Night — moody silver-indigo moonlight paired with warm pools of practical light
  {
    dirTint: [0.52, 0.64, 0.96],
    dirBoost: 0.88,
    minDirIntensity: 0.34,
    hemiTint: [0.38, 0.48, 0.80],
    hemiGroundLift: [0.10, 0.12, 0.18],
    hemiBoost: 0.96,
    fillScale: 0.54,
    fogColor: [0.06, 0.09, 0.20],
    fogDensity: 0.0028,
    shadowDarkness: 0.78,
    nightFactor: 1.0,
    grading: {
      exposure: 1.08,
      contrast: 1.05,
      highlightsHue: 34,
      highlightsDensity: 10,
      highlightsSaturation: 12,
      shadowsHue: 230,
      shadowsDensity: 8,
      shadowsSaturation: 8,
      bloomThreshold: 0.82,
      bloomWeight: 0.28,
    },
  },
]);

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerp3(a, b, t) {
  return [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
  ];
}

function blendTodProfiles(fromIndex, toIndex, progress) {
  const a = ENHANCED_TOD_PROFILES[fromIndex] || ENHANCED_TOD_PROFILES[0];
  const b = ENHANCED_TOD_PROFILES[toIndex] || a;
  const t = Math.max(0, Math.min(1, Number(progress) || 0));
  return {
    dirTint: lerp3(a.dirTint, b.dirTint, t),
    dirBoost: lerp(a.dirBoost, b.dirBoost, t),
    minDirIntensity: lerp(a.minDirIntensity, b.minDirIntensity, t),
    hemiTint: lerp3(a.hemiTint, b.hemiTint, t),
    hemiGroundLift: lerp3(a.hemiGroundLift, b.hemiGroundLift, t),
    hemiBoost: lerp(a.hemiBoost, b.hemiBoost, t),
    fillScale: lerp(a.fillScale, b.fillScale, t),
    fogColor: lerp3(a.fogColor, b.fogColor, t),
    fogDensity: lerp(a.fogDensity, b.fogDensity, t),
    shadowDarkness: lerp(a.shadowDarkness, b.shadowDarkness, t),
    nightFactor: lerp(a.nightFactor, b.nightFactor, t),
    grading: {
      exposure: lerp(a.grading.exposure, b.grading.exposure, t),
      contrast: lerp(a.grading.contrast, b.grading.contrast, t),
      highlightsHue: lerp(a.grading.highlightsHue, b.grading.highlightsHue, t),
      highlightsDensity: lerp(a.grading.highlightsDensity, b.grading.highlightsDensity, t),
      highlightsSaturation: lerp(a.grading.highlightsSaturation, b.grading.highlightsSaturation, t),
      shadowsHue: lerp(a.grading.shadowsHue, b.grading.shadowsHue, t),
      shadowsDensity: lerp(a.grading.shadowsDensity, b.grading.shadowsDensity, t),
      shadowsSaturation: lerp(a.grading.shadowsSaturation, b.grading.shadowsSaturation, t),
      bloomThreshold: lerp(a.grading.bloomThreshold, b.grading.bloomThreshold, t),
      bloomWeight: lerp(a.grading.bloomWeight, b.grading.bloomWeight, t),
    },
  };
}

function isExcludedFromShadows(mesh) {
  if (!mesh || mesh.isDisposed?.()) return true;
  if (mesh._isSkyDome || mesh.infiniteDistance) return true;
  if (mesh.metadata?.noShadows || mesh.metadata?.isWater) return true;
  const name = (mesh.name || "").toLowerCase();
  if (
    name.includes("skydome")
    || name.includes("sky_")
    || name.includes("water")
    || name.includes("rain")
    || name.includes("snow")
    || name.includes("particle")
    || name.includes("shadow")
    || name.includes("collider")
    || name.includes("trigger")
    || name.includes("debug")
    || name.includes("nametag")
  ) {
    return true;
  }
  return false;
}

function shouldCastShadow(mesh) {
  if (isExcludedFromShadows(mesh)) return false;
  if (!mesh.isVisible || !mesh.isEnabled?.()) return false;
  if (typeof mesh.getTotalVertices !== "function" || mesh.getTotalVertices() < 3) {
    return false;
  }
  const mat = mesh.material;
  if (mat && (mat.alpha < 0.85 || mat.needAlphaBlending?.())) {
    // Allow alpha-tested foliage cards (trees/bushes) to cast shadows, skip translucent glass/VFX.
    const isAlphaTested = mat.alphaCutOff > 0 || mat.useAlphaFromAlbedoTexture || mat.diffuseTexture?.hasAlpha;
    if (!isAlphaTested) return false;
  }
  const bb = mesh.getBoundingInfo?.()?.boundingBox;
  if (bb) {
    const size = bb.extendSizeWorld;
    const maxDim = Math.max(size.x, size.y, size.z) * 2;
    // Skip tiny dust/decal fragments and ultra-flat ground sheets.
    if (maxDim < 0.30) return false;
    if (size.y * 2 < 0.14 && Math.max(size.x, size.z) * 2 > 8.0) return false;
  }
  return true;
}

function shouldReceiveShadow(mesh) {
  if (isExcludedFromShadows(mesh)) return false;
  // Rigged characters cast shadows onto the world but skip CSM self-shadowing
  // so dark outfits (like Ryo's leather jacket) aren't crushed on the shaded side.
  if (mesh.skeleton) return false;
  if (typeof mesh.getTotalVertices !== "function" || mesh.getTotalVertices() < 3) {
    return false;
  }
  const mat = mesh.material;
  if (mat && mat.disableLighting) return false;
  return true;
}

// Verified 12-char SHA-256 texture hashes for real streetlamp bulb diffusers.
// Each entry extracts only the exact downward-facing bulb triangles from the
// map mesh, creates an emissive bulb overlay + soft halo right on the fixture,
// and emits real downward light from that exact 3D position at night.
const METICULOUS_BULB_FIXTURES = Object.freeze([
  Object.freeze({
    worldId: "yamanose",
    hashPrefix: "c0f12acfc232",
    maxNormalY: -0.5,
    bulbColor: [1.0, 0.90, 0.70],
    lightColor: [1.0, 0.84, 0.56],
    haloSize: 1.10,
    haloAlpha: 0.72,
    range: 17.0,
    intensity: 1.65,
  }),
]);

function createRadialHaloTexture(scene) {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const center = (size - 1) * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - center) / center;
      const dy = (y - center) / center;
      const dist = Math.min(1, Math.hypot(dx, dy));
      const falloff = Math.pow(1 - dist, 2.5);
      const core = Math.pow(Math.max(0, 1 - dist * 2.2), 2.0);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = Math.round(Math.min(255, 212 + 43 * core));
      data[idx + 2] = Math.round(Math.min(255, 138 + 117 * core));
      data[idx + 3] = Math.round(Math.min(255, falloff * 255));
    }
  }
  const tex = new BABYLON.RawTexture(
    data,
    size,
    size,
    BABYLON.Constants.TEXTUREFORMAT_RGBA,
    scene,
    false,
    false,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = "enhanced_lamp_halo_tex";
  tex.hasAlpha = true;
  tex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  return tex;
}

export class EnhancedInGameLightingRuntime {
  constructor({ scene, camera, graphics, preferences, getActorPosition = () => null }) {
    this.scene = scene;
    this.camera = camera;
    this.graphics = graphics;
    this.preferences = preferences;
    this.getActorPosition = getActorPosition;

    this.csm = null;
    this.csmQuality = "off";
    this.candidateCasters = new Set();
    this.lastShadowCullPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCullMs = 0;
    this.lastShadowActorPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCamPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCamForward = new BABYLON.Vector3(0, 0, 1);
    this._shadowForwardScratch = new BABYLON.Vector3();
    this.lastShadowMotionMs = 0;
    this.csmRefreshRate = 1;
    this.world = null;
    this.isOutdoor = false;
    this.lastTod = { fromIndex: 0, toIndex: 0, progress: 0 };
    this.nightFactor = 0;

    // Phase 3: Pooled practical night lights (zero cost during daytime)
    this.practicalPool = [];
    this.practicalAnchors = [];
    this.lastPracticalUpdateMs = 0;
    this.lastPracticalActorPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.glowMaterials = new Map(); // material -> original emissiveColor clone
    this.nightBulbMeshes = [];
    this.nightBulbMaterials = [];
    this.nightHaloMeshes = [];
    this.nightHaloMaterials = [];
    this.nightHaloTexture = null;

    // Grounded soft contact shadows for player + nearby NPCs (active when real-time CSM shadows are Off)
    this.getNpcPositions = null;
    this.contactShadowMaterial = null;
    this.contactShadowTexture = null;
    this.playerContactShadow = null;
    this.npcContactShadows = [];

    this.#createPracticalPool();
    this.#createContactShadowPool();

    this.newMeshObserver = scene.onNewMeshAddedObservable.add((mesh) => {
      if (!this.#isActiveEnhancedOutdoor()) return;
      this.#registerMeshForShadows(mesh);
      const mat = mesh?.material;
      const requiredLights = 4 + PRACTICAL_LIGHT_POOL_SIZE + 1;
      if (mat && "maxSimultaneousLights" in mat && (mat.maxSimultaneousLights || 4) < requiredLights) {
        const wasFrozen = mat.isFrozen === true;
        if (wasFrozen) mat.checkReadyOnlyOnce = false;
        mat.maxSimultaneousLights = requiredLights;
        if (wasFrozen) freezeMaterialsInScene(this.scene, [mat]);
      }
    });
    this.unsubscribe = preferences.subscribe(() => {
      this.#syncModeAndShadows();
      if (this.csm) {
        const prof = blendTodProfiles(
          this.lastTod.fromIndex,
          this.lastTod.toIndex,
          this.lastTod.progress,
        );
        const weather = state.currentWeather || "clear";
        const weatherShadowSoften = weather === "rain" ? 0.25 : weather === "overcast" ? 0.20 : 0.0;
        this.csm.setDarkness(Math.min(0.92, prof.shadowDarkness + weatherShadowSoften));
      }
    });
    this.#syncModeAndShadows();
  }

  #createPracticalPool() {
    for (let i = 0; i < PRACTICAL_LIGHT_POOL_SIZE; i += 1) {
      const light = new BABYLON.PointLight(
        `enhanced_practical_light_${i}`,
        new BABYLON.Vector3(0, -1000, 0),
        this.scene,
      );
      light.intensity = 0;
      light.range = 16;
      light.diffuse = new BABYLON.Color3(1.0, 0.84, 0.56);
      light.specular = new BABYLON.Color3(0.45, 0.35, 0.22);
      light.setEnabled(false);
      this.practicalPool.push({ light, currentIntensity: 0, targetIntensity: 0 });
    }
  }

  #ensureMaterialLightBudget() {
    const required = 4 + PRACTICAL_LIGHT_POOL_SIZE + 1;
    if ((this.scene._requiredMaxSimultaneousLights || 4) < required) {
      this.scene._requiredMaxSimultaneousLights = required;
    }
    const frozenLightDirty = new Set();
    const refreeze = new Set();
    for (const mat of this.scene.materials) {
      if (!mat || mat.isDisposed || !("maxSimultaneousLights" in mat)) continue;
      if ((mat.maxSimultaneousLights || 4) >= required) {
        if (mat.isFrozen === true) frozenLightDirty.add(mat);
        continue;
      }
      const wasFrozen = mat.isFrozen === true;
      if (wasFrozen) mat.checkReadyOnlyOnce = false;
      mat.maxSimultaneousLights = required;
      if (wasFrozen) refreeze.add(mat);
    }
    if (frozenLightDirty.size > 0) {
      markMaterialsDirtyInScene(this.scene, frozenLightDirty, { lightDirty: true });
    }
    if (refreeze.size > 0) {
      freezeMaterialsInScene(this.scene, refreeze);
    }
  }

  setNpcPositionsProvider(fn) {
    this.getNpcPositions = typeof fn === "function" ? fn : null;
  }

  #createContactShadowPool() {
    const size = 64;
    const pixels = new Uint8Array(size * size * 4);
    const half = (size - 1) * 0.5;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = (x - half) / half;
        const dy = (y - half) / half;
        const dist = Math.min(1, Math.hypot(dx, dy));
        const falloff = (1 - dist) * (1 - dist);
        const alpha = Math.round(falloff * 0.56 * 255);
        const idx = (y * size + x) * 4;
        pixels[idx] = 0;
        pixels[idx + 1] = 0;
        pixels[idx + 2] = 0;
        pixels[idx + 3] = alpha;
      }
    }
    const tex = new BABYLON.RawTexture(
      pixels,
      size,
      size,
      BABYLON.Constants.TEXTUREFORMAT_RGBA,
      this.scene,
      false,
      false,
      BABYLON.Texture.BILINEAR_SAMPLINGMODE,
    );
    tex.hasAlpha = true;
    tex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
    this.contactShadowTexture = tex;

    const mat = new BABYLON.StandardMaterial("enhanced_contact_shadow_mat", this.scene);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = new BABYLON.Color3(0, 0, 0);
    mat.specularColor = new BABYLON.Color3(0, 0, 0);
    mat.zOffset = -2;
    mat.alphaMode = BABYLON.Engine.ALPHA_COMBINE;
    mat.needDepthPrePass = false;
    this.contactShadowMaterial = mat;

    const makeDisc = (name) => {
      const disc = BABYLON.MeshBuilder.CreateGround(
        name,
        { width: 0.92, height: 0.92, subdivisions: 1 },
        this.scene,
      );
      disc.material = mat;
      disc.isPickable = false;
      disc.checkCollisions = false;
      disc.receiveShadows = false;
      disc.metadata = { noShadows: true, isContactShadow: true };
      disc.setEnabled(false);
      return disc;
    };

    this.playerContactShadow = makeDisc("enhanced_contact_shadow_player");
    this.npcContactShadows = [];
    for (let i = 0; i < CONTACT_SHADOW_NPC_POOL_SIZE; i += 1) {
      this.npcContactShadows.push(makeDisc(`enhanced_contact_shadow_npc_${i}`));
    }
  }

  #hideContactShadows() {
    if (this.playerContactShadow?.isEnabled()) {
      this.playerContactShadow.setEnabled(false);
    }
    for (const disc of this.npcContactShadows) {
      if (disc.isEnabled()) disc.setEnabled(false);
    }
  }

  #updateContactShadows() {
    if (!this.#isEnhancedMode() || this.csm || !this.playerContactShadow) {
      this.#hideContactShadows();
      return;
    }
    const actorPos = this.getActorPosition?.();
    if (!actorPos || !Number.isFinite(actorPos.x) || !Number.isFinite(actorPos.y) || !Number.isFinite(actorPos.z)) {
      this.#hideContactShadows();
      return;
    }
    this.playerContactShadow.position.set(actorPos.x, actorPos.y + 0.025, actorPos.z);
    if (!this.playerContactShadow.isEnabled()) this.playerContactShadow.setEnabled(true);

    const npcPositions = this.getNpcPositions?.() || [];
    if (npcPositions.length === 0) {
      for (const disc of this.npcContactShadows) {
        if (disc.isEnabled()) disc.setEnabled(false);
      }
      return;
    }
    const maxSq = CONTACT_SHADOW_MAX_RANGE * CONTACT_SHADOW_MAX_RANGE;
    const nearby = [];
    for (let i = 0; i < npcPositions.length; i += 1) {
      const p = npcPositions[i];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) continue;
      const dx = p.x - actorPos.x;
      const dz = p.z - actorPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= maxSq && dSq > 0.04) {
        nearby.push({ p, dSq });
      }
    }
    if (nearby.length > this.npcContactShadows.length) {
      nearby.sort((a, b) => a.dSq - b.dSq);
    }
    for (let i = 0; i < this.npcContactShadows.length; i += 1) {
      const disc = this.npcContactShadows[i];
      const pick = nearby[i];
      if (!pick) {
        if (disc.isEnabled()) disc.setEnabled(false);
        continue;
      }
      disc.position.set(pick.p.x, pick.p.y + 0.025, pick.p.z);
      if (!disc.isEnabled()) disc.setEnabled(true);
    }
  }

  #isEnhancedMode() {
    return this.preferences.getState().graphicsMode !== "classic";
  }

  #isActiveEnhancedOutdoor() {
    return this.#isEnhancedMode() && this.isOutdoor && !state.isInteriorScene;
  }

  #isActiveEnhancedInterior() {
    return this.#isEnhancedMode() && (state.isInteriorScene || !this.isOutdoor);
  }

  #desiredShadowQuality() {
    if (!this.#isActiveEnhancedOutdoor()) return "off";
    return this.preferences.getState().enhancedShadows || "high";
  }

  #disposeCsm() {
    if (this.csm) {
      this.csm.dispose();
      this.csm = null;
    }
    this.csmQuality = "off";
    this.candidateCasters = new Set();
    this.lastShadowCullPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCullMs = 0;
    this.lastShadowActorPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCamPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCamForward = new BABYLON.Vector3(0, 0, 1);
    this._shadowForwardScratch = new BABYLON.Vector3();
    this.lastShadowMotionMs = 0;
    this.csmRefreshRate = 1;
  }

  #ensureCsm() {
    const quality = this.#desiredShadowQuality();
    if (quality === "off") {
      this.#disposeCsm();
      return;
    }
    const sunLight = state.directLight;
    if (!sunLight) return;
    if (this.csm && this.csmQuality === quality) return;
    this.#disposeCsm();

    const isMobile = isMobileTouchDevice();
    const isMedium = quality === "medium" || isMobile;
    const mapSize = isMobile ? 512 : 1024;
    const csm = new CascadedShadowGenerator(mapSize, sunLight);
    csm.numCascades = isMedium ? 1 : 2;
    csm.lambda = 0.65;
    csm.shadowMaxZ = isMobile ? 38 : (isMedium ? 45 : 65);
    csm.stabilizeCascades = true;
    csm.cascadeBlendPercentage = 0.12;
    csm.autoCalcDepthBounds = false;
    csm.usePercentageCloserFiltering = !isMedium;
    csm.filteringQuality = BABYLON.ShadowGenerator.QUALITY_LOW;
    csm.bias = 0.0012;
    csm.normalBias = 0.025;
    csm.setDarkness(0.45);
    this.csm = csm;
    this.csmQuality = quality;
    this.candidateCasters = new Set();
    this.lastShadowCullPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCullMs = 0;
    this.lastShadowActorPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCamPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastShadowCamForward = new BABYLON.Vector3(0, 0, 1);
    this._shadowForwardScratch = new BABYLON.Vector3();
    this.lastShadowMotionMs = performance.now();
    this.csmRefreshRate = 1;
    this.#syncAllSceneMeshesForShadows();
  }

  #updateAdaptiveShadowCadence(force = false) {
    if (!this.csm) return;
    const shadowMap = this.csm.getShadowMap?.();
    if (!shadowMap) return;

    const now = performance.now();
    const actorPos = this.getActorPosition?.() || null;
    const camera = this.scene?.activeCamera || null;
    const camPos = camera?.globalPosition || camera?.position || null;

    let actorMoved = false;
    if (actorPos) {
      const dx = actorPos.x - this.lastShadowActorPos.x;
      const dy = actorPos.y - this.lastShadowActorPos.y;
      const dz = actorPos.z - this.lastShadowActorPos.z;
      if (dx * dx + dy * dy + dz * dz > 0.0025) {
        actorMoved = true;
        this.lastShadowActorPos.copyFrom(actorPos);
      }
    }

    let camMovedSq = 0;
    let camFastTurn = false;
    if (camPos) {
      const dx = camPos.x - this.lastShadowCamPos.x;
      const dy = camPos.y - this.lastShadowCamPos.y;
      const dz = camPos.z - this.lastShadowCamPos.z;
      camMovedSq = dx * dx + dy * dy + dz * dz;
      if (camMovedSq > 0.0025) {
        this.lastShadowCamPos.copyFrom(camPos);
      }
    }
    if (camera && typeof camera.getDirectionToRef === "function") {
      camera.getDirectionToRef(BABYLON.Vector3.Forward(), this._shadowForwardScratch);
      const f = this._shadowForwardScratch;
      const dot = (
        f.x * this.lastShadowCamForward.x
        + f.y * this.lastShadowCamForward.y
        + f.z * this.lastShadowCamForward.z
      );
      if (dot < 0.999) {
        camFastTurn = true;
        this.lastShadowCamForward.copyFrom(f);
      }
    }

    if (force || actorMoved || camMovedSq > 0.0025 || camFastTurn) {
      this.lastShadowMotionMs = now;
    }

    let desiredRate;
    if (force || camFastTurn || camMovedSq > 0.36) {
      // Full rate on fast camera orbit or teleport so CSM splits stay locked.
      desiredRate = 1;
    } else if (now - this.lastShadowMotionMs <= 400) {
      // Half rate while steadily walking or gently drifting.
      desiredRate = 2;
    } else {
      // Quarter rate after stationary for > 400ms.
      desiredRate = 4;
    }

    if (shadowMap.refreshRate !== desiredRate) {
      const speedingUp = desiredRate < (shadowMap.refreshRate || 1);
      shadowMap.refreshRate = desiredRate;
      this.csmRefreshRate = desiredRate;
      if (speedingUp || force) {
        shadowMap.resetRefreshCounter?.();
      }
    }
  }

  #registerMeshForShadows(mesh) {
    if (!this.csm || !mesh || mesh.isDisposed?.()) return;
    if (shouldReceiveShadow(mesh)) {
      mesh.receiveShadows = true;
    }
    if (shouldCastShadow(mesh)) {
      this.candidateCasters.add(mesh);
    }
  }

  #syncAllSceneMeshesForShadows() {
    if (!this.csm) return;
    this.candidateCasters.clear();
    for (const mesh of this.scene.meshes) {
      this.#registerMeshForShadows(mesh);
    }
    this.#refreshNearbyShadowCasters(true);
  }

  #refreshNearbyShadowCasters(force = false) {
    if (!this.csm) return;
    const renderList = this.csm.getShadowMap()?.renderList;
    if (!renderList) return;

    const now = performance.now();
    const refPos = this.getActorPosition?.() || this.scene.activeCamera?.position;
    if (!refPos) return;

    if (!force) {
      const movedSq = BABYLON.Vector3.DistanceSquared(refPos, this.lastShadowCullPos);
      if (movedSq < 36 && now - this.lastShadowCullMs < 1500) {
        return;
      }
    }
    this.lastShadowCullPos.copyFrom(refPos);
    this.lastShadowCullMs = now;

    const maxRange = (this.csm.shadowMaxZ || 65) + 6;
    const smallRange = isMobileTouchDevice() ? 14 : 22;
    const maxCasters = isMobileTouchDevice()
      ? 32
      : (this.csmQuality === "medium" ? 64 : 96);
    const picked = [];

    for (const mesh of this.candidateCasters) {
      if (!mesh || mesh.isDisposed?.()) {
        this.candidateCasters.delete(mesh);
        continue;
      }
      if (!mesh.isVisible || !mesh.isEnabled?.()) continue;
      const sphere = mesh.getBoundingInfo?.()?.boundingSphere;
      if (!sphere) continue;
      const radius = sphere.radiusWorld || 0;
      // Skip tiny static decorative clutter unless it's a rigged character mesh
      if (radius < 0.35 && !mesh.skeleton) continue;
      const limit = radius < 1.2 ? smallRange : (maxRange + radius);
      const dx = sphere.centerWorld.x - refPos.x;
      const dz = sphere.centerWorld.z - refPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= limit * limit) {
        picked.push({ mesh, dSq });
      }
    }

    renderList.length = 0;
    if (picked.length > maxCasters) {
      picked.sort((a, b) => a.dSq - b.dSq);
      for (let i = 0; i < maxCasters; i += 1) {
        renderList.push(picked[i].mesh);
      }
    } else {
      for (let i = 0; i < picked.length; i += 1) {
        renderList.push(picked[i].mesh);
      }
    }
  }

  #restoreNightGlowMaterials() {
    for (const [mat, orig] of this.glowMaterials.entries()) {
      if (mat && !mat.isDisposed && mat.emissiveColor) {
        mat.emissiveColor.copyFrom(orig);
      }
    }
    this.glowMaterials.clear();
  }

  #disablePracticalPool() {
    for (const slot of this.practicalPool) {
      slot.currentIntensity = 0;
      slot.targetIntensity = 0;
      slot.light.intensity = 0;
      slot.light.setEnabled(false);
    }
    this.#updateNightFixtureVisuals(0);
  }

  #clearNightFixtures() {
    for (const mesh of this.nightBulbMeshes) {
      if (mesh && !mesh.isDisposed?.()) mesh.dispose();
    }
    this.nightBulbMeshes = [];
    for (const entry of this.nightBulbMaterials) {
      if (entry?.mat && !entry.mat.isDisposed) entry.mat.dispose();
    }
    this.nightBulbMaterials = [];
    for (const mesh of this.nightHaloMeshes) {
      if (mesh && !mesh.isDisposed?.()) mesh.dispose();
    }
    this.nightHaloMeshes = [];
    for (const entry of this.nightHaloMaterials) {
      if (entry?.mat && !entry.mat.isDisposed) entry.mat.dispose();
    }
    this.nightHaloMaterials = [];
  }

  #updateNightFixtureVisuals(factor) {
    const f = Math.max(0, Math.min(1, factor || 0));
    const visible = f > 0.02;
    let toggled = false;
    for (const mesh of this.nightBulbMeshes) {
      if (mesh && !mesh.isDisposed?.()) {
        if (mesh.isEnabled() !== visible) toggled = true;
        mesh.setEnabled(visible);
      }
    }
    for (const entry of this.nightBulbMaterials) {
      if (!entry.mat || entry.mat.isDisposed) continue;
      entry.mat.alpha = Math.min(1, f * 1.15);
      entry.mat.emissiveColor.set(
        entry.color[0] * (0.4 + 1.15 * f),
        entry.color[1] * (0.4 + 1.15 * f),
        entry.color[2] * (0.4 + 1.15 * f),
      );
    }
    for (const mesh of this.nightHaloMeshes) {
      if (mesh && !mesh.isDisposed?.()) {
        if (mesh.isEnabled() !== visible) toggled = true;
        mesh.setEnabled(visible);
      }
    }
    if (toggled) {
      invalidateStaticActiveMeshCandidates(this.scene);
    }
    for (const entry of this.nightHaloMaterials) {
      if (!entry.mat || entry.mat.isDisposed) continue;
      entry.mat.alpha = entry.maxAlpha * f;
    }
  }

  #syncModeAndShadows() {
    const active = this.#isActiveEnhancedOutdoor();
    if (!active) {
      this.#disposeCsm();
      this.#disablePracticalPool();
      this.#restoreNightGlowMaterials();
      if (this.scene.fogMode === BABYLON.Scene.FOGMODE_EXP2 && this.scene.metadata?.enhancedFogOwned) {
        this.scene.fogMode = BABYLON.Scene.FOGMODE_NONE;
        this.scene.metadata.enhancedFogOwned = false;
      }
      if (this.#isActiveEnhancedInterior()) {
        this.graphics?.setTimeOfDayGrading?.(ENHANCED_INTERIOR_GRADING);
        this.#updateContactShadows();
      } else {
        this.graphics?.setTimeOfDayGrading?.(null);
        this.#hideContactShadows();
      }
      return;
    }
    this.#ensureCsm();
    this.#updateContactShadows();
  }

  #scanPracticalAnchors() {
    this.practicalAnchors = [];
    this.#restoreNightGlowMaterials();
    this.#clearNightFixtures();
    if (!this.#isActiveEnhancedOutdoor()) return;
    const worldId = (this.world?.id || "").toLowerCase();
    // Hazuki Grounds uses its own bespoke HazukiNightLightingRuntime.
    if (worldId === "exterior") return;

    const specs = METICULOUS_BULB_FIXTURES.filter((spec) => spec.worldId === worldId);
    if (specs.length === 0) return;

    if (!this.nightHaloTexture) {
      this.nightHaloTexture = createRadialHaloTexture(this.scene);
    }

    for (const spec of specs) {
      const overlayPositions = [];
      const overlayNormals = [];
      const overlayIndices = [];
      const clusters = [];

      for (const mesh of this.scene.meshes) {
        if (!mesh || mesh.isDisposed?.() || isExcludedFromShadows(mesh)) continue;
        const mat = mesh.material;
        if (!mat) continue;

        let targetLayer = null;
        const arrayPlugin = mat.pluginManager?.getPlugin?.("SceneryTextureArray");
        const layerHashes = Array.isArray(mat.layerHashes)
          ? mat.layerHashes
          : (Array.isArray(arrayPlugin?.layerHashes) ? arrayPlugin.layerHashes : null);
        if (layerHashes) {
          const idx = layerHashes.findIndex(
            (h) => typeof h === "string" && h.toLowerCase().startsWith(spec.hashPrefix),
          );
          if (idx === -1) continue;
          targetLayer = idx;
        } else {
          const directHash = mat.diffuseTexture?._shenmuePixelHash
            || mat.diffuseTexture?.getInternalTexture?.()?._shenmuePixelHash
            || mat.metadata?.classicPixelHash;
          if (typeof directHash !== "string" || !directHash.toLowerCase().startsWith(spec.hashPrefix)) {
            continue;
          }
        }

        const positions = mesh.getVerticesData?.(BABYLON.VertexBuffer.PositionKind);
        const normals = mesh.getVerticesData?.(BABYLON.VertexBuffer.NormalKind);
        const indices = mesh.getIndices?.();
        const uv2 = targetLayer !== null ? mesh.getVerticesData?.(BABYLON.VertexBuffer.UV2Kind) : null;
        if (!positions || !normals || !indices) continue;
        if (targetLayer !== null && !uv2) continue;

        mesh.computeWorldMatrix(true);
        const worldMat = mesh.getWorldMatrix();
        const vTmp = new BABYLON.Vector3();
        const nTmp = new BABYLON.Vector3();

        for (let t = 0; t < indices.length; t += 3) {
          const ia = indices[t];
          const ib = indices[t + 1];
          const ic = indices[t + 2];
          if (targetLayer !== null) {
            if (
              Math.round(uv2[ia * 2]) !== targetLayer
              || Math.round(uv2[ib * 2]) !== targetLayer
              || Math.round(uv2[ic * 2]) !== targetLayer
            ) {
              continue;
            }
          }

          // Transform vertices & normals to world space
          const triVerts = [];
          const triNorms = [];
          let avgNy = 0;
          for (const vi of [ia, ib, ic]) {
            BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(
              positions[vi * 3], positions[vi * 3 + 1], positions[vi * 3 + 2],
              worldMat,
              vTmp,
            );
            BABYLON.Vector3.TransformNormalFromFloatsToRef(
              normals[vi * 3], normals[vi * 3 + 1], normals[vi * 3 + 2],
              worldMat,
              nTmp,
            );
            nTmp.normalize();
            avgNy += nTmp.y;
            triVerts.push(vTmp.clone());
            triNorms.push(nTmp.clone());
          }
          avgNy /= 3;
          if (avgNy > spec.maxNormalY) continue;

          const baseVertex = overlayPositions.length / 3;
          let cx = 0;
          let cy = 0;
          let cz = 0;
          let nx = 0;
          let ny = 0;
          let nz = 0;
          for (let k = 0; k < 3; k += 1) {
            const p = triVerts[k];
            const n = triNorms[k];
            // Offset 1.5 cm outward along the bulb's downward normal to prevent z-fighting
            overlayPositions.push(p.x + n.x * 0.015, p.y + n.y * 0.015, p.z + n.z * 0.015);
            overlayNormals.push(n.x, n.y, n.z);
            cx += p.x; cy += p.y; cz += p.z;
            nx += n.x; ny += n.y; nz += n.z;
          }
          overlayIndices.push(baseVertex, baseVertex + 1, baseVertex + 2);
          cx /= 3; cy /= 3; cz /= 3;
          nx /= 3; ny /= 3; nz /= 3;

          let cluster = clusters.find(
            (cl) => Math.hypot(cx - cl.cx, cy - cl.cy, cz - cl.cz) < 1.2,
          );
          if (!cluster) {
            clusters.push({
              count: 1,
              sx: cx, sy: cy, sz: cz,
              snx: nx, sny: ny, snz: nz,
              cx, cy, cz,
            });
          } else {
            cluster.count += 1;
            cluster.sx += cx; cluster.sy += cy; cluster.sz += cz;
            cluster.snx += nx; cluster.sny += ny; cluster.snz += nz;
            cluster.cx = cluster.sx / cluster.count;
            cluster.cy = cluster.sy / cluster.count;
            cluster.cz = cluster.sz / cluster.count;
          }
        }
      }

      if (overlayIndices.length > 0) {
        const bulbMesh = new BABYLON.Mesh(`enhanced_lamp_bulbs_${spec.hashPrefix}`, this.scene);
        const vertexData = new BABYLON.VertexData();
        vertexData.positions = overlayPositions;
        vertexData.normals = overlayNormals;
        vertexData.indices = overlayIndices;
        vertexData.applyToMesh(bulbMesh, false);
        bulbMesh.isPickable = false;
        bulbMesh.checkCollisions = false;
        bulbMesh.receiveShadows = false;
        bulbMesh.metadata = { noShadows: true, enhancedNightFixture: true };

        const bulbMat = new BABYLON.StandardMaterial(`enhanced_lamp_bulb_mat_${spec.hashPrefix}`, this.scene);
        bulbMat.disableLighting = true;
        bulbMat.backFaceCulling = false;
        bulbMat.emissiveColor = new BABYLON.Color3(...spec.bulbColor);
        bulbMat.diffuseColor = new BABYLON.Color3(0, 0, 0);
        bulbMat.specularColor = new BABYLON.Color3(0, 0, 0);
        bulbMat.alpha = 0;
        bulbMesh.material = bulbMat;
        bulbMesh.setEnabled(false);

        this.nightBulbMeshes.push(bulbMesh);
        this.nightBulbMaterials.push({ mat: bulbMat, color: spec.bulbColor });
      }

      if (clusters.length > 0) {
        const haloMat = new BABYLON.StandardMaterial(`enhanced_lamp_halo_mat_${spec.hashPrefix}`, this.scene);
        haloMat.disableLighting = true;
        haloMat.backFaceCulling = false;
        haloMat.diffuseTexture = this.nightHaloTexture;
        haloMat.emissiveTexture = this.nightHaloTexture;
        haloMat.useAlphaFromDiffuseTexture = true;
        haloMat.emissiveColor = new BABYLON.Color3(...spec.bulbColor);
        haloMat.alphaMode = BABYLON.Engine.ALPHA_ADD;
        haloMat.disableDepthWrite = true;
        haloMat.alpha = 0;
        this.nightHaloMaterials.push({ mat: haloMat, maxAlpha: spec.haloAlpha });

        for (let i = 0; i < clusters.length; i += 1) {
          const cl = clusters[i];
          const nLen = Math.hypot(cl.snx, cl.sny, cl.snz) || 1;
          const nx = cl.snx / nLen;
          const ny = cl.sny / nLen;
          const nz = cl.snz / nLen;

          const halo = BABYLON.MeshBuilder.CreatePlane(
            `enhanced_lamp_halo_${spec.hashPrefix}_${i}`,
            { size: spec.haloSize },
            this.scene,
          );
          halo.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
          halo.position.set(cl.cx + nx * 0.10, cl.cy + ny * 0.10, cl.cz + nz * 0.10);
          halo.material = haloMat;
          halo.isPickable = false;
          halo.checkCollisions = false;
          halo.receiveShadows = false;
          halo.metadata = { noShadows: true, enhancedNightFixture: true };
          halo.setEnabled(false);
          this.nightHaloMeshes.push(halo);

          this.practicalAnchors.push({
            position: new BABYLON.Vector3(cl.cx + nx * 0.28, cl.cy + ny * 0.28, cl.cz + nz * 0.28),
            color: new BABYLON.Color3(...spec.lightColor),
            range: spec.range,
            intensity: spec.intensity,
          });
        }
      }
    }
  }

  onWorldLoaded(world) {
    this.world = world || null;
    this.isOutdoor = Boolean(world && world.interior !== true);
    this.lastPracticalActorPos.set(Infinity, Infinity, Infinity);
    this.graphics?.refreshAlphaToCoverage?.();
    this.#syncModeAndShadows();
    if (this.#isActiveEnhancedOutdoor()) {
      this.#syncAllSceneMeshesForShadows();
      this.#scanPracticalAnchors();
      this.onTimeOfDayUpdated(this.lastTod);
    }
  }

  onTimeOfDayUpdated({ fromIndex = 0, toIndex = 0, progress = 0 } = {}) {
    this.lastTod = { fromIndex, toIndex, progress };
    if (!this.#isActiveEnhancedOutdoor()) {
      this.#syncModeAndShadows();
      return;
    }

    this.#ensureCsm();
    const prof = blendTodProfiles(fromIndex, toIndex, progress);
    this.nightFactor = prof.nightFactor;

    const weather = state.currentWeather || "clear";
    const isOvercast = weather === "overcast" || weather === "rain" || weather === "snow";
    const weatherFogMult = weather === "rain" ? 1.85 : weather === "snow" ? 2.1 : weather === "overcast" ? 1.45 : 1.0;
    const weatherShadowSoften = isOvercast ? 0.22 : 0.0;

    // Phase 1A: Enhanced directional sun/moon vs. cool sky fill contrast
    const { directLight, hemiLight, fillLight } = state;
    const weatherDirScale = weather === "rain" ? 0.38 : weather === "overcast" ? 0.52 : weather === "snow" ? 0.58 : 1.0;
    if (directLight) {
      const targetIntensity = Math.max(
        prof.minDirIntensity * weatherDirScale,
        directLight.intensity * prof.dirBoost,
      );
      directLight.intensity = Math.min(2.4, targetIntensity);
      directLight.diffuse.set(
        lerp(directLight.diffuse.r, prof.dirTint[0], 0.48),
        lerp(directLight.diffuse.g, prof.dirTint[1], 0.48),
        lerp(directLight.diffuse.b, prof.dirTint[2], 0.48),
      );
      // Keep directional vector safely angled downward so cascaded shadow frustums stay crisp
      if (directLight.direction.y > -0.22) {
        directLight.direction.y = -0.22;
        directLight.direction.normalize();
      }
    }
    if (hemiLight) {
      hemiLight.intensity *= prof.hemiBoost;
      hemiLight.diffuse.set(
        lerp(hemiLight.diffuse.r, prof.hemiTint[0], 0.42),
        lerp(hemiLight.diffuse.g, prof.hemiTint[1], 0.42),
        lerp(hemiLight.diffuse.b, prof.hemiTint[2], 0.42),
      );
      if (hemiLight.groundColor && prof.hemiGroundLift) {
        hemiLight.groundColor.set(
          Math.max(hemiLight.groundColor.r, prof.hemiGroundLift[0]),
          Math.max(hemiLight.groundColor.g, prof.hemiGroundLift[1]),
          Math.max(hemiLight.groundColor.b, prof.hemiGroundLift[2]),
        );
      }
    }
    if (fillLight) {
      fillLight.intensity *= prof.fillScale;
    }

    // Phase 1B: Subtle time-of-day distance atmospheric haze
    this.scene.metadata = this.scene.metadata || {};
    this.scene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
    this.scene.fogDensity = prof.fogDensity * weatherFogMult;
    this.scene.fogColor.set(prof.fogColor[0], prof.fogColor[1], prof.fogColor[2]);
    this.scene.metadata.enhancedFogOwned = true;

    // Phase 1C: Dynamic filmic ACES tone mapping, color curves & selective bloom
    this.graphics?.setTimeOfDayGrading?.(prof.grading);

    // Phase 2: Modulate real-time shadow softness by time of day & weather
    if (this.csm) {
      const darkness = Math.min(0.92, prof.shadowDarkness + weatherShadowSoften);
      this.csm.setDarkness(darkness);
    }

    // Phase 3: Gentle night emissive bloom lift on signs/windows/lamps
    if (this.glowMaterials.size > 0) {
      const boost = this.nightFactor * 0.55;
      for (const [mat, orig] of this.glowMaterials.entries()) {
        if (!mat || mat.isDisposed || !mat.emissiveColor) continue;
        mat.emissiveColor.set(
          Math.min(1.45, orig.r + boost * 1.1),
          Math.min(1.25, orig.g + boost * 0.85),
          Math.min(1.0, orig.b + boost * 0.52),
        );
      }
    }

    if (this.nightFactor <= 0.02) {
      this.#disablePracticalPool();
    } else {
      this.#ensureMaterialLightBudget();
      this.#updateNightFixtureVisuals(this.nightFactor);
      this.updateFrame(true);
    }
  }

  updateFrame(force = false) {
    if (!this.#isEnhancedMode()) {
      this.#hideContactShadows();
      return;
    }
    this.#updateContactShadows();
    if (!this.#isActiveEnhancedOutdoor()) return;
    if (this.csm) {
      this.#updateAdaptiveShadowCadence(force);
      this.#refreshNearbyShadowCasters(force);
    }
    if (this.nightFactor <= 0.02 || this.practicalAnchors.length === 0) return;

    const now = performance.now();
    const actorPos = this.getActorPosition?.() || this.scene.activeCamera?.position;
    if (!actorPos) return;

    if (!force) {
      const movedSq = BABYLON.Vector3.DistanceSquared(actorPos, this.lastPracticalActorPos);
      if (movedSq < 2.25 && now - this.lastPracticalUpdateMs < 200) {
        return;
      }
    }
    this.lastPracticalUpdateMs = now;
    this.lastPracticalActorPos.copyFrom(actorPos);

    const maxRangeSq = PRACTICAL_LIGHT_MAX_RANGE * PRACTICAL_LIGHT_MAX_RANGE;
    const nearest = [];
    for (const anchor of this.practicalAnchors) {
      const dSq = BABYLON.Vector3.DistanceSquared(actorPos, anchor.position);
      if (dSq <= maxRangeSq) {
        nearest.push({ anchor, dSq });
      }
    }
    nearest.sort((a, b) => a.dSq - b.dSq);

    for (let i = 0; i < this.practicalPool.length; i += 1) {
      const slot = this.practicalPool[i];
      const pick = nearest[i];
      if (!pick) {
        slot.light.intensity = 0;
        slot.light.setEnabled(false);
        continue;
      }
      const dist = Math.sqrt(pick.dSq);
      const distFade = 1 - Math.max(0, Math.min(1, (dist - 18) / (PRACTICAL_LIGHT_MAX_RANGE - 18)));
      slot.light.position.copyFrom(pick.anchor.position);
      slot.light.diffuse.copyFrom(pick.anchor.color);
      slot.light.range = pick.anchor.range;
      slot.light.intensity = pick.anchor.intensity * this.nightFactor * distFade;
      slot.light.setEnabled(slot.light.intensity > 0.02);
    }
  }

  dispose() {
    this.unsubscribe?.();
    if (this.newMeshObserver) {
      this.scene.onNewMeshAddedObservable.remove(this.newMeshObserver);
    }
    this.#disposeCsm();
    this.#restoreNightGlowMaterials();
    this.#clearNightFixtures();
    this.nightHaloTexture?.dispose();
    this.nightHaloTexture = null;
    for (const slot of this.practicalPool) {
      slot.light.dispose();
    }
    this.practicalPool = [];
    this.practicalAnchors = [];
    this.playerContactShadow?.dispose();
    this.playerContactShadow = null;
    for (const disc of this.npcContactShadows) {
      disc.dispose();
    }
    this.npcContactShadows = [];
    this.contactShadowMaterial?.dispose(false, false);
    this.contactShadowMaterial = null;
    this.contactShadowTexture?.dispose();
    this.contactShadowTexture = null;
  }
}
