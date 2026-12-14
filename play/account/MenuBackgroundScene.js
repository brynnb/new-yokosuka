import * as BABYLON from "../../src/rendering/babylonCore.js";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
import { OFFLINE_MODE, R2_PREFIX, R2_URL } from "../../src/constants.js";
import phoenixLogoUrl from "../assets/account/phoenix-logo.png?url";
import newYokosukaLogoUrl from "../assets/account/new-yokosuka-logo.png?url";
import dioramaForestUrl from "../assets/account/diorama-forest-overlook-opt.glb?url";
import distantMountainUrl from "../assets/account/menu-distant-mountain-opt.glb?url";
import ussObrienUrl from "../assets/account/uss-obrien-dd975-opt.glb?url";
import asianSmallShrineUrl from "../assets/account/asian-small-shrine-opt.glb?url";
import {
  UE_SKY_TEXTURES,
  createAtmosphericSkyDome,
} from "../../src/rendering/AtmosphericSkyDome.js";
import {
  SCENERY_BUNDLE_SCHEMA,
  loadSceneryBundle,
} from "../../src/rendering/PreparedSceneryBundle.js";
import { sceneryAssetUrl } from "../../src/rendering/SceneryAssetCatalog.js";
import { ActiveMeshCandidateCache } from "../../src/rendering/ActiveMeshCandidateCache.js";
import {
  freezeSceneRoots,
  freezeStaticWorldMaterials,
  getSceneMaterialFreezer,
} from "../../src/rendering/SceneResources.js";
import { installStaticRenderDispatch } from "../../src/rendering/StaticRenderDispatch.js";
import publishedSceneryCatalog from "../data/scenery-bundles.generated.json" with { type: "json" };
import { createMenuOceanWater } from "./OceanWater.js";
import { createHarborForkliftActivity } from "./HarborForkliftActivity.js";
import {
  MENU_BACKGROUND_COLOR,
  MENU_NIGHT_BACKGROUND_COLOR,
  menuBackgroundLayout,
} from "./menuBackgroundLayout.js";
import {
  ACCOUNT_MENU_FADE_SECONDS,
  ACCOUNT_MENU_VISIBILITY_EVENT,
  ENTRY_THEME_CHANGE_EVENT,
  MENU_DIORAMA_PLACEMENT_EVENT,
  MENU_HARBOR_PLACEMENT_EVENT,
  MENU_MOUNTAIN_PLACEMENT_EVENT,
  MENU_SHIP_PLACEMENT_EVENT,
  MENU_SHRINE_PLACEMENT_EVENT,
  MENU_WIND_SETTINGS_EVENT,
  MENU_CHARACTER_PREVIEW_EVENT,
  accountMenuIsVisible,
  getEntryTheme,
  getMenuCharacterPreview,
  getMenuWindSettings,
  readStoredEntryTheme,
  setMenuDioramaPlacement,
  setMenuHarborLoadState,
  setMenuHarborPlacement,
  setMenuMountainPlacement,
  setMenuShipPlacement,
  setMenuShrinePlacement,
  setMenuWindSettings,
} from "./AccountMenuPresentation.js";

const WORDMARK_ASPECT_RATIO = 926 / 350;
const THEME_TRANSITION_SECONDS = 0.35;

// Gentle GPU vertex-shader breeze ported from Eternal Sagas's Godot foliage
// wind formula: pinned roots (height = 0), quadratic trunk/crown sway, subtle
// leaf/needle flutter, natural arc dip, and world-position phase offset so
// neighboring trees and bushes sway independently in the harbor breeze.
class MenuFoliageWindPlugin extends BABYLON.MaterialPluginBase {
  constructor(material, { windStrength = 1.0, flutterScale = 1.0 } = {}) {
    super(material, "MenuFoliageWind", 200, { MENU_FOLIAGE_WIND: true });
    this.time = 0;
    this.baseWindStrength = windStrength;
    this.baseFlutterScale = flutterScale;
    this.windStrength = windStrength;
    this.flutterScale = flutterScale;
    // Register for HardBindForSubMesh so wind uniforms still upload while material is frozen.
    this.registerForExtraEvents = true;
    this._enable(true);
  }

  getClassName() {
    return "MenuFoliageWindPlugin";
  }

  getUniforms() {
    return {
      ubo: [
        { name: "uMenuWindTime", size: 1, type: "float" },
        { name: "uMenuWindStrength", size: 1, type: "float" },
        { name: "uMenuWindFlutter", size: 1, type: "float" },
      ],
      vertex: `
        uniform float uMenuWindTime;
        uniform float uMenuWindStrength;
        uniform float uMenuWindFlutter;
      `,
    };
  }

  hardBindForSubMesh(uniformBuffer) {
    uniformBuffer.updateFloat("uMenuWindTime", this.time);
    uniformBuffer.updateFloat("uMenuWindStrength", this.windStrength);
    uniformBuffer.updateFloat("uMenuWindFlutter", this.flutterScale);
  }

  bindForSubMesh(uniformBuffer) {
    this.hardBindForSubMesh(uniformBuffer);
  }

  getCustomCode(shaderType) {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_POSITION: `
        #ifdef MENU_FOLIAGE_WIND
          // Normalized height (0 at roots -> 1 at top) for unit-normalized foliage templates.
          float windH = clamp(positionUpdated.y, 0.0, 1.0);
          float trunkWeight = windH * windH;
          float detailWeight = windH * (1.0 - windH * 0.55);
          // Per-instance world origin phase so neighboring trees/bushes sway out of sync.
          float instPhase = dot(world[3].xz, vec2(0.037, 0.051));
          float wt = uMenuWindTime + instPhase;
          float amp = 0.028 * uMenuWindStrength;
          float swayX = (sin(wt * 0.85) * 0.7 + sin(wt * 1.45 + 1.1) * 0.3) * amp;
          float swayZ = (cos(wt * 0.65 + 0.5) * 0.7 + sin(wt * 1.25 + 2.3) * 0.3) * amp * 0.75;
          float flutterX = sin(wt * 3.2 + positionUpdated.x * 7.5 + positionUpdated.z * 5.0) * amp * 0.16 * uMenuWindFlutter;
          float flutterZ = cos(wt * 3.5 + positionUpdated.z * 6.5 + positionUpdated.y * 4.0) * amp * 0.14 * uMenuWindFlutter;
          float dx = swayX * trunkWeight + flutterX * detailWeight;
          float dz = swayZ * trunkWeight + flutterZ * detailWeight;
          positionUpdated.x += dx;
          positionUpdated.z += dz;
          positionUpdated.y -= (abs(dx) + abs(dz)) * 0.10;
        #endif
      `,
    };
  }
}

// Gentle breeze sway for the diorama's built-in hillside wildflowers & bushes
// (Plants material). In the GLB's pre-rotated local space, X and Y are the
// horizontal plane (100 units = 1m) and -Z is vertical up.
class MenuDioramaPlantsWindPlugin extends BABYLON.MaterialPluginBase {
  constructor(material, { windStrength = 1.0 } = {}) {
    super(material, "MenuDioramaPlantsWind", 200, { MENU_DIORAMA_PLANTS_WIND: true });
    this.time = 0;
    this.windStrength = windStrength;
    // Register for HardBindForSubMesh so wind uniforms still upload while material is frozen.
    this.registerForExtraEvents = true;
    this._enable(true);
  }

  getClassName() {
    return "MenuDioramaPlantsWindPlugin";
  }

  getUniforms() {
    return {
      ubo: [
        { name: "uPlantsWindTime", size: 1, type: "float" },
        { name: "uPlantsWindStrength", size: 1, type: "float" },
      ],
      vertex: `
        uniform float uPlantsWindTime;
        uniform float uPlantsWindStrength;
      `,
    };
  }

  hardBindForSubMesh(uniformBuffer) {
    uniformBuffer.updateFloat("uPlantsWindTime", this.time);
    uniformBuffer.updateFloat("uPlantsWindStrength", this.windStrength);
  }

  bindForSubMesh(uniformBuffer) {
    this.hardBindForSubMesh(uniformBuffer);
  }

  getCustomCode(shaderType) {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_POSITION: `
        #ifdef MENU_DIORAMA_PLANTS_WIND
          float plantPhase = positionUpdated.x * 0.012 + positionUpdated.y * 0.015;
          float pwt = uPlantsWindTime * 1.15 + plantPhase;
          float pAmp = 4.2 * uPlantsWindStrength;
          float pdx = (sin(pwt * 0.95) * 0.65 + sin(pwt * 2.1 + positionUpdated.z * 0.03) * 0.35) * pAmp;
          float pdy = (cos(pwt * 0.78 + 0.6) * 0.65 + cos(pwt * 1.9 + positionUpdated.x * 0.02) * 0.35) * pAmp * 0.75;
          positionUpdated.x += pdx;
          positionUpdated.y += pdy;
          positionUpdated.z += (abs(pdx) + abs(pdy)) * 0.12;
        #endif
      `,
    };
  }
}
const MENU_HARBOR_WATER_LEVEL = -165;
const MENU_HARBOR_NATIVE_WATER_Y = -2;
const MENU_HARBOR_SUN_DIRECTION = new BABYLON.Vector3(0.76, 0.14, 0.63).normalize();
// Hide daytime-only MFSY variants so sunset/evening layers render cleanly with zero z-fighting.
const MENU_HARBOR_HIDDEN_LAYERS = new Set([
  "S2_MFSY_MAP02.MT5",
  "S2_MFSY_MAP08.MT5",
  "S2_MFSY_MAP12.MT5",
  "S2_MFSY_MAP17.MT5",
]);
// Distant boxy cliff meshes in S2_MFSY_MAP03.MT5 replaced by menu-distant-mountain.glb.
const MENU_HARBOR_HIDDEN_CLIFF_TEXTURES = new Set([
  "dca6c4926135425f",
  "c9a2d3926135425f",
  "dca6c4926235425f",
]);
// World-space placement of the distant replacement mountain with its base
// submerged below the ocean waterline (y = -165) and less-snowy side facing camera.
const MENU_MOUNTAIN_PLACEMENT = {
  scale: 0.52,
  yaw: -3.2805,
  offsetX: 1184.61,
  offsetY: -189.5,
  offsetZ: 466.34,
};
// Second distant coastal mountain framing the left horizon across the bay.
const MENU_MOUNTAIN_2_PLACEMENT = {
  scale: 0.6,
  yaw: -5.7805,
  offsetX: -138.71,
  offsetY: -189.5,
  offsetZ: 494.21,
};
// World-space placement of USS O'Brien (DD-975) replacing the original 975
// military ship in the foreground harbor channel.
const MENU_SHIP_PLACEMENT = {
  scale: 1.45,
  yaw: -1.8417,
  offsetX: 400.97,
  offsetY: -165,
  offsetZ: 261.74,
};
// Transform placing the 3D New Yokosuka Harbor (mfsy) on the menu ocean plane
// from the fixed skyDomeCamera perspective.
const MENU_HARBOR_PLACEMENT = {
  scale: 2.1711,
  yaw: 1.3103,
  offsetX: 533.54,
  offsetY: 1.5,
  offsetZ: 426.72,
};
// Foreground forest overlook diorama framing the harbor view from the hillside
// fence and pine trees.
const MENU_DIORAMA_PLACEMENT = {
  scale: 6,
  yaw: -4.6028,
  pitch: 0.0323,
  roll: 0,
  offsetX: 55.48,
  offsetY: -74,
  offsetZ: 10.46,
};
// Foreground roadside shrine tucked toward the left side of the hillside overlook.
const MENU_SHRINE_PLACEMENT = {
  scale: 20,
  yaw: 2.9758,
  pitch: -0.0262,
  roll: 0.0349,
  offsetX: -4.87,
  offsetY: -19.2,
  offsetZ: 40.08,
};
// 3D standing spot on the dirt landing at the top of the hillside stairs
// (matching diorama scale = 6.0 so the character is life-sized next to the fence).
const MENU_STAGE_CHAR_POS = new BABYLON.Vector3(16.65, -18.93, 36.46);
const MENU_STAGE_CHAR_SCALE = 6.0;
const MENU_CAM_DEFAULT_POS = new BABYLON.Vector3(0, 0, 0);
const MENU_CAM_DEFAULT_TARGET = new BABYLON.Vector3(0.525, -0.096, 0.846);
const STAGE_IDLE_MOTION_BY_FAMILY = new Map([
  [3, "DEB_TATI_LP_F"],
  [4, "GAK_TATI_LP_F"],
  [7, "JIJ_TATI_LP_F"],
  [8, "KOD_TATI_LP_F"],
  [10, "OTH_TATI_LP_F"],
  [12, "SYP_TATI_LP_F"],
  [15, "SIN_TATI_LP_F"],
  [16, "CAT_CAT_TATI_LP"],
  [18, "DOG_DOG_TATI_LP"],
  [19, "PNW_TATI_LP_F"],
]);
const STAGE_IDLE_MOTION_NAMES = [
  "YKI_TATI_LP_F",
  ...new Set(STAGE_IDLE_MOTION_BY_FAMILY.values()),
];
// Remaining foreground overlook trees replaced with the enhanced in-game fir/pine
// templates (omitting the two trees that previously blocked the sun & harbor).
// Each tree uses its natural in-game width/height ratio (0.54–0.59 for tall/med,
// ~0.46 for spire) so branches stay firmly attached to the trunk without stretching.
const MENU_ENHANCED_FIR_TREES = Object.freeze([
  { template: "fir_tall_a", gx: 10.71, baseY: 3.5, gz: -9.04, width: 6.8, height: 11.5, rotY: 0.4 },
  { template: "fir_med", gx: 12.58, baseY: 4.0, gz: -7.87, width: 4.9, height: 8.8, rotY: 2.1 },
  { template: "fir_med", gx: 8.76, baseY: 4.5, gz: -7.43, width: 5.0, height: 9.0, rotY: 1.2 },
  { template: "fir_tall_a", gx: 10.83, baseY: 4.6, gz: -5.01, width: 5.4, height: 9.2, rotY: 3.6 },
  { template: "fir_med", gx: 10.96, baseY: 5.0, gz: -1.85, width: 4.5, height: 8.0, rotY: 5.0 },
  { template: "fir_tall_a", gx: 6.19, baseY: 4.0, gz: 8.31, width: 4.8, height: 8.2, rotY: 0.9 },
  // Foreground bushes on the lower slope behind the right-hand panels.
  { template: "mound_cool_a", gx: 2.96, baseY: 7.95, gz: -3.89, width: 1.55, height: 0.9, rotY: 0.6 },
  { template: "shrub_airy_a", gx: 3.38, baseY: 7.1, gz: -1.78, width: 1.5, height: 1.15, rotY: 2.1 },
  { template: "mound_gold_a", gx: 2.76, baseY: 7.25, gz: -0.79, width: 1.65, height: 0.95, rotY: 3.8 },
  { template: "shrub_airy_b", gx: 2.62, baseY: 7.65, gz: 0.45, width: 1.45, height: 1.05, rotY: 5.2 },
  // Overlapping bushes along the flat grass ridge at the bottom-right.
  { template: "mound_gold_a", gx: 1.98, baseY: 9.02, gz: -5.25, width: 0.87, height: 0.52, rotY: 1.4 },
  { template: "shrub_airy_a", gx: 1.78, baseY: 8.65, gz: -3.65, width: 1.35, height: 0.92, rotY: 0.3 },
  { template: "mound_cool_a", gx: 2.25, baseY: 8.1, gz: -2.05, width: 1.4, height: 0.82, rotY: 2.9 },
  { template: "shrub_airy_b", gx: 1.82, baseY: 8.05, gz: -0.95, width: 2.7, height: 1.75, rotY: 4.5 },
  { template: "mound_gold_a", gx: 1.55, baseY: 8.05, gz: 0.15, width: 2.8, height: 1.65, rotY: 5.4 },
]);

function enhancedFoliageUrl(filename) {
  if (!import.meta.env.DEV && !OFFLINE_MODE && R2_URL) {
    return `${R2_URL}/${R2_PREFIX}/assets/enhanced-foliage/${filename}`;
  }
  return `/assets/enhanced-foliage/${filename}`;
}

function stripOldPineTrunksFromMesh(mesh) {
  const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
  const indices = mesh.getIndices();
  if (!positions || !indices || indices.length < 3) return;
  const kept = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    // Diorama mesh local coords before node0 (+90 deg X, scale 0.01):
    // gx = rx * 0.01, gy = -rz * 0.01, gz = ry * 0.01
    const gx = ((positions[a] + positions[b] + positions[c]) / 3) * 0.01;
    const gz = ((positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3) * 0.01;
    const gy = -((positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3) * 0.01;
    // Remove all cliff-side old pine trunks (gx > 7.8), the far-right pine trunk
    // around (6.0, 8.1), any upper trunk geometry above fence height (gy > 10.8),
    // and the wooden fence post/rail fragments intersecting the foreground shrine.
    const isOldPineTrunk = gx > 7.8
      || Math.hypot(gx - 6.0, gz - 8.1) < 1.6
      || gy > 10.8;
    const isShrineFenceFragment = gx >= 2.1
      && gx <= 4.5
      && gz <= -7.38
      && gy >= 8.85;
    if (!isOldPineTrunk && !isShrineFenceFragment) {
      kept.push(indices[i], indices[i + 1], indices[i + 2]);
    }
  }
  mesh.setIndices(kept);
}

// Strip the original incomplete 975 military ship and the foreground steel truss
// crane (plus their red warning lights) from MFSY's MAP03/MAP13 meshes while
// leaving every dock, warehouse, and cargo ship behind Z = -82 intact.
function stripOldMilitaryShipAndCraneFromMesh(mesh) {
  const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
  const indices = mesh.getIndices();
  if (!positions || !indices || indices.length < 3) return;
  mesh.computeWorldMatrix(true);
  const m = mesh.getWorldMatrix().m;
  const kept = [];
  let removed = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const lx = (positions[a] + positions[b] + positions[c]) / 3;
    const ly = (positions[a + 1] + positions[b + 1] + positions[c + 1]) / 3;
    const lz = (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3;
    const x = lx * m[0] + ly * m[4] + lz * m[8] + m[12];
    const z = lx * m[2] + ly * m[6] + lz * m[10] + m[14];
    const isOldShipOrCraneChannel = x >= -25 && x <= 110 && z >= -155 && z <= -60;
    const isOldShipStern = x >= 110 && x <= 185 && z >= -155 && z <= -92;
    if (isOldShipOrCraneChannel || isOldShipStern) {
      removed += 1;
    } else {
      kept.push(indices[i], indices[i + 1], indices[i + 2]);
    }
  }
  if (removed > 0) {
    if (kept.length === 0) {
      mesh.setEnabled(false);
    } else {
      mesh.setIndices(kept);
    }
  }
}

function menuHarborBundleUrl(filename) {
  if (import.meta.env.DEV) {
    return `/scenery-output/mfsy/${filename}`;
  }
  const record = publishedSceneryCatalog?.bundles?.mfsy?.[
    filename === "world.json" ? "manifest" : "binary"
  ];
  if (record) {
    return sceneryAssetUrl("mfsy", filename, record);
  }
  return `/scenery-output/mfsy/${filename}`;
}

async function fetchBinaryWithProgress(url, { signal, onProgress } = {}) {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url} (${response.status})`);
  }
  const contentLength = Number(response.headers.get("content-length")) || 0;
  if (!response.body || !contentLength) {
    const buffer = await response.arrayBuffer();
    onProgress?.(1);
    return new Uint8Array(buffer);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress?.(Math.min(1, received / contentLength));
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onProgress?.(1);
  return merged;
}

function createCloudMaterial(scene, starTexture) {
  const material = new BABYLON.ShaderMaterial(
    "menu_cloud_material",
    scene,
    {
      vertexSource: `
        precision highp float;
        attribute vec3 position;
        attribute vec2 uv;
        uniform mat4 worldViewProjection;
        varying vec2 vUV;

        void main(void) {
          vUV = uv;
          gl_Position = worldViewProjection * vec4(position, 1.0);
        }
      `,
      fragmentSource: `
        precision highp float;
        varying vec2 vUV;
        uniform float time;
        uniform float aspect;
        uniform float darkMode;
        uniform float opacity;
        uniform sampler2D starTex;

        const float TWO_PI = 6.28318530718;

        vec3 permute(vec3 x) {
          return mod(((x * 34.0) + 1.0) * x, 289.0);
        }

        // True 2D Simplex noise (equilateral triangle lattice, radial falloff)
        // eliminates the square-grid artifacts of axis-aligned value noise.
        float noise(vec2 v) {
          const vec4 C = vec4(
            0.211324865405187,
            0.366025403784439,
            -0.577350269189626,
            0.024390243902439
          );
          vec2 i = floor(v + dot(v, C.yy));
          vec2 x0 = v - i + dot(i, C.xx);
          vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
          vec4 x12 = x0.xyxy + C.xxzz;
          x12.xy -= i1;
          i = mod(i, 289.0);
          vec3 p = permute(
            permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0)
          );
          vec3 m = max(
            0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)),
            0.0
          );
          m = m * m;
          m = m * m;
          vec3 x = 2.0 * fract(p * C.www) - 1.0;
          vec3 h = abs(x) - 0.5;
          vec3 ox = floor(x + 0.5);
          vec3 a0 = x - ox;
          m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
          vec3 g;
          g.x = a0.x * x0.x + h.x * x0.y;
          g.yz = a0.yz * x12.xz + h.yz * x12.yw;
          return 0.5 + 0.5 * (130.0 * dot(m, g));
        }

        const mat2 FBM_ROTATION = mat2(0.80, -0.60, 0.60, 0.80);

        float fbm(vec2 point) {
          float value = 0.0;
          float amplitude = 0.54;
          for (int octave = 0; octave < 5; octave++) {
            value += amplitude * noise(point);
            point = FBM_ROTATION * point * 2.03 + vec2(17.1, 9.2);
            amplitude *= 0.5;
          }
          return value;
        }

        float cloudLayer(vec2 point, float scale, float drift, float depth) {
          vec2 samplePoint = point * scale;
          samplePoint.x += time * drift;
          samplePoint.y += sin(time * drift * 0.45 + depth) * 0.08;
          float body = fbm(samplePoint + depth * vec2(7.3, 3.9));
          float detail = fbm(FBM_ROTATION * samplePoint * 2.2 - depth * vec2(2.1, 5.4));
          return smoothstep(0.50, 0.77, body * 0.82 + detail * 0.28);
        }

        void main(void) {
          vec2 centered = vUV - 0.5;
          // Preserve isotropic cloud scale on both landscape desktop and portrait mobile.
          vec2 point = aspect >= 1.0
            ? vec2(centered.x * aspect, centered.y)
            : vec2(centered.x, centered.y / max(aspect, 0.25));
          point += vec2(13.7, -8.4);

          float distant = cloudLayer(point + vec2(0.0, 0.08), 1.45, 0.010, 0.7);
          float middle = cloudLayer(point - vec2(0.0, 0.12), 2.05, 0.018, 2.4);
          float near = cloudLayer(point + vec2(0.0, 0.20), 2.75, 0.027, 4.8);
          float volume = distant * 0.32 + middle * 0.42 + near * 0.34;
          float density = 0.9 * (
            1.0 - exp(-volume * 3.0)
          );
          float illumination = smoothstep(
            0.24,
            0.82,
            fbm(point * 3.4 + vec2(-time * 0.006, 12.8))
          );

          // Day sky (classic Shenmue blue + sunlit white clouds)
          vec3 daySky = vec3(76.0 / 255.0, 115.0 / 255.0, 241.0 / 255.0);
          vec3 dayCloudShadow = vec3(0.70, 0.82, 0.98);
          vec3 dayCloudColor = mix(
            dayCloudShadow,
            vec3(1.0),
            0.28 + illumination * 0.72
          );
          vec3 dayFinal = mix(daySky, dayCloudColor, density);

          if (darkMode <= 0.001) {
            gl_FragColor = vec4(dayFinal, opacity);
            return;
          }

          // Night sky matching AtmosphericSkyDome night preset (indigo zenith -> slate horizon)
          float elev = clamp(vUV.y, 0.0, 1.0);
          vec3 nightZenith = vec3(0.036, 0.056, 0.150);
          vec3 nightMid = vec3(0.058, 0.088, 0.212);
          vec3 nightHorizon = vec3(0.095, 0.138, 0.270);
          vec3 nightSky = mix(
            nightHorizon,
            nightMid,
            smoothstep(0.0, 0.48, elev)
          );
          nightSky = mix(
            nightSky,
            nightZenith,
            smoothstep(0.42, 1.0, elev)
          );

          // Dual-layer twinkling starfield using the in-game UE T_Sky_Stars texture
          vec2 starPlane = centered;
          starPlane.x *= aspect;
          vec2 drift = vec2(time * 0.00055, time * 0.00018);
          vec2 starUV1 = starPlane * 1.45 + vec2(0.13, 0.27) + drift;
          vec2 starUV2 = vec2(
            starPlane.x * 0.86 - starPlane.y * 0.51,
            starPlane.x * 0.51 + starPlane.y * 0.86
          ) * 2.15 + vec2(0.41, 0.19) + drift * 0.7;
          float s1 = texture2D(starTex, starUV1).r;
          float s2 = texture2D(starTex, starUV2).r;
          float stars = max(pow(s1, 2.15), pow(s2, 2.55) * 0.62);

          float starHash = fract(
            sin(dot(floor(starUV1 * 512.0), vec2(127.1, 311.7))) * 43758.5453
          );
          float twinkle = 0.82 + 0.18 * sin(time * (1.2 + starHash * 1.4) + starHash * TWO_PI);
          vec3 starTint = mix(vec3(0.84, 0.90, 1.0), vec3(1.0, 0.94, 0.82), starHash);
          // Keep twinkling stars visible all the way down to the bottom of the screen.
          float starHorizonFade = 0.58 + 0.42 * smoothstep(0.0, 0.28, elev);

          // Sparse moonlit wisps of night cloud, thinned out toward the bottom
          // so they never form a solid blanket over the lower starfield.
          float nightBottomThin = 0.36 + 0.64 * smoothstep(0.0, 0.48, elev);
          float sparseVolume = smoothstep(0.42, 0.90, volume);
          float nightCloudAlpha = 0.34 * nightBottomThin * (1.0 - exp(-sparseVolume * 1.65));
          vec3 nightCloudShadow = vec3(0.045, 0.072, 0.165);
          vec3 nightCloudLit = vec3(0.145, 0.205, 0.350);
          vec3 nightCloudColor = mix(
            nightCloudShadow,
            nightCloudLit,
            0.22 + illumination * 0.78
          );

          vec3 nightFinal = nightSky;
          nightFinal += starTint * stars * twinkle * starHorizonFade * 1.15 * (1.0 - nightCloudAlpha * 0.68);
          nightFinal = mix(nightFinal, nightCloudColor, nightCloudAlpha);

          gl_FragColor = vec4(mix(dayFinal, nightFinal, darkMode), opacity);
        }
      `,
    },
    {
      attributes: ["position", "uv"],
      uniforms: ["worldViewProjection", "time", "aspect", "darkMode", "opacity"],
      samplers: ["starTex"],
      needAlphaBlending: true,
    },
  );
  material.backFaceCulling = false;
  material.setFloat("opacity", 1.0);
  if (starTexture) {
    material.setTexture("starTex", starTexture);
  }
  return material;
}

export class MenuBackgroundScene {
  constructor({
    engine,
    canvas,
    reducedInterfaceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    )?.matches ?? false,
  }) {
    this.engine = engine;
    this.canvas = canvas;
    this.reducedInterfaceMotion = reducedInterfaceMotion;
    this.elapsedSeconds = 0;
    this.previousTime = performance.now();
    this.darkModeTarget = getEntryTheme() === "dark" ? 1 : 0;
    this.darkModeBlend = this.darkModeTarget;
    this.scene = new BABYLON.Scene(engine, { useMaterialMeshMap: true, useClonedMeshMap: true });
    this.scene.clearColor = new BABYLON.Color4(
      MENU_BACKGROUND_COLOR.red,
      MENU_BACKGROUND_COLOR.green,
      MENU_BACKGROUND_COLOR.blue,
      1,
    );
    this.scene.autoClear = true;

    this.camera = new BABYLON.FreeCamera(
      "menu_background_camera",
      new BABYLON.Vector3(0, 0, -4),
      this.scene,
    );
    this.camera.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
    this.camera.setTarget(BABYLON.Vector3.Zero());
    this.scene.activeCamera = this.camera;

    this.starTexture = new BABYLON.Texture(
      `${UE_SKY_TEXTURES.stars}?v=2`,
      this.scene,
      false,
      false,
      BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
    );
    this.starTexture.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
    this.starTexture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;

    this.cloudPlane = BABYLON.MeshBuilder.CreatePlane(
      "menu_clouds",
      { width: 2, height: 2 },
      this.scene,
    );
    this.cloudPlane.position.z = 0;
    this.cloudPlane.alphaIndex = 0;
    this.cloudMaterial = createCloudMaterial(this.scene, this.starTexture);
    this.cloudMaterial.setFloat("darkMode", this.darkModeBlend);
    this.cloudPlane.material = this.cloudMaterial;

    this.logoRoot = new BABYLON.TransformNode(
      "menu_phoenix_logo_root",
      this.scene,
    );
    this.logoRoot.position.z = -0.5;
    this.logoPlane = BABYLON.MeshBuilder.CreatePlane(
      "menu_phoenix_logo",
      { width: 1, height: 1 },
      this.scene,
    );
    this.logoPlane.parent = this.logoRoot;
    this.logoPlane.alphaIndex = 2;
    this.logoMaterial = new BABYLON.StandardMaterial(
      "menu_phoenix_logo_material",
      this.scene,
    );
    this.logoMaterial.disableLighting = true;
    this.logoMaterial.diffuseColor = BABYLON.Color3.White();
    this.logoMaterial.emissiveColor = BABYLON.Color3.White();
    this.logoMaterial.specularColor = BABYLON.Color3.Black();
    this.logoMaterial.backFaceCulling = false;
    this.logoMaterial.transparencyMode =
      BABYLON.Material.MATERIAL_ALPHABLEND;
    this.logoTexture = new BABYLON.Texture(
      phoenixLogoUrl,
      this.scene,
      true,
      false,
      BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
    );
    this.logoTexture.hasAlpha = true;
    this.logoMaterial.opacityTexture = this.logoTexture;
    this.logoPlane.material = this.logoMaterial;
    this.logoDepthPlanes = [1, 2, 3].map((layer) => {
      const plane = BABYLON.MeshBuilder.CreatePlane(
        `menu_phoenix_logo_depth_${layer}`,
        { width: 1, height: 1 },
        this.scene,
      );
      plane.parent = this.logoRoot;
      plane.position.set(0.0045 * layer, -0.006 * layer, 0.018 * layer);
      plane.alphaIndex = 1;
      const material = this.logoMaterial.clone(
        `menu_phoenix_logo_depth_material_${layer}`,
      );
      const depthColor = new BABYLON.Color3(0.16, 0.3, 0.5);
      material.diffuseColor = depthColor;
      material.emissiveColor = depthColor;
      material.alpha = 0.24;
      plane.material = material;
      return plane;
    });
    this.logoGlow = new BABYLON.GlowLayer(
      "menu_phoenix_logo_glow",
      this.scene,
      {
        blurKernelSize: 48,
        mainTextureSamples: 2,
      },
    );
    this.logoGlow.intensity = 0.2;
    this.logoGlow.addIncludedOnlyMesh(this.logoPlane);

    this.wordmarkScene = new BABYLON.Scene(engine, { useMaterialMeshMap: true, useClonedMeshMap: true });
    this.wordmarkScene.autoClear = false;
    this.wordmarkScene.autoClearDepthAndStencil = true;
    this.wordmarkCamera = new BABYLON.FreeCamera(
      "menu_wordmark_camera",
      new BABYLON.Vector3(0, 0, -4),
      this.wordmarkScene,
    );
    this.wordmarkCamera.mode = BABYLON.Camera.ORTHOGRAPHIC_CAMERA;
    this.wordmarkCamera.setTarget(BABYLON.Vector3.Zero());
    this.wordmarkScene.activeCamera = this.wordmarkCamera;
    this.wordmarkPlane = BABYLON.MeshBuilder.CreatePlane(
      "menu_new_yokosuka_wordmark",
      { width: 1, height: 1 },
      this.wordmarkScene,
    );
    this.wordmarkPlane.position.set(0, -0.04, 0);
    this.wordmarkMaterial = new BABYLON.StandardMaterial(
      "menu_new_yokosuka_wordmark_material",
      this.wordmarkScene,
    );
    this.wordmarkMaterial.disableLighting = true;
    this.wordmarkMaterial.diffuseColor = BABYLON.Color3.Black();
    this.wordmarkMaterial.emissiveColor = BABYLON.Color3.Black();
    this.wordmarkMaterial.specularColor = BABYLON.Color3.Black();
    this.wordmarkMaterial.alpha = 0.9;
    this.wordmarkMaterial.backFaceCulling = false;
    this.wordmarkMaterial.transparencyMode =
      BABYLON.Material.MATERIAL_ALPHABLEND;
    this.wordmarkTexture = new BABYLON.Texture(
      newYokosukaLogoUrl,
      this.wordmarkScene,
      true,
      true,
      BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
    );
    this.wordmarkTexture.hasAlpha = true;
    this.wordmarkMaterial.opacityTexture = this.wordmarkTexture;
    this.wordmarkPlane.alphaIndex = 2;
    this.wordmarkPlane.material = this.wordmarkMaterial;

    // Dark-mode backdrop shadow planes behind the wordmark so bright white
    // script stays crisp over both the starry sky and Phoenix filigree.
    this.wordmarkShadowMaterial = new BABYLON.StandardMaterial(
      "menu_new_yokosuka_wordmark_shadow_material",
      this.wordmarkScene,
    );
    this.wordmarkShadowMaterial.disableLighting = true;
    this.wordmarkShadowMaterial.diffuseColor = new BABYLON.Color3(0.01, 0.02, 0.06);
    this.wordmarkShadowMaterial.emissiveColor = new BABYLON.Color3(0.01, 0.02, 0.06);
    this.wordmarkShadowMaterial.specularColor = BABYLON.Color3.Black();
    this.wordmarkShadowMaterial.backFaceCulling = false;
    this.wordmarkShadowMaterial.transparencyMode =
      BABYLON.Material.MATERIAL_ALPHABLEND;
    this.wordmarkShadowMaterial.opacityTexture = this.wordmarkTexture;
    this.wordmarkShadowMaterial.alpha = 0;

    const shadowOffsets = [
      [0.0, -0.008],
      [-0.006, 0.004],
      [0.006, 0.004],
      [0.0, -0.014],
    ];
    this.wordmarkShadowPlanes = shadowOffsets.map(([dx, dy], idx) => {
      const plane = BABYLON.MeshBuilder.CreatePlane(
        `menu_new_yokosuka_wordmark_shadow_${idx}`,
        { width: 1, height: 1 },
        this.wordmarkScene,
      );
      plane.position.set(dx, -0.04 + dy, 0.02 + idx * 0.002);
      plane.alphaIndex = 1;
      plane.material = this.wordmarkShadowMaterial;
      return plane;
    });

    this.accountMenuVisible = accountMenuIsVisible();
    this.splashFade = this.accountMenuVisible ? 0 : 1;
    this.pendingSplashVeil = false;
    this.splashVeilCanvas = null;
    this.splashVeilTimer = null;
    this.skyDomeWarmedUp = false;
    this.wordmarkTargetAlpha = this.accountMenuVisible ? 0 : 0.9;
    this.wordmarkMaterial.alpha = this.wordmarkTargetAlpha;

    // Live 3D in-game atmospheric sky dome shown behind the transparent-sky
    // Yokosuka harbor foreground once the account/character menu is open.
    this.skyDomeScene = new BABYLON.Scene(engine, { useMaterialMeshMap: true, useClonedMeshMap: true });
    this.skyDomeScene.autoClear = true;
    this.skyDomeScene.clearColor = new BABYLON.Color4(0.14, 0.08, 0.05, 1);
    // Warm dusk ambient lifted enough so backlit pine needles keep green detail
    // while keeping strong sunset contrast across the harbor and ocean.
    this.skyDomeScene.ambientColor = new BABYLON.Color3(0.24, 0.19, 0.15);
    // Light atmospheric sunset haze so distant mountains stay crisp and match
    // the harbor rather than washing out into thick orange fog.
    this.skyDomeScene.fogMode = BABYLON.Scene.FOGMODE_EXP2;
    this.skyDomeScene.fogColor = new BABYLON.Color3(0.72, 0.50, 0.34);
    this.skyDomeScene.fogDensity = 0.00026;
    this.skyDomeCamera = new BABYLON.FreeCamera(
      "menu_sky_dome_camera",
      BABYLON.Vector3.Zero(),
      this.skyDomeScene,
    );
    this.skyDomeCamera.fov = 0.85;
    this.skyDomeCamera.minZ = 2;
    this.skyDomeCamera.maxZ = 24000;
    // Slight downward pitch aligns the 3D sky horizon (~39.3% from top) with
    // the harbor sea horizon and centers the sunset sun above the water glint.
    this.skyDomeCamera.setTarget(new BABYLON.Vector3(0.525, -0.096, 0.846));
    this.skyDomeScene.activeCamera = this.skyDomeCamera;
    this.skyDome = createAtmosphericSkyDome(this.skyDomeScene);
    this.skyDome.applyFog = false;
    this.skyDome.metadata?.atmosphericSky?.setMode("menuSunset", 1);
    this.harborWater = createMenuOceanWater(this.skyDomeScene, this.skyDome);
    if (this.harborWater?.mesh) {
      this.harborWater.mesh.applyFog = false;
    }

    // High-contrast golden-hour lighting: balanced dusky ambient fill + strong
    // warm sunset directional key aligned with the menu sun.
    this.harborHemiLight = new BABYLON.HemisphericLight(
      "menu_harbor_hemi_light",
      new BABYLON.Vector3(0.15, 1, 0.25),
      this.skyDomeScene,
    );
    this.harborHemiLight.intensity = 0.48;
    this.harborHemiLight.diffuse = new BABYLON.Color3(0.76, 0.54, 0.40);
    this.harborHemiLight.groundColor = new BABYLON.Color3(0.20, 0.17, 0.16);
    this.harborHemiLight.specular = BABYLON.Color3.Black();

    this.harborSunLight = new BABYLON.DirectionalLight(
      "menu_harbor_sun_light",
      MENU_HARBOR_SUN_DIRECTION.scale(-1),
      this.skyDomeScene,
    );
    this.harborSunLight.position = MENU_HARBOR_SUN_DIRECTION.scale(150);
    this.harborSunLight.intensity = 1.85;
    this.harborSunLight.diffuse = new BABYLON.Color3(1.0, 0.62, 0.30);
    this.harborSunLight.specular = new BABYLON.Color3(0.95, 0.58, 0.28);
    this.harborSunLight.shadowMinZ = 20;
    this.harborSunLight.shadowMaxZ = 280;
    this.harborSunLight.shadowFrustumSize = 180;

    // Soft sunset shadows cast by the foreground pine trees, fence, and bushes
    // across the dirt/grass overlook.
    this.foregroundShadowGenerator = new BABYLON.ShadowGenerator(
      1024,
      this.harborSunLight,
    );
    this.foregroundShadowGenerator.usePercentageCloserFiltering = true;
    this.foregroundShadowGenerator.filteringQuality =
      BABYLON.ShadowGenerator.QUALITY_LOW;
    this.foregroundShadowGenerator.bias = 0.0008;
    this.foregroundShadowGenerator.normalBias = 0.02;
    this.foregroundShadowGenerator.setDarkness(0.32);
    const foregroundShadowMap = this.foregroundShadowGenerator.getShadowMap();
    if (foregroundShadowMap) {
      // Gentle swaying pine shadows look identical at 30 Hz (or 15 Hz under reduced motion)
      // while halving foreground shadow-pass CPU/GPU cost on the 3D menu.
      foregroundShadowMap.refreshRate = this.reducedInterfaceMotion ? 4 : 2;
    }

    // Dedicated golden-hour lighting + static shadow map exclusively for the
    // harbor buildings: a raking warm-orange sunset key against a cool slate-blue
    // dusk fill so building walls show distinct sunlit vs. shadowed faces, cast
    // real shadows across docks/roofs, and catch grazing golden rooftop glints.
    this.harborRakingSunDir = new BABYLON.Vector3(0.76, 0.22, 0.61).normalize();
    this.harborBuildingHemiLight = new BABYLON.HemisphericLight(
      "menu_harbor_buildings_hemi",
      new BABYLON.Vector3(-0.45, 0.85, -0.45).normalize(),
      this.skyDomeScene,
    );
    this.harborBuildingHemiLight.intensity = 1.32;
    this.harborBuildingHemiLight.diffuse = new BABYLON.Color3(0.94, 0.88, 0.84);
    this.harborBuildingHemiLight.groundColor = new BABYLON.Color3(0.56, 0.48, 0.42);
    this.harborBuildingHemiLight.specular = BABYLON.Color3.Black();
    this.harborBuildingHemiLight.includedOnlyMeshes = [];

    this.harborBuildingSunLight = new BABYLON.DirectionalLight(
      "menu_harbor_buildings_sun",
      this.harborRakingSunDir.scale(-1),
      this.skyDomeScene,
    );
    this.harborBuildingSunLight.position = new BABYLON.Vector3(533, -150, 426).add(
      this.harborRakingSunDir.scale(480),
    );
    this.harborBuildingSunLight.intensity = 1.95;
    this.harborBuildingSunLight.diffuse = new BABYLON.Color3(1.0, 0.68, 0.36);
    this.harborBuildingSunLight.specular = new BABYLON.Color3(0.92, 0.66, 0.34);
    this.harborBuildingSunLight.shadowMinZ = 80;
    this.harborBuildingSunLight.shadowMaxZ = 1050;
    this.harborBuildingSunLight.shadowFrustumSize = 660;
    this.harborBuildingSunLight.includedOnlyMeshes = [];

    this.harborShadowGenerator = new BABYLON.ShadowGenerator(
      2048,
      this.harborBuildingSunLight,
    );
    this.harborShadowGenerator.usePercentageCloserFiltering = true;
    this.harborShadowGenerator.filteringQuality =
      BABYLON.ShadowGenerator.QUALITY_MEDIUM;
    this.harborShadowGenerator.bias = 0.0012;
    this.harborShadowGenerator.normalBias = 0.03;
    this.harborShadowGenerator.setDarkness(0.72);
    const harborShadowMap = this.harborShadowGenerator.getShadowMap();
    if (harborShadowMap) {
      harborShadowMap.refreshRate =
        BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    }

    // Filmic ACES tone mapping, soft golden bloom (sun, water glint, lit harbor
    // windows), warm sunset color grading, and subtle edge vignette.
    this.menuPostPipeline = new BABYLON.DefaultRenderingPipeline(
      "menu_sunset_pipeline",
      true,
      this.skyDomeScene,
      [this.skyDomeCamera],
    );
    this.menuPostPipeline.samples = 2;
    this.menuPostPipeline.fxaaEnabled = true;
    this.menuPostPipeline.bloomEnabled = true;
    this.menuPostPipeline.bloomThreshold = 1.85;
    this.menuPostPipeline.bloomWeight = 0.22;
    this.menuPostPipeline.bloomKernel = 72;
    this.menuPostPipeline.bloomScale = 0.5;
    this.menuPostPipeline.imageProcessingEnabled = true;
    const imgProc = this.menuPostPipeline.imageProcessing;
    imgProc.toneMappingEnabled = true;
    imgProc.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
    imgProc.exposure = 1.08;
    imgProc.contrast = 1.14;
    imgProc.vignetteEnabled = true;
    imgProc.vignetteWeight = 1.45;
    imgProc.vignetteStretch = 0.4;
    imgProc.vignetteColor = new BABYLON.Color4(0.06, 0.03, 0.02, 0);
    imgProc.colorCurvesEnabled = true;
    const curves = new BABYLON.ColorCurves();
    curves.highlightsHue = 28;
    curves.highlightsDensity = 10;
    curves.highlightsSaturation = 12;
    curves.shadowsHue = 280;
    curves.shadowsDensity = 10;
    curves.shadowsSaturation = 8;
    imgProc.colorCurves = curves;

    this.harborRoot = new BABYLON.TransformNode(
      "menu_harbor_root",
      this.skyDomeScene,
    );
    this.harborRoot.setEnabled(false);
    this.harborBundle = null;
    this.harborForkliftActivity = null;
    this.harborStaticReflectionMeshes = [];
    this.mountainRoot = new BABYLON.TransformNode(
      "menu_distant_mountain_root",
      this.skyDomeScene,
    );
    this.mountainRoot.setEnabled(false);
    this.mountain2Root = new BABYLON.TransformNode(
      "menu_distant_mountain_2_root",
      this.skyDomeScene,
    );
    this.mountain2Root.setEnabled(false);
    this.mountainMeshes = [];
    this.mountainPlacement = { ...MENU_MOUNTAIN_PLACEMENT };
    this.shipRoot = new BABYLON.TransformNode(
      "menu_military_ship_root",
      this.skyDomeScene,
    );
    this.shipRoot.setEnabled(false);
    this.shipMeshes = [];
    this.shipPlacement = { ...MENU_SHIP_PLACEMENT };
    this.dioramaRoot = new BABYLON.TransformNode(
      "menu_diorama_root",
      this.skyDomeScene,
    );
    this.dioramaRoot.setEnabled(false);
    this.dioramaMeshes = [];
    this.dioramaFirResources = [];
    this.foliageWindPlugins = [];
    this.plantsWindPlugin = null;
    this.windSettings = { ...getMenuWindSettings() };
    this.windElapsedSeconds = 0;
    this.dioramaPlacement = { ...MENU_DIORAMA_PLACEMENT };
    this.shrineRoot = new BABYLON.TransformNode(
      "menu_shrine_root",
      this.skyDomeScene,
    );
    this.shrineRoot.setEnabled(false);
    this.shrineMeshes = [];
    this.shrinePlacement = { ...MENU_SHRINE_PLACEMENT };
    this.harborAbortController = new AbortController();
    this.harborPlacement = { ...MENU_HARBOR_PLACEMENT };
    this.applyHarborPlacement();
    this.applyDioramaPlacement();
    this.applyShrinePlacement();
    this.applyMountainPlacement();
    this.applyShipPlacement();
    if (import.meta.env.DEV) {
      setMenuDioramaPlacement(this.dioramaPlacement);
      setMenuShrinePlacement(this.shrinePlacement);
      setMenuHarborPlacement(this.harborPlacement);
      setMenuMountainPlacement(this.mountainPlacement);
      setMenuShipPlacement(this.shipPlacement);
      setMenuWindSettings(this.windSettings);
      this.onDioramaPlacementChange = (event) => {
        if (!event.detail) return;
        this.dioramaPlacement = { ...this.dioramaPlacement, ...event.detail };
        this.applyDioramaPlacement();
      };
      this.onShrinePlacementChange = (event) => {
        if (!event.detail) return;
        this.shrinePlacement = { ...this.shrinePlacement, ...event.detail };
        this.applyShrinePlacement();
      };
      this.onHarborPlacementChange = (event) => {
        if (!event.detail) return;
        this.harborPlacement = {
          ...this.harborPlacement,
          ...event.detail,
          // Keep the harbor locked flat at its fixed waterline height.
          offsetY: MENU_HARBOR_PLACEMENT.offsetY,
        };
        this.applyHarborPlacement({ keepUnfrozen: true });
      };
      this.onMountainPlacementChange = (event) => {
        if (!event.detail) return;
        this.mountainPlacement = { ...this.mountainPlacement, ...event.detail };
        this.applyMountainPlacement();
      };
      this.onShipPlacementChange = (event) => {
        if (!event.detail) return;
        this.shipPlacement = { ...this.shipPlacement, ...event.detail };
        this.applyShipPlacement();
      };
      this.onWindSettingsChange = (event) => {
        if (!event.detail) return;
        this.windSettings = { ...this.windSettings, ...event.detail };
        this.applyWindSettings();
      };
      window.addEventListener(
        MENU_DIORAMA_PLACEMENT_EVENT,
        this.onDioramaPlacementChange,
      );
      window.addEventListener(
        MENU_SHRINE_PLACEMENT_EVENT,
        this.onShrinePlacementChange,
      );
      window.addEventListener(
        MENU_HARBOR_PLACEMENT_EVENT,
        this.onHarborPlacementChange,
      );
      window.addEventListener(
        MENU_MOUNTAIN_PLACEMENT_EVENT,
        this.onMountainPlacementChange,
      );
      window.addEventListener(
        MENU_SHIP_PLACEMENT_EVENT,
        this.onShipPlacementChange,
      );
      window.addEventListener(
        MENU_WIND_SETTINGS_EVENT,
        this.onWindSettingsChange,
      );
    }

    this.applyThemeBlend(this.darkModeBlend);

    this.onAccountMenuVisibility = (event) => {
      const nextVisible = Boolean(event.detail?.visible);
      if (nextVisible && !this.accountMenuVisible) {
        this.splashFade = this.reducedInterfaceMotion ? 0 : 1;
        this.harborWater?.refreshStaticReflection?.();
      } else if (!nextVisible) {
        this.splashFade = 1;
        this.clearSplashVeil();
        this.applyThemeBlend(this.darkModeBlend);
      }
      this.accountMenuVisible = nextVisible;
      this.wordmarkTargetAlpha = this.accountMenuVisible ? 0 : 0.9;
    };
    window.addEventListener(
      ACCOUNT_MENU_VISIBILITY_EVENT,
      this.onAccountMenuVisibility,
    );

    // 3D Character Select / Creation stage avatar standing on the dirt landing
    // at the top of the stairs + smooth camera zoom-in.
    this.stageCharAnchor = new BABYLON.TransformNode(
      "menu_stage_character_anchor",
      this.skyDomeScene,
    );
    this.stageCharAnchor.position.copyFrom(MENU_STAGE_CHAR_POS);
    this.stageCharAnchor.scaling.set(
      MENU_STAGE_CHAR_SCALE,
      MENU_STAGE_CHAR_SCALE,
      MENU_STAGE_CHAR_SCALE,
    );
    // Dedicated avatar-only lighting so characters stay bright and legible
    // in front of the backlit sunset without altering hillside/harbor lighting.
    this.stageCharHemiLight = new BABYLON.HemisphericLight(
      "menu_stage_character_hemi",
      new BABYLON.Vector3(0, 1, -0.4),
      this.skyDomeScene,
    );
    this.stageCharHemiLight.intensity = 1.45;
    this.stageCharHemiLight.diffuse = new BABYLON.Color3(1.0, 0.94, 0.88);
    this.stageCharHemiLight.groundColor = new BABYLON.Color3(0.62, 0.56, 0.52);
    this.stageCharHemiLight.specular = new BABYLON.Color3(0.25, 0.22, 0.18);
    this.stageCharHemiLight.includedOnlyMeshes = [];
    this.stageCharHemiLight.setEnabled(false);
    this.stageCharKeyLight = new BABYLON.DirectionalLight(
      "menu_stage_character_key",
      new BABYLON.Vector3(0.42, -0.45, 0.78).normalize(),
      this.skyDomeScene,
    );
    this.stageCharKeyLight.intensity = 1.05;
    this.stageCharKeyLight.diffuse = new BABYLON.Color3(1.0, 0.92, 0.82);
    this.stageCharKeyLight.specular = new BABYLON.Color3(0.32, 0.28, 0.24);
    this.stageCharKeyLight.includedOnlyMeshes = [];
    this.stageCharKeyLight.setEnabled(false);
    this.stageCharRoot = null;
    this.stageCharMeshes = [];
    this.stageCharFade = 0;
    this.stageCharFadeDuration = 0.28;
    this.fadingOutStageChar = null;
    this.stageCharModel = null;
    this.stageCharSelection = null;
    this.stageCharMotionElapsed = 0;
    this.stageCharRuntime = null;
    this.stageCharMotionRuntime = null;
    this.stageCharLoaderPromise = null;
    this.stageCharRevision = 0;
    this.stageCharCurrentId = null;
    this.stageCamZoomTarget = 0;
    this.stageCamZoomBlend = 0;
    this.stageCamZoomPos = new BABYLON.Vector3(9.79, -13.13, 21.45);
    this.stageCamZoomLook = new BABYLON.Vector3(16.65, -13.73, 36.46);
    this.stageCamZoomTargetPos = this.stageCamZoomPos.clone();
    this.stageCamZoomTargetLook = this.stageCamZoomLook.clone();
    this.onCharacterPreviewChange = (event) => {
      const detail = event.detail || getMenuCharacterPreview();
      this.setStageCharacterPreview(detail.character || null, Boolean(detail.zoomed));
    };
    window.addEventListener(
      MENU_CHARACTER_PREVIEW_EVENT,
      this.onCharacterPreviewChange,
    );
    const initialCharPreview = getMenuCharacterPreview();
    if (initialCharPreview?.character || initialCharPreview?.zoomed) {
      this.setStageCharacterPreview(initialCharPreview.character, initialCharPreview.zoomed);
    }

    this.onEntryThemeChange = (event) => {
      const nextTheme = event.detail?.theme || getEntryTheme();
      this.darkModeTarget = nextTheme === "dark" ? 1 : 0;
    };
    window.addEventListener(
      ENTRY_THEME_CHANGE_EVENT,
      this.onEntryThemeChange,
    );

    this.colorSchemeMedia = window.matchMedia?.("(prefers-color-scheme: dark)") || null;
    this.onColorSchemeChange = (event) => {
      if (readStoredEntryTheme()) return;
      this.darkModeTarget = event.matches ? 1 : 0;
    };
    this.colorSchemeMedia?.addEventListener?.("change", this.onColorSchemeChange);

    this.onResize = () => this.resize();
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(canvas.parentElement);
    this.resizeObserver.observe(canvas);
    window.addEventListener("resize", this.onResize);
    window.visualViewport?.addEventListener("resize", this.onResize);
    this.renderLoop = () => this.render();
    this.readinessRevision = 0;
    this.resize();
  }

  applyThemeBlend(t) {
    this.cloudMaterial.setFloat("darkMode", t);
    this.scene.clearColor.r = MENU_BACKGROUND_COLOR.red
      + (MENU_NIGHT_BACKGROUND_COLOR.red - MENU_BACKGROUND_COLOR.red) * t;
    this.scene.clearColor.g = MENU_BACKGROUND_COLOR.green
      + (MENU_NIGHT_BACKGROUND_COLOR.green - MENU_BACKGROUND_COLOR.green) * t;
    this.scene.clearColor.b = MENU_BACKGROUND_COLOR.blue
      + (MENU_NIGHT_BACKGROUND_COLOR.blue - MENU_BACKGROUND_COLOR.blue) * t;

    // Soften the spinning Phoenix emblem into a moody, translucent moonlit
    // watermark at night so the title script reads effortlessly over it.
    const logoR = 1.0 + (0.48 - 1.0) * t;
    const logoG = 1.0 + (0.62 - 1.0) * t;
    const logoB = 1.0 + (0.86 - 1.0) * t;
    this.logoMaterial.diffuseColor.set(logoR, logoG, logoB);
    this.logoMaterial.emissiveColor.set(logoR, logoG, logoB);
    this.logoMaterial.alpha = 1.0 + (0.34 - 1.0) * t;
    this.logoGlow.intensity = 0.2 + (0.08 - 0.2) * t;

    const depthR = 0.16 + (0.03 - 0.16) * t;
    const depthG = 0.3 + (0.06 - 0.3) * t;
    const depthB = 0.5 + (0.16 - 0.5) * t;
    const depthAlpha = 0.24 + (0.09 - 0.24) * t;
    for (const plane of this.logoDepthPlanes) {
      plane.material.diffuseColor.set(depthR, depthG, depthB);
      plane.material.emissiveColor.set(depthR, depthG, depthB);
      plane.material.alpha = depthAlpha;
    }

    // Crisp luminous white wordmark with dark backdrop shadow in night mode;
    // classic black wordmark with no shadow in day mode.
    const wordmarkR = 0.97 * t;
    const wordmarkG = 0.98 * t;
    const wordmarkB = 1.0 * t;
    this.wordmarkMaterial.diffuseColor.set(wordmarkR, wordmarkG, wordmarkB);
    this.wordmarkMaterial.emissiveColor.set(wordmarkR, wordmarkG, wordmarkB);
    this.wordmarkShadowMaterial.alpha =
      (this.wordmarkMaterial.alpha / 0.9) * 0.62 * t;
  }

  resize() {
    this.engine.resize(true);
    const { width, height } = this.canvas.getBoundingClientRect();
    const layout = menuBackgroundLayout(width, height);
    this.camera.orthoLeft = layout.orthoLeft;
    this.camera.orthoRight = layout.orthoRight;
    this.camera.orthoBottom = layout.orthoBottom;
    this.camera.orthoTop = layout.orthoTop;
    this.wordmarkCamera.orthoLeft = layout.orthoLeft;
    this.wordmarkCamera.orthoRight = layout.orthoRight;
    this.wordmarkCamera.orthoBottom = layout.orthoBottom;
    this.wordmarkCamera.orthoTop = layout.orthoTop;
    this.cloudPlane.scaling.set(layout.aspect, 1, 1);
    this.logoRoot.scaling.set(layout.logoSize, layout.logoSize, 1);
    const wordmarkHeight = layout.wordmarkWidth / WORDMARK_ASPECT_RATIO;
    this.wordmarkPlane.scaling.set(
      layout.wordmarkWidth,
      wordmarkHeight,
      1,
    );
    for (const plane of this.wordmarkShadowPlanes) {
      plane.scaling.set(layout.wordmarkWidth, wordmarkHeight, 1);
    }
    this.cloudMaterial.setFloat("aspect", layout.aspect);
  }

  clearSplashVeil() {
    if (this.splashVeilTimer !== null) {
      window.clearTimeout(this.splashVeilTimer);
      this.splashVeilTimer = null;
    }
    if (this.splashVeilCanvas) {
      this.splashVeilCanvas.remove();
      this.splashVeilCanvas = null;
    }
    this.pendingSplashVeil = false;
  }

  captureSplashVeil() {
    this.clearSplashVeil();
    const width = this.canvas.width;
    const height = this.canvas.height;
    if (!width || !height) return;
    const veil = document.createElement("canvas");
    veil.className = "menu-splash-veil";
    veil.width = width;
    veil.height = height;
    const ctx = veil.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(this.canvas, 0, 0, width, height);
    document.body.appendChild(veil);
    // Force initial opacity: 1 style flush so the CSS transition always animates smoothly.
    void veil.offsetWidth;
    this.splashVeilCanvas = veil;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (this.splashVeilCanvas !== veil) return;
        veil.classList.add("is-fading");
      });
    });
    this.splashVeilTimer = window.setTimeout(() => {
      if (this.splashVeilCanvas === veil) {
        this.clearSplashVeil();
      }
    }, 1250);
  }

  applyHarborPlacement({ keepUnfrozen = false } = {}) {
    if (!this.harborRoot) return;
    const { scale, yaw, offsetX, offsetY, offsetZ } = this.harborPlacement;
    this.harborRoot.scaling.set(scale, scale, scale);
    this.harborRoot.rotation.set(0, yaw, 0);
    // Align MFSY's native waterline (y = -2) with the menu ocean surface (y = -165).
    const baseY = MENU_HARBOR_WATER_LEVEL - MENU_HARBOR_NATIVE_WATER_Y * scale + offsetY;
    this.harborRoot.position.set(offsetX, baseY, offsetZ);
    this.harborRoot.computeWorldMatrix(true);
    if (this.harborBundle) {
      for (const root of this.harborBundle.roots) {
        root.unfreezeWorldMatrix();
        root.computeWorldMatrix(true);
        for (const node of root.getDescendants(false)) {
          if (typeof node.unfreezeWorldMatrix === "function") {
            node.unfreezeWorldMatrix();
          }
          if (typeof node.computeWorldMatrix === "function") {
            node.computeWorldMatrix(true);
          }
          if (typeof node.refreshBoundingInfo === "function") {
            node.refreshBoundingInfo(true);
          }
          if (!keepUnfrozen && typeof node.freezeWorldMatrix === "function") {
            node.freezeWorldMatrix();
          }
        }
        if (!keepUnfrozen) {
          root.freezeWorldMatrix();
        }
      }
    }
  }

  computeHarborLocalBounds() {
    if (!this.harborBundle) return null;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let meshCount = 0;
    for (const root of this.harborBundle.roots) {
      if (!root.isEnabled()) continue;
      for (const mesh of root.getChildMeshes(false)) {
        mesh.computeWorldMatrix(true);
        const bb = mesh.getBoundingInfo()?.boundingBox;
        if (!bb) continue;
        const mn = bb.minimum;
        const mx = bb.maximum;
        if (mn.x < minX) minX = mn.x;
        if (mn.y < minY) minY = mn.y;
        if (mn.z < minZ) minZ = mn.z;
        if (mx.x > maxX) maxX = mx.x;
        if (mx.y > maxY) maxY = mx.y;
        if (mx.z > maxZ) maxZ = mx.z;
        meshCount += 1;
      }
    }
    return {
      meshCount,
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
    };
  }

  applyDioramaPlacement() {
    if (!this.dioramaRoot) return;
    const {
      scale,
      yaw,
      pitch = 0,
      roll = 0,
      offsetX,
      offsetY,
      offsetZ,
    } = this.dioramaPlacement;
    this.dioramaRoot.scaling.set(scale, scale, scale);
    this.dioramaRoot.rotation.set(pitch, yaw, roll);
    this.dioramaRoot.position.set(offsetX, offsetY, offsetZ);
    this.dioramaRoot.computeWorldMatrix(true);
  }

  applyShrinePlacement() {
    if (!this.shrineRoot) return;
    const {
      scale,
      yaw,
      pitch = 0,
      roll = 0,
      offsetX,
      offsetY,
      offsetZ,
    } = this.shrinePlacement;
    this.shrineRoot.scaling.set(scale, scale, scale);
    this.shrineRoot.rotation.set(pitch, yaw, roll);
    this.shrineRoot.position.set(offsetX, offsetY, offsetZ);
    this.shrineRoot.computeWorldMatrix(true);
  }

  applyWindSettings() {
    const strength = Math.max(0, Number(this.windSettings?.strength) || 0);
    const flutter = Math.max(0, Number(this.windSettings?.flutter) || 0);
    const groundPlants = Math.max(0, Number(this.windSettings?.groundPlants) || 0);
    // Base strength is normalized around 0.9 so default settings match the
    // tuned gentle breeze while the slider scales smoothly from 0 to 3.
    const strengthRatio = strength / 0.9;
    for (const plugin of this.foliageWindPlugins) {
      plugin.windStrength = plugin.baseWindStrength * strengthRatio;
      plugin.flutterScale = plugin.baseFlutterScale * flutter;
    }
    if (this.plantsWindPlugin) {
      this.plantsWindPlugin.windStrength = groundPlants;
    }
  }

  async loadEnhancedFirTrees(signal) {
    const glbUrl = enhancedFoliageUrl("hazuki-foliage.glb");
    const response = await fetch(glbUrl, { signal });
    if (!response.ok) {
      throw new Error(`Failed to fetch enhanced foliage GLB (${response.status})`);
    }
    const glbBytes = new Uint8Array(await response.arrayBuffer());
    if (signal?.aborted) return;
    const blobUrl = URL.createObjectURL(
      new Blob([glbBytes], { type: "model/gltf-binary" }),
    );
    let container = null;
    try {
      container = await LoadAssetContainerAsync(blobUrl, this.skyDomeScene, {
        pluginExtension: ".glb",
      });
      if (signal?.aborted) return;

      const barkTex = new BABYLON.Texture(
        enhancedFoliageUrl("hazuki_fir_bark.webp"),
        this.skyDomeScene,
        false,
        false,
        BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
      );
      const needleTex = new BABYLON.Texture(
        enhancedFoliageUrl("hazuki_fir_needles.webp"),
        this.skyDomeScene,
        false,
        false,
        BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
      );
      needleTex.hasAlpha = true;

      const barkMat = new BABYLON.StandardMaterial(
        "menu_diorama_fir_bark_mat",
        this.skyDomeScene,
      );
      barkMat.diffuseTexture = barkTex;
      barkMat.emissiveTexture = barkTex;
      barkMat.emissiveColor = new BABYLON.Color3(0.20, 0.16, 0.12);
      barkMat.backFaceCulling = false;
      barkMat.specularColor = BABYLON.Color3.Black();
      barkMat.ambientColor = new BABYLON.Color3(0.60, 0.50, 0.42);

      const needleMat = new BABYLON.StandardMaterial(
        "menu_diorama_fir_needle_mat",
        this.skyDomeScene,
      );
      needleMat.diffuseTexture = needleTex;
      needleMat.emissiveTexture = needleTex;
      // Subtle warm backlit sunset glow through pine needles so the trees read
      // as rich sunlit evergreens instead of flat black silhouettes.
      needleMat.emissiveColor = new BABYLON.Color3(0.36, 0.32, 0.22);
      needleMat.useAlphaFromDiffuseTexture = true;
      needleMat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
      needleMat.alphaCutOff = 0.28;
      needleMat.backFaceCulling = false;
      needleMat.specularColor = BABYLON.Color3.Black();
      needleMat.ambientColor = new BABYLON.Color3(0.76, 0.70, 0.56);

      const leafBarkTex = new BABYLON.Texture(
        enhancedFoliageUrl("hazuki_bark.webp"),
        this.skyDomeScene,
        false,
        false,
        BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
      );
      const leafAtlasTex = new BABYLON.Texture(
        enhancedFoliageUrl("hazuki_foliage_atlas.webp"),
        this.skyDomeScene,
        false,
        false,
        BABYLON.Texture.TRILINEAR_SAMPLINGMODE,
      );
      leafAtlasTex.hasAlpha = true;

      const leafBarkMat = new BABYLON.StandardMaterial(
        "menu_diorama_shrub_bark_mat",
        this.skyDomeScene,
      );
      leafBarkMat.diffuseTexture = leafBarkTex;
      leafBarkMat.emissiveTexture = leafBarkTex;
      leafBarkMat.emissiveColor = new BABYLON.Color3(0.18, 0.15, 0.11);
      leafBarkMat.backFaceCulling = false;
      leafBarkMat.specularColor = BABYLON.Color3.Black();
      leafBarkMat.ambientColor = new BABYLON.Color3(0.58, 0.48, 0.40);

      const leafMat = new BABYLON.StandardMaterial(
        "menu_diorama_shrub_leaf_mat",
        this.skyDomeScene,
      );
      leafMat.diffuseTexture = leafAtlasTex;
      leafMat.emissiveTexture = leafAtlasTex;
      leafMat.emissiveColor = new BABYLON.Color3(0.30, 0.27, 0.18);
      leafMat.useAlphaFromDiffuseTexture = true;
      leafMat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
      leafMat.alphaCutOff = 0.35;
      leafMat.backFaceCulling = false;
      leafMat.specularColor = BABYLON.Color3.Black();
      leafMat.ambientColor = new BABYLON.Color3(0.72, 0.66, 0.52);

      const materialByKey = {
        hazuki_fir_bark: barkMat,
        hazuki_fir_needles: needleMat,
        hazuki_bark: leafBarkMat,
        hazuki_leaves: leafMat,
      };

      // Attach gentle GPU breeze sway to trunks/bark (zero flutter so branches
      // stay locked to trunks) and needles/leaves (same sway + subtle flutter).
      this.foliageWindPlugins.push(
        new MenuFoliageWindPlugin(barkMat, { windStrength: 0.9, flutterScale: 0.0 }),
        new MenuFoliageWindPlugin(needleMat, { windStrength: 0.9, flutterScale: 1.0 }),
        new MenuFoliageWindPlugin(leafBarkMat, { windStrength: 1.15, flutterScale: 0.25 }),
        new MenuFoliageWindPlugin(leafMat, { windStrength: 1.15, flutterScale: 1.35 }),
      );
      this.applyWindSettings();

      this.dioramaFirResources.push(
        barkTex,
        needleTex,
        barkMat,
        needleMat,
        leafBarkTex,
        leafAtlasTex,
        leafBarkMat,
        leafMat,
      );

      // Extract the requested fir/pine and shrub/mound bush templates.
      const neededTemplates = new Set(MENU_ENHANCED_FIR_TREES.map((s) => s.template));
      const templates = new Map();
      for (const mesh of container.meshes) {
        if (!mesh || mesh.name === "__root__" || mesh.getTotalVertices() === 0) continue;
        const templateName = mesh.parent && mesh.parent.name !== "__root__"
          ? mesh.parent.name
          : mesh.name.replace(/_primitive\d+$/, "");
        if (!neededTemplates.has(templateName)) continue;
        const rawMatName = (mesh.material?.name || "").replace(/\.\d+$/, "");
        const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
        const normals = mesh.getVerticesData(BABYLON.VertexBuffer.NormalKind);
        const uvs = mesh.getVerticesData(BABYLON.VertexBuffer.UVKind);
        const colors = mesh.getVerticesData(BABYLON.VertexBuffer.ColorKind);
        const indices = mesh.getIndices();
        if (!positions || !indices) continue;

        const lhPos = new Float32Array(positions.length);
        const lhNrm = new Float32Array(positions.length);
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < positions.length; i += 3) {
          lhPos[i] = -positions[i];
          lhPos[i + 1] = positions[i + 1];
          lhPos[i + 2] = positions[i + 2];
          if (positions[i] < minX) minX = positions[i];
          if (positions[i] > maxX) maxX = positions[i];
          if (positions[i + 1] < minY) minY = positions[i + 1];
          if (positions[i + 1] > maxY) maxY = positions[i + 1];
          if (normals) {
            lhNrm[i] = -normals[i];
            lhNrm[i + 1] = normals[i + 1];
            lhNrm[i + 2] = normals[i + 2];
          } else {
            lhNrm[i + 1] = 1;
          }
        }
        if (!templates.has(templateName)) {
          templates.set(templateName, {
            parts: [],
            minX: Infinity,
            maxX: -Infinity,
            minY: Infinity,
            maxY: -Infinity,
          });
        }
        const entry = templates.get(templateName);
        entry.minX = Math.min(entry.minX, minX);
        entry.maxX = Math.max(entry.maxX, maxX);
        entry.minY = Math.min(entry.minY, minY);
        entry.maxY = Math.max(entry.maxY, maxY);
        const matKey = materialByKey[rawMatName]
          ? rawMatName
          : (templateName.startsWith("fir_")
            ? (rawMatName.includes("bark") ? "hazuki_fir_bark" : "hazuki_fir_needles")
            : (rawMatName.includes("bark") ? "hazuki_bark" : "hazuki_leaves"));
        entry.parts.push({
          matKey,
          positions: lhPos,
          normals: lhNrm,
          uvs: uvs ? new Float32Array(uvs) : null,
          colors: colors ? new Float32Array(colors) : null,
          indices: new Uint32Array(indices),
        });
      }

      MENU_ENHANCED_FIR_TREES.forEach((spec, idx) => {
        const entry = templates.get(spec.template) || templates.get("fir_tall_a");
        if (!entry) return;
        const nativeWidth = Math.max(0.1, entry.maxX - entry.minX);
        const nativeHeight = Math.max(0.1, entry.maxY - entry.minY);
        const scaleXZ = spec.width / nativeWidth;
        const scaleY = spec.height / nativeHeight;
        const treeNode = new BABYLON.TransformNode(
          `menu_diorama_fir_${idx}`,
          this.skyDomeScene,
        );
        treeNode.parent = this.dioramaRoot;
        // Match Babylon __root__ coordinate mapping (-gx, gy, gz).
        treeNode.position.set(
          -spec.gx,
          spec.baseY - entry.minY * scaleY,
          spec.gz,
        );
        treeNode.rotation.set(0, spec.rotY, 0);
        treeNode.scaling.set(scaleXZ, scaleY, scaleXZ);
        this.dioramaFirResources.push(treeNode);

        entry.parts.forEach((part, partIdx) => {
          const mesh = new BABYLON.Mesh(
            `menu_diorama_fir_${idx}_p${partIdx}`,
            this.skyDomeScene,
          );
          const vd = new BABYLON.VertexData();
          vd.positions = part.positions;
          vd.normals = part.normals;
          if (part.uvs) vd.uvs = part.uvs;
          if (part.colors) vd.colors = part.colors;
          vd.indices = part.indices;
          vd.applyToMesh(mesh, false);
          mesh.material = materialByKey[part.matKey] || needleMat;
          mesh.parent = treeNode;
          mesh.isPickable = false;
          this.foregroundShadowGenerator?.addShadowCaster(mesh, false);
          this.dioramaFirResources.push(mesh);
        });
      });
    } finally {
      container?.dispose();
      URL.revokeObjectURL(blobUrl);
    }
  }

  async loadDioramaOverlook(signal) {
    await import("@babylonjs/loaders/glTF/index.js");
    if (signal?.aborted) return;
    const result = await BABYLON.SceneLoader.ImportMeshAsync(
      "",
      "",
      dioramaForestUrl,
      this.skyDomeScene,
      undefined,
      ".glb",
    );
    if (signal?.aborted) {
      for (const mesh of result.meshes) mesh.dispose();
      return;
    }
    this.dioramaMeshes = result.meshes;
    let dirtMat = null;
    let rockMat = null;
    for (const mesh of result.meshes) {
      mesh.isPickable = false;
      if (!mesh.parent) {
        mesh.parent = this.dioramaRoot;
      }
      const mat = mesh.material;
      const matName = mat?.name || "";
      if (/^dirt$/i.test(matName) && !dirtMat) {
        dirtMat = mat;
      } else if (/^rock$/i.test(matName) && !rockMat) {
        rockMat = mat;
      }
      // Hide old diorama pine branches and strip old pine tree trunks while
      // preserving the wooden split-rail fence and ground logs.
      if (/^branshes$/i.test(matName)) {
        mesh.setEnabled(false);
        continue;
      }
      if (/^pasted__trunk$/i.test(matName)) {
        stripOldPineTrunksFromMesh(mesh);
        this.foregroundShadowGenerator?.addShadowCaster(mesh, false);
      }
      if (/^(grass|dirt|rock|roadtrim|bricks|mossbricks)$/i.test(matName)) {
        mesh.receiveShadows = true;
      }
      if (mat) {
        if ("metallic" in mat) {
          mat.metallic = 0;
        }
        if ("roughness" in mat) {
          mat.roughness = Math.max(mat.roughness ?? 0.85, 0.85);
        }
        if ("ambientColor" in mat) {
          mat.ambientColor = new BABYLON.Color3(0.45, 0.36, 0.30);
        }
        if (
          mat.transparencyMode === BABYLON.Material.MATERIAL_ALPHABLEND
          && /plant/i.test(matName)
        ) {
          mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATESTANDBLEND;
          mat.alphaCutOff = 0.35;
        }
        if (/plant/i.test(matName)) {
          if ("albedoTexture" in mat && mat.albedoTexture && "emissiveTexture" in mat) {
            mat.emissiveTexture = mat.albedoTexture;
            mat.emissiveColor = new BABYLON.Color3(0.22, 0.19, 0.12);
          }
          if (!this.plantsWindPlugin) {
            this.plantsWindPlugin = new MenuDioramaPlantsWindPlugin(mat, {
              windStrength: this.windSettings?.groundPlants ?? 1.0,
            });
          }
        }
      }
    }
    this.buildShrineWalkwayExtension(dirtMat, rockMat);
    await this.loadEnhancedFirTrees(signal);
    if (signal?.aborted) return;
    this.applyDioramaPlacement();
    this.dioramaRoot.setEnabled(true);
  }

  buildShrineWalkwayExtension(dirtMat, rockMat) {
    if (!dirtMat || !this.dioramaRoot) return;
    // Extend the hillside dirt ground under the shrine and slightly out in
    // front of it as a narrow overlook walkway, with a sloped rock bluff
    // underneath so it blends naturally into the cliff edge.
    // Coordinates are in diorama glTF space (gx, gy, gz) mapped to (-gx, gy, gz).
    const stations = [
      { gz: -12.9, inX: 1.55, inY: 9.02, outX: 7.40, outY: 8.84, botX: 8.20, botY: 3.8 },
      { gz: -11.3, inX: 1.85, inY: 9.02, outX: 7.85, outY: 8.84, botX: 8.65, botY: 3.6 },
      { gz: -9.7, inX: 2.25, inY: 8.98, outX: 8.15, outY: 8.82, botX: 8.95, botY: 3.6 },
      { gz: -8.1, inX: 2.65, inY: 8.94, outX: 7.95, outY: 8.82, botX: 8.75, botY: 3.8 },
      { gz: -6.8, inX: 3.25, inY: 8.92, outX: 6.45, outY: 8.84, botX: 7.20, botY: 4.3 },
      { gz: -5.9, inX: 3.60, inY: 8.90, outX: 5.05, outY: 8.86, botX: 5.75, botY: 4.9 },
    ];

    const dirtPos = [];
    const dirtUvs = [];
    const dirtIdx = [];
    const dirtUvScale = 0.43;
    for (let i = 0; i < stations.length; i += 1) {
      const s = stations[i];
      dirtPos.push(-s.inX, s.inY, s.gz);
      dirtUvs.push(s.inX * dirtUvScale, s.gz * dirtUvScale);
      dirtPos.push(-s.outX, s.outY, s.gz);
      dirtUvs.push(s.outX * dirtUvScale, s.gz * dirtUvScale);
      if (i < stations.length - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        dirtIdx.push(a, c, b, b, c, d);
      }
    }
    const dirtNormals = [];
    BABYLON.VertexData.ComputeNormals(dirtPos, dirtIdx, dirtNormals);
    const walkwayMesh = new BABYLON.Mesh("menu_shrine_walkway_dirt", this.skyDomeScene);
    const dirtVd = new BABYLON.VertexData();
    dirtVd.positions = dirtPos;
    dirtVd.normals = dirtNormals;
    dirtVd.uvs = dirtUvs;
    dirtVd.indices = dirtIdx;
    dirtVd.applyToMesh(walkwayMesh, false);
    walkwayMesh.material = dirtMat;
    walkwayMesh.parent = this.dioramaRoot;
    walkwayMesh.isPickable = false;
    walkwayMesh.receiveShadows = true;
    this.dioramaFirResources.push(walkwayMesh);

    if (rockMat) {
      const rockPos = [];
      const rockUvs = [];
      const rockIdx = [];
      const rockUvScale = 0.17;
      for (let i = 0; i < stations.length; i += 1) {
        const s = stations[i];
        rockPos.push(-s.outX, s.outY, s.gz);
        rockUvs.push(s.gz * rockUvScale, s.outY * rockUvScale);
        rockPos.push(-s.botX, s.botY, s.gz);
        rockUvs.push(s.gz * rockUvScale, s.botY * rockUvScale);
        if (i < stations.length - 1) {
          const a = i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          rockIdx.push(a, c, b, b, c, d);
        }
      }
      const rockNormals = [];
      BABYLON.VertexData.ComputeNormals(rockPos, rockIdx, rockNormals);
      const skirtMesh = new BABYLON.Mesh("menu_shrine_walkway_rock", this.skyDomeScene);
      const rockVd = new BABYLON.VertexData();
      rockVd.positions = rockPos;
      rockVd.normals = rockNormals;
      rockVd.uvs = rockUvs;
      rockVd.indices = rockIdx;
      rockVd.applyToMesh(skirtMesh, false);
      skirtMesh.material = rockMat;
      skirtMesh.parent = this.dioramaRoot;
      skirtMesh.isPickable = false;
      skirtMesh.receiveShadows = true;
      this.dioramaFirResources.push(skirtMesh);
    }
  }

  applyMountainPlacement() {
    if (!this.mountainRoot) return;
    const { scale, yaw, offsetX, offsetY, offsetZ } = this.mountainPlacement;
    this.mountainRoot.position.set(offsetX, offsetY, offsetZ);
    this.mountainRoot.rotation.set(0, yaw, 0);
    // Slightly gentler vertical ratio so the coastal ridge feels broad and natural.
    this.mountainRoot.scaling.set(scale, scale * 0.72, scale);
    this.mountainRoot.computeWorldMatrix(true);
  }

  async loadDistantMountain(signal) {
    await import("@babylonjs/loaders/glTF/index.js");
    if (signal?.aborted) return;
    const result = await BABYLON.SceneLoader.ImportMeshAsync(
      "",
      "",
      distantMountainUrl,
      this.skyDomeScene,
      undefined,
      ".glb",
    );
    if (signal?.aborted) {
      for (const mesh of result.meshes) mesh.dispose();
      return;
    }
    this.mountainMeshes = [...result.meshes];
    const tunedMountainMats = new Set();
    const topLevelRoots = [];
    for (const mesh of result.meshes) {
      mesh.isPickable = false;
      if (!mesh.parent) {
        mesh.parent = this.mountainRoot;
        topLevelRoots.push(mesh);
      }
      const mat = mesh.material;
      if (mat && !tunedMountainMats.has(mat)) {
        tunedMountainMats.add(mat);
        if ("metallic" in mat) mat.metallic = 0;
        if ("roughness" in mat) mat.roughness = Math.max(mat.roughness ?? 0.9, 0.94);
        // Cool and slightly desaturate the warm brown rock albedo so the
        // mountains match the harbor's dusk stone palette instead of turning sepia.
        if ("albedoColor" in mat) {
          mat.albedoColor = new BABYLON.Color3(0.64, 0.72, 0.86);
        }
        if ("ambientColor" in mat) {
          mat.ambientColor = new BABYLON.Color3(0.32, 0.36, 0.48);
        }
        if ("emissiveColor" in mat) {
          mat.emissiveColor = new BABYLON.Color3(0.03, 0.038, 0.055);
        }
      }
    }
    // Second coastal mountain instance on the left horizon (reuses the same
    // geometry and material with zero extra download).
    for (const rootMesh of topLevelRoots) {
      const cloned = rootMesh.clone(`${rootMesh.name}_mtn2`, this.mountain2Root);
      if (cloned) {
        cloned.isPickable = false;
        this.mountainMeshes.push(cloned);
        for (const child of cloned.getChildMeshes(false)) {
          child.isPickable = false;
          this.mountainMeshes.push(child);
        }
      }
    }
    if (this.mountain2Root) {
      const m2 = MENU_MOUNTAIN_2_PLACEMENT;
      this.mountain2Root.position.set(m2.offsetX, m2.offsetY, m2.offsetZ);
      this.mountain2Root.rotation.set(0, m2.yaw, 0);
      this.mountain2Root.scaling.set(m2.scale, m2.scale * 0.72, m2.scale);
      this.mountain2Root.computeWorldMatrix(true);
      this.mountain2Root.setEnabled(true);
    }
    // Route both mountains through the harbor's cool-dusk / raking-sun light rig
    // so they share the exact same color temperature as the harbor buildings.
    const mountainDrawable = this.mountainMeshes.filter((m) => m.getTotalVertices() > 0);
    if (mountainDrawable.length > 0) {
      this.harborBuildingHemiLight.includedOnlyMeshes = [
        ...this.harborBuildingHemiLight.includedOnlyMeshes,
        ...mountainDrawable,
      ];
      this.harborBuildingSunLight.includedOnlyMeshes = [
        ...this.harborBuildingSunLight.includedOnlyMeshes,
        ...mountainDrawable,
      ];
      this.harborHemiLight.excludedMeshes = [
        ...this.harborHemiLight.excludedMeshes,
        ...mountainDrawable,
      ];
      this.harborSunLight.excludedMeshes = [
        ...this.harborSunLight.excludedMeshes,
        ...mountainDrawable,
      ];
    }
    this.applyMountainPlacement();
    this.mountainRoot.setEnabled(true);
  }

  applyShipPlacement() {
    if (!this.shipRoot) return;
    const { scale, yaw, offsetX, offsetY, offsetZ } = this.shipPlacement;
    this.shipRoot.position.set(offsetX, offsetY, offsetZ);
    this.shipRoot.rotation.set(0, yaw, 0);
    this.shipRoot.scaling.set(scale, scale, scale);
    this.shipRoot.computeWorldMatrix(true);
  }

  async loadShrine(signal) {
    await import("@babylonjs/loaders/glTF/index.js");
    if (signal?.aborted) return;
    const result = await BABYLON.SceneLoader.ImportMeshAsync(
      "",
      "",
      asianSmallShrineUrl,
      this.skyDomeScene,
      undefined,
      ".glb",
    );
    if (signal?.aborted) {
      for (const mesh of result.meshes) mesh.dispose();
      return;
    }
    this.shrineMeshes = result.meshes;
    const tunedMats = new Set();
    for (const mesh of result.meshes) {
      mesh.isPickable = false;
      if (!mesh.parent) {
        mesh.parent = this.shrineRoot;
      }
      if (mesh.getTotalVertices() > 0) {
        mesh.receiveShadows = true;
        this.foregroundShadowGenerator?.addShadowCaster(mesh, false);
      }
      const mat = mesh.material;
      if (mat && !tunedMats.has(mat)) {
        tunedMats.add(mat);
        if ("metallic" in mat) mat.metallic = Math.min(mat.metallic ?? 0.15, 0.15);
        if ("roughness" in mat) mat.roughness = Math.max(mat.roughness ?? 0.78, 0.78);
        if ("ambientColor" in mat) {
          mat.ambientColor = new BABYLON.Color3(0.42, 0.36, 0.30);
        }
        // Gentle warm sunset fill so backlit wood, stone, and roof details read
        // cleanly against the bright horizon without looking self-lit.
        if ("albedoTexture" in mat && mat.albedoTexture && "emissiveTexture" in mat && !mat.emissiveTexture) {
          mat.emissiveTexture = mat.albedoTexture;
          mat.emissiveColor = new BABYLON.Color3(0.18, 0.15, 0.12);
        } else if ("emissiveColor" in mat) {
          const base = mat.albedoColor || mat.diffuseColor || new BABYLON.Color3(0.45, 0.42, 0.38);
          mat.emissiveColor = new BABYLON.Color3(
            base.r * 0.18,
            base.g * 0.15,
            base.b * 0.12,
          );
        }
      }
    }
    this.applyShrinePlacement();
    this.shrineRoot.setEnabled(true);
  }

  async loadMilitaryShip(signal) {
    await import("@babylonjs/loaders/glTF/index.js");
    if (signal?.aborted) return;
    const result = await BABYLON.SceneLoader.ImportMeshAsync(
      "",
      "",
      ussObrienUrl,
      this.skyDomeScene,
      undefined,
      ".glb",
    );
    if (signal?.aborted) {
      for (const mesh of result.meshes) mesh.dispose();
      return;
    }
    this.shipMeshes = result.meshes;
    for (const mesh of result.meshes) {
      mesh.isPickable = false;
      mesh.metadata = { ...(mesh.metadata || {}), dynamicWorldGeometry: true };
      if (!mesh.parent) {
        mesh.parent = this.shipRoot;
      }
      const mat = mesh.material;
      if (mat) {
        if ("metallic" in mat) mat.metallic = Math.min(mat.metallic ?? 0.14, 0.14);
        if ("roughness" in mat) mat.roughness = Math.max(mat.roughness ?? 0.68, 0.68);
        if ("ambientColor" in mat) {
          mat.ambientColor = new BABYLON.Color3(0.75, 0.68, 0.62);
        }
        // Subtle warm sunset sky-fill so the backlit destroyer hull, bridge,
        // and 975 markings stay legible under ACES filmic tone mapping.
        if ("albedoTexture" in mat && mat.albedoTexture && "emissiveTexture" in mat) {
          mat.emissiveTexture = mat.albedoTexture;
          mat.emissiveColor = new BABYLON.Color3(0.90, 0.86, 0.80);
        } else if ("emissiveColor" in mat) {
          const base = mat.albedoColor || mat.diffuseColor || new BABYLON.Color3(0.55, 0.55, 0.58);
          mat.emissiveColor = new BABYLON.Color3(
            base.r * 0.75,
            base.g * 0.72,
            base.b * 0.68,
          );
        }
      }
    }
    this.applyShipPlacement();
    this.shipRoot.setEnabled(true);
    this.harborWater?.setReflectionMeshes?.(
      this.shipMeshes.filter((m) => m.getTotalVertices() > 0),
    );
  }

  async loadHarborScenery() {
    const signal = this.harborAbortController?.signal;
    setMenuHarborLoadState({
      ready: false,
      failed: false,
      progress: 0.02,
      status: "Loading Yokosuka Harbor manifest...",
    });
    try {
      const manifestUrl = menuHarborBundleUrl("world.json");
      const binaryUrl = menuHarborBundleUrl("world.bin");
      const manifestBytes = await fetchBinaryWithProgress(manifestUrl, {
        signal,
        onProgress: (p) => {
          setMenuHarborLoadState({
            progress: 0.02 + p * 0.06,
            status: "Loading Yokosuka Harbor manifest...",
          });
        },
      });
      if (signal?.aborted) return;
      const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
      if (manifest.schema !== SCENERY_BUNDLE_SCHEMA) {
        throw new Error("Unsupported menu harbor scenery schema");
      }

      const binaryBytes = await fetchBinaryWithProgress(binaryUrl, {
        signal,
        onProgress: (p) => {
          setMenuHarborLoadState({
            progress: 0.08 + p * 0.56,
            status: "Streaming Yokosuka Harbor scenery...",
          });
        },
      });
      if (signal?.aborted) return;

      setMenuHarborLoadState({
        progress: 0.68,
        status: "Building Yokosuka Harbor 3D scene...",
      });
      const bundle = await loadSceneryBundle(
        this.skyDomeScene,
        manifest,
        binaryBytes,
        { signal },
      );
      if (signal?.aborted) {
        bundle.dispose();
        return;
      }
      this.harborBundle = bundle;

      const harborLitMeshes = [];
      const tunedHarborMats = new Set();

      for (const root of bundle.roots) {
        const modelName = (root.metadata?.model || root.name || "").toUpperCase();
        const enabled = !MENU_HARBOR_HIDDEN_LAYERS.has(modelName);
        root.setEnabled(enabled);
        // Hide the distant low-res boxy rocky cliff and strip the old 975
        // military ship + foreground crane before parenting to harborRoot.
        if (enabled && (modelName === "S2_MFSY_MAP03.MT5" || modelName === "S2_MFSY_MAP13.MT5")) {
          for (const mesh of root.getChildMeshes(false)) {
            const texId = mesh.metadata?.mt5TextureId;
            if (modelName === "S2_MFSY_MAP03.MT5" && texId && MENU_HARBOR_HIDDEN_CLIFF_TEXTURES.has(texId)) {
              mesh.setEnabled(false);
              continue;
            }
            stripOldMilitaryShipAndCraneFromMesh(mesh);
          }
        }
        root.parent = this.harborRoot;
        if (!enabled) continue;
        // Make the nighttime lit-window / harbor-lamp overlay self-illuminated
        // so interior windows glow warmly from inside even on shadowed walls.
        if (modelName === "S2_MFSY_MAP13.MT5") {
          for (const mesh of root.getChildMeshes(false)) {
            if (!mesh.isEnabled(false)) continue;
            const mat = mesh.material;
            if (!mat) continue;
            if ("emissiveTexture" in mat && !mat.emissiveTexture && mat.diffuseTexture) {
              mat.emissiveTexture = mat.diffuseTexture;
            }
            if ("emissiveColor" in mat) {
              mat.emissiveColor = new BABYLON.Color3(1.55, 1.12, 0.58);
            }
          }
          continue;
        }
        const isHarborGroundLayer = modelName === "S2_MFSY_MAP04.MT5" || modelName === "S2_MFSY_MAP10.MT5";
        for (const mesh of root.getChildMeshes(false)) {
          if (!mesh.isEnabled(false) || mesh.getTotalVertices() === 0) continue;
          harborLitMeshes.push(mesh);
          const mat = mesh.material;
          if (mat && !tunedHarborMats.has(mat)) {
            tunedHarborMats.add(mat);
            if (isHarborGroundLayer) {
              // Keep horizontal concrete dock/yard surfaces matte and grounded
              // so they don't blow out under the sky fill light.
              if ("diffuseColor" in mat) {
                mat.diffuseColor = new BABYLON.Color3(0.62, 0.60, 0.58);
              }
              if ("emissiveColor" in mat) {
                mat.emissiveColor = new BABYLON.Color3(0.04, 0.04, 0.045);
              }
              if ("ambientColor" in mat) {
                mat.ambientColor = new BABYLON.Color3(0.34, 0.34, 0.36);
              }
              if ("specularColor" in mat) {
                mat.specularColor = new BABYLON.Color3(0.05, 0.04, 0.02);
              }
              if ("specularPower" in mat) {
                mat.specularPower = 64;
              }
              continue;
            }
            // Keep twoSidedLighting enabled (Dreamcast MT5 building normals rely
            // on it so camera-facing walls don't crush to black) and lift the
            // diffuse/emissive floor so buildings stay bright and legible.
            if ("emissiveColor" in mat) {
              mat.emissiveColor = new BABYLON.Color3(0.16, 0.14, 0.12);
            }
            if ("ambientColor" in mat) {
              mat.ambientColor = new BABYLON.Color3(0.55, 0.52, 0.50);
            }
            // Broad grazing sunset sheen so flat horizontal rooftops catch warm
            // golden light from the low sunset sun without blowing out to white.
            if ("specularColor" in mat) {
              mat.specularColor = new BABYLON.Color3(0.58, 0.40, 0.22);
            }
            if ("specularPower" in mat) {
              mat.specularPower = 11;
            }
          }
        }
      }
      // Spawn animated dock forklift stacking crates on the waterfront apron.
      this.harborForkliftActivity = createHarborForkliftActivity(
        this.skyDomeScene,
        this.harborRoot,
      );
      for (const mesh of this.harborForkliftActivity.meshes || []) {
        mesh.metadata = { ...(mesh.metadata || {}), dynamicWorldGeometry: true };
        for (let node = mesh.parent; node && node !== this.harborRoot; node = node.parent) {
          node.metadata = { ...(node.metadata || {}), dynamicWorldGeometry: true };
        }
      }
      const allHarborLitMeshes = [
        ...harborLitMeshes,
        ...this.harborForkliftActivity.meshes,
      ];
      if (allHarborLitMeshes.length > 0) {
        this.harborBuildingHemiLight.includedOnlyMeshes = allHarborLitMeshes;
        this.harborBuildingSunLight.includedOnlyMeshes = allHarborLitMeshes;
        this.harborHemiLight.excludedMeshes = allHarborLitMeshes;
        this.harborSunLight.excludedMeshes = allHarborLitMeshes;
      }
      this.harborStaticReflectionMeshes = harborLitMeshes;
      this.applyHarborPlacement();
      this.harborRoot.setEnabled(true);
      const harborShadowMap = this.harborShadowGenerator?.getShadowMap();
      if (harborShadowMap) {
        harborShadowMap.resetRefreshCounter();
      }

      setMenuHarborLoadState({
        progress: 0.78,
        status: "Loading hillside overlook...",
      });
      await this.loadDioramaOverlook(signal);
      if (signal?.aborted) return;

      setMenuHarborLoadState({
        progress: 0.82,
        status: "Loading roadside shrine...",
      });
      await this.loadShrine(signal);
      if (signal?.aborted) return;

      setMenuHarborLoadState({
        progress: 0.85,
        status: "Loading distant mountain...",
      });
      await this.loadDistantMountain(signal);
      if (signal?.aborted) return;
      this.harborWater?.setStaticReflectionMeshes?.([
        ...this.harborStaticReflectionMeshes,
        ...this.mountainMeshes.filter((m) => m.getTotalVertices() > 0),
      ]);

      setMenuHarborLoadState({
        progress: 0.90,
        status: "Loading USS O'Brien...",
      });
      await this.loadMilitaryShip(signal);
      if (signal?.aborted) return;

      setMenuHarborLoadState({
        progress: 0.92,
        status: "Compiling harbor shaders and textures...",
      });
      await this.skyDomeScene.whenReadyAsync(true);
      if (signal?.aborted) return;
      // Render one warm frame so every texture and shader is resident before reveal.
      this.skyDome.metadata?.atmosphericSky?.setTime(this.elapsedSeconds * 12.0);
      this.harborWater?.update(this.elapsedSeconds);
      this.skyDomeScene.render();

      // Freeze static menu world transforms (leaving animated dock forklift & ship dynamic),
      // freeze static/wind-plugin materials once their textures are ready, and install
      // the active-mesh candidate cache.
      const staticMenuRoots = [
        ...(this.harborBundle?.roots || []),
        this.mountainRoot,
        this.mountain2Root,
        this.shrineRoot,
        this.dioramaRoot,
      ].filter(Boolean);
      freezeSceneRoots(staticMenuRoots);
      freezeStaticWorldMaterials(
        this.skyDomeScene,
        [...staticMenuRoots, this.shipRoot].filter(Boolean),
        { allowAllStandardAndPbr: true, deferUnready: true },
      );
      installStaticRenderDispatch(this.skyDomeScene);
      this.skyCandidateCache?.dispose();
      this.skyCandidateCache = new ActiveMeshCandidateCache(this.skyDomeScene, {
        mainCamera: this.skyDomeCamera,
        frustumPad: 32,
        nearRadius: 36,
      });

      setMenuHarborLoadState({
        ready: true,
        failed: false,
        progress: 1,
        status: "Yokosuka Harbor ready",
      });
    } catch (error) {
      if (signal?.aborted) return;
      console.error("[MenuBackgroundScene] Failed to load 3D Yokosuka Harbor:", error);
      setMenuHarborLoadState({
        ready: true,
        failed: true,
        progress: 1,
        status: "Yokosuka Harbor unavailable",
      });
    }
  }

  start() {
    this.engine.runRenderLoop(this.renderLoop);
    void this.loadHarborScenery();
    const revision = ++this.readinessRevision;
    void Promise.all([
      this.scene.whenReadyAsync(),
      this.wordmarkScene.whenReadyAsync(),
      this.skyDomeScene.whenReadyAsync(),
    ]).then(() => {
      if (revision !== this.readinessRevision) return;
      window.requestAnimationFrame(() => {
        if (revision !== this.readinessRevision) return;
        document.body.classList.add("menu-scene-ready");
      });
    });
  }

  render() {
    const now = performance.now();
    const frameSeconds = Math.min(100, now - this.previousTime) / 1000;
    // The slow cloud drift and phoenix rotation are part of the game scene,
    // not navigational UI motion. Keep that ambient world alive while still
    // honoring reduced motion for the account-interface fade below.
    this.elapsedSeconds += frameSeconds;
    this.previousTime = now;
    const alphaDifference =
      this.wordmarkTargetAlpha - this.wordmarkMaterial.alpha;
    const alphaStep = this.reducedInterfaceMotion
      ? Math.abs(alphaDifference)
      : (0.9 / ACCOUNT_MENU_FADE_SECONDS) * frameSeconds;
    this.wordmarkMaterial.alpha += Math.sign(alphaDifference)
      * Math.min(Math.abs(alphaDifference), alphaStep);
    this.wordmarkShadowMaterial.alpha =
      (this.wordmarkMaterial.alpha / 0.9) * 0.62 * this.darkModeBlend;

    const themeDifference = this.darkModeTarget - this.darkModeBlend;
    if (Math.abs(themeDifference) > 1e-4) {
      const themeStep = this.reducedInterfaceMotion
        ? Math.abs(themeDifference)
        : (1 / THEME_TRANSITION_SECONDS) * frameSeconds;
      this.darkModeBlend += Math.sign(themeDifference)
        * Math.min(Math.abs(themeDifference), themeStep);
      this.applyThemeBlend(this.darkModeBlend);
    }

    // Warm up the sunset sky and harbor ocean shaders during the first splash
    // frame so transitioning to the menu has zero compile stutter.
    if (!this.skyDomeWarmedUp && !this.accountMenuVisible) {
      this.skyDomeWarmedUp = true;
      this.skyDome.metadata?.atmosphericSky?.setTime(this.elapsedSeconds * 12.0);
      this.harborWater?.update(this.elapsedSeconds);
      this.skyDomeScene.render();
    }

    if (this.accountMenuVisible) {
      const windSpeed = Math.max(0, Number(this.windSettings?.speed) || 0);
      if (!this.reducedInterfaceMotion) {
        this.windElapsedSeconds += frameSeconds * windSpeed;
      }
      const windTime = this.reducedInterfaceMotion ? 0 : this.windElapsedSeconds;
      for (const plugin of this.foliageWindPlugins) {
        plugin.time = windTime;
      }
      if (this.plantsWindPlugin) {
        this.plantsWindPlugin.time = windTime;
      }
      // Subtle heavy-destroyer swell: slow roll/list, gentle pitch, and tiny heave.
      if (this.shipRoot?.isEnabled()) {
        if (this.reducedInterfaceMotion) {
          this.shipRoot.rotation.set(0, this.shipPlacement.yaw, 0);
          this.shipRoot.position.y = this.shipPlacement.offsetY;
        } else {
          const t = this.elapsedSeconds;
          const roll = Math.sin(t * 0.42) * 0.008 + Math.sin(t * 0.71 + 1.2) * 0.003;
          const pitch = Math.sin(t * 0.31 + 0.7) * 0.003;
          const heave = Math.sin(t * 0.52 + 0.4) * 0.16;
          this.shipRoot.rotation.set(pitch, this.shipPlacement.yaw, roll);
          this.shipRoot.position.y = this.shipPlacement.offsetY + heave;
        }
      }
      if (this.harborForkliftActivity) {
        this.harborForkliftActivity.update(
          this.reducedInterfaceMotion ? 0 : frameSeconds,
          this.elapsedSeconds,
        );
      }
      this.updateStageCharacterAndCamera(frameSeconds);
      this.skyDome.metadata?.atmosphericSky?.setTime(this.elapsedSeconds * 12.0);
      this.harborWater?.update(this.elapsedSeconds);
      this.skyDomeScene.render();

      // Smooth 1.15-second live GPU crossfade: keep the spinning Phoenix logo
      // and drifting clouds fading smoothly over the live 3D harbor scene.
      if (this.splashFade > 0) {
        const fadeStep = this.reducedInterfaceMotion
          ? this.splashFade
          : frameSeconds / 1.15;
        this.splashFade = Math.max(0, this.splashFade - fadeStep);
        const s = this.splashFade;
        const alpha = s * s * (3 - 2 * s);
        if (alpha > 0.002) {
          const t = this.darkModeBlend;
          const baseLogoAlpha = 1.0 + (0.34 - 1.0) * t;
          const baseDepthAlpha = 0.24 + (0.09 - 0.24) * t;
          this.scene.autoClear = false;
          this.scene.autoClearDepthAndStencil = true;
          this.cloudMaterial.setFloat("time", this.elapsedSeconds);
          this.cloudMaterial.setFloat("opacity", alpha);
          this.logoMaterial.alpha = baseLogoAlpha * alpha;
          this.logoGlow.intensity = (0.2 + (0.08 - 0.2) * t) * alpha;
          for (const plane of this.logoDepthPlanes) {
            plane.material.alpha = baseDepthAlpha * alpha;
          }
          this.logoRoot.rotation.z = -this.elapsedSeconds * Math.PI / 120;
          this.scene.render();
          this.wordmarkMaterial.alpha = 0.9 * alpha;
          this.wordmarkShadowMaterial.alpha = 0.62 * t * alpha;
          this.wordmarkScene.render();
        }
      }
      return;
    }

    this.scene.autoClear = true;
    this.cloudMaterial.setFloat("opacity", 1.0);
    this.cloudMaterial.setFloat("time", this.elapsedSeconds);
    this.logoRoot.rotation.z = -this.elapsedSeconds * Math.PI / 120;
    this.scene.render();
    this.wordmarkScene.render();
  }

  async ensureStageCharacterRuntime() {
    if (this.stageCharRuntime && this.stageCharMotionRuntime) return;
    if (!this.stageCharLoaderPromise) {
      this.stageCharLoaderPromise = (async () => {
        const [
          { runtimeAssetUrl },
          { MotnLoader },
          { RYO_YK_RENDER_MATRIX_ROUTES },
          { CharacterRuntime },
          { ScheduledActorMotionRuntime },
        ] = await Promise.all([
          import("../../src/RuntimeAssets.js"),
          import("../../src/MotnLoader.js"),
          import("../../src/RuntimeMatrixRecording.js"),
          import("../characters/CharacterRuntime.js"),
          import("../characters/ScheduledActorMotionRuntime.js"),
        ]);
        const fetchArrayBuffer = async (url) => {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
          return res.arrayBuffer();
        };
        const runtime = new CharacterRuntime({
          scene: this.skyDomeScene,
          renderMatrixByKey: new Map(RYO_YK_RENDER_MATRIX_ROUTES),
          fetchArrayBuffer,
        });
        const motionRuntime = new ScheduledActorMotionRuntime({
          renderMatrixByKey: new Map(RYO_YK_RENDER_MATRIX_ROUTES),
          characterRuntime: runtime,
          fetchArrayBuffer,
          bankUrls: {},
        });
        const motionUrl = runtimeAssetUrl("play/assets/scheduled-actors/M_MOBJ.BIN");
        const buf = await fetchArrayBuffer(motionUrl);
        const motion = MotnLoader.parse(buf, { sequenceNames: STAGE_IDLE_MOTION_NAMES });
        for (const name of STAGE_IDLE_MOTION_NAMES) {
          const seq = motion.getSequence(name);
          if (seq?.valid && seq.valueData?.complete) {
            motionRuntime.sequences.set(`menuStage:${name}`, seq);
          }
        }
        this.stageCharRuntime = runtime;
        this.stageCharMotionRuntime = motionRuntime;
      })();
    }
    await this.stageCharLoaderPromise;
  }

  syncStageCharLights() {
    const meshes = [
      ...this.stageCharMeshes,
      ...(this.fadingOutStageChar?.meshes || []),
    ];
    const hasMeshes = meshes.length > 0;
    this.stageCharHemiLight.includedOnlyMeshes = meshes;
    this.stageCharHemiLight.setEnabled(hasMeshes);
    this.stageCharKeyLight.includedOnlyMeshes = meshes;
    this.stageCharKeyLight.setEnabled(hasMeshes);
  }

  disposeFadingOutStageChar() {
    if (!this.fadingOutStageChar) return;
    this.fadingOutStageChar.root?.dispose(false, true);
    this.fadingOutStageChar = null;
    this.syncStageCharLights();
  }

  beginFadeOutCurrentStageChar(duration = 0.14) {
    if (!this.stageCharRoot) return;
    this.disposeFadingOutStageChar();
    const startAlpha = this.stageCharFade > 0 ? this.stageCharFade : 1;
    if (this.reducedInterfaceMotion || startAlpha <= 0.01) {
      this.stageCharRoot.dispose(false, true);
    } else {
      this.fadingOutStageChar = {
        root: this.stageCharRoot,
        meshes: this.stageCharMeshes,
        alpha: startAlpha,
        duration,
      };
    }
    this.stageCharRoot = null;
    this.stageCharMeshes = [];
    this.stageCharModel = null;
    this.stageCharSelection = null;
    this.stageCharCurrentId = null;
    this.stageCharFade = 0;
    this.syncStageCharLights();
  }

  async setStageCharacterPreview(character, zoomed) {
    this.stageCamZoomTarget = zoomed ? 1 : 0;
    const nextId = character?.id || null;
    if (!character || !zoomed) {
      if (!zoomed && this.stageCharRoot) {
        this.beginFadeOutCurrentStageChar(0.16);
      }
      return;
    }
    if (nextId && nextId === this.stageCharCurrentId && this.stageCharRoot) {
      return;
    }
    const hadPrevious = Boolean(this.stageCharRoot);
    if (hadPrevious) {
      this.beginFadeOutCurrentStageChar(0.13);
    }
    const revision = ++this.stageCharRevision;
    this.stageCharCurrentId = nextId;
    try {
      await this.ensureStageCharacterRuntime();
      if (revision !== this.stageCharRevision || !this.stageCamZoomTarget) return;
      const [{ playableLocomotionModelYawOffset }, { loader, root, presentationModel }] = await Promise.all([
        import("../characters/PlayableLocomotionRuntime.js"),
        this.stageCharRuntime.createModel(character),
      ]);
      if (revision !== this.stageCharRevision || !this.stageCamZoomTarget) {
        root.dispose(false, true);
        return;
      }
      if (this.stageCharRoot) {
        this.beginFadeOutCurrentStageChar(0.13);
      }
      this.stageCharRoot = root;
      this.stageCharRuntime.setReferenceBind(loader, root);
      this.stageCharModel = presentationModel;
      const idleName = STAGE_IDLE_MOTION_BY_FAMILY.get(character.controllerFamily) || "YKI_TATI_LP_F";
      this.stageCharSelection = {
        bank: "menuStage",
        name: idleName,
        loop: true,
      };
      this.stageCharMotionElapsed = 0;
      this.stageCharMotionRuntime.applyNamed(
        this.stageCharModel,
        this.stageCharSelection,
        0,
      );
      this.stageCharRuntime.setOutdoorFootwear(root, character.id === "ryo");

      // Keep root at 1.0x scale and apply MENU_STAGE_CHAR_SCALE only on the
      // anchor so native cloth physics simulates at exact 1.0m scale.
      root.parent = this.stageCharAnchor;
      root.scaling.set(1, 1, 1);
      // Face toward the zoomed camera with a natural 12-degree heroic angle.
      // Characters face local -Z (shifted by playableLocomotionModelYawOffset),
      // so adding PI aligns their front directly toward the camera.
      const toCamYaw = Math.atan2(
        this.stageCamZoomPos.x - MENU_STAGE_CHAR_POS.x,
        this.stageCamZoomPos.z - MENU_STAGE_CHAR_POS.z,
      );
      root.rotation.set(
        0,
        toCamYaw + Math.PI - playableLocomotionModelYawOffset(character) - 0.22,
        0,
      );
      root.position.set(0, 0, 0);
      this.stageCharAnchor.scaling.set(
        MENU_STAGE_CHAR_SCALE,
        MENU_STAGE_CHAR_SCALE,
        MENU_STAGE_CHAR_SCALE,
      );
      this.stageCharAnchor.computeWorldMatrix(true);
      root.computeWorldMatrix(true);

      // Compute skinned pose world bounds so shoes rest flush on the dirt ground
      // and the zoomed camera frames every character at ~74% of viewport height.
      let minY = Infinity;
      let maxY = -Infinity;
      const charMeshes = [];
      for (const node of [root, ...root.getDescendants(false)]) {
        if (
          !node.isEnabled()
          || typeof node.getBoundingInfo !== "function"
          || typeof node.getTotalVertices !== "function"
          || node.getTotalVertices() <= 0
        ) {
          continue;
        }
        charMeshes.push(node);
        node.isPickable = false;
        node.receiveShadows = true;
        node.visibility = this.reducedInterfaceMotion ? 1 : 0;
        this.foregroundShadowGenerator?.addShadowCaster(node, false);
        node.computeWorldMatrix(true);
        node.skeleton?.prepare(true);
        node.refreshBoundingInfo({ applySkeleton: true, applyMorph: true });
        const bb = node.getBoundingInfo().boundingBox;
        if (bb.minimumWorld.y < minY) minY = bb.minimumWorld.y;
        if (bb.maximumWorld.y > maxY) maxY = bb.maximumWorld.y;
      }
      this.stageCharMeshes = charMeshes;
      this.stageCharFade = this.reducedInterfaceMotion ? 1 : 0;
      this.stageCharFadeDuration = hadPrevious ? 0.16 : 0.30;
      // Skip 1 render tick before advancing fade-in so initial shader compilation
      // never consumes the fade animation and causes a pop-in.
      this.stageCharFadeHoldFrames = this.reducedInterfaceMotion ? 0 : 1;
      if (this.fadingOutStageChar && !this.reducedInterfaceMotion) {
        root.setEnabled(false);
      }
      this.syncStageCharLights();
      if (Number.isFinite(minY) && Number.isFinite(maxY)) {
        const dy = MENU_STAGE_CHAR_POS.y + 0.08 - minY;
        root.position.y += dy / MENU_STAGE_CHAR_SCALE;
        root.computeWorldMatrix(true);
        const charHeight = Math.max(3.5, maxY - minY);
        const midY = MENU_STAGE_CHAR_POS.y + charHeight * 0.52;
        const dist = (charHeight / (2 * Math.tan(this.skyDomeCamera.fov / 2))) * 1.36;
        const dx = -MENU_STAGE_CHAR_POS.x;
        const dz = -MENU_STAGE_CHAR_POS.z;
        const dLen = Math.max(1e-4, Math.hypot(dx, dz));
        this.stageCamZoomTargetPos.set(
          MENU_STAGE_CHAR_POS.x + (dx / dLen) * dist,
          midY + charHeight * 0.04,
          MENU_STAGE_CHAR_POS.z + (dz / dLen) * dist,
        );
        this.stageCamZoomTargetLook.set(
          MENU_STAGE_CHAR_POS.x,
          midY,
          MENU_STAGE_CHAR_POS.z,
        );
        if (this.stageCamZoomBlend < 0.05 || this.reducedInterfaceMotion) {
          this.stageCamZoomPos.copyFrom(this.stageCamZoomTargetPos);
          this.stageCamZoomLook.copyFrom(this.stageCamZoomTargetLook);
        }
      }
      // Run one initial cloth step at 1.0x scale so jackets/coats settle immediately.
      this.stageCharAnchor.scaling.set(1, 1, 1);
      this.stageCharAnchor.computeWorldMatrix(true);
      this.stageCharRuntime.updateSecondaryMotion(this.stageCharRoot, 1 / 60);
      this.stageCharAnchor.scaling.set(
        MENU_STAGE_CHAR_SCALE,
        MENU_STAGE_CHAR_SCALE,
        MENU_STAGE_CHAR_SCALE,
      );
      this.stageCharAnchor.computeWorldMatrix(true);
    } catch (error) {
      if (revision !== this.stageCharRevision) return;
      console.error("[MenuBackgroundScene] Failed to load stage character:", error);
    }
  }

  updateStageCharacterAndCamera(frameSeconds) {
    const dt = this.reducedInterfaceMotion ? 0 : frameSeconds;
    const fadeDt = Math.min(frameSeconds, 0.04);
    if (this.fadingOutStageChar) {
      const f = this.fadingOutStageChar;
      f.alpha = Math.max(0, f.alpha - fadeDt / Math.max(0.05, f.duration));
      const vis = f.alpha * f.alpha * (3 - 2 * f.alpha);
      for (const mesh of f.meshes) {
        mesh.visibility = vis;
      }
      if (f.alpha <= 0.001) {
        this.disposeFadingOutStageChar();
        if (this.stageCharRoot && !this.stageCharRoot.isEnabled()) {
          this.stageCharRoot.setEnabled(true);
        }
      }
    } else if (this.stageCharRoot && this.stageCharFade < 1) {
      if (!this.stageCharRoot.isEnabled()) {
        this.stageCharRoot.setEnabled(true);
      }
      if (this.stageCharFadeHoldFrames > 0) {
        this.stageCharFadeHoldFrames -= 1;
        for (const mesh of this.stageCharMeshes) {
          mesh.visibility = 0;
        }
      } else {
        this.stageCharFade = this.reducedInterfaceMotion
          ? 1
          : Math.min(1, this.stageCharFade + fadeDt / Math.max(0.05, this.stageCharFadeDuration));
        const t = this.stageCharFade;
        const vis = t >= 1 ? 1 : t * t * (3 - 2 * t);
        for (const mesh of this.stageCharMeshes) {
          mesh.visibility = vis;
        }
      }
    }
    if (this.stageCharModel && this.stageCharSelection && this.stageCharMotionRuntime) {
      this.stageCharMotionElapsed += dt;
      this.stageCharMotionRuntime.applyNamed(
        this.stageCharModel,
        this.stageCharSelection,
        this.stageCharMotionElapsed,
      );
      if (this.stageCharRuntime && this.stageCharRoot) {
        // Step native cloth physics at 1.0x scale so rest edge lengths and
        // body colliders stay physically accurate, then restore 6.0x render scale.
        this.stageCharAnchor.scaling.set(1, 1, 1);
        this.stageCharAnchor.computeWorldMatrix(true);
        this.stageCharRuntime.updateSecondaryMotion(this.stageCharRoot, dt);
        this.stageCharAnchor.scaling.set(
          MENU_STAGE_CHAR_SCALE,
          MENU_STAGE_CHAR_SCALE,
          MENU_STAGE_CHAR_SCALE,
        );
        this.stageCharAnchor.computeWorldMatrix(true);
      }
    }
    const target = this.stageCamZoomTarget;
    let cameraMoving = false;
    const posDiffSq = BABYLON.Vector3.DistanceSquared(
      this.stageCamZoomPos,
      this.stageCamZoomTargetPos,
    );
    const lookDiffSq = BABYLON.Vector3.DistanceSquared(
      this.stageCamZoomLook,
      this.stageCamZoomTargetLook,
    );
    if (posDiffSq > 0.0001 || lookDiffSq > 0.0001) {
      cameraMoving = true;
      if (this.reducedInterfaceMotion) {
        this.stageCamZoomPos.copyFrom(this.stageCamZoomTargetPos);
        this.stageCamZoomLook.copyFrom(this.stageCamZoomTargetLook);
      } else {
        const framingAlpha = 1 - Math.exp(-frameSeconds * 6.0);
        BABYLON.Vector3.LerpToRef(
          this.stageCamZoomPos,
          this.stageCamZoomTargetPos,
          framingAlpha,
          this.stageCamZoomPos,
        );
        BABYLON.Vector3.LerpToRef(
          this.stageCamZoomLook,
          this.stageCamZoomTargetLook,
          framingAlpha,
          this.stageCamZoomLook,
        );
      }
    }
    if (Math.abs(this.stageCamZoomBlend - target) > 0.0005) {
      cameraMoving = true;
      if (this.reducedInterfaceMotion) {
        this.stageCamZoomBlend = target;
      } else {
        const alpha = 1 - Math.exp(-frameSeconds * 5.2);
        this.stageCamZoomBlend += (target - this.stageCamZoomBlend) * alpha;
        if (Math.abs(this.stageCamZoomBlend - target) <= 0.0005) {
          this.stageCamZoomBlend = target;
        }
      }
    }
    this.harborWater?.setCameraMoving?.(cameraMoving);
    const b = this.stageCamZoomBlend;
    if (b > 0.0001) {
      const s = b * b * (3 - 2 * b);
      BABYLON.Vector3.LerpToRef(
        MENU_CAM_DEFAULT_POS,
        this.stageCamZoomPos,
        s,
        this.skyDomeCamera.position,
      );
      const look = BABYLON.Vector3.Lerp(
        MENU_CAM_DEFAULT_TARGET,
        this.stageCamZoomLook,
        s,
      );
      this.skyDomeCamera.setTarget(look);
      if (this.skyDome) {
        this.skyDome.position.copyFrom(this.skyDomeCamera.position);
      }
    } else if (this.skyDomeCamera.position.lengthSquared() > 0.0001) {
      this.skyDomeCamera.position.copyFrom(MENU_CAM_DEFAULT_POS);
      this.skyDomeCamera.setTarget(MENU_CAM_DEFAULT_TARGET);
      if (this.skyDome) {
        this.skyDome.position.set(0, 0, 0);
      }
    }
  }

  dispose() {
    this.readinessRevision += 1;
    this.harborAbortController?.abort();
    this.harborAbortController = null;
    this.clearSplashVeil();
    document.body.classList.remove("menu-scene-ready");
    this.engine.stopRenderLoop(this.renderLoop);
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.onResize);
    window.visualViewport?.removeEventListener("resize", this.onResize);
    window.removeEventListener(
      ACCOUNT_MENU_VISIBILITY_EVENT,
      this.onAccountMenuVisibility,
    );
    window.removeEventListener(
      MENU_CHARACTER_PREVIEW_EVENT,
      this.onCharacterPreviewChange,
    );
    this.stageCharRevision += 1;
    this.fadingOutStageChar?.root?.dispose(false, true);
    this.fadingOutStageChar = null;
    this.stageCharRoot?.dispose(false, true);
    this.stageCharRoot = null;
    this.stageCharMeshes = [];
    this.stageCharAnchor?.dispose();
    this.stageCharAnchor = null;
    this.stageCharHemiLight?.dispose();
    this.stageCharHemiLight = null;
    this.stageCharKeyLight?.dispose();
    this.stageCharKeyLight = null;
    window.removeEventListener(
      ENTRY_THEME_CHANGE_EVENT,
      this.onEntryThemeChange,
    );
    if (this.onDioramaPlacementChange) {
      window.removeEventListener(
        MENU_DIORAMA_PLACEMENT_EVENT,
        this.onDioramaPlacementChange,
      );
      this.onDioramaPlacementChange = null;
    }
    if (this.onShrinePlacementChange) {
      window.removeEventListener(
        MENU_SHRINE_PLACEMENT_EVENT,
        this.onShrinePlacementChange,
      );
      this.onShrinePlacementChange = null;
    }
    if (this.onHarborPlacementChange) {
      window.removeEventListener(
        MENU_HARBOR_PLACEMENT_EVENT,
        this.onHarborPlacementChange,
      );
      this.onHarborPlacementChange = null;
    }
    if (this.onMountainPlacementChange) {
      window.removeEventListener(
        MENU_MOUNTAIN_PLACEMENT_EVENT,
        this.onMountainPlacementChange,
      );
      this.onMountainPlacementChange = null;
    }
    if (this.onShipPlacementChange) {
      window.removeEventListener(
        MENU_SHIP_PLACEMENT_EVENT,
        this.onShipPlacementChange,
      );
      this.onShipPlacementChange = null;
    }
    if (this.onWindSettingsChange) {
      window.removeEventListener(
        MENU_WIND_SETTINGS_EVENT,
        this.onWindSettingsChange,
      );
      this.onWindSettingsChange = null;
    }
    this.plantsWindPlugin = null;
    this.colorSchemeMedia?.removeEventListener?.("change", this.onColorSchemeChange);
    this.harborForkliftActivity?.dispose();
    this.harborForkliftActivity = null;
    this.harborStaticReflectionMeshes = [];
    this.harborBundle?.dispose();
    this.harborBundle = null;
    for (const mesh of this.mountainMeshes) {
      mesh.dispose();
    }
    this.mountainMeshes = [];
    this.mountainRoot?.dispose();
    this.mountainRoot = null;
    this.mountain2Root?.dispose();
    this.mountain2Root = null;
    for (const mesh of this.shipMeshes) {
      mesh.dispose();
    }
    this.shipMeshes = [];
    this.shipRoot?.dispose();
    this.shipRoot = null;
    this.harborRoot?.dispose();
    this.harborRoot = null;
    for (const mesh of this.dioramaMeshes) {
      mesh.dispose();
    }
    this.dioramaMeshes = [];
    for (const resource of this.dioramaFirResources) {
      resource?.dispose?.();
    }
    this.dioramaFirResources = [];
    this.dioramaRoot?.dispose();
    this.dioramaRoot = null;
    for (const mesh of this.shrineMeshes) {
      mesh.dispose();
    }
    this.shrineMeshes = [];
    this.shrineRoot?.dispose();
    this.shrineRoot = null;
    this.menuPostPipeline?.dispose();
    this.menuPostPipeline = null;
    this.harborShadowGenerator?.dispose();
    this.harborShadowGenerator = null;
    this.harborBuildingHemiLight?.dispose();
    this.harborBuildingHemiLight = null;
    this.harborBuildingSunLight?.dispose();
    this.harborBuildingSunLight = null;
    this.foregroundShadowGenerator?.dispose();
    this.foregroundShadowGenerator = null;
    this.harborHemiLight?.dispose();
    this.harborSunLight?.dispose();
    this.harborWater?.dispose();
    this.skyCandidateCache?.dispose();
    this.skyCandidateCache = null;
    getSceneMaterialFreezer(this.skyDomeScene)?.dispose();
    this.skyDomeScene.dispose();
    this.wordmarkScene.dispose();
    this.scene.dispose();
  }
}
