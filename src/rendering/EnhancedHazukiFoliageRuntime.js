import * as BABYLON from "./babylonCore.js";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
import { R2_URL, R2_PREFIX, OFFLINE_MODE } from "../constants.js";
import { buildAlphaAwareMipChain, uploadMipChain } from "../PvrDecoder.js";
import { graphicsPreferences } from "./GraphicsPreferences.js";
import { SceneStandardMaterial } from "./SceneStandardMaterial.js";
import { freezeStaticMeshBounds } from "./SceneResources.js";
import { invalidateStaticActiveMeshCandidates } from "./ActiveMeshCandidateCache.js";
import hazukiManifestData from "../../play/data/hazuki-enhanced-foliage.json" with { type: "json" };
import yamanoseManifestData from "../../play/data/yamanose-enhanced-foliage.json" with { type: "json" };
import sakuragaokaManifestData from "../../play/data/sakuragaoka-enhanced-foliage.json" with { type: "json" };
import dobuitaManifestData from "../../play/data/dobuita-enhanced-foliage.json" with { type: "json" };

const MANIFESTS_BY_WORLD = Object.freeze({
  exterior: hazukiManifestData,
  yamanose: yamanoseManifestData,
  sakuragaoka: sakuragaokaManifestData,
  dobuita: dobuitaManifestData,
});
const BATCH_CELL_SIZE = 32;
const ASSET_BASE_URL = (!OFFLINE_MODE && R2_URL)
  ? `${R2_URL}/${R2_PREFIX}/assets/enhanced-foliage`
  : "/assets/enhanced-foliage";
const GLB_URL = `${ASSET_BASE_URL}/hazuki-foliage.glb`;
const TEXTURE_SPECS = Object.freeze({
  hazuki_leaves: {
    url: `${ASSET_BASE_URL}/hazuki_foliage_atlas.webp`,
    winterUrl: `${ASSET_BASE_URL}/hazuki_foliage_atlas_winter.webp`,
    alphaTest: true,
    alphaCutOff: 0.44,
  },
  hazuki_bark: {
    url: `${ASSET_BASE_URL}/hazuki_bark.webp`,
    alphaTest: false,
  },
  hazuki_fir_needles: {
    url: `${ASSET_BASE_URL}/hazuki_fir_needles.webp`,
    winterUrl: `${ASSET_BASE_URL}/hazuki_fir_needles_winter.webp`,
    alphaTest: true,
    alphaCutOff: 0.42,
  },
  hazuki_fir_bark: {
    url: `${ASSET_BASE_URL}/hazuki_fir_bark.webp`,
    alphaTest: false,
  },
  hazuki_cherry_blossoms: {
    url: `${ASSET_BASE_URL}/hazuki_cherry_blossoms.webp`,
    alphaTest: true,
    alphaCutOff: 0.38,
  },
  hazuki_cherry_bark: {
    url: `${ASSET_BASE_URL}/hazuki_cherry_bark.webp`,
    alphaTest: false,
  },
});

const CHERRY_MATERIAL_NAMES = new Set([
  "prepared_99",
  "prepared_101",
  "prepared_102",
  "prepared_103",
  "prepared_104",
  "prepared_106",
  "prepared_107",
]);
const CHERRY_LAYER_HASHES = new Set([
  "abafc2539968",
  "828daa64a545",
]);

let cachedTemplatePackPromise = null;
const cachedDecodedImagesPromises = new Map();

async function decodeWebpPixels(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch enhanced foliage texture ${url}: ${response.status}`);
  }
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  const width = bitmap.width;
  const height = bitmap.height;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const imageData = ctx.getImageData(0, 0, width, height);
  canvas.width = 0;
  canvas.height = 0;
  const pixels = new Uint8Array(
    imageData.data.buffer,
    imageData.data.byteOffset,
    imageData.data.byteLength,
  );
  return { width, height, pixels };
}

function preloadDecodedImages(isWinter = false) {
  const seasonKey = isWinter ? "winter" : "summer";
  if (!cachedDecodedImagesPromises.has(seasonKey)) {
    const promise = (async () => {
      const entries = await Promise.all(
        Object.entries(TEXTURE_SPECS).map(async ([key, spec]) => {
          const url = isWinter && spec.winterUrl ? spec.winterUrl : spec.url;
          const decoded = await decodeWebpPixels(url);
          const mipChain = spec.alphaTest
            ? buildAlphaAwareMipChain(decoded.pixels, decoded.width, decoded.height, {
                preserveCoverage: true,
              })
            : null;
          return [key, { ...decoded, mipChain }];
        }),
      );
      return Object.fromEntries(entries);
    })().catch((err) => {
      cachedDecodedImagesPromises.delete(seasonKey);
      throw err;
    });
    cachedDecodedImagesPromises.set(seasonKey, promise);
  }
  return cachedDecodedImagesPromises.get(seasonKey);
}

async function loadTemplateGeometries(scene) {
  if (!cachedTemplatePackPromise) {
    cachedTemplatePackPromise = (async () => {
      await import("@babylonjs/loaders/glTF/index.js");
      const response = await fetch(GLB_URL);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${GLB_URL}: ${response.status}`);
      }
      const glbBytes = new Uint8Array(await response.arrayBuffer());
      const blob = new Blob([glbBytes], { type: "model/gltf-binary" });
      const blobUrl = URL.createObjectURL(blob);
      let container = null;
      try {
        container = await LoadAssetContainerAsync(blobUrl, scene, {
          pluginExtension: ".glb",
        });
        // Extract sub-primitives grouped by template root name (e.g. "fir_tall_a",
        // which Blender exports either as a single mesh or a parent node with
        // "..._primitive0" / "..._primitive1" child meshes).
        const templates = new Map();
        for (const mesh of container.meshes) {
          if (!mesh || mesh.name === "__root__" || mesh.getTotalVertices() === 0) continue;
          const parentName = mesh.parent && mesh.parent.name !== "__root__"
            ? mesh.parent.name
            : mesh.name.replace(/_primitive\d+$/, "");
          const rawMatName = (mesh.material?.name || "").replace(/\.\d+$/, "");
          const matName = TEXTURE_SPECS[rawMatName] ? rawMatName : "hazuki_leaves";
          const positions = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
          const normals = mesh.getVerticesData(BABYLON.VertexBuffer.NormalKind);
          const uvs = mesh.getVerticesData(BABYLON.VertexBuffer.UVKind);
          const colors = mesh.getVerticesData(BABYLON.VertexBuffer.ColorKind);
          const indices = mesh.getIndices();
          if (!positions || !indices) continue;

          const vCount = positions.length / 3;
          // Convert right-handed glTF mesh space to Babylon left-handed space (-X, +Y, +Z)
          // and reverse triangle winding so standard ClockWiseSideOrientation back-face culling matches.
          const lhPos = new Float32Array(positions.length);
          const lhNrm = new Float32Array(positions.length);
          for (let i = 0; i < positions.length; i += 3) {
            lhPos[i] = -positions[i];
            lhPos[i + 1] = positions[i + 1];
            lhPos[i + 2] = positions[i + 2];
            if (normals) {
              lhNrm[i] = -normals[i];
              lhNrm[i + 1] = normals[i + 1];
              lhNrm[i + 2] = normals[i + 2];
            } else {
              lhNrm[i] = 0;
              lhNrm[i + 1] = 1;
              lhNrm[i + 2] = 0;
            }
          }
          const lhUv = uvs ? new Float32Array(uvs) : new Float32Array(vCount * 2);
          const lhCol = new Float32Array(vCount * 4);
          if (colors && colors.length === vCount * 4) {
            lhCol.set(colors);
          } else if (colors && colors.length === vCount * 3) {
            for (let v = 0; v < vCount; v += 1) {
              lhCol[v * 4] = colors[v * 3];
              lhCol[v * 4 + 1] = colors[v * 3 + 1];
              lhCol[v * 4 + 2] = colors[v * 3 + 2];
              lhCol[v * 4 + 3] = 1;
            }
          } else {
            lhCol.fill(1);
          }
          // Single-axis reflection (-X, +Y, +Z) converts right-handed glTF CCW winding
          // directly into Babylon left-handed CW front-facing winding, so keep index order intact.
          const lhIdx = new Uint32Array(indices);

          if (!templates.has(parentName)) templates.set(parentName, []);
          templates.get(parentName).push({
            matKey: TEXTURE_SPECS[matName] ? matName : "hazuki_leaves",
            positions: lhPos,
            normals: lhNrm,
            uvs: lhUv,
            colors: lhCol,
            indices: lhIdx,
          });
        }
        return templates;
      } finally {
        container?.dispose();
        URL.revokeObjectURL(blobUrl);
      }
    })().catch((err) => {
      cachedTemplatePackPromise = null;
      throw err;
    });
  }
  return cachedTemplatePackPromise;
}

export function prefetchEnhancedHazukiFoliage(world, isWinter = false) {
  if (!world?.id || !MANIFESTS_BY_WORLD[world.id]) return null;
  return preloadDecodedImages(Boolean(isWinter)).catch(() => null);
}

function createFoliageMaterials(scene, decodedImages) {
  const generateMipMaps = graphicsPreferences.getState().mipmaps !== false;
  const maxAniso = Math.min(8, scene.getEngine().getCaps().maxAnisotropy || 4);
  const maxLights = scene._requiredMaxSimultaneousLights || 5;
  const materials = {};

  for (const [key, spec] of Object.entries(TEXTURE_SPECS)) {
    const img = decodedImages[key];
    const tex = new BABYLON.RawTexture(
      img.pixels,
      img.width,
      img.height,
      BABYLON.Engine.TEXTUREFORMAT_RGBA,
      scene,
      generateMipMaps,
      false,
      generateMipMaps
        ? BABYLON.Engine.TEXTURE_TRILINEAR_SAMPLINGMODE
        : BABYLON.Engine.TEXTURE_BILINEAR_SAMPLINGMODE,
      BABYLON.Engine.TEXTURETYPE_UNSIGNED_BYTE,
      0,
      false,
      false,
      generateMipMaps ? img.mipChain?.length : undefined,
    );
    tex.name = `${key}_tex`;
    tex.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
    tex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = maxAniso;
    tex.hasAlpha = Boolean(spec.alphaTest);
    if (generateMipMaps && img.mipChain?.length > 1) {
      tex._alphaAwareMipmaps = uploadMipChain(tex, img.mipChain);
    }
    const internal = tex.getInternalTexture?.();
    if (internal) {
      internal._bufferView = null;
    }

    const mat = new SceneStandardMaterial(`${key}_mat`, scene);
    mat.diffuseTexture = tex;
    mat.specularColor = BABYLON.Color3.Black();
    mat.specularPower = 0;
    mat.useVertexColors = true;
    mat.fogEnabled = true;
    mat.maxSimultaneousLights = maxLights;

    if (spec.alphaTest) {
      mat.useAlphaFromDiffuseTexture = true;
      mat.transparencyMode = BABYLON.Material.MATERIAL_ALPHATEST;
      mat.alphaCutOff = spec.alphaCutOff;
      mat.backFaceCulling = false;
      mat.twoSidedLighting = false;
    } else {
      mat.backFaceCulling = true;
    }
    materials[key] = mat;
  }

  return materials;
}

function remapBatchSources(sources, prefix, totalFaces) {
  if (!Array.isArray(sources) || sources.length === 0) return null;
  const remapped = [];
  for (const src of sources) {
    const start = Math.max(0, Math.min(totalFaces, src.firstFace));
    const end = Math.max(start, Math.min(totalFaces, src.firstFace + src.faceCount));
    const newFirst = prefix[start];
    const newCount = prefix[end] - newFirst;
    if (newCount <= 0) continue;
    let originalFaceIds = null;
    if (Array.isArray(src.originalFaceIds)) {
      originalFaceIds = [];
      for (let f = start; f < end; f += 1) {
        if (prefix[f + 1] > prefix[f]) {
          originalFaceIds.push(src.originalFaceIds[f - src.firstFace] ?? (f - src.firstFace));
        }
      }
    }
    remapped.push({
      ...src,
      firstFace: newFirst,
      faceCount: newCount,
      originalFaceIds,
      pickingSubMesh: undefined,
    });
  }
  return remapped;
}

async function resolveClassicTextureHashPrefix(mat) {
  const tex = mat?.diffuseTexture;
  const internal = tex?.getInternalTexture?.() || tex?._texture;
  const directHash = (
    tex?._shenmuePixelHash
    || internal?._shenmuePixelHash
    || mat?.metadata?.classicPixelHash
  );
  if (typeof directHash === "string" && directHash.length >= 12) {
    return directHash.slice(0, 12).toLowerCase();
  }
  const buf = internal?._bufferView;
  if (buf && buf.byteLength > 0 && globalThis.crypto?.subtle) {
    const view = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", view);
    const hex = Array.from(new Uint8Array(digest.slice(0, 6)), (b) =>
      b.toString(16).padStart(2, "0")
    ).join("");
    if (tex) tex._shenmuePixelHash = hex;
    return hex;
  }
  return null;
}

async function partitionClassicHazukiFoliage(scene, roots, replacedMaterialNames, replacedHashPrefixes) {
  const classicMeshes = [];
  const matNameSet = new Set(replacedMaterialNames);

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
      || mesh.getTotalIndices() === 0
    ) {
      continue;
    }

    const mat = mesh.material;
    if (!mat) continue;

    if (matNameSet.has(mat.name)) {
      classicMeshes.push(mesh);
      continue;
    }

    const plugin = mat._sceneryTextureArrayPlugin;
    if (!plugin || !Array.isArray(plugin.layerHashes)) {
      const prefix = await resolveClassicTextureHashPrefix(mat);
      if (prefix && replacedHashPrefixes.has(prefix)) {
        classicMeshes.push(mesh);
      }
      continue;
    }

    const replacedLayers = new Set();
    for (let layer = 0; layer < plugin.layerHashes.length; layer += 1) {
      const fullHash = plugin.layerHashes[layer];
      if (typeof fullHash === "string" && fullHash.length >= 12) {
        const prefix = fullHash.slice(0, 12).toLowerCase();
        if (replacedHashPrefixes.has(prefix)) {
          replacedLayers.add(layer);
        }
      }
    }
    if (replacedLayers.size === 0) continue;

    const uv2 = mesh.getVerticesData(BABYLON.VertexBuffer.UV2Kind);
    const indices = mesh.getIndices();
    if (!uv2 || !indices || indices.length < 3) continue;

    const faceCount = (indices.length / 3) | 0;
    let replacedFaceCount = 0;
    for (let f = 0; f < faceCount; f += 1) {
      const i0 = indices[f * 3];
      const layer = Math.round(uv2[i0 * 2]);
      if (replacedLayers.has(layer)) replacedFaceCount += 1;
    }

    if (replacedFaceCount === 0) continue;
    if (replacedFaceCount === faceCount) {
      classicMeshes.push(mesh);
      continue;
    }

    const keptFaceCount = faceCount - replacedFaceCount;
    const IndexArray = mesh.getTotalVertices() > 65535 ? Uint32Array : Uint16Array;
    const keptIndices = new IndexArray(keptFaceCount * 3);
    const classicIndices = new IndexArray(replacedFaceCount * 3);
    const keptPrefix = new Int32Array(faceCount + 1);
    const classicPrefix = new Int32Array(faceCount + 1);

    let kOut = 0;
    let cOut = 0;
    for (let f = 0; f < faceCount; f += 1) {
      const base = f * 3;
      const i0 = indices[base];
      const i1 = indices[base + 1];
      const i2 = indices[base + 2];
      const isReplaced = replacedLayers.has(Math.round(uv2[i0 * 2]));
      keptPrefix[f + 1] = keptPrefix[f] + (isReplaced ? 0 : 1);
      classicPrefix[f + 1] = classicPrefix[f] + (isReplaced ? 1 : 0);
      if (isReplaced) {
        classicIndices[cOut] = i0;
        classicIndices[cOut + 1] = i1;
        classicIndices[cOut + 2] = i2;
        cOut += 3;
      } else {
        keptIndices[kOut] = i0;
        keptIndices[kOut + 1] = i1;
        keptIndices[kOut + 2] = i2;
        kOut += 3;
      }
    }

    // Create sibling mesh sharing the existing GPU VertexBuffers for zero duplicate vertex VRAM
    const sibling = new BABYLON.Mesh(`${mesh.name}_classic_foliage`, scene);
    sibling.parent = mesh.parent;
    sibling.position.copyFrom(mesh.position);
    if (mesh.rotationQuaternion) {
      sibling.rotationQuaternion = mesh.rotationQuaternion.clone();
    } else {
      sibling.rotation.copyFrom(mesh.rotation);
    }
    sibling.scaling.copyFrom(mesh.scaling);
    sibling.material = mat;
    sibling.renderingGroupId = mesh.renderingGroupId;
    sibling.alphaIndex = mesh.alphaIndex;
    sibling.sideOrientation = mesh.sideOrientation;
    sibling.layerMask = mesh.layerMask;
    sibling.useVertexColors = mesh.useVertexColors;
    sibling.hasVertexAlpha = mesh.hasVertexAlpha;
    sibling.isPickable = mesh.isPickable;
    sibling.checkCollisions = mesh.checkCollisions;
    sibling.receiveShadows = mesh.receiveShadows;
    sibling.applyFog = mesh.applyFog;
    sibling.visibility = mesh.visibility;
    if (mesh._mt5AlphaToCoverage) sibling._mt5AlphaToCoverage = true;

    const siblingGeo = new BABYLON.Geometry(
      `${mesh.name}_classic_foliage_geo`,
      scene,
      null,
      false,
      sibling,
    );
    const vertexBuffers = mesh.geometry?._vertexBuffers || {};
    for (const kind of Object.keys(vertexBuffers)) {
      const vb = vertexBuffers[kind];
      if (vb) siblingGeo.setVerticesBuffer(vb, mesh.getTotalVertices());
    }
    siblingGeo.setIndices(classicIndices, mesh.getTotalVertices());

    const origSources = mesh.metadata?.staticBatchSources;
    sibling.metadata = {
      ...(mesh.metadata || {}),
      classicHazukiFoliageOnly: true,
      staticBatchSources: remapBatchSources(origSources, classicPrefix, faceCount),
    };

    mesh.unfreezeWorldMatrix?.();
    if ("doNotSyncBoundingInfo" in mesh) mesh.doNotSyncBoundingInfo = false;
    mesh.setIndices(keptIndices, mesh.getTotalVertices());
    if (origSources) {
      mesh.metadata = {
        ...mesh.metadata,
        staticBatchSources: remapBatchSources(origSources, keptPrefix, faceCount),
      };
    }
    mesh.refreshBoundingInfo();
    freezeStaticMeshBounds(mesh);

    sibling.refreshBoundingInfo();
    freezeStaticMeshBounds(sibling);
    classicMeshes.push(sibling);
  }

  return classicMeshes;
}

function buildSpatialMergedEnhancedMeshes(scene, rootNode, templates, materials, placements) {
  const buckets = new Map();

  for (const item of placements) {
    const prims = templates.get(item.model);
    if (!prims?.length) continue;
    const [px, py, pz] = item.pos;
    const cellX = Math.floor(px / BATCH_CELL_SIZE);
    const cellZ = Math.floor(pz / BATCH_CELL_SIZE);
    for (const prim of prims) {
      const bKey = `${prim.matKey}:${cellX}:${cellZ}`;
      let bucket = buckets.get(bKey);
      if (!bucket) {
        bucket = {
          matKey: prim.matKey,
          cellX,
          cellZ,
          totalVerts: 0,
          totalIndices: 0,
          entries: [],
        };
        buckets.set(bKey, bucket);
      }
      bucket.totalVerts += prim.positions.length / 3;
      bucket.totalIndices += prim.indices.length;
      bucket.entries.push({ item, prim });
    }
  }

  const createdMeshes = [];
  for (const bucket of buckets.values()) {
    const { matKey, cellX, cellZ, totalVerts, totalIndices, entries } = bucket;
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const colors = new Float32Array(totalVerts * 4);
    const indices = totalVerts > 65535
      ? new Uint32Array(totalIndices)
      : new Uint16Array(totalIndices);

    let vCursor = 0;
    let iCursor = 0;

    for (const { item, prim } of entries) {
      const [px, py, pz] = item.pos;
      const [sx, sy, sz] = item.size;
      const invSx = 1 / Math.max(1e-4, sx);
      const invSy = 1 / Math.max(1e-4, sy);
      const invSz = 1 / Math.max(1e-4, sz);
      const cosY = Math.cos(item.rotY || 0);
      const sinY = Math.sin(item.rotY || 0);

      const srcPos = prim.positions;
      const srcNrm = prim.normals;
      const srcUv = prim.uvs;
      const srcCol = prim.colors;
      const srcIdx = prim.indices;
      const pVerts = srcPos.length / 3;

      for (let v = 0; v < pVerts; v += 1) {
        const p3 = v * 3;
        const lx = srcPos[p3] * sx;
        const ly = srcPos[p3 + 1] * sy;
        const lz = srcPos[p3 + 2] * sz;

        const out3 = (vCursor + v) * 3;
        positions[out3] = lx * cosY + lz * sinY + px;
        positions[out3 + 1] = ly + py;
        positions[out3 + 2] = -lx * sinY + lz * cosY + pz;

        const nx = srcNrm[p3] * invSx;
        const ny = srcNrm[p3 + 1] * invSy;
        const nz = srcNrm[p3 + 2] * invSz;
        const rnx = nx * cosY + nz * sinY;
        const rny = ny;
        const rnz = -nx * sinY + nz * cosY;
        const invLen = 1 / Math.max(1e-6, Math.hypot(rnx, rny, rnz));
        normals[out3] = rnx * invLen;
        normals[out3 + 1] = rny * invLen;
        normals[out3 + 2] = rnz * invLen;
      }

      uvs.set(srcUv, vCursor * 2);
      colors.set(srcCol, vCursor * 4);

      for (let k = 0; k < srcIdx.length; k += 1) {
        indices[iCursor + k] = srcIdx[k] + vCursor;
      }

      vCursor += pVerts;
      iCursor += srcIdx.length;
    }

    const mesh = new BABYLON.Mesh(
      `hazuki_enhanced_${matKey}_${cellX}_${cellZ}`,
      scene,
    );
    const vData = new BABYLON.VertexData();
    vData.positions = positions;
    vData.normals = normals;
    vData.uvs = uvs;
    vData.colors = colors;
    vData.indices = indices;
    vData.applyToMesh(mesh, false);

    mesh.parent = rootNode;
    mesh.material = materials[matKey];
    mesh.isPickable = false;
    mesh.checkCollisions = false;
    mesh.receiveShadows = false;
    mesh.applyFog = true;
    mesh.useVertexColors = true;
    mesh.hasVertexAlpha = false;
    mesh.alwaysSelectAsActiveMesh = false;
    mesh.metadata = {
      staticWorldGeometry: true,
      enhancedHazukiFoliage: true,
    };
    mesh.refreshBoundingInfo();
    freezeStaticMeshBounds(mesh);
    createdMeshes.push(mesh);
  }

  return createdMeshes;
}

export function resolveSeasonalFoliageConfig(manifestData, isWinter = false) {
  const replacedMaterialNames = (manifestData?.replacedMaterialNames || []).filter(
    (name) => !isWinter || !CHERRY_MATERIAL_NAMES.has(name),
  );
  const replacedHashPrefixes = new Set(
    (manifestData?.replacedLayerHashes || [])
      .map((h) => h.slice(0, 12).toLowerCase())
      .filter((h) => !isWinter || !CHERRY_LAYER_HASHES.has(h)),
  );
  const placements = (manifestData?.placements || []).filter(
    (p) => !isWinter || p.category !== "cherry_tree",
  );
  return { replacedMaterialNames, replacedHashPrefixes, placements };
}

export async function applyEnhancedHazukiFoliage({ scene, state, world, environment = null, signal }) {
  const manifestData = world?.id ? MANIFESTS_BY_WORLD[world.id] : null;
  if (!manifestData || !scene || !state?.currentMeshes?.length) {
    return null;
  }

  const isWinter = (environment?.seasonIndex ?? state.currentSeason) === 1;
  const [decodedImages, templates] = await Promise.all([
    preloadDecodedImages(isWinter),
    loadTemplateGeometries(scene),
  ]);
  if (signal?.aborted) return null;

  const {
    replacedMaterialNames,
    replacedHashPrefixes,
    placements,
  } = resolveSeasonalFoliageConfig(manifestData, isWinter);
  const classicMeshes = await partitionClassicHazukiFoliage(
    scene,
    state.currentMeshes,
    replacedMaterialNames,
    replacedHashPrefixes,
  );

  const enhancedRoot = new BABYLON.TransformNode("enhanced_hazuki_foliage_root", scene);
  enhancedRoot.metadata = {
    staticWorldGeometry: true,
    enhancedHazukiFoliage: true,
  };
  const materials = createFoliageMaterials(scene, decodedImages);
  const enhancedMeshes = buildSpatialMergedEnhancedMeshes(
    scene,
    enhancedRoot,
    templates,
    materials,
    placements,
  );
  freezeStaticMeshBounds(enhancedRoot);
  state.currentMeshes.push(enhancedRoot);

  const classicEntries = classicMeshes.map((mesh) => ({
    mesh,
    initialLocalEnabled: mesh.isEnabled(false),
  }));

  const syncMode = (graphicsMode) => {
    const isEnhanced = graphicsMode !== "classic";
    enhancedRoot.setEnabled(isEnhanced);
    for (const { mesh, initialLocalEnabled } of classicEntries) {
      if (!mesh._isDisposed) {
        mesh.setEnabled(isEnhanced ? false : initialLocalEnabled);
      }
    }
    invalidateStaticActiveMeshCandidates(scene);
  };

  syncMode(graphicsPreferences.getState().graphicsMode);
  const unsubscribe = graphicsPreferences.subscribe(({ graphicsMode }) => {
    syncMode(graphicsMode);
  });
  enhancedRoot.onDisposeObservable.add(() => {
    unsubscribe?.();
  });

  return {
    enhancedRoot,
    enhancedMeshCount: enhancedMeshes.length,
    classicMeshCount: classicMeshes.length,
  };
}
