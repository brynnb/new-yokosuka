import * as BABYLON from "./babylonCore.js";
import { fetchAsset } from "../assetLoader.js";
import { readSceneResource, setLoaderTexturePackIndex } from "./SceneAssets.js";
import { freezeSceneRoots } from "./SceneResources.js";
import { batchStaticWorldRoots } from "./StaticWorldBatching.js";

export const HAZUKI_WINTER_GROUND_MODEL = "S3_BETD_MAP04.MT5";
// JHD0 base ground (MAP01) sits at zOffset 0 with rank-1 internal overlays at -1.
// Shifting S3_BETD_MAP04 by -2 puts its base snow at -2 and its rank-1 internal
// overlays at -3, avoiding coplanar z-fighting without lifting geometry in Y.
export const HAZUKI_WINTER_GROUND_Z_OFFSET = -2;

let cachedWinterGroundBufferPromise = null;

export function shouldLoadHazukiWinterGround(world, seasonIndex) {
  return world?.id === "exterior" && seasonIndex === 1;
}

async function fetchWinterGroundBuffer(signal = null) {
  if (!cachedWinterGroundBufferPromise) {
    cachedWinterGroundBufferPromise = (async () => {
      const response = await readSceneResource(
        () => fetchAsset(HAZUKI_WINTER_GROUND_MODEL),
        { signal },
      );
      if (!response?.ok) {
        throw new Error(
          `Failed to fetch ${HAZUKI_WINTER_GROUND_MODEL}: HTTP ${response?.status ?? "unknown"}`,
        );
      }
      return readSceneResource(() => response.arrayBuffer(), { signal, retries: 0 });
    })().catch((err) => {
      cachedWinterGroundBufferPromise = null;
      throw err;
    });
  }
  return cachedWinterGroundBufferPromise;
}

export function prefetchHazukiWinterGround(world, isWinter = false, { signal = null } = {}) {
  if (!shouldLoadHazukiWinterGround(world, isWinter ? 1 : 0)) return null;
  return fetchWinterGroundBuffer(signal).catch(() => null);
}

export async function applyHazukiWinterGround({
  scene,
  state,
  world,
  environment = null,
  prefetchedBuffer = null,
  signal = null,
}) {
  const seasonIndex = environment?.seasonIndex ?? state?.currentSeason ?? 0;
  if (!shouldLoadHazukiWinterGround(world, seasonIndex) || !scene || !state?.loader) {
    return null;
  }

  let buffer = prefetchedBuffer;
  if (!buffer) {
    try {
      buffer = await fetchWinterGroundBuffer(signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[WinterGround] Unable to load ${HAZUKI_WINTER_GROUND_MODEL}:`, err);
      return null;
    }
  }
  if (!buffer || signal?.aborted) return null;

  // S3_BETD_MAP04.MT5 embeds all 25 of its textures (0 external texture keys).
  setLoaderTexturePackIndex(state.loader, null);
  const roots = await state.loader.load(buffer, null, {
    sourceFilename: HAZUKI_WINTER_GROUND_MODEL,
    discardUnusedResources: true,
  });
  if (signal?.aborted) {
    roots.forEach((root) => root.dispose());
    return null;
  }
  if (!roots.length) return null;

  const adjustedMaterials = new Set();
  for (const root of roots) {
    root._filename = HAZUKI_WINTER_GROUND_MODEL;
    root.metadata = {
      ...(root.metadata || {}),
      staticWorldGeometry: true,
      hazukiWinterGround: true,
    };
    for (const node of [root, ...root.getChildMeshes(false)]) {
      if (!(node instanceof BABYLON.Mesh)) continue;
      node.isPickable = false;
      node.checkCollisions = false;
      node.metadata = {
        ...(node.metadata || {}),
        staticWorldGeometry: true,
        hazukiWinterGround: true,
      };
      const mat = node.material;
      if (mat && !adjustedMaterials.has(mat)) {
        adjustedMaterials.add(mat);
        mat.zOffset = (mat.zOffset || 0) + HAZUKI_WINTER_GROUND_Z_OFFSET;
        mat.zOffsetUnits = (mat.zOffsetUnits || 0) + HAZUKI_WINTER_GROUND_Z_OFFSET;
      }
    }
  }

  freezeSceneRoots(roots);
  await batchStaticWorldRoots(roots, { signal });
  if (signal?.aborted) {
    roots.forEach((root) => root.dispose());
    return null;
  }

  let meshCount = 0;
  for (const root of roots) {
    for (const child of root.getChildMeshes(false)) {
      if (child instanceof BABYLON.Mesh && child.getTotalVertices() > 0) {
        meshCount += 1;
      }
    }
  }

  state.currentMeshes.push(...roots);
  return {
    roots,
    meshCount,
    materialCount: adjustedMaterials.size,
  };
}
