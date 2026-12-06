import * as B from "./babylonCore.js";
import { Mt5Loader, Mt5AlphaToCoverageMaterial } from "../Mt5Loader.js";
import {
  bleedTransparentEdgeRgb,
  buildAlphaAwareMipChain,
  uploadMipChain,
} from "../PvrDecoder.js";
import { SceneStandardMaterial } from "./SceneStandardMaterial.js";
import { SceneryTextureArrayMaterial } from "./SceneryTextureArrayMaterial.js";
import {
  batchStaticWorldRoots,
  batchStaticSceneryLayer,
  immutableMt5Mesh,
  resampleRgbaWrapAware,
} from "./StaticWorldBatching.js";
import { isWorldMapFile } from "../WorldMapFiles.js";
import {encodeModelTemplate, instantiateModelTemplate} from "./PreparedModelTemplates.js";
import {installWorldMt7MapEffect} from "./MapEffects.js";

export const SCENERY_BUNDLE_SCHEMA = "new-yokosuka-scenery-experiment-v5";
const COLORS = ["diffuseColor", "ambientColor", "emissiveColor", "specularColor"];
const MATERIAL = ["alpha", "backFaceCulling", "twoSidedLighting", "sideOrientation",
  "disableLighting", "specularPower", "maxSimultaneousLights", "useVertexColors",
  "useAlphaFromDiffuseTexture", "transparencyMode", "alphaCutOff", "zOffset", "zOffsetUnits",
  "separateCullingPass", "needDepthPrePass", "disableDepthWrite", "disableColorWrite",
  "fogEnabled", "useLogarithmicDepth", "useSpecularOverAlpha", "useReflectionOverAlpha"];
const MESH = ["sideOrientation", "alphaIndex", "renderingGroupId", "layerMask",
  "useVertexColors", "hasVertexAlpha", "isPickable", "checkCollisions", "receiveShadows",
  "applyFog", "visibility", "isVisible"];
const SAMPLER = ["wrapU", "wrapV", "uOffset", "vOffset", "uScale", "vScale",
  "uAng", "vAng", "wAng", "coordinatesIndex", "coordinatesMode", "level",
  "hasAlpha", "gammaSpace", "anisotropicFilteringLevel"];
const copy = value => JSON.parse(JSON.stringify(value));
const fields = (object, keys) => Object.fromEntries(keys.filter(key => object[key] !== undefined)
  .map(key => [key, object[key]]));
function enabledWithinRoot(mesh, root) {
  for (let node = mesh; node && node !== root; node = node.parent) if (!node.isEnabled(false)) return false;
  return true;
}
const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
  .map(value => value.toString(16).padStart(2, "0")).join("");

class BinaryWriter {
  chunks = [];
  length = 0;
  add(array) {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const span = {offset: this.length, length: array.length, type: array.constructor.name};
    this.chunks.push({offset: this.length, bytes});
    this.length += Math.ceil(bytes.byteLength / 4) * 4;
    return span;
  }
  finish() {
    const result = new Uint8Array(this.length);
    for (const chunk of this.chunks) result.set(chunk.bytes, chunk.offset);
    return result;
  }
}

const TYPES = {Float32Array, Uint32Array, Uint8Array};
function readSpan(binary, span) {
  const Type = TYPES[span?.type];
  if (!Type || !Number.isSafeInteger(span.offset) || span.offset < 0
    || !Number.isSafeInteger(span.length) || span.length < 0
    || span.offset % Type.BYTES_PER_ELEMENT !== 0
    || span.offset + span.length * Type.BYTES_PER_ELEMENT > binary.byteLength) {
    throw new Error("Invalid scenery bundle binary span");
  }
  return new Type(binary.buffer, binary.byteOffset + span.offset, span.length);
}

function materialRecord(material) {
  if (!(material instanceof B.StandardMaterial)
    || material.getActiveTextures().some(texture => texture !== material.diffuseTexture)
    || material.pluginManager?._activePlugins.length) {
    throw new Error(`Unsupported scenery material: ${material.name}`);
  }
  return {
    ...fields(material, MATERIAL),
    ...Object.fromEntries(COLORS.map(key => [key, material[key].asArray()])),
    alphaMode: material._mt5AlphaMode,
    alphaToCoverage: material instanceof Mt5AlphaToCoverageMaterial,
  };
}

function restoreMetadata(metadata) {
  const value = copy(metadata || {});
  for (const source of value.staticBatchSources || []) {
    const bounds = source.pickingBounds;
    bounds.inverseWorld = B.Matrix.FromArray(bounds.inverseWorld);
    bounds.minimum = B.Vector3.FromArray(bounds.minimum);
    bounds.maximum = B.Vector3.FromArray(bounds.maximum);
    bounds.sphere.center = B.Vector3.FromArray(bounds.sphere.center);
  }
  return value;
}

function serialMetadata(mesh) {
  const value = {...mesh.metadata};
  if (value.staticBatchSources) value.staticBatchSources = value.staticBatchSources.map(source => ({
    ...source, meshUniqueId: undefined, pickingSubMesh: undefined,
    pickingBounds: {
      inverseWorld: source.pickingBounds.inverseWorld.asArray(),
      minimum: source.pickingBounds.minimum.asArray(), maximum: source.pickingBounds.maximum.asArray(),
      sphere: {center: source.pickingBounds.sphere.center.asArray(), radius: source.pickingBounds.sphere.radius},
    },
  }));
  return copy(value);
}

/**
 * Prepared rendering resources, intentionally not a gameplay save/export format.
 * Use unbatched resident map roots after shared visibility/surface preparation.
 * Root/layer identity survives; characters are excluded. A caller
 * may additionally supply one audited fixed-placement layer. This is explicit
 * permission for its direct children only, never a global placement exemption.
 * Rigid templates and explicitly controlled resident roots retain hierarchy
 * and are never merged into static scenery. Scripts acquire them after loading.
 * The compiler mutates its disposable input scene. Production never calls it.
 */
export async function compileSceneryBundle(roots, {
  signal, cellSize = 128, textureArrays = true, maxArrayLayers = 64,
  provenance = {}, yieldWork = () => new Promise(resolve => setTimeout(resolve, 0)),
  fixedPlacementLayer = null, modelTemplates = [], sceneryFilenames = [], hierarchyFilenames = [],
  surfaceSelectors = [],
} = {}) {
  if (!Number.isInteger(maxArrayLayers) || maxArrayLayers < 1 || maxArrayLayers > 256) {
    throw new Error("Invalid scenery texture array limit");
  }
  roots = [...roots].sort((a, b) => a === fixedPlacementLayer ? 1 : b === fixedPlacementLayer ? -1
    : String(a._filename || a.name).localeCompare(String(b._filename || b.name)));
  if (fixedPlacementLayer && !roots.includes(fixedPlacementLayer)) throw new Error("Missing fixed-placement layer");
  const fixedPlacementRoots = new Set(fixedPlacementLayer?.getChildren() || []);
  modelTemplates = [...modelTemplates].sort((a, b) => a.model.localeCompare(b.model));
  if (new Set(modelTemplates.map(row => row.model)).size !== modelTemplates.length) throw new Error("Duplicate model templates");
  const approved = new Set(sceneryFilenames);
  const preserved = new Set(hierarchyFilenames);
  for (const root of roots) {
    if ((root !== fixedPlacementLayer && !isWorldMapFile(root._filename || "") && !approved.has(root._filename))
      || root._runtimePlacement || root._scheduledSceneObject) throw new Error(`Unapproved scenery root: ${root.name}`);
  }
  for (const filename of preserved) if (roots.filter(root => root._filename === filename).length !== 1) {
    throw new Error(`Expected one controlled scenery root: ${filename}`);
  }
  const residentRoots = roots;
  const hierarchyRoots = roots.filter(root => preserved.has(root._filename));
  roots = roots.filter(root => !preserved.has(root._filename));
  const templateRoots = new Set([...modelTemplates.flatMap(row => row.roots), ...hierarchyRoots]);
  const allRoots = [...roots, ...templateRoots];
  for (const {sourceFilename, meshName} of surfaceSelectors) {
    const matches = residentRoots.filter(root => root._filename === sourceFilename)
      .flatMap(root => root.getChildMeshes()).filter(mesh => mesh.name === meshName && mesh.getTotalVertices() > 0);
    if (!matches.length) throw new Error(`Missing runtime scenery surface: ${sourceFilename}:${meshName}`);
    // Material replacement and face surgery must still see the original mesh,
    // vertex/UV buffers and face numbering after preparation. No texture arrays.
    for (const mesh of matches) mesh.metadata = {...mesh.metadata, runtimeSurface: true};
  }
  for (const root of fixedPlacementRoots) {
    if (!root._runtimePlacement || !root.metadata?.sceneryPlacement || !root.isEnabled(false)) {
      throw new Error(`Invalid fixed-placement root: ${root.name}`);
    }
  }
  const writer = new BinaryWriter();
  const textures = [];
  const textureKeys = new Map();
  const textureRecords = new Map();
  const materials = [];
  const materialKeys = new Map();
  const materialRecords = new Map();
  const originalCount = residentRoots.reduce((sum, root) => sum + root.getChildMeshes().filter(m => m.getTotalVertices()).length, 0);
  const rootMeshes = allRoots.map(root => {
    if (root.metadata?.staticBatchInputMeshCount !== undefined) throw new Error("Compile before static batching");
    return root.getChildMeshes().filter(mesh => mesh.getTotalVertices() > 0);
  });
  const animationOwners = new Map();
  for (const [r, meshes] of rootMeshes.entries()) for (const mesh of meshes) {
    signal?.throwIfAborted();
    for (let node = mesh; node; node = node.parent) {
      if (node.animations?.length || node.actionManager || node._scheduledSceneObject
        || (node._runtimePlacement && !fixedPlacementRoots.has(node))
        || node.metadata?.runtimeObject || node.metadata?.nativeAseqSceneObject
        || Object.keys(node.metadata || {}).some(key => key.startsWith("interactive"))) {
        throw new Error(`Runtime-owned scenery: ${mesh.name}`);
      }
    }
    if (mesh.skeleton || mesh.morphTargetManager || (!mesh.isWorldMatrixFrozen && ![...templateRoots].some(root => mesh.isDescendantOf(root)))
      || mesh.subMeshes.length !== 1 || mesh.getVerticesDataKinds().some(kind => !["position", "normal", "uv", "uv2", "color"].includes(kind))) {
      throw new Error(`Non-static or unsupported scenery: ${mesh.name}`);
    }
    const material = mesh.material;
    const animationOwner = allRoots[r]._mt7MapEffectDefinition ? allRoots[r]._filename : null;
    // Animated samplers cannot be deduplicated into a stationary surface (or
    // another animation clock), even when their initial pixels are identical.
    const sourceTexture = material.diffuseTexture;
    if (sourceTexture && animationOwners.has(sourceTexture) && animationOwners.get(sourceTexture) !== animationOwner) {
      throw new Error(`Texture shared across animation owners: ${mesh.name}`);
    }
    if (sourceTexture) animationOwners.set(sourceTexture, animationOwner);
    if (materialRecords.has(material)) continue;
    const description = materialRecord(material);
    const texture = material.diffuseTexture;
    if (texture && !textureRecords.has(texture)) {
      const internal = texture.getInternalTexture();
      const pixels = internal?._bufferView;
      const {width, height} = texture.getSize();
      if (!(pixels instanceof Uint8Array) || pixels.length !== width * height * 4
        || internal.format !== B.Constants.TEXTUREFORMAT_RGBA || internal.type !== B.Constants.TEXTURETYPE_UNSIGNED_BYTE) {
        throw new Error(`Scenery requires retained RGBA pixels: ${texture.name}`);
      }
      const settings = {...fields(texture, SAMPLER), width, height, animationOwner,
        samplingMode: texture.samplingMode, generateMipMaps: internal.generateMipMaps,
        invertY: internal.invertY, alphaAware: internal._pvrUploadPolicy?.alphaAware === true,
        gradientAlpha: internal._pvrUploadPolicy?.gradientAlpha === true,
        preserveCoverage: internal._pvrUploadPolicy?.preserveCoverage === true};
      const hash = await digest(pixels);
      const key = JSON.stringify([settings, hash]);
      let index = textureKeys.get(key);
      if (index === undefined) {
        index = textures.length;
        textureKeys.set(key, index);
        textures.push({...settings, hash, pixels: writer.add(pixels)});
      }
      textureRecords.set(texture, index);
    }
    const record = {...description, texture: texture ? textureRecords.get(texture) : null};
    const key = JSON.stringify(record);
    let id = materialKeys.get(key);
    if (id === undefined) {
      id = materials.length;
      materialKeys.set(key, id);
      materials.push(record);
    }
    materialRecords.set(material, id);
    await yieldWork();
  }

  const arrays = [];
  const arrayGroups = new Map();
  const arrayMaterialIds = new Map();
  const assignments = [];
  if (textureArrays) for (let r = 0; r < roots.length; r++) for (const mesh of rootMeshes[r]) {
    const material = mesh.material;
    const record = materials[materialRecords.get(material)];
    const texture = record.texture === null ? null : textures[record.texture];
    // Alpha/coverage queues retain their established material and sorting code.
    // uv2 and nontrivial texture transforms are not silently reinterpreted.
    if (!immutableMt5Mesh(mesh, roots[r], {fixedPlacementRoots})
      || (record.alphaMode !== "opaque" && record.transparencyMode !== B.Material.MATERIAL_OPAQUE)
      || record.alpha !== 1 || !texture || texture.hasAlpha || texture.level !== 1
      || texture.animationOwner
      || mesh.isVerticesDataPresent("uv2") || texture.coordinatesIndex !== 0
      || texture.uScale !== 1 || texture.vScale !== 1
      || [texture.uOffset, texture.vOffset, texture.uAng, texture.vAng, texture.wAng].some(value => value !== 0)) continue;
    const settings = {...texture};
    delete settings.hash; delete settings.pixels;
    const groupKey = JSON.stringify([{...record, texture: null}, settings]);
    if (!arrayGroups.has(groupKey)) arrayGroups.set(groupKey, {record, settings, textures: new Map(), meshes: []});
    const group = arrayGroups.get(groupKey);
    if (!group.textures.has(record.texture)) group.textures.set(record.texture, group.textures.size);
    group.meshes.push(mesh);
  }
  for (const group of arrayGroups.values()) {
    const ids = [...group.textures.keys()];
    if (ids.length < 2) continue;
    for (let start = 0; start < ids.length; start += maxArrayLayers) {
      const layers = ids.slice(start, start + maxArrayLayers);
      const arrayId = arrays.length;
      arrays.push({textures: layers, ...group.settings});
      const id = materials.length;
      materials.push({...group.record, texture: null, array: arrayId});
      const first = group.meshes.find(mesh => layers.includes(materials[materialRecords.get(mesh.material)].texture));
      const common = first.material.clone(`scenery_array_${arrayId}`);
      // A compiler marker only; the uploaded array/plugin is created by the
      // bundle reader. Material identity lets the existing batcher combine it.
      arrayMaterialIds.set(common, id);
      for (const mesh of group.meshes) {
        const layer = layers.indexOf(materials[materialRecords.get(mesh.material)]?.texture);
        if (layer < 0) continue;
        assignments.push({mesh, common, layer});
      }
    }
  }
  for (const {mesh, common, layer} of assignments) {
    const uv2 = new Float32Array(mesh.getTotalVertices() * 2);
    for (let i = 0; i < uv2.length; i += 2) uv2[i] = layer;
    mesh.setVerticesData("uv2", uv2, false);
    mesh.material = common;
  }
  // Deduplicate ordinary materials too, without changing native source IDs.
  const shared = new Map();
  for (const meshes of rootMeshes) for (const mesh of meshes) {
    if (arrayMaterialIds.has(mesh.material)) continue;
    const id = materialRecords.get(mesh.material);
    if (!shared.has(id)) shared.set(id, mesh.material);
    mesh.material = shared.get(id);
  }
  let batches;
  try {
    batches = await batchStaticWorldRoots(roots, {signal, cellSize, yieldWork});
    for (const root of roots) if (approved.has(root._filename) && !isWorldMapFile(root._filename)) {
      batches.push({filename: root._filename,
        ...await batchStaticSceneryLayer(root, {signal, cellSize, yieldWork})});
    }
    if (fixedPlacementLayer) batches.push({layer: "fixed-placements",
      ...await batchStaticSceneryLayer(fixedPlacementLayer, {signal, cellSize, yieldWork, fixedPlacementRoots})});
  } finally {
    // Replaced source materials no longer have mesh owners. Dispose them even
    // if batching was cancelled; the caller owns the remaining scene roots.
    const used = new Set(allRoots.flatMap(root => root.getChildMeshes().map(mesh => mesh.material)));
    const candidates = new Set();
    for (const material of [...materialRecords.keys(), ...arrayMaterialIds.keys()]) {
      for (const texture of material.getActiveTextures()) candidates.add(texture);
      if (!used.has(material)) material.dispose(false, false, true);
    }
    for (const material of used) for (const texture of material?.getActiveTextures() || []) candidates.delete(texture);
    for (const texture of candidates) texture.dispose();
  }
  const encodeMesh = mesh => ({
    name: mesh.name, properties: fields(mesh, MESH),
    nonUniformScaling: mesh.nonUniformScaling,
    material: arrayMaterialIds.get(mesh.material) ?? materialRecords.get(mesh.material),
    nodeAddress: mesh._mt5NodeAddress ?? null,
    originalFaceIds: mesh._mt5OriginalFaceIds ? Array.from(mesh._mt5OriginalFaceIds) : null,
    metadata: serialMetadata(mesh), alphaToCoverage: mesh._mt5AlphaToCoverage === true,
    vertices: Object.fromEntries(mesh.getVerticesDataKinds().map(kind => [kind, writer.add(new Float32Array(mesh.getVerticesData(kind)))])),
    indices: writer.add(new Uint32Array(mesh.getIndices())),
  });
  const records = roots.map(root => {
    const inverse = root.getWorldMatrix().clone().invert();
    return {
      filename: root._filename, name: root._filename || root.name, enabled: root.isEnabled(false),
      matrix: root.getWorldMatrix().asArray(), nonUniformScaling: root.nonUniformScaling, metadata: serialMetadata(root),
      mapEffect: root._mt7MapEffectDefinition ? copy(root._mt7MapEffectDefinition) : null,
      meshes: root.getChildMeshes().filter(mesh => mesh.getTotalVertices() > 0).map(mesh => ({
        ...encodeMesh(mesh), enabled: enabledWithinRoot(mesh, root),
        matrix: mesh.getWorldMatrix().multiply(inverse).asArray(),
      })),
    };
  });
  const templates = modelTemplates.map(row => encodeModelTemplate(row.model, row.roots, encodeMesh));
  const hierarchies = hierarchyRoots.map(root => encodeModelTemplate(root._filename, [root], encodeMesh));
  const hierarchyMeshes = hierarchyRoots.reduce((n, root) => n + root.getChildMeshes().filter(m => m.getTotalVertices()).length, 0);
  const binary = writer.finish();
  const manifest = {schema: SCENERY_BUNDLE_SCHEMA, provenance, cellSize,
    binaryBytes: binary.length, binaryHash: await digest(binary),
    textures, arrays, materials, roots: records, templates, hierarchies,
    statistics: {sourceMeshes: originalCount, outputMeshes: records.reduce((n, root) => n + root.meshes.length, hierarchyMeshes),
      hierarchyMeshes,
      uniqueTextures: textures.length, arrayGroups: arrays.length, arraySourceMeshes: assignments.length,
      modelTemplates: templates.length, templateMeshes: templates.reduce((n, t) => n + t.roots.reduce((sum, root) => sum + root.nodes.filter(node => node.mesh).length, 0), 0), batches}};
  return {manifest, binary};
}

/** Load prebuilt scenery without MT5/MT7 parsing or mesh merging. Fail closed. */
export async function loadSceneryBundle(scene, manifest, binary, {signal} = {}) {
  signal?.throwIfAborted();
  if (manifest.schema !== SCENERY_BUNDLE_SCHEMA || binary.byteLength !== manifest.binaryBytes
    || await digest(binary) !== manifest.binaryHash) throw new Error("Invalid or corrupt scenery bundle");
  if (manifest.arrays.length && (scene.getEngine().webGLVersion < 2 || scene.getEngine().isWebGPU)) {
    throw new Error("Experimental scenery texture arrays require WebGL 2");
  }
  const ownedTextures = [], ownedMaterials = [], roots = [], instanceRoots = [], templateMasters = [];
  const templateGeometries = new Map();
  const templateMasterByPart = new Map();
  let disposed = false;
  const textures = new Map();
  // The offline compiler has no MSAA framebuffer. Resolve edge smoothing on
  // the destination engine, using the same policy as live MT5 decoding.
  const coverage = new Mt5Loader(scene);
  const supportsCoverage = coverage.supportsAlphaToCoverage();
  const INSTANCE_PROPERTIES = [
    "alphaIndex", "renderingGroupId", "layerMask",
    "isPickable", "checkCollisions", "receiveShadows", "applyFog", "isVisible",
  ];
  const textureFor = id => {
    if (textures.has(id)) return textures.get(id);
    const record = manifest.textures[id];
    if (!record) throw new Error("Invalid scenery texture reference");
    const rawPixels = readSpan(binary, record.pixels);
    const pixels = (record.hasAlpha || record.alphaAware)
      ? bleedTransparentEdgeRgb(rawPixels.slice(), record.width, record.height, {
          passes: 3,
          alphaThreshold: record.gradientAlpha ? 8 : 56,
        })
      : rawPixels;
    const texture = new B.RawTexture(pixels, record.width, record.height, B.Constants.TEXTUREFORMAT_RGBA,
      scene, record.generateMipMaps, record.invertY, record.samplingMode);
    ownedTextures.push(texture);
    Object.assign(texture, fields(record, SAMPLER));
    if (record.hash) {
      texture._shenmuePixelHash = record.hash;
      const internal = texture.getInternalTexture?.();
      if (internal) internal._shenmuePixelHash = record.hash;
    }
    if (record.alphaAware && record.generateMipMaps) {
      const levels = buildAlphaAwareMipChain(pixels, record.width, record.height, {
        preserveCoverage: !record.gradientAlpha && !supportsCoverage,
      });
      uploadMipChain(texture, levels);
    }
    textures.set(id, texture);
    return texture;
  };
  try {
    const arrayMeta = [];
    const arrays = manifest.arrays.map(record => {
      const pixels = new Uint8Array(record.width * record.height * 4 * record.textures.length);
      const layerHashes = [];
      record.textures.forEach((id, layer) => {
        const texture = manifest.textures[id];
        if (!texture || texture.width !== record.width || texture.height !== record.height) throw new Error("Invalid scenery array layer");
        const layerOffset = layer * record.width * record.height * 4;
        const layerBytes = record.width * record.height * 4;
        pixels.set(readSpan(binary, texture.pixels), layerOffset);
        if (texture.hasAlpha || texture.alphaAware) {
          bleedTransparentEdgeRgb(
            pixels.subarray(layerOffset, layerOffset + layerBytes),
            record.width,
            record.height,
            { passes: 3, alphaThreshold: texture.gradientAlpha ? 8 : 56 },
          );
        }
        layerHashes.push(texture.hash || null);
      });
      const texture = new B.RawTexture2DArray(pixels, record.width, record.height, record.textures.length,
        B.Constants.TEXTUREFORMAT_RGBA, scene, record.generateMipMaps, record.invertY, record.samplingMode);
      ownedTextures.push(texture);
      Object.assign(texture, fields(record, SAMPLER));
      arrayMeta.push({
        layerHashes,
        arraySettings: {
          width: record.width,
          height: record.height,
          samplingMode: record.samplingMode,
          generateMipMaps: record.generateMipMaps,
          invertY: record.invertY,
          ...fields(record, SAMPLER),
        },
      });
      return texture;
    });
    const requiredLights = Math.max(4, scene._requiredMaxSimultaneousLights || 4);
    const materialFor = id => {
      if (ownedMaterials[id]) return ownedMaterials[id];
      const record = manifest.materials[id];
      if (!record) throw new Error("Invalid scenery material reference");
      const useCoverage = record.alphaMode === "alphatest" && supportsCoverage;
      const material = useCoverage
        ? new Mt5AlphaToCoverageMaterial(`prepared_${id}`, scene)
        : new SceneStandardMaterial(`prepared_${id}`, scene);
      ownedMaterials[id] = material;
      Object.assign(material, fields(record, MATERIAL));
      if ((material.maxSimultaneousLights || 4) < requiredLights) {
        material.maxSimultaneousLights = requiredLights;
      }
      for (const key of COLORS) material[key] = B.Color3.FromArray(record[key]);
      material._mt5AlphaMode = record.alphaMode;
      material._mt5PreservesAlphaForCoverage = useCoverage;
      // Static scenery and architectural glass/decals in prepared bundles do
      // not need Babylon's two-pass back+front culling (meant for curved 3D
      // character hair/clothing volumes). Disabling it halves static blend
      // draw calls and enables cross-root spatial batching of same-material glass.
      if (record.alphaMode === "blend") {
        material.separateCullingPass = false;
      }
      if (record.alphaMode === "alphatest") {
        material.transparencyMode = useCoverage ? B.Material.MATERIAL_ALPHABLEND : B.Material.MATERIAL_ALPHATEST;
      }
      if (record.array !== undefined) {
        if (!arrays[record.array]) throw new Error("Invalid scenery array reference");
        new SceneryTextureArrayMaterial(material, arrays[record.array], arrayMeta[record.array]);
      } else if (record.texture !== null) material.diffuseTexture = textureFor(record.texture);
      return material;
    };
    const isIdentityTransform = node => (
      node.position[0] === 0 && node.position[1] === 0 && node.position[2] === 0
      && node.rotation[0] === 0 && node.rotation[1] === 0 && node.rotation[2] === 0
      && node.scaling[0] === 1 && node.scaling[1] === 1 && node.scaling[2] === 1
      && !node.quaternion
    );
    const canUseWebGL2Arrays = scene.getEngine().webGLVersion >= 2 && !scene.getEngine().isWebGPU;
    const compactTemplateRecord = template => {
      if (!canUseWebGL2Arrays) return template;
      const compactedRoots = template.roots.map(record => {
        const protectedIndices = new Set();
        for (const s of record.sourceNodes || []) protectedIndices.add(s.mesh);
        for (const n of record.mt7Nodes || []) protectedIndices.add(n.transform);
        for (const n of record.nodes) {
          if (n.parent !== null) protectedIndices.add(n.parent);
        }
        const groups = new Map();
        const nodeToGroup = new Map();
        for (let idx = 0; idx < record.nodes.length; idx += 1) {
          const node = record.nodes[idx];
          const part = node.mesh;
          if (
            !part || !node.enabled || protectedIndices.has(idx)
            || !isIdentityTransform(node)
            || part.nonUniformScaling || part.metadata?.runtimeSurface
            || (part.properties?.visibility ?? 1) !== 1
            || part.vertices.uv2 || !part.vertices.uv
          ) continue;
          const matRec = manifest.materials[part.material];
          if (!matRec || matRec.array !== undefined || matRec.texture === null) continue;
          const isOpaque = matRec.alphaMode === "opaque";
          const isAlphaTest = matRec.alphaMode === "alphatest";
          if (!isOpaque && !isAlphaTest) continue;
          if (matRec.alpha !== 1) continue;
          const texRec = manifest.textures[matRec.texture];
          if (
            !texRec || texRec.animationOwner || (isOpaque && texRec.hasAlpha)
            || texRec.level !== 1 || texRec.coordinatesIndex !== 0
            || texRec.uScale !== 1 || texRec.vScale !== 1
            || texRec.uOffset !== 0 || texRec.vOffset !== 0
            || texRec.uAng !== 0 || texRec.vAng !== 0 || texRec.wAng !== 0
          ) continue;
          const canResize = isOpaque && texRec.width <= 256 && texRec.height <= 256;
          const matProps = { ...matRec, texture: null };
          const key = JSON.stringify([
            node.parent,
            matProps,
            canResize ? "resized" : `${texRec.width}x${texRec.height}`,
            texRec.wrapU, texRec.wrapV, texRec.samplingMode,
            texRec.generateMipMaps, texRec.invertY, texRec.gammaSpace,
            part.properties,
            Object.keys(part.vertices).sort(),
          ]);
          let group = groups.get(key);
          if (!group) {
            group = {
              parent: node.parent,
              matRec,
              texRec,
              isAlphaTest,
              indices: [],
              texIds: new Map(),
            };
            groups.set(key, group);
          }
          if (!group.texIds.has(matRec.texture)) {
            group.texIds.set(matRec.texture, group.texIds.size);
          }
          group.indices.push(idx);
          nodeToGroup.set(idx, group);
        }

        const mergedByFirstIdx = new Map();
        const droppedIndices = new Set();
        for (const group of groups.values()) {
          if (group.indices.length < 2) continue;
          const texIdList = [...group.texIds.keys()];
          if (texIdList.length > 64) continue;
          let materialObj = null;
          const needsArray = texIdList.length >= 2;
          if (needsArray) {
            let dstW = 0;
            let dstH = 0;
            for (const tid of texIdList) {
              const t = manifest.textures[tid];
              if (t.width > dstW) dstW = t.width;
              if (t.height > dstH) dstH = t.height;
            }
            const layerBytes = dstW * dstH * 4;
            const packedPixels = new Uint8Array(layerBytes * texIdList.length);
            const layerHashes = [];
            texIdList.forEach((tid, layerIdx) => {
              const t = manifest.textures[tid];
              const srcPixels = readSpan(binary, t.pixels);
              const layerData = (t.width === dstW && t.height === dstH)
                ? srcPixels
                : resampleRgbaWrapAware(srcPixels, t.width, t.height, dstW, dstH, group.texRec.wrapU, group.texRec.wrapV);
              packedPixels.set(layerData, layerIdx * layerBytes);
              if (t.hasAlpha || t.alphaAware || group.isAlphaTest) {
                bleedTransparentEdgeRgb(
                  packedPixels.subarray(layerIdx * layerBytes, (layerIdx + 1) * layerBytes),
                  dstW,
                  dstH,
                  { passes: 3, alphaThreshold: t.gradientAlpha ? 8 : 56 },
                );
              }
              layerHashes.push(t.hash || null);
            });
            const arrayTex = new B.RawTexture2DArray(
              packedPixels, dstW, dstH, texIdList.length,
              B.Constants.TEXTUREFORMAT_RGBA, scene,
              group.texRec.generateMipMaps, group.texRec.invertY, group.texRec.samplingMode,
            );
            ownedTextures.push(arrayTex);
            Object.assign(arrayTex, fields(group.texRec, SAMPLER));
            const internal = arrayTex.getInternalTexture?.();
            if (internal) internal._bufferView = null;

            const useCoverage = group.isAlphaTest && supportsCoverage;
            materialObj = useCoverage
              ? new Mt5AlphaToCoverageMaterial(`prepared_tpl_arr_${ownedMaterials.length}`, scene)
              : new SceneStandardMaterial(`prepared_tpl_arr_${ownedMaterials.length}`, scene);
            ownedMaterials.push(materialObj);
            Object.assign(materialObj, fields(group.matRec, MATERIAL));
            if ((materialObj.maxSimultaneousLights || 4) < requiredLights) {
              materialObj.maxSimultaneousLights = requiredLights;
            }
            for (const key of COLORS) materialObj[key] = B.Color3.FromArray(group.matRec[key]);
            materialObj._mt5AlphaMode = group.matRec.alphaMode;
            materialObj._mt5PreservesAlphaForCoverage = useCoverage;
            if (group.isAlphaTest) {
              materialObj.transparencyMode = useCoverage
                ? B.Material.MATERIAL_ALPHABLEND
                : B.Material.MATERIAL_ALPHATEST;
            }
            new SceneryTextureArrayMaterial(materialObj, arrayTex, {
              layerHashes,
              arraySettings: {
                width: dstW, height: dstH,
                samplingMode: group.texRec.samplingMode,
                generateMipMaps: group.texRec.generateMipMaps,
                invertY: group.texRec.invertY,
                ...fields(group.texRec, SAMPLER),
              },
              useAlphaFromArray: group.isAlphaTest,
              alphaTestDiscard: group.isAlphaTest && !useCoverage,
            });
          }

          const firstNode = record.nodes[group.indices[0]];
          const firstPart = firstNode.mesh;
          const attrKinds = Object.keys(firstPart.vertices);
          let totalVerts = 0;
          let totalIndices = 0;
          const partData = group.indices.map(idx => {
            const p = record.nodes[idx].mesh;
            const pos = readSpan(binary, p.vertices.position);
            const inds = readSpan(binary, p.indices);
            const vCount = pos.length / 3;
            const matRec = manifest.materials[p.material];
            const layer = group.texIds.get(matRec.texture);
            totalVerts += vCount;
            totalIndices += inds.length;
            return { part: p, vCount, inds, layer };
          });
          const mergedVertices = {};
          for (const kind of attrKinds) {
            const stride = readSpan(binary, partData[0].part.vertices[kind]).length / partData[0].vCount;
            const out = new Float32Array(totalVerts * stride);
            let off = 0;
            for (const item of partData) {
              const src = readSpan(binary, item.part.vertices[kind]);
              out.set(src, off);
              off += src.length;
            }
            mergedVertices[kind] = out;
          }
          if (needsArray) {
            const uv2 = new Float32Array(totalVerts * 2);
            let vOff = 0;
            for (const item of partData) {
              for (let v = 0; v < item.vCount; v += 1) {
                uv2[(vOff + v) * 2] = item.layer;
              }
              vOff += item.vCount;
            }
            mergedVertices.uv2 = uv2;
          }
          const mergedIndices = new Uint32Array(totalIndices);
          let iOff = 0;
          let vBase = 0;
          for (const item of partData) {
            for (let k = 0; k < item.inds.length; k += 1) {
              mergedIndices[iOff + k] = item.inds[k] + vBase;
            }
            iOff += item.inds.length;
            vBase += item.vCount;
          }
          const mergedPart = {
            name: `${firstPart.name}_merged`,
            properties: firstPart.properties,
            nonUniformScaling: false,
            material: firstPart.material,
            _material: materialObj,
            nodeAddress: firstPart.nodeAddress,
            originalFaceIds: null,
            metadata: firstPart.metadata,
            alphaToCoverage: firstPart.alphaToCoverage,
            _vertices: mergedVertices,
            _indices: mergedIndices,
          };
          mergedByFirstIdx.set(group.indices[0], { ...firstNode, mesh: mergedPart });
          for (let g = 1; g < group.indices.length; g += 1) {
            droppedIndices.add(group.indices[g]);
          }
        }

        if (droppedIndices.size === 0) return record;
        const remap = new Map();
        const nextNodes = [];
        for (let idx = 0; idx < record.nodes.length; idx += 1) {
          if (droppedIndices.has(idx)) continue;
          const node = mergedByFirstIdx.get(idx) || record.nodes[idx];
          remap.set(idx, nextNodes.length);
          nextNodes.push({
            ...node,
            parent: node.parent === null ? null : remap.get(node.parent),
          });
        }
        return {
          ...record,
          nodes: nextNodes,
          sourceNodes: (record.sourceNodes || []).map(s => ({ ...s, mesh: remap.get(s.mesh) })),
          mt7Nodes: (record.mt7Nodes || []).map(n => ({ ...n, transform: remap.get(n.transform) })),
        };
      });
      return { ...template, roots: compactedRoots };
    };
    const createMesh = (part, shared = false) => {
      const material = part._material || materialFor(part.material);
      const canInstance = shared
        && !part.nonUniformScaling
        && !part.metadata?.runtimeSurface
        && material._mt5AlphaMode !== "blend"
        && !material.separateCullingPass
        && (part.properties?.visibility ?? 1) === 1;
      const applyGeometry = target => {
        if (part._vertices) {
          for (const [kind, data] of Object.entries(part._vertices)) {
            target.setVerticesData(kind, data, false);
          }
          target.setIndices(part._indices);
        } else {
          for (const [kind, span] of Object.entries(part.vertices)) {
            target.setVerticesData(kind, readSpan(binary, span), false);
          }
          target.setIndices(readSpan(binary, part.indices));
        }
      };
      if (canInstance) {
        let master = templateMasterByPart.get(part);
        if (!master || master.isDisposed()) {
          master = new B.Mesh(`${part.name}_master`, scene);
          try {
            applyGeometry(master);
            Object.assign(master, part.properties);
            master.material = material;
            coverage.configureAlphaToCoverage(master, material._mt5AlphaMode);
            master.isVisible = false;
            master.isPickable = false;
            master.checkCollisions = false;
            master.setEnabled(true);
            master.position.set(0, -10000, 0);
            master.freezeWorldMatrix();
            master.doNotSyncBoundingInfo = true;
            master.metadata = { ...(restoreMetadata(part.metadata) || {}), preparedTemplateMaster: true };
            templateMasterByPart.set(part, master);
            templateMasters.push(master);
          } catch (error) {
            master.dispose(false, false);
            throw error;
          }
        }
        const instance = master.createInstance(part.name);
        for (const key of INSTANCE_PROPERTIES) {
          if (part.properties?.[key] !== undefined) instance[key] = part.properties[key];
        }
        instance.metadata = restoreMetadata(part.metadata);
        instance._mt5NodeAddress = part.nodeAddress;
        instance._mt5OriginalFaceIds = part.originalFaceIds;
        return instance;
      }
      const mesh = new B.Mesh(part.name, scene);
      try {
        const geometry = shared && templateGeometries.get(part);
        if (geometry && !geometry.isDisposed()) geometry.applyToMesh(mesh);
        else {
          applyGeometry(mesh);
          if (shared) templateGeometries.set(part, mesh.geometry);
        }
        Object.assign(mesh, part.properties);
        mesh.metadata = restoreMetadata(part.metadata);
        mesh._mt5NodeAddress = part.nodeAddress;
        mesh._mt5OriginalFaceIds = part.originalFaceIds;
        mesh.material = material;
        coverage.configureAlphaToCoverage(mesh, mesh.material._mt5AlphaMode);
        return mesh;
      } catch (error) { mesh.dispose(false, false); throw error; }
    };
    let sliceStart = performance.now();
    for (const record of manifest.roots) {
      signal?.throwIfAborted();
      const root = new B.TransformNode(record.name, scene);
      roots.push(root);
      root._filename = record.filename;
      root.metadata = restoreMetadata(record.metadata);
      root.setPreTransformMatrix(B.Matrix.FromArray(record.matrix));
      root.setEnabled(record.enabled);
      root.freezeWorldMatrix();
      root._updateNonUniformScalingState(record.nonUniformScaling);
      for (const part of record.meshes) {
        const mesh = createMesh(part);
        mesh.parent = root;
        mesh.setPreTransformMatrix(B.Matrix.FromArray(part.matrix));
        mesh.setEnabled(part.enabled);
        mesh.freezeWorldMatrix();
        if (!mesh.hasThinInstances && mesh.getTotalVertices() > 0) {
          mesh.doNotSyncBoundingInfo = true;
        }
        // Babylon infers this from TRS scaling, not a pre-transform matrix.
        // Flattened, frozen scenery must retain the source flag: both lighting
        // shaders and picking normals need inverse-transpose for stretched
        // parts. Controlled/moving roots use real hierarchical TRS instead.
        mesh._updateNonUniformScalingState(part.nonUniformScaling);
      }
      root._mt7MapEffectDefinition = record.mapEffect;
      installWorldMt7MapEffect(root);
      if (performance.now() - sliceStart >= 16) {
        await new Promise(resolve => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
    }
    for (const record of manifest.hierarchies) {
      // Keep native pivots and node-address lookup for AUTH, attachments and
      // seasonal surface selectors. Do not flatten these transforms or batch
      // them again when WorldLoader finishes loading the remaining owners.
      roots.push(...instantiateModelTemplate(scene, record, createMesh, signal));
      if (performance.now() - sliceStart >= 16) {
        await new Promise(resolve => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
    }
    signal?.throwIfAborted();
    const templates = new Map(manifest.templates.map(template => [template.model, template]));
    const compactedTemplates = new Map();
    return {roots, hasModel: model => templates.has(model), instantiate(model) {
      if (disposed) throw new Error("Prepared bundle is disposed");
      const rawTemplate = templates.get(model);
      if (!rawTemplate) throw new Error(`Missing prepared model: ${model}`);
      let template = compactedTemplates.get(model);
      if (!template) {
        template = compactTemplateRecord(rawTemplate);
        compactedTemplates.set(model, template);
      }
      const instances = instantiateModelTemplate(scene, template, part => createMesh(part, true), signal);
      instanceRoots.push(...instances);
      return instances;
    }, dispose() {
      if (disposed) return;
      disposed = true;
      for (const root of [...roots, ...instanceRoots]) root.dispose(false, false);
      for (const master of templateMasters) master.dispose(false, false);
      templateMasters.length = 0;
      templateMasterByPart.clear();
      for (const geometry of templateGeometries.values()) geometry.dispose();
      for (const material of ownedMaterials) material?.dispose(false, false, true);
      for (const texture of ownedTextures) texture.dispose();
    }};
  } catch (error) {
    for (const root of roots) root.dispose(false, false);
    for (const master of templateMasters) master.dispose(false, false);
    for (const material of ownedMaterials) material?.dispose(false, false, true);
    for (const texture of ownedTextures) texture.dispose();
    throw error;
  }
}
