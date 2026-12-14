import * as BABYLON from "./babylonCore.js";
import { invalidateStaticActiveMeshCandidates } from "./ActiveMeshCandidateCache.js";
import { ClusteredLightContainer } from "@babylonjs/core/Lights/Clustered/clusteredLightContainer.js";
import { SceneStandardMaterial } from "./SceneStandardMaterial.js";
import { SceneryTextureArrayMaterial } from "./SceneryTextureArrayMaterial.js";
import {
  freezeMaterialsInScene,
  freezeStaticMeshBounds,
  markMaterialsDirtyInScene,
} from "./SceneResources.js";

// Preset night intensity weights: 0=Morning, 1=Day, 2=Evening/Dusk, 3=Night.
const PRESET_NIGHT_FACTORS = Object.freeze([0, 0, 0.45, 1]);

// Verified 12-char SHA-256 pixel hash prefixes in JHD0 (S1/S3 MAP01):
// - Front porch lightbulb over DR15_016 ([3.63, 2.55, 0.23])
// - Front gate pillar lantern near DR29_000 ([2.16, 1.75, 12.04])
// - Exterior house windows (9 panes) and engawa veranda sliding glass (3 panes)
export const HAZUKI_LAMP_HASHES = Object.freeze(new Set([
  "e39cd5acb6ff",
  "7c488aa96e56",
]));

export const HAZUKI_WINDOW_HASHES = Object.freeze(new Set([
  "5d08e5853160",
  "2fe29aa17cbe",
]));

// Distant perimeter treeline backdrop cards in JHD0 (transposed UVs: U is
// vertical [0, 1], V is horizontal [0, 1]). Clamping both wrapU and wrapV
// removes the 1px horizontal seam wrapped from the bottom row at the top edge
// against the night sky, and raising alphaCutOff trims the bright daytime-sky
// silhouette fringe.
export const HAZUKI_PERIMETER_TREELINE_HASHES = Object.freeze(new Set([
  "b789b686ea1d",
  "29f0d33fc42e",
  "6bb7bac4aa44",
]));

const PERIMETER_TREELINE_ALPHA_CUTOFF = 0.86;

// Warm night point lights in JHD0 browser coordinates.
export const HAZUKI_NIGHT_LIGHT_SPECS = Object.freeze([
  // Front door porch lightbulb (right under the bulb at [3.63, 2.55, 0.23])
  Object.freeze({
    id: "porch_bulb",
    position: Object.freeze([3.63, 2.46, 0.23]),
    color: Object.freeze([1.0, 0.78, 0.44]),
    intensity: 1.35,
    range: 9.5,
  }),
  // Street gate pillar lantern ([2.16, 1.75, 12.04])
  Object.freeze({
    id: "gate_lantern",
    position: Object.freeze([2.16, 1.78, 12.15]),
    color: Object.freeze([1.0, 0.74, 0.40]),
    intensity: 0.9,
    range: 7.0,
  }),
  // Front-facing house windows ([-1.6, 1.6, 0] and [0.1, 1.6, 0])
  Object.freeze({
    id: "windows_front",
    position: Object.freeze([-0.75, 1.6, 0.75]),
    color: Object.freeze([1.0, 0.72, 0.36]),
    intensity: 0.75,
    range: 7.5,
  }),
  // West yard-facing house windows ([-3, 1.6, -2.6] and [-3, 1.6, -8.0])
  Object.freeze({
    id: "windows_west",
    position: Object.freeze([-3.75, 1.6, -5.3]),
    color: Object.freeze([1.0, 0.72, 0.36]),
    intensity: 0.8,
    range: 8.5,
  }),
  // Engawa veranda sliding glass ([9.4, 1.5, -2.9] and [12.8, 1.5, -2.9])
  Object.freeze({
    id: "windows_engawa",
    position: Object.freeze([10.8, 1.6, -3.75]),
    color: Object.freeze([1.0, 0.72, 0.36]),
    intensity: 0.85,
    range: 9.0,
  }),
  // Rear yard / dojo-facing house windows ([0.9..6.7, 1.6, -11])
  Object.freeze({
    id: "windows_rear",
    position: Object.freeze([3.6, 1.6, -11.75]),
    color: Object.freeze([1.0, 0.72, 0.36]),
    intensity: 0.8,
    range: 8.5,
  }),
  // Dojo entrance awning / porch eaves in front of sliding doors ([2.28, 1.05, -22.45])
  Object.freeze({
    id: "dojo_awning",
    position: Object.freeze([1.15, 2.72, -22.45]),
    color: Object.freeze([1.0, 0.76, 0.42]),
    intensity: 1.1,
    range: 9.5,
  }),
  // Dojo interior soft warm ceiling lantern pools (between the 4 FIR0401G fixtures)
  Object.freeze({
    id: "dojo_interior_south",
    position: Object.freeze([6.8, 2.75, -19.5]),
    color: Object.freeze([1.0, 0.78, 0.46]),
    intensity: 0.95,
    range: 10.5,
  }),
  Object.freeze({
    id: "dojo_interior_north",
    position: Object.freeze([6.8, 2.75, -25.5]),
    color: Object.freeze([1.0, 0.78, 0.46]),
    intensity: 0.95,
    range: 10.5,
  }),
]);

// Soft additive halo billboards (1 quad each, no full-screen post-process).
const HAZUKI_HALO_SPECS = Object.freeze([
  Object.freeze({ id: "porch_bulb_halo", position: [3.63, 2.55, 0.23], size: 0.52, alpha: 0.82 }),
  Object.freeze({ id: "gate_lantern_halo", position: [2.16, 1.75, 12.04], size: 0.58, alpha: 0.72 }),
  Object.freeze({ id: "dojo_fixture_sw", position: [3.05, 2.33, -16.97], size: 0.52, alpha: 0.55 }),
  Object.freeze({ id: "dojo_fixture_se", position: [10.55, 2.33, -16.97], size: 0.52, alpha: 0.55 }),
  Object.freeze({ id: "dojo_fixture_nw", position: [3.05, 2.33, -28.13], size: 0.52, alpha: 0.55 }),
  Object.freeze({ id: "dojo_fixture_ne", position: [10.55, 2.33, -28.13], size: 0.52, alpha: 0.55 }),
]);

const CLUSTERED_LIGHT_BUDGET = 5;
const FALLBACK_MAX_LIGHTS = 4;

export function nightFactorForTimeBlend({ fromIndex = 1, toIndex = 1, progress = 0 } = {}) {
  const from = PRESET_NIGHT_FACTORS[fromIndex] ?? 0;
  const to = PRESET_NIGHT_FACTORS[toIndex] ?? from;
  const t = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  return from + (to - from) * t;
}

async function resolveTextureHashPrefix(mat) {
  const tex = mat?.diffuseTexture;
  const internal = tex?.getInternalTexture?.() || tex?._texture;
  const direct = (
    tex?._shenmuePixelHash
    || internal?._shenmuePixelHash
    || mat?.metadata?.classicPixelHash
  );
  if (typeof direct === "string" && direct.length >= 12) {
    return direct.slice(0, 12).toLowerCase();
  }
  const buf = internal?._bufferView;
  if (buf && buf.byteLength > 0 && globalThis.crypto?.subtle) {
    const view = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", view);
    const hex = Array.from(new Uint8Array(digest.slice(0, 6)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    if (tex) tex._shenmuePixelHash = hex;
    return hex;
  }
  return null;
}

function createRadialHaloTexture(scene) {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const center = (size - 1) * 0.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - center) / center;
      const dy = (y - center) / center;
      const dist = Math.min(1, Math.hypot(dx, dy));
      const falloff = Math.pow(1 - dist, 2.4);
      const core = Math.pow(Math.max(0, 1 - dist * 2.1), 2.0);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(Math.min(255, (255 * 0.96 + 255 * 0.04 * core)));
      data[idx + 1] = Math.round(Math.min(255, 195 + 55 * core));
      data[idx + 2] = Math.round(Math.min(255, 105 + 110 * core));
      data[idx + 3] = Math.round(Math.min(255, falloff * 255));
    }
  }
  const tex = new BABYLON.RawTexture(
    data,
    size,
    size,
    BABYLON.Engine.TEXTUREFORMAT_RGBA,
    scene,
    false,
    false,
    BABYLON.Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = "hazuki_night_halo_tex";
  tex.hasAlpha = true;
  tex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createWindowOverlayMaterial(scene, sourceMat, kind) {
  const isLamp = kind === "lamp";
  const mat = new SceneStandardMaterial(
    `hazuki_night_${kind}_${sourceMat.name}`,
    scene,
  );
  mat.disableLighting = true;
  mat.linkEmissiveWithDiffuse = true;
  mat.fogEnabled = true;
  mat.useVertexColors = false;
  mat.backFaceCulling = sourceMat.backFaceCulling;
  mat.sideOrientation = sourceMat.sideOrientation;
  mat.zOffset = (sourceMat.zOffset || 0) - 1;
  mat.zOffsetUnits = (sourceMat.zOffsetUnits || 0) - 1;
  mat.disableDepthWrite = true;
  mat.alphaMode = BABYLON.Engine.ALPHA_COMBINE;
  mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
  mat.diffuseColor = BABYLON.Color3.Black();
  mat.emissiveColor = isLamp
    ? new BABYLON.Color3(1.0, 0.9, 0.62)
    : new BABYLON.Color3(1.0, 0.78, 0.4);
  mat.specularColor = BABYLON.Color3.Black();
  mat.alpha = 0;

  const plugin = sourceMat._sceneryTextureArrayPlugin;
  if (plugin?.texture) {
    const clonedPlugin = new SceneryTextureArrayMaterial(mat, plugin.texture, {
      layerHashes: plugin.layerHashes,
      layerTextureIds: plugin.layerTextureIds,
      layerTransposeFlags: plugin.layerTransposeFlags,
      arraySettings: plugin.arraySettings,
      useAlphaFromArray: false,
      alphaTestDiscard: false,
    });
    if (plugin.hdTexture && plugin.hdMapTexture) {
      clonedPlugin.setHdOverlay(plugin.hdTexture, plugin.hdMapTexture, plugin.hdEnabled);
    }
  } else if (sourceMat.diffuseTexture) {
    mat.diffuseTexture = sourceMat.diffuseTexture;
  }

  mat.metadata = {
    ...(mat.metadata || {}),
    hazukiNightGlow: kind,
    runtimeSurface: true,
  };
  return mat;
}

function createSharedGeometryOverlayMesh(scene, sourceMesh, indices, material, name) {
  const overlay = new BABYLON.Mesh(name, scene);
  overlay.parent = sourceMesh.parent;
  overlay.position.copyFrom(sourceMesh.position);
  if (sourceMesh.rotationQuaternion) {
    overlay.rotationQuaternion = sourceMesh.rotationQuaternion.clone();
  } else {
    overlay.rotation.copyFrom(sourceMesh.rotation);
  }
  overlay.scaling.copyFrom(sourceMesh.scaling);
  overlay.material = material;
  overlay.renderingGroupId = sourceMesh.renderingGroupId;
  overlay.sideOrientation = sourceMesh.sideOrientation;
  overlay.layerMask = sourceMesh.layerMask;
  overlay.useVertexColors = false;
  overlay.hasVertexAlpha = false;
  overlay.isPickable = false;
  overlay.checkCollisions = false;
  overlay.receiveShadows = false;
  overlay.applyFog = true;
  overlay.metadata = {
    staticWorldGeometry: true,
    hazukiNightLighting: true,
    runtimeSurface: true,
  };

  const geo = new BABYLON.Geometry(
    `${name}_geo`,
    scene,
    null,
    false,
    overlay,
  );
  const vertexBuffers = sourceMesh.geometry?._vertexBuffers || {};
  for (const kind of Object.keys(vertexBuffers)) {
    const vb = vertexBuffers[kind];
    if (vb) geo.setVerticesBuffer(vb, sourceMesh.getTotalVertices());
  }
  geo.setIndices(indices, sourceMesh.getTotalVertices());
  overlay.refreshBoundingInfo();
  freezeStaticMeshBounds(overlay);
  overlay.setEnabled(false);
  return overlay;
}

async function buildNightGlowOverlays(scene, roots) {
  const overlays = [];
  const materials = [];
  const materialByKey = new Map();

  const allMeshes = [];
  for (const root of roots) {
    if (!root || root._isDisposed) continue;
    if (root instanceof BABYLON.Mesh) allMeshes.push(root);
    for (const child of root.getChildMeshes?.(false) || []) {
      allMeshes.push(child);
    }
  }

  for (const mesh of allMeshes) {
    if (
      !mesh
      || mesh._isDisposed
      || mesh.metadata?.nativeCollision
      || mesh.metadata?.enhancedHazukiFoliage
      || mesh.metadata?.hazukiWinterGround
      || mesh.metadata?.hazukiNightLighting
      || mesh.getTotalIndices() === 0
    ) {
      continue;
    }

    const mat = mesh.material;
    if (!mat) continue;

    const plugin = mat._sceneryTextureArrayPlugin;
    if (plugin && Array.isArray(plugin.layerHashes)) {
      const windowLayers = new Set();
      const lampLayers = new Set();
      for (let layer = 0; layer < plugin.layerHashes.length; layer += 1) {
        const fullHash = plugin.layerHashes[layer];
        if (typeof fullHash !== "string" || fullHash.length < 12) continue;
        const prefix = fullHash.slice(0, 12).toLowerCase();
        if (HAZUKI_WINDOW_HASHES.has(prefix)) windowLayers.add(layer);
        else if (HAZUKI_LAMP_HASHES.has(prefix)) lampLayers.add(layer);
      }
      if (windowLayers.size === 0 && lampLayers.size === 0) continue;

      const uv2 = mesh.getVerticesData(BABYLON.VertexBuffer.UV2Kind);
      const indices = mesh.getIndices();
      if (!uv2 || !indices || indices.length < 3) continue;

      const faceCount = (indices.length / 3) | 0;
      const buckets = [
        { kind: "window", layers: windowLayers, list: [] },
        { kind: "lamp", layers: lampLayers, list: [] },
      ];
      for (let f = 0; f < faceCount; f += 1) {
        const base = f * 3;
        const i0 = indices[base];
        const layer = Math.round(uv2[i0 * 2]);
        for (const bucket of buckets) {
          if (bucket.layers.has(layer)) {
            bucket.list.push(i0, indices[base + 1], indices[base + 2]);
          }
        }
      }

      for (const bucket of buckets) {
        if (bucket.list.length === 0) continue;
        const matKey = `${bucket.kind}:${mat.uniqueId}`;
        let overlayMat = materialByKey.get(matKey);
        if (!overlayMat) {
          overlayMat = createWindowOverlayMaterial(scene, mat, bucket.kind);
          materialByKey.set(matKey, overlayMat);
          materials.push({ material: overlayMat, kind: bucket.kind });
        }
        const IndexArray = mesh.getTotalVertices() > 65535 ? Uint32Array : Uint16Array;
        const overlay = createSharedGeometryOverlayMesh(
          scene,
          mesh,
          new IndexArray(bucket.list),
          overlayMat,
          `${mesh.name}_night_${bucket.kind}`,
        );
        overlays.push(overlay);
      }
      continue;
    }

    const prefix = await resolveTextureHashPrefix(mat);
    if (!prefix) continue;
    const kind = HAZUKI_LAMP_HASHES.has(prefix)
      ? "lamp"
      : HAZUKI_WINDOW_HASHES.has(prefix)
        ? "window"
        : null;
    if (!kind) continue;

    const indices = mesh.getIndices();
    if (!indices || indices.length < 3) continue;
    const matKey = `${kind}:${mat.uniqueId}`;
    let overlayMat = materialByKey.get(matKey);
    if (!overlayMat) {
      overlayMat = createWindowOverlayMaterial(scene, mat, kind);
      materialByKey.set(matKey, overlayMat);
      materials.push({ material: overlayMat, kind });
    }
    const IndexArray = mesh.getTotalVertices() > 65535 ? Uint32Array : Uint16Array;
    const overlay = createSharedGeometryOverlayMesh(
      scene,
      mesh,
      new IndexArray(indices),
      overlayMat,
      `${mesh.name}_night_${kind}`,
    );
    overlays.push(overlay);
  }

  return { overlays, materials };
}

function buildHaloBillboards(scene, root) {
  const haloTex = createRadialHaloTexture(scene);
  const haloMat = new SceneStandardMaterial("hazuki_night_halo_mat", scene);
  haloMat.diffuseTexture = haloTex;
  haloMat.emissiveTexture = haloTex;
  haloMat.diffuseColor = BABYLON.Color3.Black();
  haloMat.emissiveColor = new BABYLON.Color3(1.0, 0.82, 0.48);
  haloMat.specularColor = BABYLON.Color3.Black();
  haloMat.disableLighting = true;
  haloMat.backFaceCulling = false;
  haloMat.disableDepthWrite = true;
  haloMat.alphaMode = BABYLON.Engine.ALPHA_ADD;
  haloMat.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
  haloMat.useAlphaFromDiffuseTexture = true;
  haloMat.fogEnabled = true;
  haloMat.metadata = { runtimeSurface: true, hazukiNightGlow: "halo" };

  const halos = [];
  for (const spec of HAZUKI_HALO_SPECS) {
    const plane = BABYLON.MeshBuilder.CreatePlane(
      `hazuki_night_${spec.id}`,
      { size: spec.size },
      scene,
    );
    plane.parent = root;
    plane.position.set(spec.position[0], spec.position[1], spec.position[2]);
    plane.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
    plane.material = haloMat;
    plane.isPickable = false;
    plane.checkCollisions = false;
    plane.receiveShadows = false;
    plane.applyFog = true;
    plane.visibility = 0;
    plane.setEnabled(false);
    plane.metadata = {
      staticWorldGeometry: true,
      hazukiNightLighting: true,
      runtimeSurface: true,
    };
    halos.push({ mesh: plane, baseAlpha: spec.alpha });
  }
  return { halos, haloMat, haloTex };
}

function ensureSceneLightBudget(scene, requiredLights) {
  const dirtyFrozen = new Set();
  const refreeze = new Set();
  for (const mat of scene.materials || []) {
    if (!mat || !("maxSimultaneousLights" in mat)) continue;
    if (mat.maxSimultaneousLights >= requiredLights) {
      if (mat.isFrozen === true) dirtyFrozen.add(mat);
      continue;
    }
    const wasFrozen = mat.isFrozen === true;
    if (wasFrozen) mat.checkReadyOnlyOnce = false;
    mat.maxSimultaneousLights = requiredLights;
    if (wasFrozen) refreeze.add(mat);
  }
  if (dirtyFrozen.size > 0) {
    markMaterialsDirtyInScene(scene, dirtyFrozen, { lightDirty: true });
  }
  if (refreeze.size > 0) {
    freezeMaterialsInScene(scene, refreeze);
  }
}

function clampBackdropTexture(tex) {
  if (!tex || tex._isDisposed) return;
  tex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
}

async function fixPerimeterTreelineBackdrops(scene, state, roots) {
  const seen = new Set();
  const treelineMaterials = [];
  const tracked = state?.enhancedTextures?.trackedMaterials;

  for (const root of roots) {
    if (!root || root._isDisposed) continue;
    const meshes = root instanceof BABYLON.Mesh
      ? [root, ...(root.getChildMeshes?.(false) || [])]
      : (root.getChildMeshes?.(false) || []);
    for (const mesh of meshes) {
      const mat = mesh?.material;
      if (!mat || seen.has(mat) || mat._sceneryTextureArrayPlugin) continue;
      seen.add(mat);
      const hash = await resolveTextureHashPrefix(mat);
      if (!hash || !HAZUKI_PERIMETER_TREELINE_HASHES.has(hash)) continue;
      const wasFrozen = mat.isFrozen === true;
      if (wasFrozen) mat.unfreeze();
      clampBackdropTexture(mat.diffuseTexture);
      const record = tracked?.get?.(mat);
      if (record) {
        clampBackdropTexture(record.classicTexture);
        clampBackdropTexture(record.hdTexture);
      }
      if ("alphaCutOff" in mat) {
        mat.alphaCutOff = Math.max(mat.alphaCutOff || 0, PERIMETER_TREELINE_ALPHA_CUTOFF);
      }
      const baseEmissive = mat.emissiveColor
        ? mat.emissiveColor.clone()
        : new BABYLON.Color3(0.08, 0.08, 0.08);
      if (wasFrozen) mat.freeze();
      else mat.markAsDirty?.(BABYLON.Material.MiscDirtyFlag);
      treelineMaterials.push({ mat, baseEmissive });
    }
  }
  return treelineMaterials;
}

export async function applyHazukiNightLighting({
  scene,
  state,
  world,
  signal = null,
}) {
  if (world?.id !== "exterior" || !scene || !state?.currentMeshes?.length) {
    return null;
  }

  // Dispose any prior instance before creating a fresh one.
  state.hazukiNightLighting?.dispose?.();
  state.hazukiNightLighting = null;

  const treelineMaterials = await fixPerimeterTreelineBackdrops(
    scene,
    state,
    state.currentMeshes,
  );
  if (signal?.aborted) return null;

  const nightRoot = new BABYLON.TransformNode("hazuki_night_lighting_root", scene);
  nightRoot.metadata = {
    staticWorldGeometry: true,
    hazukiNightLighting: true,
  };

  const { overlays, materials } = await buildNightGlowOverlays(
    scene,
    state.currentMeshes,
  );
  if (signal?.aborted) {
    overlays.forEach((m) => m.dispose());
    materials.forEach(({ material }) => material.dispose());
    nightRoot.dispose();
    return null;
  }

  const { halos, haloMat, haloTex } = buildHaloBillboards(scene, nightRoot);

  // Create warm point lights inside a single ClusteredLightContainer (1 light slot).
  const pointLights = HAZUKI_NIGHT_LIGHT_SPECS.map((spec) => {
    const light = new BABYLON.PointLight(
      `hazuki_night_${spec.id}`,
      new BABYLON.Vector3(spec.position[0], spec.position[1], spec.position[2]),
      scene,
      true,
    );
    light.diffuse = BABYLON.Color3.FromArray(spec.color);
    light.specular = light.diffuse.scale(0.12);
    light.intensity = 0;
    light.range = spec.range;
    light.radius = 0.1;
    light.renderPriority = 100;
    light.metadata = {
      hazukiNightLight: true,
      baseIntensity: spec.intensity,
    };
    return light;
  });

  let cluster = null;
  let activeLights = pointLights;
  try {
    const candidate = new ClusteredLightContainer(
      "hazuki_night_light_cluster",
      [],
      scene,
    );
    candidate.renderPriority = 100;
    candidate.maxRange = Math.max(1, ...pointLights.map((l) => l.range));
    if (candidate.isSupported) {
      for (const light of pointLights) candidate.addLight(light);
      cluster = candidate;
      scene._requiredMaxSimultaneousLights = Math.max(
        scene._requiredMaxSimultaneousLights || 4,
        CLUSTERED_LIGHT_BUDGET,
      );
      ensureSceneLightBudget(scene, CLUSTERED_LIGHT_BUDGET);
    } else {
      candidate.dispose(false, true);
      // Graceful fallback when clustered lighting is unavailable: keep the
      // 4 most prominent lights (porch bulb, dojo awning, dojo interior, front windows).
      const fallbackIds = new Set([
        "porch_bulb",
        "dojo_awning",
        "dojo_interior_south",
        "windows_front",
      ]);
      activeLights = [];
      for (const light of pointLights) {
        const id = light.name.replace(/^hazuki_night_/, "");
        if (fallbackIds.has(id) && activeLights.length < FALLBACK_MAX_LIGHTS) {
          scene.addLight(light);
          light.setEnabled(false);
          activeLights.push(light);
        } else {
          light.dispose();
        }
      }
    }
  } catch {
    activeLights = [];
    for (const light of pointLights) light.dispose();
  }

  let lastFactor = -1;
  let disposed = false;

  const update = (blend) => {
    if (disposed) return;
    const factor = nightFactorForTimeBlend(blend);
    if (Math.abs(factor - lastFactor) < 0.005) return;
    lastFactor = factor;
    const active = factor > 0.005;

    if (cluster) {
      cluster.setEnabled(active);
    }
    for (const light of activeLights) {
      if (light.isDisposed?.()) continue;
      if (!cluster) light.setEnabled(active);
      light.intensity = active ? (light.metadata?.baseIntensity || 1) * factor : 0;
    }

    for (const overlay of overlays) {
      if (!overlay._isDisposed) overlay.setEnabled(active);
    }
    for (const { material, kind } of materials) {
      if (material._wasDisposed) continue;
      material.alpha = active
        ? (kind === "lamp" ? Math.min(1, factor * 1.05) : factor * 0.88)
        : 0;
    }

    for (const { mesh, baseAlpha } of halos) {
      if (mesh._isDisposed) continue;
      mesh.setEnabled(active);
      mesh.visibility = active ? baseAlpha * factor : 0;
    }
    invalidateStaticActiveMeshCandidates(scene);

    // Tone down perimeter treeline emissive floor at night so the distant
    // tree silhouette blends naturally into the dark sky without a pale rim.
    for (const { mat, baseEmissive } of treelineMaterials) {
      if (!mat || mat._wasDisposed) continue;
      const wasFrozen = mat.isFrozen === true;
      if (wasFrozen) mat.unfreeze();
      clampBackdropTexture(mat.diffuseTexture);
      mat.emissiveColor.set(
        baseEmissive.r * (1 - factor * 0.88),
        baseEmissive.g * (1 - factor * 0.86),
        baseEmissive.b * (1 - factor * 0.78),
      );
      if (wasFrozen) mat.freeze();
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (state.hazukiNightLighting === controller) {
      state.hazukiNightLighting = null;
    }
    if (cluster) {
      cluster.dispose(false, true);
      cluster = null;
    } else {
      for (const light of activeLights) {
        if (!light.isDisposed?.()) light.dispose();
      }
    }
    for (const overlay of overlays) {
      if (!overlay._isDisposed) overlay.dispose();
    }
    for (const { material } of materials) {
      if (!material._wasDisposed) material.dispose(false, false);
    }
    for (const { mesh } of halos) {
      if (!mesh._isDisposed) mesh.dispose();
    }
    if (!haloMat._wasDisposed) haloMat.dispose(false, false);
    if (haloTex && !haloTex._isDisposed) haloTex.dispose();
    if (!nightRoot._isDisposed) nightRoot.dispose();
  };

  const controller = {
    root: nightRoot,
    lights: activeLights,
    overlays,
    halos,
    update,
    dispose,
  };

  nightRoot.onDisposeObservable.add(() => {
    dispose();
  });

  state.currentMeshes.push(nightRoot);
  state.hazukiNightLighting = controller;

  const initialPreset = Number.isInteger(state.currentTimeOfDay)
    ? state.currentTimeOfDay
    : 1;
  update({ fromIndex: initialPreset, toIndex: initialPreset, progress: 0 });

  return controller;
}
