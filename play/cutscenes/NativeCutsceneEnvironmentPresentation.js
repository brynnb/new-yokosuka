import * as BABYLON from "@babylonjs/core";
import nativeLightCatalog from "../data/shenmue1-native-lights.json" with {
  type: "json",
};

const FOG_CONFIGURATION_ADDRESS = 0x0c20bc44;
const FOG_ENABLED_ADDRESS = 0x0c20bc54;
const GRADE_SHADER_NAME = "cutsceneColorGrade";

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
    this.fogSnapshot = null;
    this.lastFogSignature = null;
    this.shadowMaterial = null;
    this.shadowTexture = null;
    this.actorShadows = new Map();
    this.postProcess = null;
    this.postProcessKey = null;
  }

  /**
   * Project Dreamcast 0x010f (LGHT preset) and 0x0049 (FogTable) state into
   * the active Babylon scene, snapshotting original scene values for rollback.
   */
  applyProgramState(sceneState, { areaCode = null } = {}) {
    if (!this.scene || !sceneState) return false;
    let applied = false;

    const lightState = sceneState.nativeLightPresetState?.read?.();
    if (
      lightState
      && Number.isInteger(lightState.selectedIndex)
      && lightState.revision !== this.lastLightRevision
    ) {
      this.#applyLightPreset(lightState.selectedIndex, areaCode);
      this.lastLightRevision = lightState.revision;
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

  #applyLightPreset(presetIndex, areaCode) {
    if (!this.lightSnapshot) {
      this.lightSnapshot = {
        ambientColor: this.scene.ambientColor.clone(),
        lights: (this.scene.lights || []).map(light => ({
          light,
          intensity: light.intensity,
          diffuse: light.diffuse?.clone?.() || null,
        })),
      };
    }
    const catalogArea = areaCode ? nativeLightCatalog.areas?.[String(areaCode).toUpperCase()] : null;
    const preset = catalogArea?.presets?.[presetIndex] || null;
    const records = preset?.records || [];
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
      const avgColor = new BABYLON.Color3(
        Math.min(1, r / intensitySum),
        Math.min(1, g / intensitySum),
        Math.min(1, b / intensitySum),
      );
      const scale = BABYLON.Scalar.Clamp(intensitySum / records.length, 0.35, 1.6);
      this.scene.ambientColor = this.lightSnapshot.ambientColor.multiply(avgColor);
      for (const entry of this.lightSnapshot.lights) {
        if (entry.light.isDisposed?.()) continue;
        entry.light.intensity = entry.intensity * scale;
        if (entry.diffuse && entry.light.diffuse) {
          entry.light.diffuse = entry.diffuse.multiply(avgColor);
        }
      }
    }
  }

  #applyFogTable(enabled, words) {
    if (!this.fogSnapshot) {
      this.fogSnapshot = {
        fogMode: this.scene.fogMode,
        fogColor: this.scene.fogColor?.clone?.() || new BABYLON.Color3(0.5, 0.5, 0.5),
        fogStart: this.scene.fogStart,
        fogEnd: this.scene.fogEnd,
        fogDensity: this.scene.fogDensity,
      };
    }
    if (!enabled) {
      this.scene.fogMode = BABYLON.Scene.FOGMODE_NONE;
      return;
    }
    const start = float32FromWord(words[0]);
    const end = float32FromWord(words[1]);
    const packed = words[3] >>> 0;
    const r = ((packed >>> 16) & 0xff) / 255;
    const g = ((packed >>> 8) & 0xff) / 255;
    const b = (packed & 0xff) / 255;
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
    const pp = new BABYLON.PostProcess(
      `cutscene_color_grade_${this.packageId || "default"}`,
      GRADE_SHADER_NAME,
      ["desaturation", "sepia", "vignette", "brightness"],
      null,
      1.0,
      this.camera,
      BABYLON.Texture.BILINEAR_SAMPLINGMODE,
      this.scene.getEngine(),
    );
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
    if (this.lightSnapshot && this.scene) {
      this.scene.ambientColor = this.lightSnapshot.ambientColor;
      for (const entry of this.lightSnapshot.lights) {
        if (entry.light.isDisposed?.()) continue;
        entry.light.intensity = entry.intensity;
        if (entry.diffuse && entry.light.diffuse) {
          entry.light.diffuse = entry.diffuse;
        }
      }
      this.lightSnapshot = null;
      this.lastLightRevision = -1;
    }
    if (this.fogSnapshot && this.scene) {
      this.scene.fogMode = this.fogSnapshot.fogMode;
      this.scene.fogColor = this.fogSnapshot.fogColor;
      this.scene.fogStart = this.fogSnapshot.fogStart;
      this.scene.fogEnd = this.fogSnapshot.fogEnd;
      this.scene.fogDensity = this.fogSnapshot.fogDensity;
      this.fogSnapshot = null;
      this.lastFogSignature = null;
    }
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
