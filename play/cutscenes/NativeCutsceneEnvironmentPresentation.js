import * as BABYLON from "../../src/rendering/babylonCore.js";
import nativeLightCatalog from "../data/shenmue1-native-lights.json" with {
  type: "json",
};

const FOG_CONFIGURATION_ADDRESS = 0x0c20bc44;
const FOG_ENABLED_ADDRESS = 0x0c20bc54;
const GRADE_SHADER_NAME = "cutsceneColorGrade";
const MAX_CUTSCENE_POINT_LIGHTS = 6;

const DIRECTIONAL_NATIVE_TYPES = new Set([2, 10]);

BABYLON.Effect.ShadersStore[`${GRADE_SHADER_NAME}PixelShader`] ||= `
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform float desaturation;
uniform float sepia;
uniform float vignette;
uniform float brightness;

void main(void) {
  vec4 color = texture2D(textureSampler, vUV);
  float luma = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  vec3 graded = mix(color.rgb, vec3(luma), clamp(desaturation, 0.0, 1.0));
  vec3 sepiaTone = vec3(
    dot(graded, vec3(0.393, 0.769, 0.189)),
    dot(graded, vec3(0.349, 0.686, 0.168)),
    dot(graded, vec3(0.272, 0.534, 0.131))
  );
  graded = mix(graded, sepiaTone, clamp(sepia, 0.0, 1.0));
  vec2 centered = vUV - vec2(0.5);
  float dist = length(centered) * 1.41421356;
  float vig = 1.0 - smoothstep(0.45, 1.05, dist) * clamp(vignette, 0.0, 1.0);
  graded *= vig * brightness;
  gl_FragColor = vec4(clamp(graded, 0.0, 1.0), color.a);
}
`;

export const CUTSCENE_POST_PROCESS_PRESETS = Object.freeze({
  flashback: Object.freeze({
    desaturation: 0.45,
    sepia: 0.55,
    vignette: 0.35,
    brightness: 1.0,
  }),
  dream: Object.freeze({
    desaturation: 0.25,
    sepia: 0.15,
    vignette: 0.42,
    brightness: 1.04,
  }),
  monochrome: Object.freeze({
    desaturation: 1.0,
    sepia: 0.0,
    vignette: 0.3,
    brightness: 1.0,
  }),
});

const FLASHBACK_PACKAGE_PRESETS = Object.freeze({
  "cherry-memory": "flashback",
  sakr: "flashback",
  hihy: "flashback",
  "op00-dream": "dream",
  kkya: "dream",
  kkyb: "dream",
  kkyc: "dream",
  kkyd: "dream",
  kkye: "dream",
  kkyf: "dream",
});

function float32FromWord(word) {
  if (!Number.isInteger(word)) return 0;
  const buf = new ArrayBuffer(4);
  const view = new DataView(buf);
  view.setUint32(0, word >>> 0, true);
  const value = view.getFloat32(0, true);
  return Number.isFinite(value) ? value : 0;
}

function nativeVectorToBabylon(values) {
  return new BABYLON.Vector3(-values[0], values[1], values[2]);
}

function lerpScalar(a, b, t) {
  return a + (b - a) * t;
}

function lerpArray(a, b, t) {
  const len = Math.min(a.length, b.length);
  const out = new Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = lerpScalar(a[i], b[i], t);
  }
  return out;
}

function normalizeVec3(values) {
  const len = Math.hypot(values[0], values[1], values[2]);
  if (!(len > 1e-6)) return [0, -1, 0];
  return [values[0] / len, values[1] / len, values[2] / len];
}

function isDirectionalRecord(record) {
  if (!record) return false;
  if (record.lightKind === "directional") return true;
  return DIRECTIONAL_NATIVE_TYPES.has(record.nativeType);
}

/**
 * Evaluate a keyframed cutscene lighting track at a given timeline frame.
 * Interpolates ambient color, directional light color/direction/intensity,
 * fog parameters, tint, exposure, and clearColor between surrounding keyframes.
 */
export function evaluateLightingTrack(track, frame) {
  const keyframes = Array.isArray(track) ? track : track?.keyframes;
  if (!Array.isArray(keyframes) || keyframes.length === 0) return null;
  const ordered = keyframes.length <= 1
    ? keyframes
    : [...keyframes].sort((a, b) => (a.frame ?? 0) - (b.frame ?? 0));
  const targetFrame = Number.isFinite(frame) ? frame : 0;
  if (targetFrame <= (ordered[0].frame ?? 0) || ordered.length === 1) {
    return { ...ordered[0] };
  }
  const last = ordered[ordered.length - 1];
  if (targetFrame >= (last.frame ?? 0)) {
    return { ...last };
  }
  let left = ordered[0];
  let right = last;
  for (let i = 0; i < ordered.length - 1; i += 1) {
    const a = ordered[i];
    const b = ordered[i + 1];
    if (targetFrame >= (a.frame ?? 0) && targetFrame <= (b.frame ?? 0)) {
      left = a;
      right = b;
      break;
    }
  }
  const span = (right.frame ?? 0) - (left.frame ?? 0);
  const t = span > 0 ? BABYLON.Scalar.Clamp((targetFrame - (left.frame ?? 0)) / span, 0, 1) : 0;

  const interpVec = (key) => {
    if (Array.isArray(left[key]) && Array.isArray(right[key])) {
      return lerpArray(left[key], right[key], t);
    }
    return left[key] ?? right[key] ?? null;
  };
  const interpNum = (key) => {
    if (Number.isFinite(left[key]) && Number.isFinite(right[key])) {
      return lerpScalar(left[key], right[key], t);
    }
    return left[key] ?? right[key] ?? null;
  };

  const rawDir = interpVec("directionalDirection");
  return {
    frame: targetFrame,
    ambientColor: interpVec("ambientColor"),
    directionalColor: interpVec("directionalColor"),
    directionalDirection: rawDir ? normalizeVec3(rawDir) : null,
    directionalIntensity: interpNum("directionalIntensity"),
    fogColor: interpVec("fogColor"),
    fogStart: interpNum("fogStart"),
    fogEnd: interpNum("fogEnd"),
    fogDensity: interpNum("fogDensity"),
    fogEnabled: left.fogEnabled ?? right.fogEnabled ?? null,
    tintColor: interpVec("tintColor"),
    exposure: interpNum("exposure"),
    clearColor: interpVec("clearColor"),
    pointLights: t < 0.5
      ? (left.pointLights ?? right.pointLights ?? null)
      : (right.pointLights ?? left.pointLights ?? null),
  };
}

function createSoftShadowMaterial(scene) {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x - half) / half;
      const ny = (y - half) / half;
      const r2 = nx * nx + ny * ny;
      const alpha = r2 >= 1 ? 0 : Math.round(Math.pow(1 - r2, 1.8) * 115);
      const offset = (y * size + x) * 4;
      pixels[offset] = 0;
      pixels[offset + 1] = 0;
      pixels[offset + 2] = 0;
      pixels[offset + 3] = alpha;
    }
  }
  const texture = BABYLON.RawTexture.CreateRGBATexture(
    pixels,
    size,
    size,
    scene,
    false,
    false,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.hasAlpha = true;
  const material = new BABYLON.StandardMaterial("native_cutscene_contact_shadow_mat", scene);
  material.diffuseTexture = texture;
  material.useAlphaFromDiffuseTexture = true;
  material.emissiveColor = BABYLON.Color3.Black();
  material.specularColor = BABYLON.Color3.Black();
  material.disableLighting = true;
  material.backFaceCulling = false;
  material.zOffset = -2;
  return { material, texture };
}

export function defaultCutscenePostProcessPreset(packageId) {
  return FLASHBACK_PACKAGE_PRESETS[packageId] || null;
}

export class NativeCutsceneEnvironmentPresentation {
  constructor({ scene, camera = null, packageId = "" } = {}) {
    this.scene = scene || null;
    this.camera = camera || null;
    this.packageId = packageId;
    this.lightSnapshot = null;
    this.lastLightRevision = -1;
    this.lastEnvironmentRevision = -1;
    this.fogSnapshot = null;
    this.lastFogSignature = null;
    this.lastTrackSignature = null;
    this.cutsceneDynamicLights = [];
    this.shadowMaterial = null;
    this.shadowTexture = null;
    this.actorShadows = new Map();
    this.postProcess = null;
    this.postProcessKey = null;
  }

  #ensureLightSnapshot() {
    if (this.lightSnapshot || !this.scene) return;
    const ipc = this.scene.imageProcessingConfiguration;
    this.lightSnapshot = {
      ambientColor: this.scene.ambientColor ? this.scene.ambientColor.clone() : new BABYLON.Color3(0, 0, 0),
      clearColor: this.scene.clearColor ? this.scene.clearColor.clone() : null,
      exposure: ipc && Number.isFinite(ipc.exposure) ? ipc.exposure : null,
      lights: (this.scene.lights || [])
        .filter(light => !light.metadata?.cutsceneDynamicLight)
        .map(light => ({
          light,
          enabled: typeof light.isEnabled === "function" ? light.isEnabled() : true,
          isNativeSceneLight: Boolean(light.metadata?.nativeSceneLight),
          intensity: light.intensity,
          diffuse: light.diffuse?.clone?.() || null,
          specular: light.specular?.clone?.() || null,
          groundColor: light.groundColor?.clone?.() || null,
          direction: light.direction?.clone?.() || null,
          position: light.position?.clone?.() || null,
          range: Number.isFinite(light.range) ? light.range : null,
        })),
    };
  }

  #ensureFogSnapshot() {
    if (this.fogSnapshot || !this.scene) return;
    this.fogSnapshot = {
      fogMode: this.scene.fogMode,
      fogColor: this.scene.fogColor?.clone?.() || new BABYLON.Color3(0.5, 0.5, 0.5),
      fogStart: this.scene.fogStart,
      fogEnd: this.scene.fogEnd,
      fogDensity: this.scene.fogDensity,
      fogEnabled: this.scene.fogEnabled,
    };
  }

  #disposeCutsceneDynamicLights() {
    for (const light of this.cutsceneDynamicLights) {
      if (!light.isDisposed?.()) light.dispose();
    }
    this.cutsceneDynamicLights = [];
  }

  #restoreResidentLightProperties() {
    if (!this.lightSnapshot) return;
    for (const entry of this.lightSnapshot.lights) {
      if (entry.light.isDisposed?.()) continue;
      entry.light.setEnabled?.(entry.enabled);
      entry.light.intensity = entry.intensity;
      if (entry.diffuse && entry.light.diffuse) {
        entry.light.diffuse = entry.diffuse.clone();
      }
      if (entry.specular && entry.light.specular) {
        entry.light.specular = entry.specular.clone();
      }
      if (entry.groundColor && entry.light.groundColor) {
        entry.light.groundColor = entry.groundColor.clone();
      }
      if (entry.direction && entry.light.direction) {
        entry.light.direction = entry.direction.clone();
      }
      if (entry.position && entry.light.position) {
        entry.light.position = entry.position.clone();
      }
      if (entry.range !== null && "range" in entry.light) {
        entry.light.range = entry.range;
      }
    }
  }

  /**
   * Project Dreamcast 0x010f (LGHT preset), 0x0128 (FOG/BACK environment preset),
   * 0x0049 (FogTable), and 0x004b (FogEnable) state into the active Babylon scene,
   * snapshotting original scene values for 100% rollback.
   */
  applyProgramState(sceneState, { areaCode = null, lightingOverrides = null } = {}) {
    if (!this.scene || !sceneState) return false;
    let applied = false;

    const lightState = sceneState.nativeLightPresetState?.read?.();
    if (
      lightState
      && Number.isInteger(lightState.selectedIndex)
      && lightState.revision !== this.lastLightRevision
    ) {
      this.#applyLightPresetByIndex(lightState.selectedIndex, areaCode, lightingOverrides);
      this.lastLightRevision = lightState.revision;
      applied = true;
    }

    const envState = sceneState.nativeEnvironmentPresetState?.read?.();
    if (
      envState
      && Number.isInteger(envState.selectedIndex)
      && envState.revision !== this.lastEnvironmentRevision
    ) {
      this.#applyEnvironmentPreset(envState.selectedIndex, lightingOverrides);
      this.lastEnvironmentRevision = envState.revision;
      applied = true;
    }

    if (typeof sceneState.readNativeField === "function") {
      const enabled = sceneState.readNativeField({ offset: FOG_ENABLED_ADDRESS, width: 4 });
      if (enabled !== undefined) {
        const w0 = sceneState.readNativeField({ offset: FOG_CONFIGURATION_ADDRESS, width: 4 }) ?? 0;
        const w1 = sceneState.readNativeField({ offset: FOG_CONFIGURATION_ADDRESS + 4, width: 4 }) ?? 0;
        const w2 = sceneState.readNativeField({ offset: FOG_CONFIGURATION_ADDRESS + 8, width: 4 }) ?? 0;
        const w3 = sceneState.readNativeField({ offset: FOG_CONFIGURATION_ADDRESS + 12, width: 4 }) ?? 0;
        const sig = `${enabled}:${w0}:${w1}:${w2}:${w3}`;
        if (sig !== this.lastFogSignature) {
          this.#applyFogTable(enabled, [w0, w1, w2, w3]);
          this.lastFogSignature = sig;
          applied = true;
        }
      }
    }
    return applied;
  }

  #applyLightPresetByIndex(presetIndex, areaCode, lightingOverrides = null) {
    const embeddedPreset = lightingOverrides?.lightPresets?.[presetIndex] || null;
    const catalogArea = areaCode ? nativeLightCatalog.areas?.[String(areaCode).toUpperCase()] : null;
    const preset = embeddedPreset || catalogArea?.presets?.[presetIndex] || null;
    if (!preset) {
      this.#ensureLightSnapshot();
      return false;
    }
    return this.applyLightPreset(preset);
  }

  /**
   * Apply a parsed Shenmue I LGHT preset directly to the scene:
   * - Ambient color from globalValues (scaled by preset.scalar exposure)
   * - Directional light color/direction/intensity from nativeType 2/10 records
   * - Cutscene-owned PointLights from nativeType 3/4/11/12 records (suppressing
   *   resident nativeSceneLights until restore())
   */
  applyLightPreset(preset) {
    if (!this.scene || !preset) return false;
    this.#ensureLightSnapshot();
    this.#disposeCutsceneDynamicLights();
    this.#restoreResidentLightProperties();

    const exposure = Number.isFinite(preset.scalar) && preset.scalar > 0
      ? BABYLON.Scalar.Clamp(preset.scalar, 0.25, 2.5)
      : 1.0;
    const records = Array.isArray(preset.records) ? preset.records : [];
    const directionalRecords = records.filter(isDirectionalRecord);
    const pointRecords = records.filter(rec => !isDirectionalRecord(rec));

    // 1. Ambient color from LGHT globalValues (when present and non-zero).
    const gv = Array.isArray(preset.ambientColor)
      ? preset.ambientColor
      : Array.isArray(preset.globalValues)
        ? preset.globalValues.slice(0, 3)
        : null;
    const hasGlobalAmbient = gv && gv.length >= 3 && (gv[0] > 0 || gv[1] > 0 || gv[2] > 0);

    // Compute aggregate color/scale for fallback ambient & non-directional resident lights.
    let avgColor = new BABYLON.Color3(1, 1, 1);
    let scale = 1;
    if (records.length > 0) {
      let r = 0;
      let g = 0;
      let b = 0;
      let intensitySum = 0;
      for (const rec of records) {
        const w = Math.max(0.05, rec.intensity ?? 1);
        r += (rec.color?.[0] ?? 1) * w;
        g += (rec.color?.[1] ?? 1) * w;
        b += (rec.color?.[2] ?? 1) * w;
        intensitySum += w;
      }
      avgColor = new BABYLON.Color3(
        Math.min(1, r / intensitySum),
        Math.min(1, g / intensitySum),
        Math.min(1, b / intensitySum),
      );
      scale = BABYLON.Scalar.Clamp(intensitySum / records.length, 0.35, 1.6);
    }

    if (hasGlobalAmbient) {
      this.scene.ambientColor = new BABYLON.Color3(
        BABYLON.Scalar.Clamp(gv[0] * exposure, 0, 1.5),
        BABYLON.Scalar.Clamp(gv[1] * exposure, 0, 1.5),
        BABYLON.Scalar.Clamp(gv[2] * exposure, 0, 1.5),
      );
    } else if (records.length > 0) {
      this.scene.ambientColor = this.lightSnapshot.ambientColor.multiply(avgColor);
    }

    // 2. Apply directional light overrides (nativeType 2 / 10).
    const residentDirectional = this.lightSnapshot.lights.filter(
      entry => !entry.light.isDisposed?.()
        && !entry.isNativeSceneLight
        && entry.light instanceof BABYLON.DirectionalLight,
    );
    if (directionalRecords.length > 0) {
      const primary = directionalRecords[0];
      const dirVec = Array.isArray(primary.direction) && primary.direction.length >= 3
        ? nativeVectorToBabylon(primary.direction).normalize()
        : new BABYLON.Vector3(0, -1, 0);
      const col = new BABYLON.Color3(
        BABYLON.Scalar.Clamp(primary.color?.[0] ?? 1, 0, 2),
        BABYLON.Scalar.Clamp(primary.color?.[1] ?? 1, 0, 2),
        BABYLON.Scalar.Clamp(primary.color?.[2] ?? 1, 0, 2),
      );
      const dirIntensity = BABYLON.Scalar.Clamp((primary.intensity ?? 1) * exposure, 0, 3);
      if (residentDirectional.length > 0) {
        const target = residentDirectional[0].light;
        target.direction = dirVec;
        target.diffuse = col;
        target.intensity = dirIntensity;
      } else {
        const spawned = new BABYLON.DirectionalLight(
          `cutscene_lght_dir_${preset.childIndex ?? 0}`,
          dirVec,
          this.scene,
        );
        spawned.diffuse = col;
        spawned.intensity = dirIntensity;
        spawned.metadata = { cutsceneDynamicLight: true, nativeLightRecord: primary };
        this.cutsceneDynamicLights.push(spawned);
      }
    }

    // 3. Modulate resident non-native lights (when not replaced by directional record).
    for (const entry of this.lightSnapshot.lights) {
      if (entry.light.isDisposed?.()) continue;
      if (entry.isNativeSceneLight) {
        // Suppress resident world point lights when preset defines its own point lights.
        if (pointRecords.length > 0) {
          entry.light.setEnabled?.(false);
        }
        continue;
      }
      if (directionalRecords.length > 0 && entry.light === residentDirectional[0]?.light) {
        continue;
      }
      if (records.length > 0) {
        entry.light.intensity = entry.intensity * scale;
        if (entry.diffuse && entry.light.diffuse) {
          entry.light.diffuse = entry.diffuse.multiply(avgColor);
        }
      }
    }

    // 4. Spawn cutscene-owned PointLights for nativeType 3/4/11/12 records.
    if (pointRecords.length > 0) {
      const selectedPoints = [...pointRecords]
        .sort((a, b) => (b.intensity ?? 0) - (a.intensity ?? 0))
        .slice(0, MAX_CUTSCENE_POINT_LIGHTS);
      for (const rec of selectedPoints) {
        const pos = Array.isArray(rec.position) && rec.position.length >= 3
          ? nativeVectorToBabylon(rec.position)
          : BABYLON.Vector3.Zero();
        const light = new BABYLON.PointLight(
          `cutscene_lght_pt_${preset.childIndex ?? 0}_${rec.slot ?? this.cutsceneDynamicLights.length}`,
          pos,
          this.scene,
        );
        light.diffuse = new BABYLON.Color3(
          BABYLON.Scalar.Clamp(rec.color?.[0] ?? 1, 0, 2),
          BABYLON.Scalar.Clamp(rec.color?.[1] ?? 1, 0, 2),
          BABYLON.Scalar.Clamp(rec.color?.[2] ?? 1, 0, 2),
        );
        light.specular = light.diffuse.scale(0.15);
        light.intensity = Math.max(0, (rec.intensity ?? 1) * exposure);
        light.range = BABYLON.Scalar.Clamp(rec.scalarA ?? 6, 0.5, 24);
        light.metadata = { cutsceneDynamicLight: true, nativeLightRecord: rec };
        this.cutsceneDynamicLights.push(light);
      }
    }

    if (this.scene.imageProcessingConfiguration && Number.isFinite(preset.scalar)) {
      this.scene.imageProcessingConfiguration.exposure = exposure;
    }
    return true;
  }

  #applyEnvironmentPreset(presetIndex, lightingOverrides = null) {
    const preset = lightingOverrides?.environmentPresets?.[presetIndex] || null;
    if (!preset) return false;
    if (preset.fog) {
      this.#ensureFogSnapshot();
      if (!preset.fog.enabled) {
        this.scene.fogMode = BABYLON.Scene.FOGMODE_NONE;
        this.scene.fogEnabled = false;
      } else {
        const [r, g, b] = preset.fog.color || [0.5, 0.5, 0.5];
        this.scene.fogEnabled = true;
        this.scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
        this.scene.fogColor = new BABYLON.Color3(r, g, b);
        this.scene.fogStart = Math.max(0, preset.fog.near ?? 0);
        this.scene.fogEnd = (preset.fog.far ?? 100) > (preset.fog.near ?? 0)
          ? preset.fog.far
          : Math.max((preset.fog.near ?? 0) + 1, 100);
        if (Number.isFinite(preset.fog.density)) {
          this.scene.fogDensity = preset.fog.density;
        }
      }
    }
    if (preset.background?.valid && Array.isArray(preset.background.color)) {
      this.#ensureLightSnapshot();
      const [r, g, b, a = 1] = preset.background.color;
      this.scene.clearColor = new BABYLON.Color4(r, g, b, a);
    }
    return true;
  }

  /**
   * Apply a keyframed cutscene lighting track evaluated at `frame`.
   * Supports smooth transitions of ambient, directional, point lights,
   * fog, tint, exposure, and clearColor with 100% snapshot rollback.
   */
  applyLightingTrackFrame(track, frame) {
    if (!this.scene || !track) return false;
    const sample = evaluateLightingTrack(track, frame);
    if (!sample) return false;
    const sig = JSON.stringify(sample);
    if (sig === this.lastTrackSignature) return false;
    this.lastTrackSignature = sig;

    this.#ensureLightSnapshot();
    const exposure = Number.isFinite(sample.exposure)
      ? BABYLON.Scalar.Clamp(sample.exposure, 0.1, 3.0)
      : 1.0;
    const tint = Array.isArray(sample.tintColor) && sample.tintColor.length >= 3
      ? new BABYLON.Color3(sample.tintColor[0], sample.tintColor[1], sample.tintColor[2])
      : new BABYLON.Color3(1, 1, 1);

    if (Array.isArray(sample.ambientColor) && sample.ambientColor.length >= 3) {
      this.scene.ambientColor = new BABYLON.Color3(
        BABYLON.Scalar.Clamp(sample.ambientColor[0] * tint.r * exposure, 0, 2),
        BABYLON.Scalar.Clamp(sample.ambientColor[1] * tint.g * exposure, 0, 2),
        BABYLON.Scalar.Clamp(sample.ambientColor[2] * tint.b * exposure, 0, 2),
      );
    } else if (sample.tintColor || sample.exposure !== null) {
      this.scene.ambientColor = this.lightSnapshot.ambientColor.multiply(tint).scale(exposure);
    }

    if (
      sample.directionalColor
      || sample.directionalDirection
      || sample.directionalIntensity !== null
    ) {
      const targetEntry = this.lightSnapshot.lights.find(
        entry => !entry.light.isDisposed?.()
          && !entry.isNativeSceneLight
          && entry.light instanceof BABYLON.DirectionalLight,
      );
      if (targetEntry) {
        if (sample.directionalDirection) {
          targetEntry.light.direction = nativeVectorToBabylon(sample.directionalDirection).normalize();
        }
        if (sample.directionalColor) {
          targetEntry.light.diffuse = new BABYLON.Color3(
            sample.directionalColor[0] * tint.r,
            sample.directionalColor[1] * tint.g,
            sample.directionalColor[2] * tint.b,
          );
        }
        if (sample.directionalIntensity !== null) {
          targetEntry.light.intensity = Math.max(0, sample.directionalIntensity * exposure);
        }
      }
    }

    if (Array.isArray(sample.pointLights)) {
      this.#disposeCutsceneDynamicLights();
      for (const entry of this.lightSnapshot.lights) {
        if (entry.isNativeSceneLight && !entry.light.isDisposed?.()) {
          entry.light.setEnabled?.(false);
        }
      }
      for (let i = 0; i < Math.min(sample.pointLights.length, MAX_CUTSCENE_POINT_LIGHTS); i += 1) {
        const pt = sample.pointLights[i];
        const pos = Array.isArray(pt.position) && pt.position.length >= 3
          ? nativeVectorToBabylon(pt.position)
          : BABYLON.Vector3.Zero();
        const light = new BABYLON.PointLight(`cutscene_track_pt_${i}`, pos, this.scene);
        const col = Array.isArray(pt.color) ? pt.color : [1, 1, 1];
        light.diffuse = new BABYLON.Color3(col[0] * tint.r, col[1] * tint.g, col[2] * tint.b);
        light.intensity = Math.max(0, (pt.intensity ?? 1) * exposure);
        light.range = BABYLON.Scalar.Clamp(pt.range ?? pt.scalarA ?? 6, 0.5, 24);
        light.metadata = { cutsceneDynamicLight: true };
        this.cutsceneDynamicLights.push(light);
      }
    }

    if (
      sample.fogColor
      || sample.fogStart !== null
      || sample.fogEnd !== null
      || sample.fogEnabled !== null
    ) {
      this.#ensureFogSnapshot();
      if (sample.fogEnabled === false) {
        this.scene.fogMode = BABYLON.Scene.FOGMODE_NONE;
        this.scene.fogEnabled = false;
      } else {
        this.scene.fogEnabled = true;
        this.scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
        if (Array.isArray(sample.fogColor) && sample.fogColor.length >= 3) {
          this.scene.fogColor = new BABYLON.Color3(
            sample.fogColor[0],
            sample.fogColor[1],
            sample.fogColor[2],
          );
        }
        if (sample.fogStart !== null) this.scene.fogStart = Math.max(0, sample.fogStart);
        if (sample.fogEnd !== null) this.scene.fogEnd = Math.max(this.scene.fogStart + 1, sample.fogEnd);
        if (sample.fogDensity !== null) this.scene.fogDensity = sample.fogDensity;
      }
    }

    if (Array.isArray(sample.clearColor) && sample.clearColor.length >= 3) {
      this.scene.clearColor = new BABYLON.Color4(
        sample.clearColor[0],
        sample.clearColor[1],
        sample.clearColor[2],
        sample.clearColor[3] ?? 1,
      );
    }

    if (this.scene.imageProcessingConfiguration && sample.exposure !== null) {
      this.scene.imageProcessingConfiguration.exposure = exposure;
    }

    return true;
  }

  #applyFogTable(enabled, words) {
    this.#ensureFogSnapshot();
    if (!enabled) {
      this.scene.fogMode = BABYLON.Scene.FOGMODE_NONE;
      this.scene.fogEnabled = false;
      return;
    }
    const start = float32FromWord(words[0]);
    const end = float32FromWord(words[1]);
    const packed = words[3] >>> 0;
    const r = ((packed >>> 16) & 0xff) / 255;
    const g = ((packed >>> 8) & 0xff) / 255;
    const b = (packed & 0xff) / 255;
    this.scene.fogEnabled = true;
    this.scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
    this.scene.fogColor = new BABYLON.Color3(r, g, b);
    this.scene.fogStart = Math.max(0, start);
    this.scene.fogEnd = end > start ? end : Math.max(start + 1, 100);
  }

  /**
   * Attach lightweight radial contact shadows to active cutscene actor roots
   * so characters remain visually grounded on floors and interiors.
   */
  syncActorContactShadows(actors) {
    if (!this.scene || !actors) return;
    const activeTags = new Set();
    for (const [tag, entry] of actors) {
      const root = entry?.root;
      if (!root || root.isDisposed?.()) continue;
      // Skip non-character scene props (only shadow humanoid/character models).
      if (!entry?.model?.renderRoot) continue;
      activeTags.add(tag);
      let disc = this.actorShadows.get(tag);
      if (!disc || disc.isDisposed?.()) {
        if (!this.shadowMaterial) {
          const created = createSoftShadowMaterial(this.scene);
          this.shadowMaterial = created.material;
          this.shadowTexture = created.texture;
        }
        disc = BABYLON.MeshBuilder.CreateDisc(
          `cutscene_shadow_${tag}`,
          { radius: 0.36, tessellation: 16 },
          this.scene,
        );
        disc.rotation.x = Math.PI / 2;
        disc.position.y = 0.012;
        disc.material = this.shadowMaterial;
        disc.isPickable = false;
        disc.receiveShadows = false;
        disc.parent = root;
        this.actorShadows.set(tag, disc);
      } else if (disc.parent !== root) {
        disc.parent = root;
      }
      disc.setEnabled(root.isEnabled());
    }
    for (const [tag, disc] of this.actorShadows) {
      if (!activeTags.has(tag)) {
        disc.dispose();
        this.actorShadows.delete(tag);
      }
    }
  }

  applyPostProcess(spec) {
    const resolved = typeof spec === "string"
      ? CUTSCENE_POST_PROCESS_PRESETS[spec] || null
      : (spec && typeof spec === "object" ? spec : null);
    if (!resolved || !this.camera || !this.scene) {
      this.#disposePostProcess();
      return false;
    }
    const key = JSON.stringify(resolved);
    if (this.postProcess && this.postProcessKey === key) return true;
    this.#disposePostProcess();
    const engine = this.scene.getEngine();
    const pp = new BABYLON.PostProcess(
      `cutscene_color_grade_${this.packageId || "default"}`,
      GRADE_SHADER_NAME,
      ["desaturation", "sepia", "vignette", "brightness"],
      null,
      1.0,
      this.camera,
      BABYLON.Texture.BILINEAR_SAMPLINGMODE,
      engine,
    );
    // Preserve MSAA samples on the post-process render target so hardware
    // SAMPLE_ALPHA_TO_COVERAGE on foliage/fence cards stays active during
    // color-graded / flashback cutscenes instead of writing solid z-blocks.
    const maxSamples = engine?.getCaps?.()?.maxMSAASamples || 1;
    const targetSamples = Math.max(
      1,
      Math.min(maxSamples, this.scene._effectiveRenderSampleCount || engine?.currentSampleCount || 1),
    );
    if (targetSamples > 1) {
      pp.samples = targetSamples;
    }
    pp.onApply = (effect) => {
      effect.setFloat("desaturation", resolved.desaturation ?? 0);
      effect.setFloat("sepia", resolved.sepia ?? 0);
      effect.setFloat("vignette", resolved.vignette ?? 0);
      effect.setFloat("brightness", resolved.brightness ?? 1);
    };
    this.postProcess = pp;
    this.postProcessKey = key;
    return true;
  }

  #disposePostProcess() {
    if (this.postProcess) {
      this.postProcess.dispose(this.camera || undefined);
      this.postProcess = null;
      this.postProcessKey = null;
    }
  }

  restore() {
    this.#disposeCutsceneDynamicLights();
    if (this.lightSnapshot && this.scene) {
      this.scene.ambientColor = this.lightSnapshot.ambientColor;
      if (this.lightSnapshot.clearColor) {
        this.scene.clearColor = this.lightSnapshot.clearColor;
      }
      if (
        this.lightSnapshot.exposure !== null
        && this.scene.imageProcessingConfiguration
      ) {
        this.scene.imageProcessingConfiguration.exposure = this.lightSnapshot.exposure;
      }
      this.#restoreResidentLightProperties();
      this.lightSnapshot = null;
    }
    this.lastLightRevision = -1;
    this.lastEnvironmentRevision = -1;
    this.lastTrackSignature = null;
    if (this.fogSnapshot && this.scene) {
      this.scene.fogMode = this.fogSnapshot.fogMode;
      this.scene.fogColor = this.fogSnapshot.fogColor;
      this.scene.fogStart = this.fogSnapshot.fogStart;
      this.scene.fogEnd = this.fogSnapshot.fogEnd;
      this.scene.fogDensity = this.fogSnapshot.fogDensity;
      this.scene.fogEnabled = this.fogSnapshot.fogEnabled;
      this.fogSnapshot = null;
    }
    this.lastFogSignature = null;
    for (const disc of this.actorShadows.values()) {
      if (!disc.isDisposed?.()) disc.dispose();
    }
    this.actorShadows.clear();
    if (this.shadowMaterial) {
      this.shadowMaterial.dispose(false, false);
      this.shadowMaterial = null;
    }
    if (this.shadowTexture) {
      this.shadowTexture.dispose();
      this.shadowTexture = null;
    }
    this.#disposePostProcess();
  }
}

export function createNativeCutsceneEnvironmentPresentation(options) {
  return new NativeCutsceneEnvironmentPresentation(options);
}
