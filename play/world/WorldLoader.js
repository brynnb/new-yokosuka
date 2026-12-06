import {
  fetchAsset,
  fetchShenmue2Catalog,
} from "../../src/assetLoader.js";
import {
  LoadAssetContainerAsync,
} from "@babylonjs/core/Loading/sceneLoader.js";
import { loadMt5Scene, loadMt7Scene } from "../../src/rendering/SceneAssets.js";
import {
  batchControlledStaticMapRoots,
  batchPermanentStaticWorldRoots,
  batchRigidPlacementRoots,
  batchStaticWorldRoots,
} from "../../src/rendering/StaticWorldBatching.js";
import { createGlobalWater } from "../../src/GlobalWater.js";
import { resolveSceneComposition } from "../../src/SceneCompositions.js";
import {
  prepareWorldCollision,
} from "./WorldCollision.js";
import {
  createNativeWorldCollision,
  loadNativeCollisionDefinitionForWorld,
} from "./NativeWorldCollision.js";
import {
  createWorldSpatialIndex,
} from "../../src/rendering/SceneSpatialIndex.js";
import { shenmue2WorldSceneRecords } from "./Shenmue2SceneRecords.js";
import { worldLoadWorkCount } from "./WorldLoadProgress.js";
import { assetContainerTopLevelNodes } from "./GlbWorld.js";
import { clearWorldSceneAssets, freezeSceneRoots } from "../../src/rendering/SceneResources.js";
import {
  applyEnhancedHazukiFoliage,
  prefetchEnhancedHazukiFoliage,
} from "../../src/rendering/EnhancedHazukiFoliageRuntime.js";
import {
  applyEnhancedPottedPlants,
  prefetchEnhancedPottedPlants,
} from "../../src/rendering/EnhancedPottedPlantsRuntime.js";
import {
  applyHazukiWinterGround,
  prefetchHazukiWinterGround,
} from "../../src/rendering/HazukiWinterGroundRuntime.js";
import { applyHazukiNightLighting } from "../../src/rendering/HazukiNightLightingRuntime.js";
import {PreparedSceneryRuntime} from "./PreparedSceneryRuntime.js";

export class WorldLoadCancelledError extends Error {
  constructor() {
    super("World load was superseded.");
    this.name = "WorldLoadCancelledError";
  }
}

function ensureActive(signal) {
  if (signal?.aborted) throw new WorldLoadCancelledError();
}

export class WorldLoader {
  constructor({
    scene,
    state,
    placementRuntime,
    scheduledActors,
    scheduledSceneObjects = null,
    onProgress = () => {},
    beforePlacements = () => {},
    afterPlacements = () => {},
    preparedScenery = null,
  }) {
    this.scene = scene;
    this.state = state;
    this.placementRuntime = placementRuntime;
    this.scheduledActors = scheduledActors;
    this.scheduledSceneObjects = scheduledSceneObjects;
    this.onProgress = onProgress;
    this.beforePlacements = beforePlacements;
    this.afterPlacements = afterPlacements;
    this.preparedScenery = preparedScenery ? new PreparedSceneryRuntime(state, preparedScenery) : null;
  }

  workCount(world, scheduledActorDefinitions, postLoadUnits = 1) {
    return worldLoadWorkCount(
      world,
      scheduledActorDefinitions,
      postLoadUnits,
    ) + (this.scheduledSceneObjects?.workCount(world.id) || 0);
  }

  async loadGlbScene({
    world,
    additionalProgressTotal,
    signal,
    onProgress,
  }) {
    const loadId = ++this.state.currentLoadId;
    const cancelled = () => (
      signal?.aborted || loadId !== this.state.currentLoadId
    );
    clearWorldSceneAssets(this.state);
    this.state.singleModelMode = false;
    this.state.currentZone = world.assetArea || world.id;
    this.state.currentScenePrefix = null;
    onProgress({ loaded: 0, total: additionalProgressTotal + 1 });

    await import("@babylonjs/loaders/glTF/index.js");
    ensureActive(signal);
    const container = await LoadAssetContainerAsync(
      world.assetUrl,
      this.scene,
      { pluginExtension: ".glb" },
    );
    if (cancelled()) {
      container.dispose();
      return false;
    }
    container.addAllToScene();
    // Babylon's glTF loader stores its generated `__root__` conversion node
    // in container.meshes rather than container.rootNodes. Discover roots
    // across every node collection so scale and collision metadata propagate
    // through the actual imported hierarchy.
    const roots = assetContainerTopLevelNodes(container);
    for (const root of roots) {
      if (Number.isFinite(world.assetScale) && world.assetScale > 0) {
        root.scaling.scaleInPlace(world.assetScale);
      }
      root._filename = world.assetFilename || world.assetUrl;
      root.metadata = {
        ...(root.metadata || {}),
        customWorldGeometry: true,
      };
      freezeSceneRoots([root]);
      this.state.currentMeshes.push(root);
    }
    onProgress({ loaded: 1, total: additionalProgressTotal + 1 });
    return roots.length > 0;
  }

  async loadShenmue2Scene({world, additionalProgressTotal, signal, onProgress}) {
    const catalog = await fetchShenmue2Catalog();
    ensureActive(signal);
    const records = shenmue2WorldSceneRecords(catalog, world);
    if (!records.some(record => record.kind === "MAPM")) {
      throw new Error(`${world.label} has no staged MT7 map geometry.`);
    }
    return loadMt7Scene(this.state, records, {
      additionalProgressTotal, signal, onProgress, batchStatic: true,
    });
  }

  async load({
    world,
    scheduledActorDefinitions,
    postLoadUnits = 1,
    environment = null,
    signal = null,
  }) {
    ensureActive(signal);
    // Pre-declare the native clustered lighting budget so newly created bundle,
    // placement, and actor materials start at the right maxSimultaneousLights
    // instead of triggering Babylon's O(scene.meshes) _markAllSubMeshesAsDirty scan.
    this.scene._requiredMaxSimultaneousLights = (
      world?.nativePointLightingArea || world?.id === "exterior"
    ) ? 5 : 4;
    const usePreparedScenery = this.preparedScenery?.supports(world);
    const preparedPlan = usePreparedScenery
      ? await this.preparedScenery.plan(world, signal) : null;
    ensureActive(signal);
    const placements = preparedPlan?.placements || world.placements;
    // Start independent I/O while resident geometry is loading. Only the
    // existing ordered stages below may attach anything to the Babylon scene.
    // Capture rejection immediately, including if geometry fails first.
    const capture = promise => Promise.resolve(promise).then(
      value => ({value}), error => ({error}),
    );
    const prefetchController = new AbortController();
    const prefetchSignal = signal
      ? AbortSignal.any([signal, prefetchController.signal]) : prefetchController.signal;
    const placementData = capture(this.placementRuntime.prefetch?.(
      preparedPlan ? placements.filter(row => !preparedPlan.models.has(row.model)) : placements, prefetchSignal));
    const actorData = capture(this.scheduledActors.prefetch?.(scheduledActorDefinitions, world.id, prefetchSignal));
    const collisionData = capture(loadNativeCollisionDefinitionForWorld(world));
    const enhancedFoliagePrefetch = capture(
      prefetchEnhancedHazukiFoliage(world, environment?.seasonIndex === 1),
    );
    const enhancedPlantsPrefetch = capture(prefetchEnhancedPottedPlants(world));
    const hazukiWinterGroundPrefetch = capture(
      prefetchHazukiWinterGround(world, environment?.seasonIndex === 1, {
        signal: prefetchSignal,
      }),
    );
    // Suppress Babylon's O(scene.meshes) per-material dirty scans while bulk
    // world meshes, placements, actors, and static batches are assembled.
    // Newly created materials start dirty; persistent materials are unaffected.
    const previousBlockMaterialDirty = this.scene._blockMaterialDirtyMechanism;
    this.scene._blockMaterialDirtyMechanism = true;
    try {
      if (!preparedPlan && !["MT7", "GLB"].includes(world.assetFormat)) {
        const response = await fetchAsset("models.json");
        ensureActive(signal);
        this.state.allFiles = await response.json();
        ensureActive(signal);
        this.state.mt5Files = this.state.allFiles.filter((filename) => (
          filename.toLowerCase().endsWith(".mt5")
        ));
      }

      const additionalProgressTotal = this.workCount(
        preparedPlan ? {...world, placements} : world,
        scheduledActorDefinitions,
        postLoadUnits,
      );
      const progress = {
        completed: 0,
        total: additionalProgressTotal,
        report: () => this.onProgress(progress.completed, progress.total),
        advance: (amount = 1) => {
          progress.completed += amount;
          progress.report();
        },
      };
      const composition = world.sceneComposition
        ? resolveSceneComposition(world.sceneComposition, {
          timeOfDayIndex: this.state.currentTimeOfDay,
          season: environment?.season,
          seasonIndex: environment?.seasonIndex,
          weather: environment?.weather,
          weatherIndex: environment?.weatherIndex,
        }, {
          includeInactiveVariants: (
            world.loadInactiveEnvironmentVariants !== false
          ),
        })
        : null;
      const onSceneProgress = (sceneProgress) => {
        progress.completed = sceneProgress.loaded;
        progress.total = sceneProgress.total;
        progress.report();
      };
      const sceneLoaded = preparedPlan
        ? await this.preparedScenery.load({
          world,
          composition,
          manifest: preparedPlan.manifest,
          binaryPromise: preparedPlan.binaryPromise,
          signal,
          additionalProgressTotal,
          onProgress: onSceneProgress,
        })
        : world.assetFormat === "MT7"
        ? await this.loadShenmue2Scene({
            world,
            additionalProgressTotal,
            signal,
            onProgress: onSceneProgress,
          })
        : world.assetFormat === "GLB"
          ? await this.loadGlbScene({
              world,
              additionalProgressTotal,
              signal,
              onProgress: onSceneProgress,
            })
          : await loadMt5Scene(this.state, world.prefix, {
            filenames: composition?.filenames,
            includeFile: composition ? null : world.includeFile,
            includeHiddenVariants: world.loadInactiveEnvironmentVariants !== false,
            timeOfDayIndex: composition?.context?.timeOfDayIndex,
            variantProfile: composition?.variantProfile || world.variantProfile,
            variantZone: composition?.source,
            suppressStatus: true,
            additionalProgressTotal,
            signal,
            onProgress: onSceneProgress,
          });
      if (!sceneLoaded) throw new WorldLoadCancelledError();
      ensureActive(signal);
      if (this.state.currentMeshes.length === 0) {
        throw new Error(`${world.label} geometry did not load.`);
      }
      if (world.backFaceCulling === false) {
        const visited = new Set();
        for (const root of this.state.currentMeshes) {
          const meshes = typeof root.getChildMeshes === "function"
            ? [root, ...root.getChildMeshes(false)]
            : [root];
          for (const mesh of meshes) {
            const mat = mesh?.material;
            if (!mat || visited.has(mat)) continue;
            visited.add(mat);
            const wasFrozen = mat.isFrozen === true;
            if (wasFrozen) mat.unfreeze();
            mat.backFaceCulling = false;
            if (wasFrozen) mat.freeze();
          }
        }
      }
      if(world.customWorldGeometry){
        // Authored worlds can use a model as their complete terrain, just as
        // imported GLB worlds already do. Decorative filenames do not define
        // collision; the world's explicit role does.
        for(const root of this.state.currentMeshes)root.metadata={...root.metadata,customWorldGeometry:true};
      }

      await this.beforePlacements(world, this.state.currentMeshes);
      ensureActive(signal);
      const placementResult = await placementData;
      if (placementResult.error) throw placementResult.error;
      await this.placementRuntime.load(
        placements,
        () => progress.advance(),
        world.id,
        {signal, preparedModels: preparedPlan ? this.state.preparedSceneryResources : null},
      );
      ensureActive(signal);
      await this.scheduledSceneObjects?.load(
        world.id,
        () => progress.advance(),
        signal,
      );
      ensureActive(signal);
      await this.afterPlacements(world, this.state.currentMeshes);
      ensureActive(signal);
      this.state.isInteriorScene = (
        world.interior === true && world.skyExposure !== "outdoor"
      );
      const actorResult = await actorData;
      if (actorResult.error) throw actorResult.error;
      await this.scheduledActors.load(
        scheduledActorDefinitions,
        () => progress.advance(),
        world.id,
        signal,
      );
      ensureActive(signal);
      const collisionResult = await collisionData;
      if (collisionResult.error) throw collisionResult.error;
      const nativeCollisionDefinition = collisionResult.value;
      if (world.requireNativeCollision && !nativeCollisionDefinition) {
        throw new Error(`${world.label} requires its Disc ${world.collisionDisc} native collision data.`);
      }
      ensureActive(signal);
      prepareWorldCollision(this.state.currentMeshes, {
        interior: world.interior === true,
        nativeHorizontalCollision: Boolean(nativeCollisionDefinition),
      });
      // Surface edits, cutscene ownership and collision metadata must settle
      // first. Merge only immutable resident geometry before indexing it.
      await batchStaticWorldRoots(this.state.currentMeshes, {signal});
      ensureActive(signal);
      // Merge compatible static meshes across permanent always-on map roots
      // (and pack permanent alphatest cutouts into 2D texture arrays) to cut
      // draw calls on dense street maps like Dobuita without touching toggled
      // time/season/native-layer roots or collision geometry.
      const activeVariantProfile = this.state.currentVariantProfile
        || composition?.variantProfile
        || world.variantProfile;
      const permanentBatch = await batchPermanentStaticWorldRoots(
        this.scene,
        this.state.currentMeshes,
        {
          world,
          variantProfile: activeVariantProfile,
          signal,
        },
      );
      if (permanentBatch?.mergedRoot) {
        this.state.currentMeshes.push(permanentBatch.mergedRoot);
      }
      ensureActive(signal);
      // Pack and merge alphatest/blend meshes within toggled map layers too
      // (without crossing root boundaries so seasonal/timed toggles stay exact).
      await batchControlledStaticMapRoots(
        this.scene,
        this.state.currentMeshes,
        {
          world,
          variantProfile: activeVariantProfile,
          signal,
        },
      );
      ensureActive(signal);
      // Compact multi-texture child meshes inside frozen rigid placements
      // (such as Dobuita's DBN99* shop signs) and rigid scheduled shutters.
      await batchRigidPlacementRoots(this.scene, this.state.currentMeshes, {signal});
      ensureActive(signal);
      // Load Hazuki winter ground (S3_BETD_MAP04.MT5) BEFORE Enhanced foliage
      // partitioning so classic winter trees/bushes embedded in the winter
      // overlay are hidden in Enhanced mode while keeping the snowy ground.
      const winterGroundResult = await hazukiWinterGroundPrefetch;
      await applyHazukiWinterGround({
        scene: this.scene,
        state: this.state,
        world,
        environment,
        prefetchedBuffer: winterGroundResult?.value || null,
        signal,
      });
      ensureActive(signal);
      await enhancedFoliagePrefetch;
      await applyEnhancedHazukiFoliage({
        scene: this.scene,
        state: this.state,
        world,
        environment,
        signal,
      });
      ensureActive(signal);
      await enhancedPlantsPrefetch;
      await applyEnhancedPottedPlants({
        scene: this.scene,
        state: this.state,
        world,
        signal,
      });
      ensureActive(signal);
      await applyHazukiNightLighting({
        scene: this.scene,
        state: this.state,
        world,
        signal,
      });
      ensureActive(signal);
      this.state.enhancedLighting?.onWorldLoaded(world);
      let nativeCollisionMeshes = [];
      if (nativeCollisionDefinition) {
        nativeCollisionMeshes = createNativeWorldCollision({
          scene: this.scene,
          currentMeshes: this.state.currentMeshes,
          definition: nativeCollisionDefinition,
        });
      }
      const raycastIndex = createWorldSpatialIndex(
        this.scene,
        this.state.currentMeshes,
      );
      if (raycastIndex) raycastIndex.nativeCollisionHandoffs = nativeCollisionMeshes.find(
        mesh => mesh.metadata?.nativeCollisionHandoffs?.length,
      )?.metadata.nativeCollisionHandoffs || [];

      return {
        composition,
        progress,
        raycastIndex,
        water: Number.isFinite(world.waterHeight)
          ? createGlobalWater(this.scene, { height: world.waterHeight })
          : null,
      };
    } finally {
      this.scene._blockMaterialDirtyMechanism = previousBlockMaterialDirty;
      prefetchController.abort();
    }
  }
}
