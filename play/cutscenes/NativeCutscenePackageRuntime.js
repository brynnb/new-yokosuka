import {
  createNativeAseqActivityRuntime,
} from "../events/NativeAseqActivityRuntime.js";
import { createNativeSceneGameplayState } from "../events/NativeSceneGameplayState.js";
import { WorldWeatherRuntime } from "../world/WorldWeatherRuntime.js";
import {
  createNativeCutsceneEnvironmentPresentation,
  defaultCutscenePostProcessPreset,
} from "./NativeCutsceneEnvironmentPresentation.js";
import {
  createNativeAseqActorLookPointPresentation,
} from "../events/NativeAseqActorLookPointPresentation.js";
import {
  createNativeAseqAttachedObjectRuntime,
} from "../events/NativeAseqAttachedObjectRuntime.js";
import {
  createNativeAseqAudioPresentation,
} from "../events/NativeAseqAudioPresentation.js";
import {
  createNativeAseqBabylonActors,
  createNativeAseqBabylonCamera,
} from "../events/NativeAseqBabylonPresentation.js";
import {
  createNativeAseqDialoguePresentation,
} from "../events/NativeAseqDialoguePresentation.js";
import {
  createNativeAseqFacialPresentation,
} from "../events/NativeAseqFacialPresentation.js";
import {
  createNativeAseqHandPresentation,
} from "../events/NativeAseqHandPresentation.js";
import {
  createNativeAseqMapLayerRuntime,
} from "../events/NativeAseqMapLayerRuntime.js";
import {
  createNativeAseqPackageActorRuntime,
} from "../events/NativeAseqPackageActorRuntime.js";
import {
  createNativeAseqPresentationRuntime,
} from "../events/NativeAseqPresentationRuntime.js";
import {
  createNativeCompositeProgramPresentation,
} from "../events/NativeCompositeProgramPresentation.js";
import {
  createNativeAseqSceneObjectRuntime,
} from "../events/NativeAseqSceneObjectRuntime.js";
import {
  createNativeScrollSpritePresentation,
} from "../events/NativeScrollSpritePresentation.js";
import {
  createNativeAseqStandaloneActivityRuntime,
} from "../events/NativeAseqStandaloneActivityRuntime.js";
import {
  createNativeSecondaryMotionPresentation,
} from "../characters/NativeSecondaryMotionRuntime.js";
import {
  createNativeClothPresentation,
} from "../characters/NativeClothBabylonPresentation.js";
import {
  createNativeCutsceneSceneObjectLoader,
} from "./NativeCutsceneSceneObjectLoader.js";
import {
  createNativeCutsceneCharacterLoader,
} from "./NativeCutsceneCharacterLoader.js";
import { createNativeTmnmMotionPresentation } from "../events/NativeTmnmMotionPresentation.js";
import { createNativeEfptBabylonPresentation } from "../events/NativeEfptBabylonPresentation.js";
import {
  createNativeProceduralModelBabylonPresentation,
} from "../events/NativeProceduralModelBabylonPresentation.js";
import {
  resolveNativeCutsceneFacialAssets,
} from "./NativeCutsceneFacialAssets.js";
import {
  createNativeCutsceneMusicRuntime,
} from "./NativeCutsceneMusicRuntime.js";
import { createTelephoneReceiverBabylonAdapter } from "../scripts/TelephoneReceiverBabylonAdapter.js";
import { createTelephonePresentationRuntime } from "../scripts/TelephonePresentationRuntime.js";
import { createNativeScrollSpriteControlState } from "../events/NativeScrollSpriteControlRuntime.js";
import {
  createShenmue2CutsceneActivityRuntime,
  createShenmue2CutsceneMotionRuntime,
  createShenmue2CutscenePresentationRuntime,
  isShenmue2CutscenePackage,
} from "./Shenmue2CutscenePlaybackAdapter.js";
import {
  createShenmue2Mt7HandPresentation,
} from "./Shenmue2Mt7HandPresentation.js";

function hasDefinitions(value) {
  return value && Object.keys(value).length > 0;
}

function createAssetLoader(definition, fetchArrayBuffer) {
  const urls = new Map(Object.entries(definition.assets));
  return (sourcePath, options) => {
    const url = urls.get(sourcePath);
    if (!url) {
      throw new Error(
        `cutscene package ${definition.id} asset ${sourcePath} is not bundled`,
      );
    }
    return fetchArrayBuffer(url, options);
  };
}

function createAssetUrlResolver(definition) {
  const urls = new Map(Object.entries(definition.assets));
  return (sourcePath) => {
    const url = urls.get(sourcePath);
    if (!url) {
      throw new Error(
        `cutscene package ${definition.id} asset ${sourcePath} is not bundled`,
      );
    }
    return url;
  };
}

function createSpeakerNameResolver(actorDefinitions, packageActors = {}) {
  const labels = new Map([
    ...actorDefinitions.map(definition => [definition.actorCode.toUpperCase(), definition.label]),
    ...Object.entries(packageActors).filter(([, definition]) => definition.label)
      .map(([tag, definition]) => [tag.toUpperCase(), definition.label]),
  ]);
  return actorCode => labels.get(String(actorCode || "").toUpperCase()) || null;
}

export class NativeCutscenePackageRuntime {
  constructor({
    definition,
    scene,
    camera,
    getPlayerModel,
    syncPlayerTransform,
    scheduledActors,
    motionRuntime,
    audioPreferences,
    dialogueAudio,
    dialogueDom,
    musicControls,
    fetchArrayBuffer,
    getSkybox = null,
    acquireEnvironmentIsolation = null,
    acquireActivityLighting = null,
    controlActorLookPoint = null,
    programScreenFade = null,
    worldMapLayerState = null,
    onComplete,
    onStopped,
    beforeComplete = null,
    createCompositeProgramPresentation =
      createNativeCompositeProgramPresentation,
    createScrollSpritePresentation = createNativeScrollSpritePresentation,
  } = {}) {
    if (
      !definition
      || !scene
      || !camera
      || typeof getPlayerModel !== "function"
      || typeof syncPlayerTransform !== "function"
      || typeof fetchArrayBuffer !== "function"
      || typeof onComplete !== "function"
      || typeof onStopped !== "function"
      || typeof createCompositeProgramPresentation !== "function"
      || typeof createScrollSpritePresentation !== "function"
    ) {
      throw new TypeError("native cutscene package runtime dependencies are incomplete");
    }
    this.definition = definition;
    const isShenmue2 = isShenmue2CutscenePackage(definition);
    this.isShenmue2 = isShenmue2;
    this.onComplete = onComplete;
    this.onStopped = onStopped;
    this.activeCutsceneId = null;
    this.programLease = null;
    this.programPaused = false;
    this.standaloneProgramLease = null;
    this.pendingStandaloneStop = null;
    this.completedActivity = null;
    this.programSceneState = null;
    this.programPresentationBegun = false;
    this.programScreenFade = programScreenFade;
    this.programScreenFadeActive = false;
    this.worldMapLayerState = worldMapLayerState;
    this.programSavedMapLayers = new Map();
    this.compositeProgramPresentation = null;
    this.createCompositeProgramPresentation =
      createCompositeProgramPresentation;
    this.loadAsset = createAssetLoader(definition, fetchArrayBuffer);
    this.resolveAssetUrl = createAssetUrlResolver(definition);

    const environment = definition.environment || {};
    const stagePrecipitation = definition.playback?.manifest?.activities?.filter(
      activity => activity.browserStagePrecipitation !== undefined,
    ) || [];
    if (stagePrecipitation.some(activity => activity.browserStagePrecipitation !== "snow" || !activity.browserIsolatedStage)) {
      throw new TypeError("cinematic precipitation requires an isolated snow stage");
    }
    this.stageWeather = stagePrecipitation.length ? new WorldWeatherRuntime({ scene, profile: "cinematic" }) : null;
    this.sceneObjects = hasDefinitions(environment.sceneObjects)
      ? createNativeAseqSceneObjectRuntime({
          definitions: environment.sceneObjects,
          instantiateAsset: createNativeCutsceneSceneObjectLoader({
            scene,
            loadAsset: this.loadAsset,
          }),
        })
      : null;
    this.mapLayers = hasDefinitions(environment.mapLayers) || hasDefinitions(environment.mapGeometryMasks) || environment.isolatedStage
      ? createNativeAseqMapLayerRuntime({
          definitions: environment.mapLayers,
          geometryMasks: environment.mapGeometryMasks,
          scene,
          acquireEnvironmentIsolation,
          acquireActivityLighting,
          acquireActorIsolation: () => scheduledActors.acquireActivityActorIsolation(this.mapLayers, [
            ...definition.actorTags,
            ...Object.keys(environment.packageActors || {}),
            // These residents already belong to the package replacement lease.
            ...(environment.suppressScheduledActors || []),
          ]),
        })
      : null;
    this.scrollSprites = hasDefinitions(environment.scrollSprites)
      ? createScrollSpritePresentation({
          scene,
          definitions: environment.scrollSprites,
          loadAsset: this.loadAsset,
          resolveAssetUrl: this.resolveAssetUrl,
          getSkybox,
        })
      : null;
    this.packageActors = hasDefinitions(environment.packageActors)
      ? createNativeAseqPackageActorRuntime({
          definitions: environment.packageActors,
          acquireScheduledSuppression:(owner,tags)=>scheduledActors.acquireActivityActorSuppression(owner,[...tags,...(environment.suppressScheduledActors||[])]),
          instantiate: createNativeCutsceneCharacterLoader({
            scene,
            loadAsset: this.loadAsset,
          }),
        })
      : null;

    this.actors = createNativeAseqBabylonActors({
      getPlayerModel,
      syncPlayerTransform,
      scheduledActors,
      motionRuntime: isShenmue2
        ? createShenmue2CutsceneMotionRuntime({ fallbackMotionRuntime: motionRuntime })
        : motionRuntime,
      sceneObjects: this.sceneObjects,
      packageActors: this.packageActors,
      resolveObjectWorldPosition: objectTag => {
        // Gaze is evaluated after AUTH body motion, before the outer package
        // update. Refresh attachments here to avoid targeting the previous frame.
        this.attachedObjects?.update(this.presentation?.active?.currentFrame ?? 0);
        const root = this.attachedObjects?.objects.get(objectTag)?.root
          || this.sceneObjects?.objects.get(objectTag)?.root;
        if (!root?.isEnabled()) return null;
        root.computeWorldMatrix(true);
        return root.getAbsolutePosition().asArray();
      },
      playerYawOffsetRadians: Math.PI,
      ...definition.actors,
    });
    this.attachedObjects = hasDefinitions(environment.attachedObjects)
      ? createNativeAseqAttachedObjectRuntime({
          definitions: environment.attachedObjects,
          resolveActor: actorTag => this.actors.activeActor(actorTag),
          resolveSceneObject: actorTag => this.sceneObjects?.objects.get(actorTag),
          instantiateAsset: createNativeCutsceneSceneObjectLoader({
            scene,
            loadAsset: this.loadAsset,
          }),
        })
      : null;

    if (definition.playback.manifest.activities.some(activity => activity.nativeTelephoneCues?.length)) {
      this.telephoneReceiver = createTelephoneReceiverBabylonAdapter({
        resolveObjectRoot: tag => this.sceneObjects?.objects.get(tag)?.root,
        resolveActorControl: ({ actorCode, renderKey }) => {
          const model = this.actors.activeActor(actorCode)?.model;
          const matrix = model?.latestRetargetedRoutes?.get(renderKey);
          return matrix ? { root: model.renderRoot, matrix } : null;
        },
      });
      this.telephone = createTelephonePresentationRuntime({
        // AUTH's existing audio timeline owns telephone sound effects.
        playSound: () => false,
        attachReceiver: (binding, owner) => this.telephoneReceiver.attach(binding, owner),
        updateReceiver: (binding, owner) => this.telephoneReceiver.update(binding, owner),
        detachReceiver: (binding, owner) => this.telephoneReceiver.detach(binding, owner),
      });
    }

    const presentation = definition.presentation || {};
    // Shenmue II cutscenes animate MT7 character heads directly via
    // Shenmue2Mt7LipSync rather than Shenmue I MT5 FACE/FTBL overlays.
    const facialAssets = isShenmue2
      ? {}
      : resolveNativeCutsceneFacialAssets(
          presentation.facialAssets,
          presentation.facialActorAliases,
        );
    this.facialAssets = facialAssets;
    this.programFaceTable = new Map();
    // Even packages without separate FACE/FTBL assets can have native mouth
    // targets in their actor bodies. Both routes share this ownership adapter.
    const faces = createNativeAseqFacialPresentation({
      scene,
      actors: this.actors,
      definitions: facialAssets,
      loadAsset: this.loadAsset,
    });
    const hands = hasDefinitions(presentation.handAssets)
      ? (isShenmue2
          ? createShenmue2Mt7HandPresentation({
              scene,
              actors: this.actors,
              definitions: presentation.handAssets,
              loadAsset: this.loadAsset,
            })
          : createNativeAseqHandPresentation({
              scene,
              actors: this.actors,
              definitions: presentation.handAssets,
              handMotionArchives: presentation.handMotionArchives,
              loadAsset: this.loadAsset,
            }))
      : null;
    this.hands = hands;
    this.audio = createNativeAseqAudioPresentation({
      preferences: audioPreferences,
      dialogueAudio,
      voicePresentation: createNativeAseqDialoguePresentation({
        ...dialogueDom,
        speakerNameForId: createSpeakerNameResolver(definition.actorDefinitions, environment.packageActors),
      }),
    });
    const createPresentation = isShenmue2
      ? createShenmue2CutscenePresentationRuntime
      : createNativeAseqPresentationRuntime;
    this.presentation = createPresentation({
      actors: this.actors,
      camera: createNativeAseqBabylonCamera(camera, {
        readCameraShake: () => this.programSceneState?.nativeCameraShakeState?.read?.() || null,
      }),
      audio: this.audio,
      faces,
      hands,
      actorLookPoints: typeof controlActorLookPoint === "function"
        ? createNativeAseqActorLookPointPresentation({
            actors: this.actors,
            controlActorLookPoint,
          })
        : null,
      secondaryMotion: createNativeSecondaryMotionPresentation({
        actors: this.actors,
        readControls: () => this.programSceneState?.nativeSecondaryMotionControlState,
      }),
      cloth: createNativeClothPresentation({
        actors: this.actors,
        definitions: presentation.clothTracks,
        loadAsset: this.loadAsset,
      }),
      nodeMotion: presentation.nodeMotion
        ? createNativeTmnmMotionPresentation({
            actors: this.actors,
            definition: presentation.nodeMotion,
            loadAsset: this.loadAsset,
          })
        : null,
      screenFade: this.programScreenFade,
      mapLayers: this.worldMapLayerState,
    });
    this.environmentPresentation = scene
      ? createNativeCutsceneEnvironmentPresentation({
          scene,
          camera,
          packageId: definition.id,
        })
      : null;
    this.efptPresentation = scene
      ? createNativeEfptBabylonPresentation({
          scene,
          readState: () => this.programSceneState?.nativeEfptControllerState || null,
          readPrimaryState: () => this.programSceneState?.nativeEfptPrimaryControllerState || null,
        })
      : null;
    this.proceduralModelPresentation = scene
      ? createNativeProceduralModelBabylonPresentation({
          scene,
          readState: () => this.programSceneState?.nativeProceduralModelControllerState || null,
        })
      : null;
    this.music = createNativeCutsceneMusicRuntime(
      definition.music,
      musicControls,
      { getFrame: () => this.audio.active?.frame ?? 0 },
    );

    const createActivityRuntime = isShenmue2
      ? createShenmue2CutsceneActivityRuntime
      : createNativeAseqActivityRuntime;
    this.activityRuntime = createActivityRuntime({
      manifest: definition.playback.manifest,
      audioManifest: definition.playback.audioManifest,
      audioManifests: definition.playback.audioManifests,
      loadAsset: this.loadAsset,
      presentation: this.presentation,
      ...(isShenmue2
        ? { nativeMotionBanks: motionRuntime?.shenmue2Runtime?.sequences || null }
        : {}),
      onActivityPreparing: activity => {
        if (this.telephone?.beginActivity(activity, this) === false) return false;
        if ((this.scrollSprites?.beginActivity?.(activity) ?? true) !== true) {
          return false;
        }
        if ((this.sceneObjects?.prepareActivity(activity) ?? true) !== true) {
          return false;
        }
        if (this.attachedObjects?.beginActivity(activity) === false) return false;
        return this.#applyActivityProgramCues(activity, "before");
      },
      onActivityStarted: activity => {
        this.mapLayers?.applyActivity(activity);
        this.stageWeather?.apply(activity.browserStagePrecipitation ?? "clear");
        this.environmentPresentation?.syncActorContactShadows(this.actors?.active?.actors);
        if (activity.lightingTrack) {
          this.environmentPresentation?.applyLightingTrackFrame(activity.lightingTrack, 0);
        }
        const postProcessSpec = activity.browserPostProcess ?? defaultCutscenePostProcessPreset(this.id);
        if (postProcessSpec) this.environmentPresentation?.applyPostProcess(postProcessSpec);
        for (const actorTag of activity.nativeInitialHiddenObjects || []) {
          this.sceneObjects?.applyStateCue({ actorTag, presented: false });
        }
        this.efptPresentation?.sync();
        this.proceduralModelPresentation?.sync();
        return (this.sceneObjects?.applyAuthoredOpacity?.(0) ?? true)
          && this.#applyActivityProgramCues(activity, "frames", 0)
          && (this.attachedObjects?.update(0) ?? true);
      },
      onActivityAdvanced: (activity, frame) => {
        this.environmentPresentation?.syncActorContactShadows(this.actors?.active?.actors);
        if (activity.lightingTrack) {
          this.environmentPresentation?.applyLightingTrackFrame(activity.lightingTrack, frame);
        }
        this.efptPresentation?.sync();
        this.proceduralModelPresentation?.sync();
        return (this.sceneObjects?.applyAuthoredOpacity?.(frame) ?? true)
          && this.#applyActivityProgramCues(activity, "frames", frame);
      },
      onActivityStopped: (activity, reason) => {
        this.efptPresentation?.restore();
        this.proceduralModelPresentation?.restore();
        if (!this.programLease) this.environmentPresentation?.restore();
        return reason === "complete"
          ? this.#applyActivityProgramCues(activity, "after")
          : true;
      },
    });
    this.playback = createNativeAseqStandaloneActivityRuntime({
      activityRuntime: this.activityRuntime,
      beforeComplete,
      onComplete: cutsceneId => this.#finish(true, "complete", cutsceneId),
      onStopped: (reason, cutsceneId) => (
        this.#finish(false, reason, cutsceneId)
      ),
    });
  }

  get id() {
    return this.definition.id;
  }

  get worldId() {
    return this.definition.worldId;
  }

  get active() {
    return Boolean(this.playback.active || this.presentation.active);
  }

  get ownsPresentation() {
    return Boolean(
      this.presentation.active
      || (this.programLease && this.actors.ownsPlayerProgram),
    );
  }

  async start(cutscene, { signal } = {}) {
    signal?.throwIfAborted();
    if (this.activeCutsceneId) {
      throw new Error(`cutscene package ${this.id} is already playing`);
    }
    this.activeCutsceneId = cutscene.id;
    try {
      // Standalone AUTHs have no room-program lease to initialize their SCRL
      // slots. Use the same control state/renderer without borrowing or mutating
      // the world's script state. Program-owned slots retain their own lifetime.
      if (cutscene.activityProgramPresentation) {
        // A Story director may play one AUTH from a room program and pause for
        // gameplay. Its callbacks still need a cast lease and private room state.
        this.standaloneProgramLease = this.beginProgram({
          program: {id:cutscene.id},
          sceneState:createNativeSceneGameplayState(),
        });
      } else if (this.scrollSprites && this.scrollSprites.begin(this, {
        scrollSpriteControlState: createNativeScrollSpriteControlState(),
      }) !== true) throw new Error(`cutscene package ${this.id} rejected standalone scroll sprites`);
      await this.playback.start({
        id: cutscene.id,
        activity: cutscene.activity,
      }, { signal });
      signal?.throwIfAborted();
      this.music.beginActivity(cutscene.activity);
      return true;
    } catch (error) {
      if (this.pendingStandaloneStop !== null) {
        const reason = this.pendingStandaloneStop;
        this.pendingStandaloneStop = null;
        this.#finish(false, reason, cutscene.id);
      } else {
        this.activeCutsceneId = null;
        this.#releaseStandalonePresentation("start-failed");
      }
      throw error;
    }
  }

  update(deltaSeconds) {
    this.playback.update(deltaSeconds);
    // The AUTH activity owns the accepted native frame. The standalone clock
    // has no currentActivityPosition API; optional access used to feed
    // undefined to props and silently leave them at frame zero forever.
    const frame = this.activityRuntime.active?.currentFrame;
    if (frame != null && this.attachedObjects?.update(frame) === false) {
      this.stop("attachment-presentation-failed");
      throw new Error(`cutscene package ${this.id} rejected attached objects at frame ${frame}`);
    }
    if (frame != null && this.telephone?.setFrame(this, frame) === false) {
      this.stop("telephone-presentation-failed");
      throw new Error(`cutscene package ${this.id} rejected telephone at frame ${frame}`);
    }
  }

  stop(reason = "stopped") {
    if (this.standaloneProgramLease && this.playback.pendingStart) {
      // The nested AUTH can be acquiring its actors asynchronously. Its abort
      // unwinds that acquisition before start() releases the outer cast lease.
      this.pendingStandaloneStop = reason;
      return this.playback.stop(reason);
    }
    const stopped = this.playback.stop(reason);
    if (this.activityRuntime?.active) {
      this.activityRuntime.rollbackActivity(reason);
    }
    if (this.activeCutsceneId) this.#finish(false, reason);
    else this.#cleanupPresentation();
    return stopped;
  }

  setPaused(paused) {
    if (typeof this.playback.setPaused !== "function") return false;
    if (this.playback.setPaused(paused) !== true) return false;
    this.music.setPaused(paused);
    this.scrollSprites?.setPaused?.(paused);
    return true;
  }

  seekBySeconds(seconds) {
    if (typeof this.playback.seekBySeconds !== "function") return false;
    const state = this.transportState();
    if (!state.active) return false;
    const seekStartFrame = this.audio?.active?.frame ?? 0;
    const seekStartTrackId = this.music.trackId;
    this.music.setPaused(true);
    try {
      this.presentation.setSeeking(true);
      const accepted = this.playback.seekBySeconds(seconds);
      const next = this.transportState();
      if (accepted && Number.isFinite(next.elapsedSeconds)) {
        if (!this.music.syncSeek(seekStartFrame, seekStartTrackId, this.audio?.active?.frame)) {
          this.music.controls.seekTemporaryBySeconds?.(next.elapsedSeconds - state.elapsedSeconds);
        }
      }
      const frame = this.activityRuntime.active?.currentFrame;
      if (frame != null && this.attachedObjects?.update(frame) === false) {
        this.stop("attachment-seek-failed");
        return false;
      }
      if (frame != null && this.telephone?.setFrame(this, frame) === false) {
        this.stop("telephone-seek-failed");
        return false;
      }
      return accepted;
    } finally {
      this.presentation.setSeeking(false);
      this.music.setPaused(state.paused);
    }
  }

  transportState() {
    return this.playback.transportState?.() || Object.freeze({ active: false });
  }

  async loadWorld(meshes, { signal } = {}) {
    try {
      signal?.throwIfAborted();
      // Scene objects and archive-local actors are independent, so retain the
      // parallel load. Waiting for every result before inspecting failures is
      // important: Promise.all would reject early and let the other loader
      // repopulate its state after rollback had already run.
      const results = await Promise.allSettled([
        Promise.resolve().then(() => this.sceneObjects?.load(meshes)),
        Promise.resolve().then(() => this.packageActors?.load(meshes)),
        Promise.resolve().then(() => this.scrollSprites?.load()),
      ]);
      const failed = results.find(result => result.status === "rejected");
      if (failed) throw failed.reason;
      signal?.throwIfAborted();

      this.mapLayers?.load(meshes);
      await this.attachedObjects?.load(meshes);
      signal?.throwIfAborted();
    } catch (error) {
      this.clearWorld();
      throw error;
    }
  }

  async prepareCutscene(cutscene, { program, signal } = {}) {
    signal?.throwIfAborted();
    const selections = cutscene.program
      ? this.activityRuntime.catalog.selectionsForProgram(
          program,
          cutscene.program.entryFunction,
        )
      : [cutscene.activity];
    await this.presentation.prepareProgramAssets?.();
    signal?.throwIfAborted();
    const tasks = [
      Promise.resolve().then(() => this.activityRuntime.prepareActivities(selections, { signal })),
    ];
    // Native owners can reference actors outside the selected AUTH's tags.
    // Prepare that declared ownership set in parallel without warming other world NPCs.
    if ((cutscene.program || cutscene.activityProgramPresentation) && this.presentation.prepareActors) {
      tasks.push(
        Promise.resolve().then(() => this.presentation.prepareActors(
          { actors: this.definition.actorTags },
          { signal },
        )),
      );
    }
    const results = await Promise.allSettled(tasks);
    const failed = results.find(result => result.status === "rejected");
    if (failed) throw failed.reason;
    signal?.throwIfAborted();
    return true;
  }

  beginProgram(detail = {}) {
    if (this.programLease) {
      throw new Error(`cutscene package ${this.id} already owns a native program`);
    }
    if (this.active) {
      throw new Error(
        `cutscene package ${this.id} cannot begin a program during AUTH presentation`,
      );
    }
    const owner = Object.freeze({
      kind: "native-cutscene-package-program",
      packageId: this.id,
      programId: String(detail?.program?.id || ""),
    });
    if (!owner.programId) {
      throw new TypeError(`cutscene package ${this.id} native program ID is required`);
    }
    let actorsBegun = false;
    let compositePresentation = null;
    let compositeBegun = false;
    let scrollSpritesBegun = false;
    const sceneState = detail.sceneState;
    try {
      if (this.actors.beginProgram(owner, this.definition.actorTags) !== true) {
        throw new Error(
          `cutscene package ${this.id} rejected native program ownership`,
        );
      }
      actorsBegun = true;
      if (this.presentation.beginProgram(owner, {
        continuousActivities:
          detail.program?.preview?.kind === "exact-auth-activity-sequence-v1",
        actorTags: this.definition.actorTags,
      }) !== true) {
        throw new Error(
          `cutscene package ${this.id} rejected native program presentation`,
        );
      }
      this.programPresentationBegun = true;
      if (!sceneState) {
        throw new Error(
          `cutscene package ${this.id} native program scene state is unavailable`,
        );
      }
      this.programSceneState = sceneState;
      this.programLightingOverrides = detail?.program?.lightingOverrides || null;
      const facialAssets = this.facialAssets;
      for (const actorTag of this.definition.actorTags) {
        const actorAvailable = Boolean(this.actors.programActor(actorTag));
        const faceAvailable = Boolean(facialAssets[actorTag]);
        sceneState.configureActorOsagState({
          actorTag,
          available: actorAvailable,
          osagNodeBytes: null,
          controllerFlagByte: 0x08,
        });
        sceneState.configureActorControllerWordState({
          actorTag,
          actorAvailable,
          controllerAvailable: actorAvailable,
        });
        sceneState.configureObjectMapcRecord({
          objectTag: actorTag,
          objectAvailable: actorAvailable,
          recordAvailable: actorAvailable,
          controlWord: 0,
        });
        sceneState.configureActorMomtByte6fState({
          objectTag: actorTag,
          actorAvailable,
          momtAvailable: actorAvailable,
          value: 0,
        });
        sceneState.configureActorMomtFlagState({
          objectTag: actorTag,
          actorAvailable,
          momtAvailable: actorAvailable,
          flagsWord: 0,
        });
        sceneState.configureObjectFigpRecord({
          objectTag: actorTag,
          actorAvailable,
          recordAvailable: actorAvailable,
        });
        sceneState.configureActorFaceController({
          actorTag,
          actorAvailable,
          momtAvailable: actorAvailable,
          faceAvailable,
        });
        sceneState.configureActorFaceClipControl({
          actorTag,
          actorAvailable,
          momtAvailable: actorAvailable,
          faceAvailable,
          clipAvailable: faceAvailable,
        });
        this.programFaceTable.set(actorTag, Object.freeze({
          actorTag,
          activity: faceAvailable && actorAvailable ? 1 : 0,
          refreshCount: 0,
        }));
      }
      const nodeMotion = this.definition.presentation?.nodeMotion;
      if (nodeMotion) {
        sceneState.configureObjectTmnmRecord({
          objectTag: nodeMotion.actorTag,
          word0c: 0,
          word10: 0,
          word14: 0,
          word18: 0,
          word1c: 0,
        });
      }
      for (const binding of this.activityRuntime?.embeddedBindings?.() ?? []) {
        sceneState.installNativeEmbeddedAuthBinding(binding);
      }
      for (const [actorTag, definition] of Object.entries(
        this.definition.environment?.packageActors || {},
      )) {
        if (!Number.isSafeInteger(definition.nativeSecondaryMotionRuntimeMode)) {
          continue;
        }
        sceneState.configureNativeSecondaryMotionActor({
          actorTag,
          actorAvailable: Boolean(this.actors.programActor(actorTag)),
          recordAvailable: true,
          modeByte06: definition.nativeSecondaryMotionRuntimeMode,
          flagsByte00: definition.nativeSecondaryMotionFlags ?? 0,
          initialized: true,
        });
      }
      if (this.scrollSprites) {
        if (this.scrollSprites.begin(owner, sceneState) !== true) {
          throw new Error(
            `cutscene package ${this.id} rejected native scroll sprites`,
          );
        }
        scrollSpritesBegun = true;
      }
      const leasedActors = this.actors.programActors(owner);
      if (!Array.isArray(leasedActors) || leasedActors.length === 0) {
        throw new Error(
          `cutscene package ${this.id} native program actor lease is unavailable`,
        );
      }
      const actorsByTag = new Map();
      for (const actor of leasedActors) {
        const actorTag = String(actor?.actorCode || "").toUpperCase();
        if (!actorTag || !actor?.root || actorsByTag.has(actorTag)) {
          throw new Error(
            `cutscene package ${this.id} native program actor lease is invalid`,
          );
        }
        actorsByTag.set(actorTag, actor);
      }
      const rawStateOnlyActorTags =
        this.definition.playback.stateOnlyActorTags || [];
      if (
        !Array.isArray(rawStateOnlyActorTags)
      ) {
        throw new Error(
          `cutscene package ${this.id} state-only actor list is invalid`,
        );
      }
      const stateOnlyActorTags = rawStateOnlyActorTags.map(
        tag => String(tag || "").toUpperCase(),
      );
      if (
        new Set(stateOnlyActorTags).size !== stateOnlyActorTags.length
        || stateOnlyActorTags.some(tag => !/^[A-Z0-9_]{4}$/.test(tag))
      ) {
        throw new Error(
          `cutscene package ${this.id} state-only actor list is invalid`,
        );
      }
      const presentationActorTags = [
        ...actorsByTag.keys(),
        ...stateOnlyActorTags.filter(tag => !actorsByTag.has(tag)),
      ];
      compositePresentation = this.createCompositeProgramPresentation({
        sceneState,
        resolveProgramActor: (_presentationOwner, actorTag) => (
          this.actors.programActor(actorTag)
          || (stateOnlyActorTags.includes(actorTag)
            ? { actorCode: actorTag, stateOnly: true }
            : null)
        ),
        syncActorTransform: actorTag => {
          if (actorsByTag.has(actorTag)) {
            this.actors.syncProgramActorTransform(owner, actorTag);
          }
        },
      });
      if (compositePresentation.begin(owner, presentationActorTags) !== true) {
        throw new Error(
          `cutscene package ${this.id} rejected composite program presentation`,
        );
      }
      compositeBegun = true;
      this.compositeProgramPresentation = compositePresentation;
      this.programLease = owner;
      return owner;
    } catch (error) {
      const cleanupErrors = [];
      if (sceneState) {
        for (const binding of [
          ...(this.activityRuntime?.embeddedBindings?.() ?? []),
        ].reverse()) {
          try {
            sceneState.uninstallNativeEmbeddedAuthBinding(binding);
          } catch (cleanupError) {
            cleanupErrors.push(cleanupError);
          }
        }
      }
      if (compositeBegun) {
        try {
          if (compositePresentation.end(owner) !== true) {
            throw new Error("native composite presentation cleanup was rejected");
          }
        } catch (cleanupError) {
          cleanupErrors.push(cleanupError);
        }
        this.compositeProgramPresentation = null;
      }
      if (scrollSpritesBegun) {
        try {
          if (this.scrollSprites.end(owner) !== true) {
            throw new Error("native scroll sprite cleanup was rejected");
          }
        } catch (cleanupError) {
          cleanupErrors.push(cleanupError);
        }
      }
      if (this.programPresentationBegun) {
        try {
          if (this.presentation.endProgram(owner) !== true) {
            throw new Error("native program presentation cleanup was rejected");
          }
        } catch (cleanupError) {
          cleanupErrors.push(cleanupError);
        }
        this.programPresentationBegun = false;
      }
      if (actorsBegun) {
        try {
          if (this.actors.endProgram(owner, "begin-failed") !== true) {
            throw new Error("native program actor cleanup was rejected");
          }
        } catch (cleanupError) {
          cleanupErrors.push(cleanupError);
        }
      }
      this.programFaceTable.clear();
      this.programSceneState = null;
      this.programLightingOverrides = null;
      this.environmentPresentation?.restore();
      if (cleanupErrors.length > 0) {
        throw new AggregateError(
          [error, ...cleanupErrors],
          `cutscene package ${this.id} program acquisition cleanup failed`,
          { cause: error },
        );
      }
      throw error;
    }
  }

  programContext() {
    return Object.freeze({
      ...(this.definition.music?.cues?.some(cue => cue.nativeName) ? {
        playNativeNamedAudio: name => Boolean(this.programLease && this.music.beginNamedCue(name)),
      } : {}),
      applyNativeTmnmResource: detail => Boolean(
        this.programLease
        && this.presentation.applyNodeMotionResource(this.programLease, detail),
      ),
      resolveNativeFaceTableActor: actorTag => {
        const tag = String(actorTag || "").toUpperCase();
        if (!this.programLease || !this.programFaceTable.has(tag)) return null;
        return this.actors.programActor(tag);
      },
      refreshNativeFaceTable: ({ actorTag, actor }) => {
        const tag = String(actorTag || "").toUpperCase();
        const current = this.programFaceTable.get(tag);
        if (!this.programLease || !current || actor !== this.actors.programActor(tag)) {
          throw new Error(`native FACE table actor ${tag} is not program-owned`);
        }
        const next = Object.freeze({
          ...current,
          refreshCount: current.refreshCount + 1,
        });
        this.programFaceTable.set(tag, next);
        return next;
      },
      queryNativeFaceActorActivity: ({ actorTag, actor }) => {
        const tag = String(actorTag || "").toUpperCase();
        if (!this.programLease || actor !== this.actors.programActor(tag)) return 0;
        return this.programFaceTable.get(tag)?.activity || 0;
      },
    });
  }

  updateProgramPresentation(owner = this.programLease) {
    if (!owner || this.programLease !== owner) return false;
    if (!this.compositeProgramPresentation) {
      throw new Error(
        `cutscene package ${this.id} composite program presentation is unavailable`,
      );
    }
    this.compositeProgramPresentation.update(owner);
    // Present 0x002e eight-channel screen fades/tints stored on sceneState.
    const fade = this.programSceneState?.readSceneEightChannelTransition?.();
    if (fade && this.programScreenFade?.present) {
      const words = fade.currentWords || [];
      const alpha = (words[0] >>> 16) & 0xff;
      const rgb = [
        (words[1] >>> 16) & 0xff,
        (words[2] >>> 16) & 0xff,
        (words[3] >>> 16) & 0xff,
      ];
      this.programScreenFade.present(owner, alpha, rgb);
      this.programScreenFadeActive = true;
    }
    // Present 0x0098 numbered map-layer toggles and snapshot prior values for rollback.
    const layers = this.programSceneState?.nativeNumberedMapLayerState?.values;
    if (layers && this.worldMapLayerState?.setScriptState) {
      for (const [layer, value] of layers) {
        if (!this.programSavedMapLayers.has(layer)) {
          this.programSavedMapLayers.set(layer, this.worldMapLayerState.scriptState(layer));
        }
        this.worldMapLayerState.setScriptState(layer, value);
      }
    }
    // Project 0x010f dynamic LGHT presets, 0x0128 FOG/BACK presets, and 0x0049/0x004b FogTable state to Babylon.
    this.environmentPresentation?.applyProgramState(this.programSceneState, {
      areaCode: this.definition.areaCode || this.definition.playback?.manifest?.areaCode || this.worldId,
      lightingOverrides: this.programLightingOverrides || this.definition.lightingOverrides || this.definition.playback?.manifest?.lightingOverrides || null,
    });
    this.efptPresentation?.sync();
    return true;
  }

  setProgramSeeking(owner, seeking) {
    if (this.programLease !== owner) return false;
    if (seeking) {
      this.seekStartFrame = this.audio.active?.frame ?? 0;
      this.seekStartTrackId = this.music.trackId;
      this.music.setPaused(true);
    }
    const result = this.presentation.setSeeking(seeking);
    if (!seeking) {
      const currentFrame = this.audio.active?.frame ?? this.seekStartFrame;
      // Both script-dispatched and package music use these shared controls.
      if (!this.music.syncSeek(this.seekStartFrame, this.seekStartTrackId, currentFrame)) {
        const seconds = (currentFrame - this.seekStartFrame) / 30;
        this.music.controls.seekTemporaryBySeconds?.(seconds);
      }
      this.music.setPaused(this.programPaused === true);
    }
    return result;
  }

  setProgramPaused(owner, paused) {
    if (this.programLease !== owner || !this.presentation.setPaused(owner, paused)) return false;
    this.programPaused = Boolean(paused);
    this.music.setPaused(paused);
    this.scrollSprites?.setPaused?.(paused);
    return true;
  }

  ownsProgramActor(actorTag) {
    return Boolean(this.programLease && this.actors.programActor(actorTag));
  }

  completeProgram(owner) {
    return this.#endProgram(owner, "complete");
  }

  rollbackProgram(owner, reason = "rolled-back") {
    return this.#endProgram(owner, reason);
  }

  clearSubtitles() {
    if (this.audio?.active && !this.programLease && !this.presentation?.active) {
      this.audio.end(this.audio.active.owner);
    }
    this.audio?.voicePresentation?.hide?.();
  }

  clearWorld() {
    if (this.programLease) {
      try {
        this.#endProgram(this.programLease, "world-cleared");
      } catch {
        // Component clear methods below are the final, independently owned
        // rollback boundary for a damaged presentation lease.
      }
    }
    // A retained Story soundtrack cannot outlive the world that owns it.
    this.music?.clear?.();
    this.clearSubtitles();
    // Release borrowed prop presentation before the scene owner disposes roots.
    this.telephone?.cancel(this);
    this.telephoneReceiver?.restoreActive();
    this.attachedObjects?.clear();
    this.sceneObjects?.clear();
    this.packageActors?.clear();
    this.scrollSprites?.clear();
    this.stageWeather?.clear();
    this.efptPresentation?.restore();
    this.environmentPresentation?.restore();
    this.mapLayers?.clear();
  }

  dispose() {
    try {
      this.stop("disposed");
    } finally {
      this.clearWorld();
      this.audio?.dispose?.();
      this.clearSubtitles();
      this.stageWeather?.dispose();
      this.efptPresentation?.dispose();
      this.presentation?.faces?.clear();
      this.hands?.clear?.();
    }
  }

  nativeActivityAdapter() {
    if (!this.activityRuntime) return null;
    return Object.freeze({
      acceptsActivity: detail => this.activityRuntime.acceptsActivity(detail),
      startActivity: async (detail, { signal } = {}) => {
        signal?.throwIfAborted();
        // Prewarm incoming shot assets while the outgoing completed shot stays
        // visible so async preparation never flashes actors or bind poses.
        if (
          this.completedActivity
          && typeof this.activityRuntime.prepareActivities === "function"
        ) {
          await this.activityRuntime.prepareActivities([detail], { signal });
          signal?.throwIfAborted();
        }
        this.#releaseCompletedActivity();
        // A native operation can mutate an actor and launch AUTH in the same
        // interpreter turn. Flush the program state before AUTH captures and
        // writes frame zero so the activity never starts from stale roots.
        if (this.programLease) this.updateProgramPresentation();
        const activity = await this.activityRuntime.startActivity(detail, { signal });
        try {
          signal?.throwIfAborted();
          this.music.beginActivity({ ...detail, ...activity });
          return activity;
        } catch (error) {
          this.activityRuntime.rollbackActivity("package-start-failed");
          this.#cleanupPresentation();
          throw error;
        }
      },
      updateActivity: (detail) => {
        const accepted = this.activityRuntime.updateActivity(detail);
        if (accepted === true && this.attachedObjects?.update(detail.currentFrame) === false) {
          throw new Error(`cutscene package ${this.id} rejected attached objects at frame ${detail.currentFrame}`);
        }
        if (accepted === true && this.telephone?.setFrame(this, detail.currentFrame) === false) {
          throw new Error(`cutscene package ${this.id} rejected telephone at frame ${detail.currentFrame}`);
        }
        if (accepted !== true && this.activityRuntime.lastUpdateError) {
          throw this.activityRuntime.lastUpdateError;
        }
        return accepted;
      },
      stopActivity: (detail) => {
        if (this.programLease && detail.reason === "complete") {
          // Script completion releases the logical activity slot, not the
          // last visible shot. Keep ALL of its surfaces/pose until the next
          // shot takes over or the covered program is torn down.
          this.completedActivity = detail;
          return true;
        }
        const stopped = this.activityRuntime.stopActivity(detail);
        if (stopped === true) this.#cleanupPresentation({ completedActivity: true });
        return stopped;
      },
      rollbackActivity: (reason) => {
        this.completedActivity = null;
        const stopped = this.activityRuntime.rollbackActivity(reason);
        if (stopped === true) this.#cleanupPresentation();
        return stopped;
      },
    });
  }

  #applyActivityProgramCues(activity, phase, frame = null) {
    const phaseCues = activity?.programPresentationCues?.[phase] || [];
    const cues = phase === "frames"
      ? phaseCues.find(value => value?.frame === frame)?.cues || []
      : phaseCues;
    if (!Array.isArray(cues)) {
      throw new TypeError(
        `AUTH activity ${activity?.activityId} program cues are invalid`,
      );
    }
    if (cues.length === 0) return true;
    if (!this.programLease || !this.programSceneState) {
      throw new Error(
        `AUTH activity ${activity.activityId} program cues require program ownership`,
      );
    }
    for (const cue of cues) {
      if (cue?.kind === "secondary-motion-global-float") {
        this.programSceneState.nativeSecondaryMotionControlState.writeGlobalFloat(cue.mode, cue.word);
        continue;
      }
      if (cue?.kind === "actor-visibility") {
        if (!this.actors.activeActor(cue.actorTag)) throw new Error("Unknown AUTH visibility actor " + cue.actorTag);
        this.programSceneState.writeObjectRuntimeFlag(cue.actorTag, cue.enabled);
        this.programSceneState.writeObjectPresentationFlag(cue.actorTag, cue.enabled);
        this.updateProgramPresentation();
        continue;
      }
      if (cue?.kind === "scene-object-state") {
        if (this.sceneObjects?.applyStateCue(cue) !== true) throw new Error("AUTH scene-object state cue was rejected");
        continue;
      }
      if (cue?.kind === "scene-lighting") {
        if (this.mapLayers?.applyLightingCue(cue) !== true) throw new Error("AUTH scene-lighting cue was rejected");
        continue;
      }
      if (cue?.kind === "node-motion-resource") {
        if (this.presentation.applyNodeMotionResource(this.programLease, cue) !== true) {
          throw new Error(
            `AUTH activity ${activity.activityId} node-motion cue was rejected`,
          );
        }
        continue;
      }
      if (cue?.kind === "scroll-transition") {
        const mutation = this.programSceneState.scrollSpriteControlState
          ?.requestTransition({
            slotIndex: cue.slotIndex,
            controlMode: cue.controlMode,
            duration: cue.durationFrames,
          });
        if (!mutation?.applied) {
          throw new Error(
            `AUTH activity ${activity.activityId} scroll cue was rejected`,
          );
        }
        continue;
      }
      throw new Error(
        `AUTH activity ${activity.activityId} program cue ${cue?.kind || "<unknown>"} is unsupported`,
      );
    }
    return true;
  }

  #finish(completed, reason, cutsceneId = this.activeCutsceneId) {
    if (!this.activeCutsceneId || cutsceneId !== this.activeCutsceneId) return;
    this.activeCutsceneId = null;
    this.#releaseStandalonePresentation(reason);
    if (completed) this.onComplete(cutsceneId);
    else this.onStopped(reason, cutsceneId);
  }

  #releaseStandalonePresentation(reason) {
    const owner = this.standaloneProgramLease;
    this.standaloneProgramLease = null;
    if (owner && this.programLease === owner) this.#endProgram(owner, reason);
    else {
      this.#cleanupPresentation();
      this.presentation.reset();
    }
  }

  #cleanupPresentation({ completedActivity = false } = {}) {
    const errors = [];
    for (const cleanup of [
      () => this.scrollSprites?.owner === this ? this.scrollSprites.end(this) : true,
      () => completedActivity && this.programLease ? true : this.stageWeather?.clear(),
      () => completedActivity && this.programLease ? true : this.efptPresentation?.restore(),
      () => completedActivity && this.programLease ? true : this.environmentPresentation?.restore(),
      // Hold the outgoing stage until the incoming AUTH has its first pose.
      // Restoring the room between subleases produces a one-frame cut flash.
      () => completedActivity && this.programLease ? true : this.mapLayers?.end(),
      () => this.telephone?.cancel(this),
      () => this.telephoneReceiver?.restoreActive(),
      () => this.attachedObjects?.endTrack(),
      () => this.sceneObjects?.releaseStandaloneObjects(),
      () => completedActivity
        ? this.music.endActivity({ programActive: Boolean(this.programLease) })
        : this.music.reset(),
      () => completedActivity && this.programLease
        ? true
        : this.clearSubtitles(),
    ]) {
      try {
        cleanup();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        `cutscene package ${this.id} presentation cleanup failed`,
      );
    }
  }

  #endProgram(owner, reason) {
    if (this.programLease !== owner) return false;
    this.#releaseCompletedActivity();
    if (this.activityRuntime?.active || this.presentation.active) {
      this.audio?.voicePresentation?.hide?.();
      throw new Error(
        `cutscene package ${this.id} cannot end a native program during AUTH presentation`,
      );
    }
    const errors = [];
    if (this.programSceneState) {
      for (const binding of [
        ...(this.activityRuntime?.embeddedBindings?.() ?? []),
      ].reverse()) {
        try {
          this.programSceneState.uninstallNativeEmbeddedAuthBinding(binding);
        } catch (error) {
          errors.push(error);
        }
      }
    }
    if (this.compositeProgramPresentation) {
      try {
        if (this.compositeProgramPresentation.end(owner) !== true) {
          throw new Error(
            `cutscene package ${this.id} lost composite program presentation`,
          );
        }
      } catch (error) {
        errors.push(error);
      }
      this.compositeProgramPresentation = null;
    }
    if (this.scrollSprites) {
      try {
        if (this.scrollSprites.end(owner) !== true) {
          throw new Error(
            `cutscene package ${this.id} lost native scroll sprite ownership`,
          );
        }
      } catch (error) {
        errors.push(error);
      }
    }
    if (this.programPresentationBegun) {
      try {
        if (this.presentation.endProgram(owner) !== true) {
          throw new Error(
            `cutscene package ${this.id} lost native program presentation`,
          );
        }
      } catch (error) {
        errors.push(error);
      }
      this.programPresentationBegun = false;
    }
    this.environmentPresentation?.restore();
    try {
      if (this.actors.endProgram(owner, reason) !== true) {
        throw new Error(
          `cutscene package ${this.id} lost native program ownership`,
        );
      }
    } catch (error) {
      errors.push(error);
    }
    this.programLease = null;
    this.programSceneState = null;
    this.programLightingOverrides = null;
    this.programPaused = false;
    this.programFaceTable.clear();
    if (this.programScreenFadeActive) {
      this.programScreenFadeActive = false;
      try {
        this.programScreenFade?.clear?.(owner);
      } catch (error) {
        errors.push(error);
      }
    }
    if (this.programSavedMapLayers.size > 0) {
      for (const [layer, previous] of this.programSavedMapLayers) {
        try {
          this.worldMapLayerState?.restoreScriptState?.(layer, previous);
        } catch (error) {
          errors.push(error);
        }
      }
      this.programSavedMapLayers.clear();
    }
    try {
      this.#cleanupPresentation();
    } catch (error) {
      errors.push(error);
    }
    try {
      if (this.presentation.reset() !== true) {
        errors.push(new Error(
          `cutscene package ${this.id} could not reset AUTH presentation state`,
        ));
      }
    } catch (error) {
      errors.push(error);
    }
    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        `cutscene package ${this.id} native program ${reason} cleanup failed`,
      );
    }
    return true;
  }

  #releaseCompletedActivity() {
    const detail = this.completedActivity;
    if (!detail) return;
    this.completedActivity = null;
    if (this.activityRuntime.stopActivity(detail) !== true) {
      throw new Error(`cutscene package ${this.id} completed activity cleanup failed`);
    }
    this.#cleanupPresentation({ completedActivity: true });
  }
}

export function createNativeCutscenePackageRuntime(options) {
  return new NativeCutscenePackageRuntime(options);
}
