import { Mt5Loader } from "../Mt5Loader.js";
import { Mt7Loader } from "../Mt7Loader.js";
import { SceneStandardMaterial } from "./SceneStandardMaterial.js";
import overlayManifest from "../../play/data/mt5-overlay-manifest.json" with { type: "json" };

// Material/texture policy is shared by full worlds and individual inspection.
// Cameras and application controls never enter this module.
export function createSceneLoaders(scene, { generateMipMaps = () => true } = {}) {
  return {
    loader: new Mt5Loader(scene, { overlayManifest, textureAddressMode: "repeat", generateMipMaps }),
    mt7Loader: new Mt7Loader(scene, { generateMipMaps }),
  };
}

/**
 * Mark a batch of materials dirty across `scene.meshes` in a single O(meshes)
 * pass instead of calling `material.markDirty()` per material (O(materials * meshes)).
 * Mirrors Babylon 9.18's Material.prototype.markDirty draw-wrapper invalidation.
 */
export function markMaterialsDirtyInScene(
  scene,
  targetMaterials,
  { forceRebind = false, lightDirty = false } = {},
) {
  if (!scene || !targetMaterials || targetMaterials.size === 0) return;
  const meshes = scene.meshes;
  if (!meshes || meshes.length === 0) return;
  for (let i = 0; i < meshes.length; i += 1) {
    const mesh = meshes[i];
    const subMeshes = mesh?.subMeshes;
    if (!subMeshes || subMeshes.length === 0) continue;
    const meshMat = mesh.material;
    if (meshMat && !meshMat.subMaterials && !targetMaterials.has(meshMat)) {
      continue;
    }
    for (let j = 0; j < subMeshes.length; j += 1) {
      const subMesh = subMeshes[j];
      const mat = subMesh.getMaterial?.();
      if (!mat || !targetMaterials.has(mat)) continue;
      if (lightDirty && subMesh.materialDefines?.markAsLightDirty) {
        subMesh.materialDefines.markAsLightDirty();
      }
      const drawWrappers = subMesh._drawWrappers;
      if (drawWrappers) {
        const ctx = mat._materialContext;
        for (let k = 0; k < drawWrappers.length; k += 1) {
          const drawWrapper = drawWrappers[k];
          if (!drawWrapper) continue;
          if (ctx === drawWrapper.materialContext) {
            drawWrapper._wasPreviouslyReady = false;
            drawWrapper._wasPreviouslyUsingInstances = null;
            if (forceRebind) drawWrapper._forceRebindOnNextCall = true;
          }
        }
      } else if (subMesh._drawWrapper) {
        subMesh._drawWrapper._wasPreviouslyReady = false;
        subMesh._drawWrapper._wasPreviouslyUsingInstances = null;
        if (forceRebind) subMesh._drawWrapper._forceRebindOnNextCall = true;
      }
    }
  }
  if (forceRebind) {
    scene.resetCachedMaterial?.();
  }
}

/**
 * Freeze a batch of materials in O(meshes) instead of calling `mat.freeze()` in
 * a loop (which triggers a full `scene.meshes` scan per material).
 */
export function freezeMaterialsInScene(scene, materials) {
  if (!materials) return 0;
  const newlyFrozen = new Set();
  for (const mat of materials) {
    if (!mat || mat.isFrozen || mat._wasDisposed) continue;
    mat.checkReadyOnlyOnce = true;
    newlyFrozen.add(mat);
  }
  if (newlyFrozen.size > 0 && scene) {
    markMaterialsDirtyInScene(scene, newlyFrozen);
  }
  return newlyFrozen.size;
}

/**
 * Freeze a static node's world matrix and disable per-frame BoundingInfo sync
 * when the mesh is guaranteed not to deform or use thin instances.
 */
export function freezeStaticMeshBounds(node) {
  if (!node) return;
  node.computeWorldMatrix?.(true);
  node.freezeWorldMatrix?.();
  if (
    node.isWorldMatrixFrozen === true
    && typeof node.getTotalVertices === "function"
    && node.getTotalVertices() > 0
    && !node.hasThinInstances
    && !node.skeleton
    && !node.morphTargetManager
    && node.metadata?.dynamicWorldGeometry !== true
  ) {
    node.doNotSyncBoundingInfo = true;
  }
}

export function freezeSceneRoots(roots) {
  // Freeze static transforms, not materials. Original model parts share
  // materials but still need per-mesh binding. Freezing them made unbatched
  // MT7 rooms render only the clear color after an MT5-to-MT7 scene switch.
  // Keep the same policy for both consumers; batching is a separate choice.
  for (const root of roots) {
    if (root._mt5CharacterRig || root._mt7CharacterGpuRig) continue;
    for (const node of [root, ...root.getDescendants(false)]) {
      freezeStaticMeshBounds(node);
    }
  }
}

/**
 * Freeze static Shenmue I scenery materials after native clustered lights and
 * initial world lighting have settled. Avoids per-frame UBO bufferSubData
 * uploads and repeated light/fog rebinding on consecutive same-material draws.
 * Mutators (applyLightingPreset, NativeSceneLighting, EnhancedTextureRuntime,
 * NativeMapRenderPreparationState) unfreeze and re-freeze cleanly when needed.
 */
export function freezeStaticWorldMaterials(scene, roots) {
  if (!scene || !roots?.length) return 0;
  const disqualified = new Set();
  const candidates = new Set();

  for (const mesh of scene.meshes) {
    const mat = mesh?.material;
    if (!mat) continue;
    let isCharacterOrDynamic = Boolean(
      mesh.skeleton
      || mesh.morphTargetManager
      || mesh.visibility !== 1
      || mesh.metadata?.runtimeSurface
      || mesh.metadata?.localEffect
    );
    if (!isCharacterOrDynamic) {
      for (let node = mesh; node; node = node.parent) {
        if (
          node._mt5CharacterRig
          || node._mt7CharacterGpuRig
          || node._mt7MapEffectDefinition
          || node.animations?.length
        ) {
          isCharacterOrDynamic = true;
          break;
        }
      }
    }
    if (isCharacterOrDynamic) {
      disqualified.add(mat);
    }
  }

  for (const root of roots) {
    if (
      !root
      || root._mt5CharacterRig
      || root._mt7CharacterGpuRig
      || root._mt7MapEffectDefinition
      || root.animations?.length
    ) continue;
    for (const node of [root, ...root.getDescendants(false)]) {
      const mat = node?.material;
      if (
        mat
        && mat instanceof SceneStandardMaterial
        && !mat.isFrozen
        && !disqualified.has(mat)
      ) {
        candidates.add(mat);
      }
    }
  }

  return freezeMaterialsInScene(scene, candidates);
}

const CHARACTER_FACE_RENDER_KEYS = new Set([-0x44, -0x43, -0x42, -0x41]);

/**
 * Freeze static body/clothing materials on skinned characters (skipping face
 * and morph-target surfaces). Babylon's StandardMaterial.bindForSubMesh still
 * binds bone matrices unconditionally when frozen while skipping per-frame UBO
 * bufferSubData uploads and redundant isReadyForSubMesh checks.
 */
export function freezeCharacterBodyMaterials(root) {
  if (!root) return 0;
  const faceAddresses = new Set();
  for (const node of root._mt5Nodes || []) {
    const low16 = node.flag & 0xffff;
    const renderKey = low16 >= 0x8000 ? low16 - 0x10000 : low16;
    if (CHARACTER_FACE_RENDER_KEYS.has(renderKey)) {
      faceAddresses.add(node.addr);
    }
  }
  const disqualified = new Set();
  const candidates = new Set();
  for (const node of [root, ...(root.getDescendants?.(false) || [])]) {
    const mat = node?.material;
    if (!mat) continue;
    if (
      node.morphTargetManager
      || node.visibility !== 1
      || (node._mt5NodeAddress != null && faceAddresses.has(node._mt5NodeAddress))
      || (Array.isArray(node._mt5SourceNodeAddresses)
        && node._mt5SourceNodeAddresses.some(addr => faceAddresses.has(addr)))
    ) {
      disqualified.add(mat);
    } else if (mat instanceof SceneStandardMaterial && !mat.isFrozen) {
      candidates.add(mat);
    }
  }
  for (const mat of disqualified) candidates.delete(mat);
  return freezeMaterialsInScene(root.getScene?.(), candidates);
}

export function clearWorldSceneAssets(state) {
  // Unbound cached materials can be selected by later character/FACE frames.
  // They belong to this loader too and must be released when its owner leaves.
  const materials = new Set(state.loader?.materialCache?.values?.() || []);
  const textures = new Set([
    ...(state.loader?.textureCache?.values?.() || []),
    ...[...materials].flatMap(material => material.getActiveTextures?.() || [])
      .filter(texture => !texture.isRenderTarget),
  ]);
  const scenes = new Set();
  if (state.scene) scenes.add(state.scene);
  const visitMaterial = (material, visit) => {
    if (!material) return;
    visit(material);
    for (const child of material.subMaterials || []) visitMaterial(child, visit);
  };
  for (const root of state.currentMeshes) {
    if (root.getScene) scenes.add(root.getScene());
    for (const node of [root, ...(root.getDescendants?.(false) || [])]) {
      visitMaterial(node.material, material => {
        materials.add(material);
        for (const texture of material.getActiveTextures?.() || []) {
          if (!texture.isRenderTarget) textures.add(texture);
        }
      });
    }
    root.dispose(false, false);
  }
  state.currentMeshes = [];
  state.viewerPlacementAudit = null;
  const preparedSceneryResources = state.preparedSceneryResources;
  state.preparedSceneryResources = null;
  // This cleanup also handles a cancelled single-actor/model load. Materials
  // (notably NPC query materials) and textures can still belong to other live
  // roots. Release them only after their last mesh owner has gone, including
  // disabled models that are cached for a later schedule phase.
  for (const scene of scenes) {
    for (const mesh of scene.meshes) {
      visitMaterial(mesh.material, material => {
        materials.delete(material);
        for (const texture of material.getActiveTextures?.() || []) {
          textures.delete(texture);
        }
      });
    }
  }
  // MT5 resets its per-model caches between parses, so the last cache alone
  // cannot release a multi-model scene. Collect ownership from every root.
  // Live mesh owners were already stripped above, so pass notBoundToMesh=true
  // to skip Babylon's O(scene.meshes) scan per disposed material.
  for (const material of materials) material.dispose(false, false, true);
  for (const texture of textures) texture.dispose();
  preparedSceneryResources?.dispose();
  state.enhancedTextures?.pruneUnused?.();
  state.loader?.textureCache?.clear?.();
  state.loader?.materialCache?.clear?.();
  state.mt7Loader?.clearCaches();
  // Release previous district raw PKF/TEX binary packs so they do not accumulate in JS heap across zones.
  state.texturePacks?.clear?.();
  // Geometry must be removed before clustered lights: Babylon otherwise
  // invalidates every remaining material once per light during teardown.
  state.sceneEnvironment?.clear();
  // Drop stale Babylon internal smart-array references and CPU-side texture buffers
  // so disposed district meshes, materials, and ArrayBuffers can be GC'd promptly.
  for (const scene of scenes) {
    scene.resetCachedMaterial?.();
    scene.cleanCachedTextureBuffer?.();
    scene.freeActiveMeshes?.();
    scene.freeRenderingGroups?.();
    scene.freeProcessedMaterials?.();
  }
  state.engine?.wipeCaches?.(true);
}

export function clearWorldSceneBeforeLighting(state, nativeSceneLighting) {
  clearWorldSceneAssets(state);
  nativeSceneLighting.clear();
}
