import * as BABYLON from "./babylonCore.js";
import "@babylonjs/core/Culling/Octrees/octreeSceneComponent.js";
import { pickStaticBatchSources } from "./StaticWorldBatching.js";

export const WORLD_RAYCAST_CELL_SIZE = 16;
const MAX_MESH_CELLS = 256;
const indexesByScene = new WeakMap();

/** Transfer resident geometry to a moving owner, before or after world indexing. */
export function markWorldMeshDynamic(mesh) {
  mesh.unfreezeWorldMatrix?.();
  if ("doNotSyncBoundingInfo" in mesh) mesh.doNotSyncBoundingInfo = false;
  mesh.metadata = { ...mesh.metadata, dynamicWorldGeometry: true };
  indexesByScene.get(mesh.getScene?.())?.makeDynamic(mesh);
}

function cellCoordinate(value, cellSize) {
  return Math.floor(value / cellSize);
}

function cellKey(x, z) {
  return `${x}:${z}`;
}

const _pickInverse = BABYLON.Matrix.Identity();
const _pickLocalRay = BABYLON.Ray.Zero();

/** Pick from an already spatially-filtered mesh collection. */
export function pickMeshesWithRay(
  meshes,
  ray,
  predicate,
  { multi = false, fastCheck = false, trianglePredicate = null } = {},
) {
  const hits = [];
  let nearest = null;
  const inverse = _pickInverse;
  const localRay = _pickLocalRay;
  for (const mesh of meshes || []) {
    if (predicate) {
      if (!predicate(mesh, -1)) continue;
    } else if (!mesh.isEnabled() || !mesh.isVisible || !mesh.isPickable) {
      continue;
    }
    const world = mesh.computeWorldMatrix();
    // Fast world-space AABB broad-phase: skip matrix inversion, ray transform,
    // and static-batch sub-mesh checks when the ray misses the mesh's bounds.
    const box = mesh.getBoundingInfo?.()?.boundingBox;
    if (box && !ray.intersectsBoxMinMax(box.minimumWorld, box.maximumWorld)) {
      continue;
    }
    world.invertToRef(inverse);
    BABYLON.Ray.TransformToRef(ray, inverse, localRay);
    const batchHits = pickStaticBatchSources(mesh, ray, localRay, {
      fastCheck, trianglePredicate, world,
    });
    const meshHits = batchHits ?? [mesh.intersects(
      localRay, fastCheck, trianglePredicate, false, world,
    )];
    for (const hit of meshHits) {
      if (!hit?.hit) continue;
      hit.ray = ray;
      if (multi) {
        hits.push(hit);
      } else if (!nearest || hit.distance < nearest.distance) {
        nearest = hit;
        if (fastCheck) return nearest;
      }
    }
  }
  if (multi) return hits;
  return nearest || new BABYLON.PickingInfo();
}

export class WorldRaycastIndex {
  constructor(scene, staticMeshes, {
    cellSize = WORLD_RAYCAST_CELL_SIZE,
    accelerateRendering = false,
    renderOctreeCapacity = 64,
    renderOctreeDepth = 3,
  } = {}) {
    this.scene = scene;
    this.cellSize = cellSize;
    this.cells = new Map();
    this.globalMeshes = [];
    this.cellCandidateCache = new Map();
    this.staticMeshes = new Set(staticMeshes || []);
    // Runtime props, doors, actors, and vehicles stay outside the static grid.
    // Their bounds may move at any time without making the static index stale.
    this.dynamicMeshes = new Set(scene.meshes.filter((mesh) => (
      !this.staticMeshes.has(mesh)
      && mesh.getTotalVertices?.() > 0
    )));
    this.dynamicListDirty = true;
    this.dynamicRenderList = [];
    this.interactiveDynamicMeshes = [];
    this.blockingDynamicMeshes = [];
    this.interactiveDynamicDirty = true;
    this.interactiveDynamicSyncFrames = 2;
    this.selectionOctree = null;
    this.renderSelectionObserver = null;
    this.newMeshObserver = scene.onNewMeshAddedObservable.add((mesh) => {
      this.#addDynamicMesh(mesh);
    });
    this.removedMeshObserver = scene.onMeshRemovedObservable.add((mesh) => {
      this.#removeMesh(mesh);
    });
    for (const mesh of this.staticMeshes) this.#insert(mesh);
    if (accelerateRendering) {
      this.#installRenderSelection(renderOctreeCapacity, renderOctreeDepth);
    }
    indexesByScene.set(scene, this);
  }

  #refreshInteractiveDynamicMeshes() {
    const out = this.interactiveDynamicMeshes;
    const blocking = this.blockingDynamicMeshes;
    out.length = 0;
    blocking.length = 0;
    for (const mesh of this.dynamicMeshes) {
      if (mesh.isDisposed?.()) continue;
      if (mesh.getTotalVertices() <= 0) continue;
      const md = mesh.metadata;
      const isBlocking = Boolean(
        mesh.checkCollisions
        || md?.cameraBlocker === true
        || md?.terrain === true
        || md?.nativeCollision === true,
      );
      if (isBlocking) {
        blocking.push(mesh);
        out.push(mesh);
      } else if (mesh.isPickable) {
        out.push(mesh);
      }
    }
    this.interactiveDynamicDirty = false;
    return out;
  }

  makeDynamic(mesh) {
    if (this.staticMeshes.delete(mesh)) {
      // Resident props can become AUTH-owned after the world was indexed.
      // Unfreezing their matrices alone leaves their old cells in the octree.
      this.selectionOctree?.removeMesh(mesh);
      this.globalMeshes = this.globalMeshes.filter(candidate => candidate !== mesh);
      for (const [key, meshes] of this.cells) {
        const retained = meshes.filter(candidate => candidate !== mesh);
        if (retained.length) this.cells.set(key, retained);
        else this.cells.delete(key);
      }
    }
    this.#addDynamicMesh(mesh);
  }

  #addDynamicMesh(mesh) {
    // Babylon announces a mesh as soon as it is added to the scene, before
    // MeshBuilder/importers necessarily attach vertex data. Register it now;
    // the normal pick predicates will ignore non-renderable helper meshes.
    // The notification is deferred, so a helper may already have been
    // removed by the time this callback runs (for example, clustered
    // lighting's render-target-only ProxyMesh). Never put such stale meshes
    // back into the selection octree's render candidates.
    if (this.staticMeshes.has(mesh) || !this.scene.meshes.includes(mesh)) return;
    this.dynamicMeshes.add(mesh);
    this.dynamicListDirty = true;
    this.interactiveDynamicDirty = true;
    this.interactiveDynamicSyncFrames = 2;
    this.cellCandidateCache.clear();
    if (
      this.selectionOctree
      && !this.selectionOctree.dynamicContent.includes(mesh)
    ) {
      this.selectionOctree.dynamicContent.push(mesh);
    }
  }

  #removeMesh(mesh) {
    this.dynamicMeshes.delete(mesh);
    this.staticMeshes.delete(mesh);
    this.dynamicListDirty = true;
    this.interactiveDynamicDirty = true;
    this.interactiveDynamicSyncFrames = 2;
    this.cellCandidateCache.clear();
    if (this.selectionOctree) {
      this.selectionOctree.removeMesh(mesh);
      const dynamicIndex = this.selectionOctree.dynamicContent.indexOf(mesh);
      if (dynamicIndex >= 0) {
        this.selectionOctree.dynamicContent.splice(dynamicIndex, 1);
      }
    }
  }

  #installRenderSelection(maxCapacity, maxDepth) {
    if (this.staticMeshes.size === 0) return;
    const octree = this.scene.createOrUpdateSelectionOctree(
      maxCapacity,
      maxDepth,
    );
    const minimum = new BABYLON.Vector3(
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    );
    const maximum = new BABYLON.Vector3(
      Number.NEGATIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    );
    const renderStaticMeshes = [];
    for (const mesh of this.staticMeshes) {
      mesh.computeWorldMatrix(true);
      if (mesh.metadata?.nativeCollision === true && !mesh.metadata?.collisionDebug) continue;
      renderStaticMeshes.push(mesh);
      const bounds = mesh.getBoundingInfo().boundingBox;
      minimum.minimizeInPlace(bounds.minimumWorld);
      maximum.maximizeInPlace(bounds.maximumWorld);
    }
    if (renderStaticMeshes.length === 0) return;
    octree.update(minimum, maximum, renderStaticMeshes);
    octree.dynamicContent = [...this.dynamicMeshes];
    this.selectionOctree = octree;
    this.renderSelectionObserver = this.scene.onBeforeActiveMeshesEvaluationObservable.add(() => {
      // Rebuild cached renderable and interactive dynamic arrays only when
      // dynamic meshes were added or removed (allowing 2 frames for callers to
      // finish attaching vertex data/pickable/collision flags after construction).
      if (this.dynamicListDirty || this.interactiveDynamicSyncFrames > 0) {
        this.dynamicListDirty = false;
        if (this.interactiveDynamicSyncFrames > 0) {
          this.interactiveDynamicSyncFrames -= 1;
        }
        const renderList = this.dynamicRenderList;
        renderList.length = 0;
        const interactive = this.interactiveDynamicMeshes;
        interactive.length = 0;
        const blocking = this.blockingDynamicMeshes;
        blocking.length = 0;
        for (const mesh of this.dynamicMeshes) {
          if (mesh._isDisposed) continue;
          const hasInstances = mesh.instances !== undefined && mesh.instances.length > 0;
          const hasVerts = hasInstances || mesh.getTotalVertices() > 0;
          if (!hasVerts) continue;
          const md = mesh.metadata;
          const isNativeColi = md?.nativeCollision === true;
          const isHiddenNativeColi = isNativeColi && !md?.collisionDebug;
          const isBlocking = Boolean(
            mesh.checkCollisions
            || md?.cameraBlocker === true
            || md?.terrain === true
            || isNativeColi,
          );
          if (isBlocking) {
            blocking.push(mesh);
            interactive.push(mesh);
          } else if (mesh.isPickable) {
            interactive.push(mesh);
          }
          if (!isHiddenNativeColi) renderList.push(mesh);
        }
        this.interactiveDynamicDirty = false;
      }
      const dst = octree.dynamicContent;
      dst.length = 0;
      const list = this.dynamicRenderList;
      for (let i = 0; i < list.length; i += 1) {
        const mesh = list[i];
        if (mesh._isDisposed) continue;
        if (!mesh.isVisible && !(mesh.instances && mesh.instances.length > 0)) continue;
        if (!mesh.isEnabled()) continue;
        dst.push(mesh);
      }
    });
  }

  #insert(mesh) {
    mesh.computeWorldMatrix(true);
    const bounds = mesh.getBoundingInfo().boundingBox;
    const minX = cellCoordinate(bounds.minimumWorld.x, this.cellSize);
    const maxX = cellCoordinate(bounds.maximumWorld.x, this.cellSize);
    const minZ = cellCoordinate(bounds.minimumWorld.z, this.cellSize);
    const maxZ = cellCoordinate(bounds.maximumWorld.z, this.cellSize);
    const cellCount = (maxX - minX + 1) * (maxZ - minZ + 1);
    if (cellCount > MAX_MESH_CELLS) {
      this.globalMeshes.push(mesh);
      return;
    }
    for (let x = minX; x <= maxX; x += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        const key = cellKey(x, z);
        if (!this.cells.has(key)) this.cells.set(key, []);
        this.cells.get(key).push(mesh);
      }
    }
  }

  candidatesForRay(ray, { blockingOnly = false } = {}) {
    const finiteLength = Number.isFinite(ray.length) ? ray.length : 1000;
    const ox = ray.origin.x;
    const oy = ray.origin.y;
    const oz = ray.origin.z;
    const end = {
      x: ox + ray.direction.x * finiteLength,
      y: oy + ray.direction.y * finiteLength,
      z: oz + ray.direction.z * finiteLength,
    };
    return this.candidatesForBounds(ray.origin, end, 0, { blockingOnly });
  }

  candidatesForBounds(start, end, padding = 0, { blockingOnly = false } = {}) {
    const minX = cellCoordinate(Math.min(start.x, end.x) - padding, this.cellSize);
    const maxX = cellCoordinate(Math.max(start.x, end.x) + padding, this.cellSize);
    const minZ = cellCoordinate(Math.min(start.z, end.z) - padding, this.cellSize);
    const maxZ = cellCoordinate(Math.max(start.z, end.z) + padding, this.cellSize);
    // In headless/non-rendering contexts where the render observer never fires,
    // refresh on demand; in live rendering the once-per-frame observer keeps it fresh.
    if (!this.selectionOctree || this.interactiveDynamicDirty) {
      this.#refreshInteractiveDynamicMeshes();
    }
    const dynamicList = blockingOnly
      ? this.blockingDynamicMeshes
      : this.interactiveDynamicMeshes;

    if (minX === maxX && minZ === maxZ) {
      const key = cellKey(minX, minZ);
      let staticForCell = this.cellCandidateCache.get(key);
      if (!staticForCell) {
        staticForCell = [
          ...new Set([
            ...this.globalMeshes,
            ...(this.cells.get(key) || []),
          ]),
        ];
        this.cellCandidateCache.set(key, staticForCell);
      }
      if (dynamicList.length === 0) return staticForCell;
      return staticForCell.concat(dynamicList);
    }
    const candidates = new Set(this.globalMeshes);
    for (let x = minX; x <= maxX; x += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        for (const mesh of this.cells.get(cellKey(x, z)) || []) {
          candidates.add(mesh);
        }
      }
    }
    for (const mesh of dynamicList) candidates.add(mesh);
    return [...candidates];
  }

  collisionCandidates(start, end = start, padding = 0) {
    const minX = Math.min(start.x, end.x) - padding;
    const maxX = Math.max(start.x, end.x) + padding;
    const minZ = Math.min(start.z, end.z) - padding;
    const maxZ = Math.max(start.z, end.z) + padding;
    return this.candidatesForBounds(start, end, padding, { blockingOnly: true }).filter(mesh => {
      // Read collision flags and moving bounds at query time. Native door
      // panels can move or stop blocking without being recreated.
      if (!mesh.checkCollisions || !mesh.isEnabled()) return false;
      // Babylon may return the current-render-id matrix even after an
      // in-frame movement. Collision queries must see the new door pose now.
      mesh.computeWorldMatrix(!mesh.isWorldMatrixFrozen);
      const box = mesh.getBoundingInfo().boundingBox;
      // Keep Y out of the broad phase: native boundary semantics, stairs,
      // and Babylon's swept ellipsoid own their respective height tests.
      return box.minimumWorld.x <= maxX && box.maximumWorld.x >= minX
        && box.minimumWorld.z <= maxZ && box.maximumWorld.z >= minZ;
    });
  }

  pickWithRay(ray, predicate, fastCheck = false, trianglePredicate = null) {
    const blockingOnly = predicate?.useBlockingDynamicOnly === true;
    return pickMeshesWithRay(this.candidatesForRay(ray, { blockingOnly }), ray, predicate, {
      fastCheck,
      trianglePredicate,
    });
  }

  multiPickWithRay(ray, predicate, trianglePredicate = null) {
    const blockingOnly = predicate?.useBlockingDynamicOnly === true;
    return pickMeshesWithRay(this.candidatesForRay(ray, { blockingOnly }), ray, predicate, {
      multi: true,
      trianglePredicate,
    });
  }

  dispose() {
    if (indexesByScene.get(this.scene) === this) indexesByScene.delete(this.scene);
    if (this.newMeshObserver) {
      this.scene.onNewMeshAddedObservable.remove(this.newMeshObserver);
      this.newMeshObserver = null;
    }
    if (this.removedMeshObserver) {
      this.scene.onMeshRemovedObservable.remove(this.removedMeshObserver);
      this.removedMeshObserver = null;
    }
    if (this.renderSelectionObserver) {
      this.scene.onBeforeActiveMeshesEvaluationObservable.remove(this.renderSelectionObserver);
      this.renderSelectionObserver = null;
    }
    if (this.scene._selectionOctree === this.selectionOctree) {
      this.scene._selectionOctree = null;
    }
    this.selectionOctree = null;
    this.cells.clear();
    this.globalMeshes.length = 0;
    this.cellCandidateCache.clear();
    this.staticMeshes.clear();
    this.dynamicMeshes.clear();
  }
}

export function collectStaticWorldMeshes(currentMeshes) {
  return currentMeshes.flatMap((root) => (
    [root, ...root.getDescendants(false)]
  )).filter((mesh) => (
    mesh.isWorldMatrixFrozen === true
    && mesh.metadata?.dynamicWorldGeometry !== true
    && mesh.getTotalVertices?.() > 0
  ));
}

export function createWorldSpatialIndex(scene, currentMeshes) {
  const staticMeshes = collectStaticWorldMeshes(currentMeshes);
  return staticMeshes.length > 0
    ? new WorldRaycastIndex(scene, staticMeshes, {
      accelerateRendering: true,
    })
    : null;
}
