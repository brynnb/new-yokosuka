import * as BABYLON from "./babylonCore.js";

const POOL_EXCLUDED = 0;
const POOL_STATIC = 1;
const POOL_DYNAMIC = 2;

const DEFAULT_MOVE_THRESHOLD = 2.5;
const DEFAULT_ROTATE_RADIANS = (5.5 * Math.PI) / 180;
const DEFAULT_SAFETY_INTERVAL_MS = 1500;
const DEFAULT_PROMOTE_INTERVAL_MS = 2000;
const DEFAULT_FRUSTUM_PAD = 18;
const DEFAULT_NEAR_RADIUS = 24;

const cacheByScene = new WeakMap();

export function getActiveMeshCandidateCache(scene) {
  return scene ? cacheByScene.get(scene) || null : null;
}

export function invalidateStaticActiveMeshCandidates(scene) {
  cacheByScene.get(scene)?.invalidateStatic();
}

export function setDynamicMeshesExcluded(scene, meshes, excluded) {
  cacheByScene.get(scene)?.setDynamicMeshesExcluded(meshes, excluded);
}

function isSceneAbstractMesh(mesh) {
  return Boolean(mesh && mesh._internalAbstractMeshDataInfo && !mesh._isDisposed);
}

function hasRenderableGeometry(mesh) {
  if (!isSceneAbstractMesh(mesh)) return false;
  if (mesh.hasThinInstances) return true;
  if (mesh.instances && mesh.instances.length > 0) return true;
  if (typeof mesh.getTotalVertices === "function" && mesh.getTotalVertices() > 0) {
    return true;
  }
  return false;
}

function isMeshPermanentlyExcluded(mesh) {
  if (!isSceneAbstractMesh(mesh) || mesh.isDisposed?.()) return true;
  const md = mesh.metadata;
  if (md?.excludedFromActiveCandidates === true) return true;
  if (md?.nativeCollision === true && !md?.collisionDebug) return true;
  return false;
}

function isMeshRenderableNow(mesh) {
  if (!mesh || mesh._isDisposed || !mesh._internalAbstractMeshDataInfo || mesh._isEnabled === false) {
    return false;
  }
  if (typeof mesh.isEnabled === "function" && !mesh.isEnabled()) return false;
  const hasInst = Boolean(mesh.hasThinInstances || (mesh.instances && mesh.instances.length > 0));
  const hasOcclusion = (mesh.occlusionType || 0) > 0;
  if (!mesh.isVisible && !hasInst && !hasOcclusion) return false;
  if (!hasInst && typeof mesh.getTotalVertices === "function" && mesh.getTotalVertices() <= 0) {
    return false;
  }
  return true;
}

function defaultIsStaticCandidate(mesh) {
  if (!mesh || mesh._isDisposed) return false;
  if (mesh.isWorldMatrixFrozen !== true) return false;
  if (mesh.skeleton || mesh.morphTargetManager) return false;
  if (mesh.metadata?.dynamicWorldGeometry === true) return false;
  if (mesh.metadata?.scheduledActorOcclusionProxy === true) return false;
  if (mesh.metadata?.localEffect === true) return false;
  if (!hasRenderableGeometry(mesh)) return false;
  return true;
}

/**
 * noclip-inspired static-vs-dynamic active-mesh candidate cache for Babylon.js.
 *
 * Overrides `scene.getActiveMeshCandidates()` (official Babylon hook; leaves
 * `scene.pick()` and shadow `renderList` untouched) to avoid scanning every
 * mesh in `scene.meshes` or re-traversing an octree every frame:
 *   1. Excluded pool: hidden collision hulls / templates — never scanned again.
 *   2. Static pool: frustum-culled with generous padding into a pre-allocated
 *      ISmartArrayLike only when the camera moves/turns past thresholds, the
 *      viewport/FOV changes, a safety timer expires, or `invalidateStatic()` is
 *      called.
 *   3. Dynamic pool: live enabled/visible actors, doors, vehicles, effects —
 *      appended after `cachedStaticCount` with zero per-frame allocations.
 */
export class ActiveMeshCandidateCache {
  constructor(
    scene,
    {
      staticMeshes = null,
      mainCamera = null,
      isStaticMesh = defaultIsStaticCandidate,
      isExcludedMesh = isMeshPermanentlyExcluded,
      moveThreshold = DEFAULT_MOVE_THRESHOLD,
      rotateCosThreshold = Math.cos(DEFAULT_ROTATE_RADIANS),
      safetyIntervalMs = DEFAULT_SAFETY_INTERVAL_MS,
      promoteIntervalMs = DEFAULT_PROMOTE_INTERVAL_MS,
      frustumPad = DEFAULT_FRUSTUM_PAD,
      nearRadius = DEFAULT_NEAR_RADIUS,
    } = {},
  ) {
    this.scene = scene;
    this.mainCamera = mainCamera;
    this.isStaticMesh = isStaticMesh;
    this.isExcludedMesh = isExcludedMesh;
    this.moveThresholdSq = moveThreshold * moveThreshold;
    this.rotateCosThreshold = rotateCosThreshold;
    this.safetyIntervalMs = safetyIntervalMs;
    this.promoteIntervalMs = promoteIntervalMs;
    this.frustumPad = frustumPad;
    this.nearRadius = nearRadius;
    this.nearRadiusSq = nearRadius * nearRadius;

    // 3 O(1) swap-and-pop pools tracked via WeakMap metadata.
    this.excludedPool = [];
    this.staticPool = [];
    this.dynamicPool = [];
    this.poolMeta = new WeakMap(); // mesh -> { pool, index }

    // Pre-allocated ISmartArrayLike returned to Babylon's _evaluateActiveMeshes.
    this.result = { data: [], length: 0 };
    this.cachedStaticCount = 0;

    // Camera hysteresis state.
    this.staticDirty = true;
    this.lastStaticRebuildMs = -Infinity;
    this.lastPromoteSweepMs = performance.now();
    this.lastCamPos = new BABYLON.Vector3(Infinity, Infinity, Infinity);
    this.lastCamForward = new BABYLON.Vector3(0, 0, 1);
    this.lastFov = -1;
    this.lastWidth = -1;
    this.lastHeight = -1;
    this.lastCameraRef = null;
    this.staticRebuildCount = 0;

    // Reusable scratch objects (zero per-frame allocations).
    this._forwardScratch = new BABYLON.Vector3();
    this._frustumPlanes = [
      new BABYLON.Plane(0, 0, 0, 0),
      new BABYLON.Plane(0, 0, 0, 0),
      new BABYLON.Plane(0, 0, 0, 0),
      new BABYLON.Plane(0, 0, 0, 0),
      new BABYLON.Plane(0, 0, 0, 0),
      new BABYLON.Plane(0, 0, 0, 0),
    ];

    this.disposed = false;
    this.staticSetHint = staticMeshes ? new Set(staticMeshes) : null;

    // Populate initial pools from existing scene meshes.
    const existing = scene.meshes || [];
    for (let i = 0; i < existing.length; i += 1) {
      this.#classifyAndAdd(existing[i]);
    }
    this.staticSetHint = null;

    // Subscribe to live scene mesh additions and removals.
    this.newMeshObserver = scene.onNewMeshAddedObservable.add((mesh) => {
      if (this.disposed) return;
      // Babylon defers onNewMeshAddedObservable via SetImmediate; ignore meshes
      // that were already removed before the deferred callback ran.
      if (!this.scene.meshes.includes(mesh)) return;
      this.#classifyAndAdd(mesh);
    });
    this.removedMeshObserver = scene.onMeshRemovedObservable.add((mesh) => {
      if (this.disposed) return;
      this.#removeMesh(mesh);
    });

    // Install official Babylon candidate hook.
    this.originalGetActiveMeshCandidates = scene.getActiveMeshCandidates;
    this.boundGetActiveMeshCandidates = () => this.#getActiveMeshCandidates();
    scene.getActiveMeshCandidates = this.boundGetActiveMeshCandidates;

    cacheByScene.set(scene, this);
  }

  #poolArray(poolId) {
    if (poolId === POOL_STATIC) return this.staticPool;
    if (poolId === POOL_DYNAMIC) return this.dynamicPool;
    return this.excludedPool;
  }

  #addToPool(mesh, poolId) {
    const existing = this.poolMeta.get(mesh);
    if (existing) {
      if (existing.pool === poolId) return;
      this.#removeMesh(mesh);
    }
    const arr = this.#poolArray(poolId);
    const index = arr.length;
    arr.push(mesh);
    this.poolMeta.set(mesh, { pool: poolId, index });
    if (poolId === POOL_STATIC) {
      this.staticDirty = true;
    }
  }

  #removeMesh(mesh) {
    const meta = this.poolMeta.get(mesh);
    if (!meta) return;
    const arr = this.#poolArray(meta.pool);
    const lastIdx = arr.length - 1;
    if (meta.index !== lastIdx) {
      const moved = arr[lastIdx];
      arr[meta.index] = moved;
      const movedMeta = this.poolMeta.get(moved);
      if (movedMeta) movedMeta.index = meta.index;
    }
    arr.pop();
    this.poolMeta.delete(mesh);
    if (meta.pool === POOL_STATIC) {
      this.staticDirty = true;
    }
  }

  #classifyAndAdd(mesh) {
    if (!isSceneAbstractMesh(mesh)) return;
    if (this.isExcludedMesh(mesh)) {
      this.#addToPool(mesh, POOL_EXCLUDED);
      return;
    }
    if (this.staticSetHint?.has(mesh) || this.isStaticMesh(mesh)) {
      this.#addToPool(mesh, POOL_STATIC);
      return;
    }
    this.#addToPool(mesh, POOL_DYNAMIC);
  }

  markDynamic(mesh) {
    if (this.disposed || !isSceneAbstractMesh(mesh)) return;
    if (!this.poolMeta.has(mesh) && !this.scene.meshes.includes(mesh)) return;
    if (this.isExcludedMesh(mesh)) {
      this.#addToPool(mesh, POOL_EXCLUDED);
      return;
    }
    this.#addToPool(mesh, POOL_DYNAMIC);
  }

  markStatic(mesh) {
    if (this.disposed || !isSceneAbstractMesh(mesh)) return;
    if (!this.poolMeta.has(mesh) && !this.scene.meshes.includes(mesh)) return;
    if (this.isExcludedMesh(mesh)) {
      this.#addToPool(mesh, POOL_EXCLUDED);
      return;
    }
    this.#addToPool(mesh, POOL_STATIC);
  }

  reclassify(mesh) {
    if (this.disposed || !isSceneAbstractMesh(mesh)) return;
    if (!this.poolMeta.has(mesh) && !this.scene.meshes.includes(mesh)) return;
    this.#classifyAndAdd(mesh);
  }

  /**
   * O(1) swap-and-pop exclusion for occlusion-culled or disabled dynamic subtrees
   * (e.g., off-frustum/occluded NPC renderMeshes) so dynamicPool skips walking
   * their parent chains every frame until re-enabled.
   */
  setDynamicMeshesExcluded(meshes, excluded) {
    if (this.disposed || !meshes) return;
    const targetPool = excluded ? POOL_EXCLUDED : POOL_DYNAMIC;
    for (let i = 0; i < meshes.length; i += 1) {
      const mesh = meshes[i];
      if (!isSceneAbstractMesh(mesh)) continue;
      if (!this.poolMeta.has(mesh) && !this.scene.meshes.includes(mesh)) continue;
      if (!excluded && this.isExcludedMesh(mesh)) continue;
      this.#addToPool(mesh, targetPool);
    }
  }

  invalidateStatic() {
    this.staticDirty = true;
  }

  /**
   * Synchronize any meshes pushed to `scene.meshes` whose deferred
   * `onNewMeshAddedObservable` callback has not fired yet (O(1) no-op on
   * steady frames when total tracked count matches `scene.meshes.length`).
   */
  syncPendingSceneMeshes() {
    const meshes = this.scene.meshes;
    const tracked = (
      this.excludedPool.length
      + this.staticPool.length
      + this.dynamicPool.length
    );
    if (meshes.length === tracked) return;
    for (let i = 0; i < meshes.length; i += 1) {
      const mesh = meshes[i];
      if (mesh && !this.poolMeta.has(mesh)) {
        this.#classifyAndAdd(mesh);
      }
    }
  }

  /**
   * Sweep dynamic pool on a low-frequency timer (~2s) to promote late-frozen
   * static meshes into staticPool and retire newly tagged excluded meshes.
   */
  sweepDynamicPromotions() {
    this.syncPendingSceneMeshes();
    const dyn = this.dynamicPool;
    for (let i = dyn.length - 1; i >= 0; i -= 1) {
      const mesh = dyn[i];
      if (!mesh || mesh._isDisposed) {
        this.#removeMesh(mesh);
        continue;
      }
      if (this.isExcludedMesh(mesh)) {
        this.#addToPool(mesh, POOL_EXCLUDED);
        continue;
      }
      if (this.isStaticMesh(mesh)) {
        this.#addToPool(mesh, POOL_STATIC);
      }
    }
  }

  #needsStaticRebuild(camera, now) {
    if (this.staticDirty) return true;
    if (camera !== this.lastCameraRef) return true;
    if (now - this.lastStaticRebuildMs >= this.safetyIntervalMs) return true;

    const engine = this.scene.getEngine?.();
    const width = engine ? engine.getRenderWidth() : 0;
    const height = engine ? engine.getRenderHeight() : 0;
    const fov = camera.fov ?? 0;
    if (
      width !== this.lastWidth
      || height !== this.lastHeight
      || Math.abs(fov - this.lastFov) > 1e-4
    ) {
      return true;
    }

    const pos = camera.globalPosition || camera.position;
    if (pos) {
      const dx = pos.x - this.lastCamPos.x;
      const dy = pos.y - this.lastCamPos.y;
      const dz = pos.z - this.lastCamPos.z;
      if (dx * dx + dy * dy + dz * dz > this.moveThresholdSq) {
        return true;
      }
    }

    if (typeof camera.getDirectionToRef === "function") {
      camera.getDirectionToRef(BABYLON.Vector3.Forward(), this._forwardScratch);
      const fwd = this._forwardScratch;
      const dot = (
        fwd.x * this.lastCamForward.x
        + fwd.y * this.lastCamForward.y
        + fwd.z * this.lastCamForward.z
      );
      if (dot < this.rotateCosThreshold) {
        return true;
      }
    }
    return false;
  }

  #rebuildStaticSlice(camera, now) {
    const pos = camera.globalPosition || camera.position;
    if (pos) this.lastCamPos.copyFrom(pos);
    if (typeof camera.getDirectionToRef === "function") {
      camera.getDirectionToRef(BABYLON.Vector3.Forward(), this.lastCamForward);
    }
    const engine = this.scene.getEngine?.();
    this.lastWidth = engine ? engine.getRenderWidth() : 0;
    this.lastHeight = engine ? engine.getRenderHeight() : 0;
    this.lastFov = camera.fov ?? 0;
    this.lastCameraRef = camera;
    this.lastStaticRebuildMs = now;
    this.staticDirty = false;
    this.staticRebuildCount += 1;

    const planes = this._frustumPlanes;
    let hasFrustum = false;
    const transform = this.scene.getTransformMatrix?.();
    if (transform) {
      BABYLON.Frustum.GetPlanesToRef(transform, planes);
      hasFrustum = true;
    }

    const p0 = planes[0];
    const p1 = planes[1];
    const p2 = planes[2];
    const p3 = planes[3];
    const p4 = planes[4];
    const p5 = planes[5];
    const pad = this.frustumPad;
    const nearRadius = this.nearRadius;
    const camX = pos ? pos.x : 0;
    const camY = pos ? pos.y : 0;
    const camZ = pos ? pos.z : 0;

    const out = this.result.data;
    const statics = this.staticPool;
    let count = 0;

    for (let i = 0; i < statics.length; i += 1) {
      const mesh = statics[i];
      if (!isMeshRenderableNow(mesh)) continue;

      if (mesh.alwaysSelectAsActiveMesh || !hasFrustum) {
        out[count++] = mesh;
        continue;
      }

      const sphere = mesh.getBoundingInfo?.()?.boundingSphere;
      if (!sphere || !Number.isFinite(sphere.radiusWorld)) {
        out[count++] = mesh;
        continue;
      }

      const center = sphere.centerWorld;
      const radius = sphere.radiusWorld;
      const dx = center.x - camX;
      const dy = center.y - camY;
      const dz = center.z - camZ;
      const keepDist = radius + nearRadius;
      if (dx * dx + dy * dy + dz * dz <= keepDist * keepDist) {
        out[count++] = mesh;
        continue;
      }

      const negR = -(radius + pad);
      if (
        p0.dotCoordinate(center) <= negR
        || p1.dotCoordinate(center) <= negR
        || p2.dotCoordinate(center) <= negR
        || p3.dotCoordinate(center) <= negR
        || p4.dotCoordinate(center) <= negR
        || p5.dotCoordinate(center) <= negR
      ) {
        continue;
      }
      out[count++] = mesh;
    }

    this.cachedStaticCount = count;
  }

  #getActiveMeshCandidates() {
    const camera = this.scene.activeCamera;
    if (!camera || (this.mainCamera && camera !== this.mainCamera)) {
      return this.scene._getDefaultMeshCandidates();
    }

    this.syncPendingSceneMeshes();

    const now = performance.now();
    if (now - this.lastPromoteSweepMs >= this.promoteIntervalMs) {
      this.lastPromoteSweepMs = now;
      this.sweepDynamicPromotions();
    }

    if (this.#needsStaticRebuild(camera, now)) {
      this.#rebuildStaticSlice(camera, now);
    }

    const out = this.result.data;
    let writeIdx = this.cachedStaticCount;
    const dyn = this.dynamicPool;
    for (let i = 0; i < dyn.length; i += 1) {
      const mesh = dyn[i];
      if (!isMeshRenderableNow(mesh)) continue;
      out[writeIdx++] = mesh;
    }
    const prevLen = this.result.length;
    this.result.length = writeIdx;
    // Clear trailing stale mesh references so disposed meshes can be GC'd.
    for (let i = writeIdx; i < prevLen; i += 1) {
      out[i] = null;
    }
    return this.result;
  }

  debugStats() {
    return {
      excludedCount: this.excludedPool.length,
      staticPoolCount: this.staticPool.length,
      dynamicPoolCount: this.dynamicPool.length,
      cachedStaticCount: this.cachedStaticCount,
      lastResultLength: this.result.length,
      staticRebuildCount: this.staticRebuildCount,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (cacheByScene.get(this.scene) === this) {
      cacheByScene.delete(this.scene);
    }
    if (this.newMeshObserver) {
      this.scene.onNewMeshAddedObservable.remove(this.newMeshObserver);
      this.newMeshObserver = null;
    }
    if (this.removedMeshObserver) {
      this.scene.onMeshRemovedObservable.remove(this.removedMeshObserver);
      this.removedMeshObserver = null;
    }
    if (this.scene.getActiveMeshCandidates === this.boundGetActiveMeshCandidates) {
      this.scene.getActiveMeshCandidates = this.originalGetActiveMeshCandidates
        || (() => this.scene._getDefaultMeshCandidates());
    }
    this.excludedPool.length = 0;
    this.staticPool.length = 0;
    this.dynamicPool.length = 0;
    this.result.data.length = 0;
    this.result.length = 0;
    this.cachedStaticCount = 0;
  }
}
