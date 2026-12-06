import * as BABYLON from "./babylonCore.js";
import { isWorldMapFile } from "../WorldMapFiles.js";
import { Mt5AlphaToCoverageMaterial } from "../Mt5Loader.js";
import { SceneStandardMaterial } from "./SceneStandardMaterial.js";
import { SceneryTextureArrayMaterial } from "./SceneryTextureArrayMaterial.js";
import {
  nativeMapLayerDefinition,
  numberedMapLayer,
} from "./NativeMapLayerState.js";
import {
  freezeMaterialsInScene,
  freezeStaticMeshBounds,
} from "./SceneResources.js";

export const STATIC_WORLD_BATCH_CELL_SIZE = 32;
const WORK_BUDGET_MS = 8;
const NATIVE_PVR_DATA_FORMATS = new Set([0x09, 0x0b, 0x0d]);
const MATERIAL_SCALAR_KEYS = [
  "alpha", "backFaceCulling", "twoSidedLighting", "sideOrientation",
  "disableLighting", "specularPower", "maxSimultaneousLights", "useVertexColors",
  "useAlphaFromDiffuseTexture", "transparencyMode", "alphaCutOff", "zOffset", "zOffsetUnits",
  "separateCullingPass", "needDepthPrePass", "disableDepthWrite", "disableColorWrite",
  "fogEnabled", "useLogarithmicDepth", "useSpecularOverAlpha", "useReflectionOverAlpha",
];
const MATERIAL_COLOR_KEYS = ["diffuseColor", "ambientColor", "emissiveColor", "specularColor"];
const RENDER_PROPERTIES = [
  "sideOrientation", "alphaIndex", "renderingGroupId", "layerMask",
  "useVertexColors", "hasVertexAlpha", "isPickable", "checkCollisions",
  "receiveShadows", "applyFog", "visibility",
];
const SURFACE_PROPERTIES = ["authoredWater", "mt5DepthOverlay", "mt7DepthOverlay", "terrain", "cameraBlocker"];

function sourceRanges(meshes) {
  let firstFace = 0;
  let firstVertex = 0;
  const ranges = [];
  for (const mesh of meshes) {
    const existing = mesh.metadata?.staticBatchSources;
    if (existing?.length) {
      for (const source of existing) {
        ranges.push({
          ...source,
          firstFace: firstFace + source.firstFace,
          firstVertex: firstVertex + source.firstVertex,
          pickingSubMesh: undefined,
        });
      }
    } else {
      const bounds = mesh.getBoundingInfo();
      ranges.push({
        firstFace, faceCount: mesh.getTotalIndices() / 3,
        firstVertex, vertexCount: mesh.getTotalVertices(),
        meshName: mesh.name, meshUniqueId: mesh.uniqueId,
        nodeAddress: mesh._mt5NodeAddress ?? null,
        ...(mesh.metadata?.sceneryPlacement ? {sceneryPlacement: mesh.metadata.sceneryPlacement} : {}),
        sourceModel: mesh.metadata?.sourceModel,
        originalFaceIds: mesh._mt5OriginalFaceIds
          ? Array.from(mesh._mt5OriginalFaceIds) : null,
        // Retain the original broad-phase test. Babylon permits a small epsilon
        // outside triangle edges, but each source mesh rejected rays outside its
        // own bounding box before testing triangles. A merged box is larger.
        pickingBounds: {
          inverseWorld: mesh.getWorldMatrix().clone().invert(),
          minimum: bounds.boundingBox.minimum.clone(),
          maximum: bounds.boundingBox.maximum.clone(),
          sphere: {
            center: bounds.boundingSphere.center.clone(),
            radius: bounds.boundingSphere.radius,
          },
        },
      });
    }
    firstFace += mesh.getTotalIndices() / 3;
    firstVertex += mesh.getTotalVertices();
  }
  return ranges;
}

const _sourceRayScratch = BABYLON.Ray.Zero();

/**
 * Pick each original surface separately while rendering the batch as one draw.
 * This preserves both the source broad-phase bounds and multiple overlapping
 * hits (needed when the nearest face is too steep to stand on).
 */
export function pickStaticBatchSources(mesh, worldRay, localRay, {
  fastCheck = false, trianglePredicate = null, world,
} = {}) {
  const sources = mesh.metadata?.staticBatchSources;
  if (!sources?.length) return null;
  const renderSubMeshes = mesh.subMeshes;
  const hits = [];
  const sourceRay = _sourceRayScratch;
  try {
    for (const source of sources) {
      const bounds = source.pickingBounds;
      BABYLON.Ray.TransformToRef(worldRay, bounds.inverseWorld, sourceRay);
      if (!sourceRay.intersectsSphere(bounds.sphere)
        || !sourceRay.intersectsBoxMinMax(bounds.minimum, bounds.maximum)) continue;
      // A detached SubMesh restricts Babylon's triangle loop to this source.
      // Restore the one render SubMesh synchronously before the next frame.
      source.pickingSubMesh ??= new BABYLON.SubMesh(
        0, source.firstVertex, source.vertexCount,
        source.firstFace * 3, source.faceCount * 3,
        mesh, mesh, false, false,
      );
      mesh.subMeshes = [source.pickingSubMesh];
      const hit = mesh.intersects(localRay, fastCheck, trianglePredicate, false, world);
      if (hit?.hit) {
        hits.push(hit);
        if (fastCheck) break;
      }
    }
  } finally {
    mesh.subMeshes = renderSubMeshes;
  }
  return hits;
}

/** Recover authored face identity without retaining disposed source meshes. */
export function staticBatchSourceForFace(mesh, faceId) {
  if (!Number.isInteger(faceId) || faceId < 0) return null;
  const range = mesh.metadata?.staticBatchSources?.find(source => (
    faceId >= source.firstFace && faceId < source.firstFace + source.faceCount
  ));
  if (!range) return null;
  const localFace = faceId - range.firstFace;
  return {
    meshName: range.meshName, meshUniqueId: range.meshUniqueId,
    nodeAddress: range.nodeAddress,
    faceId: range.originalFaceIds?.[localFace] ?? localFace,
    ...(range.sceneryPlacement ? {sceneryPlacement: range.sceneryPlacement} : {}),
  };
}

function staticMetadata(source, count) {
  return {...source.metadata, staticWorldGeometry: true, staticBatchSourceMeshCount: count};
}

function mergedNormalsInRootSpace(meshes, root) {
  // Batches already share vertex layouts; unlit geometry may have no normals.
  if (!meshes[0].isVerticesDataPresent(BABYLON.VertexBuffer.NormalKind)
    || !meshes.some(mesh => mesh.nonUniformScaling)) return null;
  // MergeMeshes and bakeTransformIntoVertices use the position transform for
  // normals. Non-uniform authored scales need inverse-transpose instead, just
  // like Babylon's vertex shader. Preserve each vertex's world-space normal,
  // then undo the retained root's normal transform (transpose of its world).
  const normals = new Float32Array(meshes.reduce((sum, mesh) => sum + mesh.getTotalVertices() * 3, 0));
  const rootTranspose = BABYLON.Matrix.Transpose(root.getWorldMatrix());
  const normal = BABYLON.Vector3.Zero();
  let offset = 0;
  for (const mesh of meshes) {
    const worldNormal = BABYLON.Matrix.Transpose(BABYLON.Matrix.Invert(mesh.getWorldMatrix()));
    const source = mesh.getVerticesData(BABYLON.VertexBuffer.NormalKind);
    for (let index = 0; index < source.length; index += 3) {
      BABYLON.Vector3.TransformNormalFromFloatsToRef(source[index], source[index + 1], source[index + 2], worldNormal, normal);
      normal.normalize();
      BABYLON.Vector3.TransformNormalToRef(normal, rootTranspose, normal);
      normal.toArray(normals, offset);
      offset += 3;
    }
  }
  return normals;
}

/**
 * Shared MT5/MT7 primitive. Never crosses a model/layer root. MergeMeshes bakes
 * world transforms; convert back into the retained root's space before parenting
 * so its transform and visibility continue to own the entire layer.
 */
function* batchMapRoot(root, {
  cellSize = STATIC_WORLD_BATCH_CELL_SIZE,
  eligible = () => true,
  label = "world",
} = {}) {
  if (!Number.isFinite(cellSize) || cellSize <= 0) throw new RangeError("Invalid batch cell size");
  const sources = root.getChildMeshes(false).filter(mesh => (
    mesh.getTotalVertices() > 0 && mesh.getTotalIndices() > 0
  ));
  root.computeWorldMatrix(true);
  const inverseRoot = BABYLON.Matrix.Invert(root.getWorldMatrix());
  const groups = new Map();
  let outputMeshCount = 0;
  for (const mesh of sources) {
    if (!eligible(mesh, root)) { outputMeshCount++; continue; }
    mesh.computeWorldMatrix(true);
    const center = mesh.getBoundingInfo().boundingBox.centerWorld;
    const key = [
      mesh.material?.uniqueId ?? "none",
      Math.floor(center.x / cellSize), Math.floor(center.z / cellSize),
      ...RENDER_PROPERTIES.map(key => mesh[key]),
      ...SURFACE_PROPERTIES.map(key => mesh.metadata?.[key]),
      mesh.getVerticesDataKinds().slice().sort().join(","),
    ].join(":");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(mesh);
  }

  let mergedSourceMeshCount = 0;
  let batchIndex = 0;
  for (const meshes of groups.values()) {
    if (meshes.length === 1) {
      meshes[0].metadata = staticMetadata(meshes[0], 1);
      freezeStaticMeshBounds(meshes[0]);
      outputMeshCount++;
    } else {
      const source = meshes[0];
      const properties = Object.fromEntries(RENDER_PROPERTIES.map(key => [key, source[key]]));
      const metadata = {...staticMetadata(source, meshes.length), staticBatchSources: sourceRanges(meshes)};
      // A combined fixed-prop layer can contain several source models. The
      // per-face records above retain identity; no whole batch belongs to the
      // first prop merely because that happened to be its first surface.
      if (meshes.some(mesh => mesh.metadata?.sceneryPlacement)) {
        delete metadata.sceneryPlacement;
        delete metadata.sourceModel;
      }
      const normals = mergedNormalsInRootSpace(meshes, root);
      const merged = BABYLON.Mesh.MergeMeshes(meshes, true, true);
      if (!merged) throw new Error("Compatible static world meshes could not be merged");
      merged.name = `${label}_static_${batchIndex++}`;
      if (!inverseRoot.isIdentity()) merged.bakeTransformIntoVertices(inverseRoot);
      if (normals) merged.setVerticesData(BABYLON.VertexBuffer.NormalKind, normals, false);
      merged.parent = root;
      Object.assign(merged, properties);
      if (source._mt5AlphaToCoverage) merged._mt5AlphaToCoverage = true;
      merged.metadata = metadata;
      freezeStaticMeshBounds(merged);
      mergedSourceMeshCount += meshes.length;
      outputMeshCount++;
    }
    // The async world loader may yield/cancel between groups; the MT7 loader
    // keeps its existing synchronous transaction using this same primitive.
    yield;
  }
  const result = {inputMeshCount: sources.length, outputMeshCount, mergedSourceMeshCount};
  root.metadata = {
    ...root.metadata,
    staticBatchCellSize: cellSize,
    staticBatchInputMeshCount: sources.length,
    staticBatchOutputMeshCount: outputMeshCount,
    staticBatchMergedSourceMeshCount: mergedSourceMeshCount,
  };
  return result;
}

export function spatiallyBatchMt7MapRoot(root, options = {}) {
  const batches = batchMapRoot(root, {...options, label: "mt7"});
  let step;
  do { step = batches.next(); } while (!step.done);
  return step.value;
}

function hasOnlyAlphaToCoverageObservers(mesh) {
  if (!mesh._mt5AlphaToCoverage) return false;
  const bindObs = mesh.onBeforeBindObservable.observers;
  const afterObs = mesh.onAfterRenderObservable.observers;
  const bindOk = bindObs.length === 0
    || (bindObs.length === 1 && bindObs[0] === mesh._mt5AlphaToCoverageBindObserver);
  const afterOk = afterObs.length === 0
    || (afterObs.length === 1 && afterObs[0] === mesh._mt5AlphaToCoverageAfterObserver);
  return bindOk && afterOk;
}

export function immutableMt5Mesh(mesh, root, {fixedPlacementRoots} = {}) {
  const allowCoverageObs = hasOnlyAlphaToCoverageObservers(mesh);
  if (
    !mesh.material || mesh.material.getClassName() === "MultiMaterial"
    || mesh.material.needAlphaBlendingForMesh(mesh)
    || mesh.skeleton || mesh.morphTargetManager || mesh.isAnInstance
    // Correct scaled normals below, but leave tangent-frame/custom geometry
    // intact until its handedness and shader inputs have equivalent coverage.
    || (mesh.nonUniformScaling && (
      !mesh.isVerticesDataPresent(BABYLON.VertexBuffer.NormalKind)
      || mesh.isVerticesDataPresent(BABYLON.VertexBuffer.TangentKind)
    ))
    || !Number.isFinite(mesh.getWorldMatrix().determinant())
    || mesh.getWorldMatrix().determinant() === 0
    || mesh.instances?.length || mesh.hasThinInstances
    || mesh.subMeshes?.length !== 1 || mesh.visibility !== 1
    || !mesh.isVisible || mesh.billboardMode || mesh.infiniteDistance
    || (!allowCoverageObs && mesh.onBeforeBindObservable.hasObservers())
    || mesh.onBeforeRenderObservable.hasObservers()
    || (!allowCoverageObs && mesh.onAfterRenderObservable.hasObservers())
    || mesh.onAfterWorldMatrixUpdateObservable.hasObservers()
    || mesh.onDisposeObservable.hasObservers()
    || mesh.getVerticesDataKinds().some(kind => mesh.getVertexBuffer(kind)?.isUpdatable())
  ) return false;
  for (let node = mesh; node; node = node.parent) {
    const metadata = node.metadata;
    if (!node.isWorldMatrixFrozen || node.animations?.length || node.actionManager
      || (node._runtimePlacement && !fixedPlacementRoots?.has(node)) || node._scheduledSceneObject
      || metadata?.runtimeObject || metadata?.runtimeSurface
      || metadata?.localEffect || metadata?.nativeAseqSceneObject
      || metadata?.arcadeSuppressedVariant || metadata?.environmentSurfaceVariant
      || Object.keys(metadata || {}).some(key => key.startsWith("interactive"))) return false;
    // A whole layer can be inactive until night/winter. Disabled subtrees
    // inside it have a separate owner (for example AUTH geometry masks).
    if (node === root) return true;
    if (!node.isEnabled(false)) return false;
  }
  return false;
}

function yieldBatchWork() {
  return globalThis.scheduler?.yield
    ? globalThis.scheduler.yield()
    : new Promise(resolve => setTimeout(resolve, 0));
}

/** Explicit offline layer entry point. Gameplay never approves placed roots. */
export async function batchStaticSceneryLayer(root, {
  signal, yieldWork = yieldBatchWork, workBudgetMs = WORK_BUDGET_MS,
  cellSize = STATIC_WORLD_BATCH_CELL_SIZE, fixedPlacementRoots,
  workBudget = {checkpoint: performance.now()},
} = {}) {
  const batches = batchMapRoot(root, {
    eligible: (mesh, owner) => immutableMt5Mesh(mesh, owner, {fixedPlacementRoots}),
    label: "mt5", cellSize,
  });
  let step;
  do {
    signal?.throwIfAborted();
    step = batches.next();
    if (!step.done && performance.now() - workBudget.checkpoint >= workBudgetMs) {
      await yieldWork();
      signal?.throwIfAborted();
      workBudget.checkpoint = performance.now();
    }
  } while (!step.done);
  return step.value;
}

/**
 * Gameplay-only finalization, after surface edits/runtime ownership and before
 * building collision/render indices. Viewer inspection never calls this.
 * Transparent/custom-rendered surfaces, props, actors and owned subtrees keep
 * their original meshes, callbacks and ordering.
 */
export async function batchStaticWorldRoots(roots, {
  signal, yieldWork = yieldBatchWork, workBudgetMs = WORK_BUDGET_MS,
  cellSize = STATIC_WORLD_BATCH_CELL_SIZE,
} = {}) {
  const results = [];
  // Share the deadline across small layers too. Resetting it at every root can
  // turn many individually cheap layers into one long uninterruptible task.
  const workBudget = {checkpoint: performance.now()};
  for (const root of roots) {
    signal?.throwIfAborted();
    if (!isWorldMapFile(root._filename || "") || root._mt5CharacterRig || root._preparedModelTemplate
      || root._runtimePlacement || root._scheduledSceneObject
      || root.metadata?.staticBatchInputMeshCount !== undefined) continue;
    const result = await batchStaticSceneryLayer(root, {signal, yieldWork, workBudgetMs, cellSize, workBudget});
    results.push({filename: root._filename, ...result});
  }
  return results;
}

/**
 * Wrap-aware bilinear RGBA resampler for packing small power-of-two textures
 * (32x32, 64x64) into a shared 2D texture array layer without border bleeding.
 */
export function resampleRgbaWrapAware(src, srcW, srcH, dstW, dstH, wrapU = 1, wrapV = 1) {
  if (srcW === dstW && srcH === dstH) return src;
  const dst = new Uint8Array(dstW * dstH * 4);
  const sampleCoord = (idx, size, mode) => {
    if (mode === 1) return ((idx % size) + size) % size;
    if (mode === 2) {
      const period = size * 2;
      const m = ((idx % period) + period) % period;
      return m < size ? m : (period - 1 - m);
    }
    return idx < 0 ? 0 : idx >= size ? size - 1 : idx;
  };
  for (let y = 0; y < dstH; y += 1) {
    const fy = ((y + 0.5) * srcH) / dstH - 0.5;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    const sy0 = sampleCoord(y0, srcH, wrapV);
    const sy1 = sampleCoord(y0 + 1, srcH, wrapV);
    for (let x = 0; x < dstW; x += 1) {
      const fx = ((x + 0.5) * srcW) / dstW - 0.5;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const sx0 = sampleCoord(x0, srcW, wrapU);
      const sx1 = sampleCoord(x0 + 1, srcW, wrapU);
      const i00 = (sy0 * srcW + sx0) * 4;
      const i10 = (sy0 * srcW + sx1) * 4;
      const i01 = (sy1 * srcW + sx0) * 4;
      const i11 = (sy1 * srcW + sx1) * 4;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      const o = (y * dstW + x) * 4;
      dst[o] = Math.round(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
      dst[o + 1] = Math.round(src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11);
      dst[o + 2] = Math.round(src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11);
      dst[o + 3] = Math.round(src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11);
    }
  }
  return dst;
}

function textureTransposeFlag(texture) {
  const fmt = texture?._pvrDataFormat
    ?? texture?.getInternalTexture?.()?._pvrDataFormat
    ?? null;
  if (fmt === null || fmt === undefined) return true;
  return !NATIVE_PVR_DATA_FORMATS.has(fmt);
}

function materialCompatibilityKey(material) {
  const isCoverage = material instanceof Mt5AlphaToCoverageMaterial;
  const scalars = MATERIAL_SCALAR_KEYS.map(key => material[key]);
  const colors = MATERIAL_COLOR_KEYS.map(key => {
    const c = material[key];
    return c ? `${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)}` : "none";
  });
  return JSON.stringify([material._mt5AlphaMode || "opaque", isCoverage, scalars, colors]);
}

function createArrayMaterialFromTemplate(scene, template, arrayTex, pluginOptions, name) {
  const isCoverage = template instanceof Mt5AlphaToCoverageMaterial;
  const mat = isCoverage
    ? new Mt5AlphaToCoverageMaterial(name, scene)
    : new SceneStandardMaterial(name, scene);
  for (const key of MATERIAL_SCALAR_KEYS) {
    if (template[key] !== undefined) mat[key] = template[key];
  }
  const requiredLights = Math.max(4, scene._requiredMaxSimultaneousLights || 4);
  if ((mat.maxSimultaneousLights || 4) < requiredLights) {
    mat.maxSimultaneousLights = requiredLights;
  }
  for (const key of MATERIAL_COLOR_KEYS) {
    if (template[key]) mat[key] = template[key].clone();
  }
  mat._mt5AlphaMode = template._mt5AlphaMode;
  mat._mt5PreservesAlphaForCoverage = isCoverage;
  mat.diffuseTexture = null;
  new SceneryTextureArrayMaterial(mat, arrayTex, pluginOptions);
  return mat;
}

/**
 * Pack compatible single-texture opaque or alphatest meshes into WebGL2
 * RawTexture2DArray materials at runtime so subsequent mesh merging collapses
 * multi-texture surfaces into a single draw call while preserving HD texture
 * overlay metadata (pixel hashes and texture IDs).
 */
export function packStaticMeshesIntoTextureArrays(scene, meshes, {
  maxArrayLayers = 64,
  allowAlphaTest = true,
  allowBlend = false,
  allowResize = false,
  maxResizeDim = 256,
  label = "rt_array",
} = {}) {
  const engine = scene?.getEngine?.();
  if (!engine || engine.webGLVersion < 2 || engine.isWebGPU || !meshes?.length) {
    return { packedMeshCount: 0, arrayCount: 0 };
  }

  const groups = new Map();
  for (const mesh of meshes) {
    const material = mesh?.material;
    if (
      !material
      || !(material instanceof SceneStandardMaterial)
      || material._sceneryTextureArrayPlugin
      || material.pluginManager?._activePlugins?.length
      || material.getActiveTextures().some(t => t !== material.diffuseTexture)
    ) continue;
    const alphaMode = material._mt5AlphaMode || (
      material.transparencyMode === BABYLON.Material.MATERIAL_OPAQUE ? "opaque" : null
    );
    const isOpaque = alphaMode === "opaque";
    const isAlphaTest = allowAlphaTest && alphaMode === "alphatest";
    const isBlend = allowBlend && alphaMode === "blend" && !material.separateCullingPass;
    if (!isOpaque && !isAlphaTest && !isBlend) continue;
    if (material.alpha !== 1) continue;
    const tex = material.diffuseTexture;
    if (!tex || tex._isEnhancedHdTexture || tex.isRenderTarget) continue;
    if (isOpaque && tex.hasAlpha) continue;
    if (
      tex.level !== 1
      || tex.coordinatesIndex !== 0
      || tex.uScale !== 1 || tex.vScale !== 1
      || tex.uOffset !== 0 || tex.vOffset !== 0
      || tex.uAng !== 0 || tex.vAng !== 0 || tex.wAng !== 0
    ) continue;
    if (
      !mesh.isVerticesDataPresent(BABYLON.VertexBuffer.UVKind)
      || mesh.isVerticesDataPresent(BABYLON.VertexBuffer.UV2Kind)
    ) continue;

    const internal = tex.getInternalTexture?.();
    const pixels = internal?._bufferView;
    const { width, height } = tex.getSize();
    if (
      !(pixels instanceof Uint8Array)
      || width <= 0 || height <= 0
      || pixels.length !== width * height * 4
      || internal.format !== BABYLON.Constants.TEXTUREFORMAT_RGBA
      || internal.type !== BABYLON.Constants.TEXTURETYPE_UNSIGNED_BYTE
    ) continue;
    const canResize = allowResize && isOpaque && width <= maxResizeDim && height <= maxResizeDim;
    const dimKey = canResize ? "resized" : `${width}x${height}`;
    const groupKey = [
      materialCompatibilityKey(material),
      dimKey,
      tex.wrapU, tex.wrapV,
      tex.samplingMode,
      internal.generateMipMaps ? 1 : 0,
      internal.invertY ? 1 : 0,
      tex.gammaSpace ? 1 : 0,
    ].join("|");
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        template: material,
        isAlphaTest,
        isBlend,
        canResize,
        wrapU: tex.wrapU,
        wrapV: tex.wrapV,
        samplingMode: tex.samplingMode,
        generateMipMaps: Boolean(internal.generateMipMaps),
        invertY: Boolean(internal.invertY),
        gammaSpace: tex.gammaSpace !== false,
        anisotropicFilteringLevel: tex.anisotropicFilteringLevel || 1,
        textures: new Map(),
        entries: [],
      };
      groups.set(groupKey, group);
    }
    const pixelHash = tex._shenmuePixelHash || internal._shenmuePixelHash || null;
    const texIdHex = tex._shenmueTextureIdHex || internal._shenmueTextureIdHex || null;
    const texKey = pixelHash || texIdHex || internal.uniqueId;
    if (!group.textures.has(texKey)) {
      group.textures.set(texKey, {
        pixels,
        width,
        height,
        hash: pixelHash,
        textureId: texIdHex,
        transpose: textureTransposeFlag(tex),
      });
    }
    group.entries.push({ mesh, texKey, oldMaterial: material });
  }

  let packedMeshCount = 0;
  let arrayCount = 0;
  // Track materials to freeze and replaced source materials for batched cleanup.
  const newlyFrozenMaterials = new Set();
  const replacedMaterials = new Set();

  for (const group of groups.values()) {
    const texKeys = [...group.textures.keys()];
    if (texKeys.length < 2) continue;

    for (let start = 0; start < texKeys.length; start += maxArrayLayers) {
      const chunkKeys = texKeys.slice(start, start + maxArrayLayers);
      const chunkSet = new Set(chunkKeys);
      let dstW = 0;
      let dstH = 0;
      for (const k of chunkKeys) {
        const t = group.textures.get(k);
        if (t.width > dstW) dstW = t.width;
        if (t.height > dstH) dstH = t.height;
      }
      const layerBytes = dstW * dstH * 4;
      const packedPixels = new Uint8Array(layerBytes * chunkKeys.length);
      const layerHashes = [];
      const layerTextureIds = [];
      const layerTransposeFlags = [];
      const keyToLayer = new Map();

      chunkKeys.forEach((k, layerIdx) => {
        const t = group.textures.get(k);
        const layerData = (t.width === dstW && t.height === dstH)
          ? t.pixels
          : resampleRgbaWrapAware(t.pixels, t.width, t.height, dstW, dstH, group.wrapU, group.wrapV);
        packedPixels.set(layerData, layerIdx * layerBytes);
        layerHashes.push(t.hash || null);
        layerTextureIds.push(t.textureId || null);
        layerTransposeFlags.push(t.transpose);
        keyToLayer.set(k, layerIdx);
      });

      const arrayTex = new BABYLON.RawTexture2DArray(
        packedPixels,
        dstW,
        dstH,
        chunkKeys.length,
        BABYLON.Constants.TEXTUREFORMAT_RGBA,
        scene,
        group.generateMipMaps,
        group.invertY,
        group.samplingMode,
      );
      arrayTex.name = `${label}_tex_${arrayCount}`;
      arrayTex.wrapU = group.wrapU;
      arrayTex.wrapV = group.wrapV;
      arrayTex.gammaSpace = group.gammaSpace;
      arrayTex.anisotropicFilteringLevel = group.anisotropicFilteringLevel;
      const arrayInternal = arrayTex.getInternalTexture?.();
      if (arrayInternal) arrayInternal._bufferView = null;

      const isCoverage = group.template instanceof Mt5AlphaToCoverageMaterial;
      const mat = createArrayMaterialFromTemplate(
        scene,
        group.template,
        arrayTex,
        {
          layerHashes,
          layerTextureIds,
          layerTransposeFlags,
          arraySettings: {
            width: dstW,
            height: dstH,
            wrapU: group.wrapU,
            wrapV: group.wrapV,
            samplingMode: group.samplingMode,
            generateMipMaps: group.generateMipMaps,
            invertY: group.invertY,
            gammaSpace: group.gammaSpace,
            anisotropicFilteringLevel: group.anisotropicFilteringLevel,
          },
          useAlphaFromArray: group.isAlphaTest || group.isBlend,
          alphaTestDiscard: group.isAlphaTest && !isCoverage,
        },
        `${label}_mat_${arrayCount}`,
      );
      arrayCount += 1;

      let allSourcesFrozen = true;
      for (const entry of group.entries) {
        if (!chunkSet.has(entry.texKey)) continue;
        const layer = keyToLayer.get(entry.texKey);
        const uv2 = new Float32Array(entry.mesh.getTotalVertices() * 2);
        for (let i = 0; i < uv2.length; i += 2) uv2[i] = layer;
        entry.mesh.setVerticesData(BABYLON.VertexBuffer.UV2Kind, uv2, false);
        if (!entry.oldMaterial.isFrozen) allSourcesFrozen = false;
        replacedMaterials.add(entry.oldMaterial);
        entry.mesh.material = mat;
        if (isCoverage) entry.mesh._mt5AlphaToCoverage = true;
        packedMeshCount += 1;
      }
      if (allSourcesFrozen) newlyFrozenMaterials.add(mat);
    }
  }
  if (newlyFrozenMaterials.size > 0) {
    freezeMaterialsInScene(scene, newlyFrozenMaterials);
  }

  // Dispose replaced non-prepared materials whose last mesh owner moved onto a
  // packed array material. Prepared bundle materials are owned by bundle.dispose().
  if (replacedMaterials.size > 0) {
    const stillUsed = new Set();
    for (const mesh of scene.meshes) {
      if (mesh?.material) stillUsed.add(mesh.material);
    }
    const candidateTextures = new Set();
    for (const mat of replacedMaterials) {
      if (stillUsed.has(mat) || mat.isDisposed?.() || String(mat.name || "").startsWith("prepared_")) continue;
      for (const tex of mat.getActiveTextures?.() || []) {
        if (tex && !tex.isRenderTarget) candidateTextures.add(tex);
      }
      mat.dispose(false, false, true);
    }
    if (candidateTextures.size > 0) {
      for (const mat of scene.materials) {
        for (const tex of mat.getActiveTextures?.() || []) candidateTextures.delete(tex);
      }
      for (const tex of candidateTextures) {
        if (!tex.isDisposed) tex.dispose();
      }
    }
  }

  return { packedMeshCount, arrayCount };
}

function controlledVariantSuffixesForProfile(variantProfile) {
  const suffixes = new Set();
  if (!variantProfile) return suffixes;
  for (const suffix of variantProfile.alwaysHide || []) {
    if (suffix) suffixes.add(String(suffix).toUpperCase());
  }
  const addEntry = (entry) => {
    if (!entry) return;
    if (Array.isArray(entry)) {
      for (const item of entry) if (item) suffixes.add(String(item).toUpperCase());
    } else {
      suffixes.add(String(entry).toUpperCase());
    }
  };
  for (const group of variantProfile.groups || []) {
    for (const entry of group.variants || []) addEntry(entry);
  }
  for (const group of variantProfile.surfaceGroups || []) {
    for (const asset of group.assets || []) addEntry(asset);
  }
  return suffixes;
}

function controlledMapLayersForWorld(world) {
  const layers = new Set();
  const area = String(world?.nativeArea || "").toUpperCase();
  const nativeDef = area ? nativeMapLayerDefinition(area) : null;
  if (nativeDef?.controlledLayers) {
    for (const layer of nativeDef.controlledLayers) layers.add(layer);
  }
  const timed = world?.timedMapLayers;
  if (timed) {
    for (const pair of timed.dayEveningPairs || []) {
      for (const layer of pair) layers.add(layer);
    }
    for (const layer of timed.nightOnlyLayers || []) layers.add(layer);
  }
  return {
    layers,
    modelPrefix: String(nativeDef?.modelPrefix || timed?.modelPrefix || world?.prefix || "").toUpperCase(),
  };
}

function filenameMatchesAnySuffix(filename, suffixes) {
  if (!filename || suffixes.size === 0) return false;
  const upper = String(filename).toUpperCase();
  for (const suffix of suffixes) {
    if (upper.includes(`_${suffix}.`) || upper.includes(`_${suffix}_`)) return true;
  }
  return false;
}

function isPermanentStaticWorldRoot(root, { controlledSuffixes, controlledLayers, modelPrefix }) {
  if (!root || !root.isEnabled(false) || !root.isWorldMatrixFrozen) return false;
  if (
    root._mt5CharacterRig || root._mt7CharacterGpuRig
    || root._preparedModelTemplate
    || root._runtimePlacement || root._scheduledSceneObject
    || root._mt7MapEffectDefinition
    || root.animations?.length || root.actionManager
    || root.metadata?.nativeAseqSceneObject
    || root.metadata?.runtimeObject || root.metadata?.runtimeSurface
    || root.metadata?.arcadeSuppressedVariant
    || Object.keys(root.metadata || {}).some(key => key.startsWith("interactive"))
  ) return false;

  const filename = root._filename || "";
  const isFixedPlacementLayer = !filename
    && root.metadata?.staticBatchInputMeshCount !== undefined
    && String(root.name || "").endsWith("-fixed-placements");
  if (!isFixedPlacementLayer && !isWorldMapFile(filename)) return false;
  if (filenameMatchesAnySuffix(filename, controlledSuffixes)) return false;
  if (filename && modelPrefix && controlledLayers.size > 0) {
    const layer = numberedMapLayer(filename, modelPrefix);
    if (layer !== null && controlledLayers.has(layer)) return false;
  }
  return true;
}

function immutableStaticBlendMapMesh(mesh, root) {
  if (
    !mesh.material || mesh.material.getClassName() === "MultiMaterial"
    || mesh.material._mt5AlphaMode !== "blend"
    || mesh.material.separateCullingPass
    || mesh.skeleton || mesh.morphTargetManager || mesh.isAnInstance
    || (mesh.nonUniformScaling && (
      !mesh.isVerticesDataPresent(BABYLON.VertexBuffer.NormalKind)
      || mesh.isVerticesDataPresent(BABYLON.VertexBuffer.TangentKind)
    ))
    || !Number.isFinite(mesh.getWorldMatrix().determinant())
    || mesh.getWorldMatrix().determinant() === 0
    || mesh.instances?.length || mesh.hasThinInstances
    || mesh.subMeshes?.length !== 1 || mesh.visibility !== 1
    || !mesh.isVisible || mesh.billboardMode || mesh.infiniteDistance
    || mesh.onBeforeBindObservable.hasObservers()
    || mesh.onBeforeRenderObservable.hasObservers()
    || mesh.onAfterRenderObservable.hasObservers()
    || mesh.onAfterWorldMatrixUpdateObservable.hasObservers()
    || mesh.onDisposeObservable.hasObservers()
    || mesh.getVerticesDataKinds().some(kind => mesh.getVertexBuffer(kind)?.isUpdatable())
  ) return false;
  for (let node = mesh; node; node = node.parent) {
    const metadata = node.metadata;
    if (!node.isWorldMatrixFrozen || node.animations?.length || node.actionManager
      || node._runtimePlacement || node._scheduledSceneObject
      || metadata?.runtimeObject || metadata?.runtimeSurface
      || metadata?.localEffect || metadata?.nativeAseqSceneObject
      || metadata?.arcadeSuppressedVariant || metadata?.environmentSurfaceVariant
      || Object.keys(metadata || {}).some(key => key.startsWith("interactive"))) return false;
    if (node === root) return true;
    if (!node.isEnabled(false)) return false;
  }
  return false;
}

/**
 * Merge compatible meshes across permanent, always-enabled world map roots
 * (never toggling by time/season/weather/native layer rules) after collision
 * and ownership have settled. Collapses fragmented MAP/MAP01/MAP04/... draws
 * that already share SceneryTextureArrayMaterial or compatible alphatest/blend
 * materials into a small number of spatial cells.
 */
export async function batchPermanentStaticWorldRoots(scene, roots, {
  world = null,
  variantProfile = null,
  cellSize = 192,
  includeBlend = true,
  blendCellSize = 48,
  signal = null,
  yieldWork = yieldBatchWork,
  workBudgetMs = WORK_BUDGET_MS,
} = {}) {
  if (!scene || !roots?.length || world?.id === "arcade") {
    return { mergedRoot: null, inputMeshCount: 0, outputMeshCount: 0, mergedSourceMeshCount: 0 };
  }
  const controlledSuffixes = controlledVariantSuffixesForProfile(variantProfile);
  const { layers: controlledLayers, modelPrefix } = controlledMapLayersForWorld(world);
  const permanentRoots = roots.filter(root => isPermanentStaticWorldRoot(root, {
    controlledSuffixes,
    controlledLayers,
    modelPrefix,
  }));
  if (permanentRoots.length === 0) {
    return { mergedRoot: null, inputMeshCount: 0, outputMeshCount: 0, mergedSourceMeshCount: 0 };
  }

  const opaqueItems = [];
  const blendItems = [];
  for (const root of permanentRoots) {
    signal?.throwIfAborted();
    const mapLayer = root._filename && modelPrefix
      ? numberedMapLayer(root._filename, modelPrefix)
      : null;
    for (const mesh of root.getChildMeshes(false)) {
      if (
        mesh.getTotalVertices() <= 0
        || mesh.getTotalIndices() <= 0
        || !mesh.isEnabled(false)
        || mesh.checkCollisions
      ) continue;
      if (immutableMt5Mesh(mesh, root)) {
        opaqueItems.push({ mesh, root, mapLayer });
      } else if (includeBlend && immutableStaticBlendMapMesh(mesh, root)) {
        blendItems.push({ mesh, root, mapLayer });
      }
    }
  }

  if (opaqueItems.length + blendItems.length < 2) {
    return { mergedRoot: null, inputMeshCount: 0, outputMeshCount: 0, mergedSourceMeshCount: 0 };
  }

  // Pack permanent single-texture alphatest/opaque meshes (and static map blend
  // meshes) into 2D texture arrays before merging so matching-size surfaces
  // collapse to a handful of draws.
  packStaticMeshesIntoTextureArrays(
    scene,
    opaqueItems.map(item => item.mesh),
    { allowAlphaTest: true, allowResize: false, label: "world_perm_array" },
  );
  if (includeBlend && blendItems.length >= 2) {
    packStaticMeshesIntoTextureArrays(
      scene,
      blendItems.map(item => item.mesh),
      { allowAlphaTest: false, allowBlend: true, allowResize: false, label: "world_perm_blend_array" },
    );
  }

  const groups = new Map();
  const groupItems = (items, bucketCellSize, kindTag) => {
    for (const item of items) {
      const { mesh } = item;
      mesh.computeWorldMatrix(true);
      const center = mesh.getBoundingInfo().boundingBox.centerWorld;
      const key = [
        kindTag,
        mesh.material?.uniqueId ?? "none",
        Math.floor(center.x / bucketCellSize),
        Math.floor(center.z / bucketCellSize),
        ...RENDER_PROPERTIES.map(prop => mesh[prop]),
        ...SURFACE_PROPERTIES.map(prop => mesh.metadata?.[prop]),
        mesh.getVerticesDataKinds().slice().sort().join(","),
      ].join(":");
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(item);
    }
  };
  groupItems(opaqueItems, cellSize, "opq");
  if (includeBlend) groupItems(blendItems, blendCellSize, "bld");

  let mergedRoot = null;
  let mergedSourceMeshCount = 0;
  let outputMeshCount = 0;
  let batchIndex = 0;
  let checkpoint = performance.now();

  for (const items of groups.values()) {
    signal?.throwIfAborted();
    if (items.length < 2) {
      outputMeshCount += items.length;
      continue;
    }
    if (!mergedRoot) {
      mergedRoot = new BABYLON.TransformNode("static_world_merged_batch", scene);
      mergedRoot.freezeWorldMatrix();
      mergedRoot.metadata = {
        staticWorldMergedBatch: true,
      };
    }
    const meshes = items.map(item => item.mesh);
    const source = meshes[0];
    const properties = Object.fromEntries(RENDER_PROPERTIES.map(prop => [prop, source[prop]]));
    const sourceLayers = new Set();
    for (const item of items) {
      if (item.mapLayer !== null) sourceLayers.add(item.mapLayer);
      for (const existingLayer of item.mesh.metadata?.sourceMapLayers || []) {
        sourceLayers.add(existingLayer);
      }
    }
    const metadata = {
      ...staticMetadata(source, meshes.length),
      staticBatchSources: sourceRanges(meshes),
      ...(sourceLayers.size > 0 ? { sourceMapLayers: [...sourceLayers] } : {}),
    };
    if (meshes.some(mesh => mesh.metadata?.sceneryPlacement)) {
      delete metadata.sceneryPlacement;
      delete metadata.sourceModel;
    }
    const normals = mergedNormalsInRootSpace(meshes, mergedRoot);
    const merged = BABYLON.Mesh.MergeMeshes(meshes, true, true);
    if (!merged) {
      outputMeshCount += meshes.length;
      continue;
    }
    merged.name = `world_perm_batch_${batchIndex++}`;
    if (normals) merged.setVerticesData(BABYLON.VertexBuffer.NormalKind, normals, false);
    merged.parent = mergedRoot;
    Object.assign(merged, properties);
    if (source._mt5AlphaToCoverage) merged._mt5AlphaToCoverage = true;
    merged.metadata = metadata;
    freezeStaticMeshBounds(merged);
    mergedSourceMeshCount += meshes.length;
    outputMeshCount += 1;

    if (performance.now() - checkpoint >= workBudgetMs) {
      await yieldWork();
      signal?.throwIfAborted();
      checkpoint = performance.now();
    }
  }

  return {
    mergedRoot,
    inputMeshCount: opaqueItems.length + blendItems.length,
    outputMeshCount,
    mergedSourceMeshCount,
  };
}

function interactiveMetadataKey(metadata) {
  if (!metadata) return "";
  const entries = [];
  for (const [key, value] of Object.entries(metadata)) {
    if (key.startsWith("interactive") || key === "runtimeObject") {
      entries.push([key, value]);
    }
  }
  return entries;
}

function sameMetadataRefs(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
  }
  return true;
}

/**
 * Compact multi-texture opaque/alphatest child meshes inside rigid non-prepared
 * placement roots (e.g. Dobuita DBN99* shop signs) and rigid scheduled scene
 * objects (e.g. rolling shutters whose root translates as a single rigid body).
 * Preserves root identity, visibility toggling, and interaction metadata.
 */
export async function batchRigidPlacementRoots(scene, roots, {
  signal = null,
  yieldWork = yieldBatchWork,
  workBudgetMs = WORK_BUDGET_MS,
} = {}) {
  if (!scene || !roots?.length) {
    return { batchedRoots: 0, inputMeshCount: 0, outputMeshCount: 0 };
  }
  let batchedRoots = 0;
  let inputMeshCount = 0;
  let outputMeshCount = 0;
  let checkpoint = performance.now();

  for (const root of roots) {
    signal?.throwIfAborted();
    const isFrozenPlacement = root?._runtimePlacement === true && root.isWorldMatrixFrozen === true;
    const isScheduledRigid = root?._scheduledSceneObject === true;
    if (
      (!isFrozenPlacement && !isScheduledRigid)
      || root._preparedModelTemplate
      || root._mt5CharacterRig || root._mt7CharacterGpuRig
      || root.animations?.length || root.actionManager
      || root.metadata?.rigidPlacementBatched
    ) continue;

    const candidates = root.getChildMeshes(false).filter(mesh => {
      if (
        mesh.getTotalVertices() <= 0
        || mesh.getTotalIndices() <= 0
        || !mesh.material
        || mesh.material.getClassName() === "MultiMaterial"
        || (mesh.material.needAlphaBlendingForMesh(mesh) && (
          mesh.material._mt5AlphaMode !== "blend"
          || mesh.material.separateCullingPass
        ))
        || mesh.skeleton || mesh.morphTargetManager || mesh.isAnInstance
        || mesh.instances?.length || mesh.hasThinInstances
        || mesh.subMeshes?.length !== 1 || mesh.visibility !== 1
        || !mesh.isVisible || mesh.billboardMode || mesh.infiniteDistance
        || mesh.onBeforeRenderObservable.hasObservers()
        || mesh.onAfterWorldMatrixUpdateObservable.hasObservers()
        || mesh.onDisposeObservable.hasObservers()
        || (!hasOnlyAlphaToCoverageObservers(mesh) && (
          mesh.onBeforeBindObservable.hasObservers()
          || mesh.onAfterRenderObservable.hasObservers()
        ))
        || mesh.getVerticesDataKinds().some(kind => mesh.getVertexBuffer(kind)?.isUpdatable())
      ) return false;
      for (let node = mesh; node && node !== root; node = node.parent) {
        if (
          !node.isEnabled(false)
          || node.animations?.length || node.actionManager
          || node.metadata?.runtimeSurface
          || node.metadata?.localEffect
          || node.metadata?.nativeAseqSceneObject
          || node.metadata?.arcadeSuppressedVariant
          || node.metadata?.environmentSurfaceVariant
        ) return false;
      }
      return true;
    });

    if (candidates.length < 2) continue;
    inputMeshCount += candidates.length;

    root.computeWorldMatrix(true);
    const inverseRoot = BABYLON.Matrix.Invert(root.getWorldMatrix());
    for (const mesh of candidates) mesh.computeWorldMatrix(true);

    // Pack same-root rigid textures into a shared 2D texture array first so
    // multi-texture shop signs and shutters collapse into 1-2 draw calls.
    packStaticMeshesIntoTextureArrays(scene, candidates, {
      allowAlphaTest: true,
      allowBlend: true,
      allowResize: true,
      maxResizeDim: 256,
      label: "rigid_prop_array",
    });

    // Group compatible meshes that share identical material, properties, and
    // interactive metadata references.
    const groups = [];
    for (const mesh of candidates) {
      const metaRefs = interactiveMetadataKey(mesh.metadata);
      const baseKey = [
        mesh.material?.uniqueId ?? "none",
        ...RENDER_PROPERTIES.map(prop => mesh[prop]),
        ...SURFACE_PROPERTIES.map(prop => mesh.metadata?.[prop]),
        mesh.getVerticesDataKinds().slice().sort().join(","),
      ].join(":");
      let group = groups.find(g => g.baseKey === baseKey && sameMetadataRefs(g.metaRefs, metaRefs));
      if (!group) {
        group = { baseKey, metaRefs, meshes: [] };
        groups.push(group);
      }
      group.meshes.push(mesh);
    }

    let rootMergedAny = false;
    let batchIdx = 0;
    for (const group of groups) {
      const meshes = group.meshes;
      if (meshes.length < 2) {
        outputMeshCount += meshes.length;
        continue;
      }
      const source = meshes[0];
      const properties = Object.fromEntries(RENDER_PROPERTIES.map(prop => [prop, source[prop]]));
      const metadata = {
        ...staticMetadata(source, meshes.length),
        staticBatchSources: sourceRanges(meshes),
      };
      const normals = mergedNormalsInRootSpace(meshes, root);
      const merged = BABYLON.Mesh.MergeMeshes(meshes, true, true);
      if (!merged) {
        outputMeshCount += meshes.length;
        continue;
      }
      merged.name = `${root.name || "rigid"}_batch_${batchIdx++}`;
      if (!inverseRoot.isIdentity()) merged.bakeTransformIntoVertices(inverseRoot);
      if (normals) merged.setVerticesData(BABYLON.VertexBuffer.NormalKind, normals, false);
      merged.parent = root;
      Object.assign(merged, properties);
      if (source._mt5AlphaToCoverage) merged._mt5AlphaToCoverage = true;
      merged.metadata = metadata;
      if (isFrozenPlacement) freezeStaticMeshBounds(merged);
      rootMergedAny = true;
      outputMeshCount += 1;
    }

    if (rootMergedAny) {
      root.metadata = { ...(root.metadata || {}), rigidPlacementBatched: true };
      batchedRoots += 1;
    }

    if (performance.now() - checkpoint >= workBudgetMs) {
      await yieldWork();
      signal?.throwIfAborted();
      checkpoint = performance.now();
    }
  }

  return { batchedRoots, inputMeshCount, outputMeshCount };
}

/**
 * Compact alphatest and single-pass blend meshes WITHIN each controlled/toggled
 * static map root (such as seasonal MAP23/MAP24 or timed MAP02/MAP08/MAP10..22)
 * without crossing root boundaries, so root.setEnabled() toggles remain exact.
 */
export async function batchControlledStaticMapRoots(scene, roots, {
  world = null,
  variantProfile = null,
  cellSize = 192,
  blendCellSize = 48,
  signal = null,
  yieldWork = yieldBatchWork,
  workBudgetMs = WORK_BUDGET_MS,
} = {}) {
  if (!scene || !roots?.length || world?.id === "arcade") {
    return { batchedRoots: 0, mergedSourceMeshCount: 0 };
  }
  const controlledSuffixes = controlledVariantSuffixesForProfile(variantProfile);
  const { layers: controlledLayers, modelPrefix } = controlledMapLayersForWorld(world);
  let batchedRoots = 0;
  let mergedSourceMeshCount = 0;
  let checkpoint = performance.now();

  for (const root of roots) {
    signal?.throwIfAborted();
    const filename = root?._filename || "";
    if (
      !filename || !isWorldMapFile(filename) || !root.isWorldMatrixFrozen
      || root._mt5CharacterRig || root._mt7CharacterGpuRig
      || root._preparedModelTemplate || root._runtimePlacement
      || root._scheduledSceneObject || root._mt7MapEffectDefinition
      || root.animations?.length || root.actionManager
      || root.metadata?.nativeAseqSceneObject
      || root.metadata?.runtimeObject || root.metadata?.runtimeSurface
    ) continue;
    // Only handle controlled/toggled roots here (permanent roots were already
    // merged across roots by batchPermanentStaticWorldRoots).
    const layer = modelPrefix ? numberedMapLayer(filename, modelPrefix) : null;
    const isControlled = filenameMatchesAnySuffix(filename, controlledSuffixes)
      || (layer !== null && controlledLayers.has(layer));
    if (!isControlled) continue;

    const opaqueItems = [];
    const blendItems = [];
    for (const mesh of root.getChildMeshes(false)) {
      if (
        mesh.getTotalVertices() <= 0
        || mesh.getTotalIndices() <= 0
        || !mesh.isEnabled(false)
        || mesh.checkCollisions
      ) continue;
      if (immutableMt5Mesh(mesh, root)) opaqueItems.push(mesh);
      else if (immutableStaticBlendMapMesh(mesh, root)) blendItems.push(mesh);
    }
    if (opaqueItems.length + blendItems.length < 2) continue;

    if (opaqueItems.length >= 2) {
      packStaticMeshesIntoTextureArrays(scene, opaqueItems, {
        allowAlphaTest: true,
        allowResize: false,
        label: "world_ctrl_array",
      });
    }
    if (blendItems.length >= 2) {
      packStaticMeshesIntoTextureArrays(scene, blendItems, {
        allowAlphaTest: false,
        allowBlend: true,
        allowResize: false,
        label: "world_ctrl_blend_array",
      });
    }

    root.computeWorldMatrix(true);
    const inverseRoot = BABYLON.Matrix.Invert(root.getWorldMatrix());
    const groups = new Map();
    const addGrouped = (meshes, bucketCellSize, tag) => {
      for (const mesh of meshes) {
        mesh.computeWorldMatrix(true);
        const center = mesh.getBoundingInfo().boundingBox.centerWorld;
        const key = [
          tag,
          mesh.material?.uniqueId ?? "none",
          Math.floor(center.x / bucketCellSize),
          Math.floor(center.z / bucketCellSize),
          ...RENDER_PROPERTIES.map(prop => mesh[prop]),
          ...SURFACE_PROPERTIES.map(prop => mesh.metadata?.[prop]),
          mesh.getVerticesDataKinds().slice().sort().join(","),
        ].join(":");
        let list = groups.get(key);
        if (!list) {
          list = [];
          groups.set(key, list);
        }
        list.push(mesh);
      }
    };
    addGrouped(opaqueItems, cellSize, "opq");
    addGrouped(blendItems, blendCellSize, "bld");

    let rootMerged = false;
    let batchIdx = 0;
    for (const meshes of groups.values()) {
      if (meshes.length < 2) continue;
      const source = meshes[0];
      const properties = Object.fromEntries(RENDER_PROPERTIES.map(prop => [prop, source[prop]]));
      const metadata = {
        ...staticMetadata(source, meshes.length),
        staticBatchSources: sourceRanges(meshes),
      };
      const normals = mergedNormalsInRootSpace(meshes, root);
      const merged = BABYLON.Mesh.MergeMeshes(meshes, true, true);
      if (!merged) continue;
      merged.name = `${root.name || "ctrl"}_batch_${batchIdx++}`;
      if (!inverseRoot.isIdentity()) merged.bakeTransformIntoVertices(inverseRoot);
      if (normals) merged.setVerticesData(BABYLON.VertexBuffer.NormalKind, normals, false);
      merged.parent = root;
      Object.assign(merged, properties);
      if (source._mt5AlphaToCoverage) merged._mt5AlphaToCoverage = true;
      merged.metadata = metadata;
      freezeStaticMeshBounds(merged);
      mergedSourceMeshCount += meshes.length;
      rootMerged = true;
    }
    if (rootMerged) batchedRoots += 1;

    if (performance.now() - checkpoint >= workBudgetMs) {
      await yieldWork();
      signal?.throwIfAborted();
      checkpoint = performance.now();
    }
  }
  return { batchedRoots, mergedSourceMeshCount };
}
