import { createClosingCreditsPlayback } from "./ClosingCreditsPlayback.js";
import {
  createNativeScriptActivityRunner,
} from "./NativeScriptActivityRunner.js";
import {
  createMotionCuePresentationRuntime,
} from "./MotionCuePresentationRuntime.js";
import {
  createScriptAutomaticEventRuntime,
  nativeAutomaticGateInputUnavailable,
} from "./ScriptAutomaticEventRuntime.js";
import {
  createScriptEventBabylonAdapters,
} from "./ScriptEventBabylonAdapters.js";
import {
  createScriptEventController,
} from "./ScriptEventController.js";
import { QteSounds } from "../audio/QteSounds.js";
import {
  createScriptEventDialoguePresenter,
  resolveScriptEventSpeaker,
} from "./ScriptEventDialoguePresenter.js";
import {
  createScriptEventPresentationRuntime,
} from "./ScriptEventPresentationRuntime.js";
import {
  createTelephonePresentationRuntime,
} from "./TelephonePresentationRuntime.js";
import {
  createTelephoneReceiverBabylonAdapter,
} from "./TelephoneReceiverBabylonAdapter.js";
import { AuthoredSceneStagingRuntime } from "./AuthoredSceneStagingRuntime.js";
import { StoryCombatRuntime } from "./StoryCombatRuntime.js";
import {StoryNavigationRuntime} from "./StoryNavigationRuntime.js";
import {StoryDrivingRuntime} from "./StoryDrivingRuntime.js";
import {StoryForkliftChallengeRuntime} from "./StoryForkliftChallengeRuntime.js";
import {NativeAseqSceneObjectRuntime} from "../events/NativeAseqSceneObjectRuntime.js";
import { NativeStoryScreenFade } from "./NativeStoryScreenFade.js";
import {NativeAseqPackageActorRuntime} from "../events/NativeAseqPackageActorRuntime.js";
import { createNativeAseqBabylonActors, createNativeAseqBabylonCamera } from "../events/NativeAseqBabylonPresentation.js";
import { NativeAseqAttachedObjectRuntime } from "../events/NativeAseqAttachedObjectRuntime.js";
import { createNativeCutsceneSceneObjectLoader } from "../cutscenes/NativeCutsceneSceneObjectLoader.js";
import { createNativeCutsceneCharacterLoader } from "../cutscenes/NativeCutsceneCharacterLoader.js";
import { fetchAssetBuffer } from "../../src/AssetCache.js";
import { runtimeAssetUrl } from "../../src/RuntimeAssets.js";
import { createNativeAseqFacialPresentation } from "../events/NativeAseqFacialPresentation.js";
import { NativeVoiceFacialPresentation } from "../dialogue/NativeVoiceFacialPresentation.js";
import nativeFaceCatalog from "../assets/cutscenes/native-faces/manifest.generated.json" with { type: "json" };

export function createScriptEventAssembly({
  storyFrameHandoff,
  screenFadeAdapters,
  beginCutsceneLoading,
  acquireEnvironmentIsolation,
  nativeRuntime,
  cutsceneDirector,
  getArea,
  dialoguePersistence,
  selectedObjectActionController,
  modelOffset,
  currentMeshes,
  renderMatrixByKey,
  animation,
  playerRuntime,
  getCharacter,
  getMoveProficiency = () => ({}),
  saveMoveProficiency = () => {},
  getInputDevice = () => "keyboard",
  onCombatStateChanged,
  retargetCharacterMatrices,
  worldSounds,
  menuSounds,
  roomScripts,
  playerXmptRuntime,
  playerMotionRuntime,
  cameraRuntime,
  scheduledActors,
  getPlayerPosition,
  capturePlayerState,
  restorePlayerState,
  camera,
  scene,
  getPlayerModel,
  syncPlayerTransform,
  motionRuntime,
  musicControls,
  getController,
  getForklifts,
  getBinding,
  playInput = null,
  updateSecondaryMotion = null,
  cameraPresentation,
  acquireMovementLock,
  dom,
  dialogueAudio,
  setDialogueControlsActive,
  getMultiplayerClient,
  addSystemMessage,
  transientNotice,
  talkCameraDirector = null,
  localDebug = false,
}) {
  const activityRunner = createNativeScriptActivityRunner({
    createClosingCredits: () => createClosingCreditsPlayback({musicControls}),
    nativeRuntime,
    cutsceneDirector,
    beginCutsceneLoading,
    getArea,
    captureClientState: () => dialoguePersistence.captureWorkingState(),
    restoreClientState: snapshot => (
      dialoguePersistence.restoreWorkingState(snapshot)
    ),
    capturePlayerState,
    restorePlayerState,
    selectedObjectActionController,
  });
  const resolveTelephoneRoot = objectTag => {
    const matches = currentMeshes().filter(root => (
      root?._runtimePlacement === true
      && root._runtimePlacementRecord?.runtime?.objectTag === objectTag
      && !root.isDisposed?.()
    ));
    return matches.length === 1 ? matches[0] : null;
  };
  const telephoneReceiver = createTelephoneReceiverBabylonAdapter({
    resolveObjectRoot: resolveTelephoneRoot,
    resolveActorControl: ({
      actorCode,
      renderKey,
    }) => {
      if (
        actorCode !== "AKIR"
        || !renderMatrixByKey.has(renderKey)
        || !animation.ready
      ) return null;
      const matrix = retargetCharacterMatrices(
        animation.currentRoutes(animation.accumulator).routedMatrices,
      ).get(renderKey);
      return matrix ? { root: modelOffset, matrix } : null;
    },
  });
  const playSound = cue => {
    worldSounds.playCommand(cue.commandHex, {
      bank: cue.bank,
      extension: cue.extension,
    });
    return true;
  };
  const telephoneRuntime = createTelephonePresentationRuntime({
    playSound,
    attachReceiver: (binding, owner) => telephoneReceiver.attach(binding, owner),
    updateReceiver: (binding, owner) => telephoneReceiver.update(binding, owner),
    detachReceiver: (binding, owner) => telephoneReceiver.detach(binding, owner),
  });
  const motionCueRuntime = createMotionCuePresentationRuntime({
    xmptState: roomScripts.sceneState,
    playerXmptRuntime,
    playerMotionRuntime,
    playSound,
  });
  let controller;
  const createAttachedObjects=(definitions,resolveActor,signal,resolveSceneObject)=>new NativeAseqAttachedObjectRuntime({definitions,resolveActor,resolveSceneObject,
    instantiateAsset:createNativeCutsceneSceneObjectLoader({scene,loadAsset:path=>fetchAssetBuffer(runtimeAssetUrl(path),{signal})}),
  });
  const createSceneObjects=(definitions,signal)=>new NativeAseqSceneObjectRuntime({definitions,
    instantiateAsset:createNativeCutsceneSceneObjectLoader({scene,loadAsset:path=>fetchAssetBuffer(runtimeAssetUrl(path),{signal})})});
  const combatRuntime=new StoryCombatRuntime({
    getCharacter,
    getMoveProficiency,
    saveMoveProficiency,
    scene, sounds: playerRuntime.combatSounds,
    updateSecondaryMotion: updateSecondaryMotion
      || ((renderRoot, dt) => playerRuntime.characterRuntime?.updateSecondaryMotion?.(renderRoot, dt)),
    getMovementInput: () => {
      const actions = playInput?.actions;
      if (!actions) return null;
      return {
        x: actions.value("gamepad", "moveX"),
        y: actions.value("gamepad", "moveY"),
        run: actions.value("gamepad", "run") > 0.5,
      };
    },
    createCombatActors: (records, signal, options) => playerRuntime.combat.prepareStoryActors(records, playerRuntime.motionLibrary, signal, options),
    onStateChanged: onCombatStateChanged,
    onViewChanged: view => dialoguePresenter.showCombat(view),
    actors:createNativeAseqBabylonActors({getPlayerModel,syncPlayerTransform,scheduledActors,motionRuntime,
      preservePlayerOnComplete:false,playerYawOffsetRadians:Math.PI}),
    musicControls,getController,getBinding,capturePlayerState,restorePlayerState,createSceneObjects,
    onIntent:(action,token,intent)=>action.startsWith("challenge_")
      ? controller?.challengeResponse(action,token,intent?.outcome)
      : controller?.combatResponse(action,token,intent),
  });
  const navigationRuntime=new StoryNavigationRuntime({
    actors:createNativeAseqBabylonActors({getPlayerModel,syncPlayerTransform,scheduledActors,motionRuntime,preservePlayerOnComplete:false,playerYawOffsetRadians:Math.PI}),
    motionRuntime,getController,getBinding,capturePlayerState,restorePlayerState,createAttachedObjects,
    onIntent:(action,token,intent)=>controller?.navigationResponse(action,token,intent),
  });
  const vehicleChallengeRuntime=new StoryForkliftChallengeRuntime({scene,getForklifts,getController,capturePlayerState,restorePlayerState,acquireMovementLock,
    onIntent:(action,token)=>controller?.challengeResponse(action,token)});
  // Tableaux may need the same archive-local actors as a native film. Borrow
  // the existing package actor owner so resident copies are hidden and
  // restored with the scene, rather than registering duplicate world NPCs.
  const createActorSet=(definitions,signal)=>{
    const packageActors=new NativeAseqPackageActorRuntime({definitions,
      acquireScheduledSuppression:(owner,tags)=>scheduledActors.acquireActivityActorSuppression(owner,tags),
      instantiate:createNativeCutsceneCharacterLoader({scene,loadAsset:path=>fetchAssetBuffer(runtimeAssetUrl(path),{signal})})});
    return {actors:createNativeAseqBabylonActors({getPlayerModel,syncPlayerTransform,scheduledActors,motionRuntime,packageActors,
      preservePlayerOnComplete:false,playerYawOffsetRadians:Math.PI}),
    load:()=>packageActors.load(currentMeshes()),clear:()=>packageActors.clear()};
  };
  const drivingRuntime=new StoryDrivingRuntime({
    actors:createNativeAseqBabylonActors({getPlayerModel,syncPlayerTransform,scheduledActors,motionRuntime,preservePlayerOnComplete:false,playerYawOffsetRadians:Math.PI}),
    motionRuntime,getController,getBinding,capturePlayerState,restorePlayerState,createSceneObjects,
    onIntent:(action,token,intent)=>controller?.drivingResponse(action,token,intent),
  });
  const sceneStagingRuntime = new AuthoredSceneStagingRuntime({
        screenFade: screenFadeAdapters && new NativeStoryScreenFade(screenFadeAdapters),
        updateGameplayCamera: (delta, entering) => {
          const controller = getController();
          if (entering) {
            // The inspectable can be selected in first person. The original
            // switches to room camera mode 0 before Ryo starts his pickup.
            controller.setFirstPerson(false, { resetThirdPersonView: false });
            const forward = controller.actorRoot.forward;
            controller.cameraYaw = Math.atan2(forward.x, forward.z) + Math.PI;
            controller.cameraPitch = controller.options.cameraPitch;
            controller.cameraDistance = controller.options.cameraDistance;
          }
          controller.updateCamera(entering ? 1 : delta);
        },
        dialogueAudio, worldSounds,
        actors: createNativeAseqBabylonActors({ getPlayerModel, syncPlayerTransform,
          scheduledActors, motionRuntime, preservePlayerOnComplete: false, playerYawOffsetRadians: Math.PI }),
        camera: createNativeAseqBabylonCamera(camera), motionRuntime,
        capturePlayerState, restorePlayerState,
        createAttachedObjects,
        createSceneObjects,
        createActorSet,
        createFaces:(definitions,actors,signal)=>createNativeAseqFacialPresentation({
          scene, actors, definitions, loadAsset:path=>fetchAssetBuffer(runtimeAssetUrl(path),{signal}),
        }),
        createTelephoneReceiver: resolveActor => createTelephoneReceiverBabylonAdapter({
          resolveObjectRoot: resolveTelephoneRoot,
          resolveActorControl: ({actorCode,renderKey}) => {
            const model=resolveActor(actorCode)?.model,matrix=model?.latestRetargetedRoutes?.get(renderKey);
            return matrix?{root:model.renderRoot,matrix}:null;
          },
        }),
        currentMeshes,
        acquireEnvironmentIsolation,
        acquireActorIsolation: (owner,tags) => scheduledActors.acquireActivityActorIsolation(owner,tags),
        talkCamera: talkCameraDirector,
      });
  const presentation = createScriptEventPresentationRuntime({
    adapters: createScriptEventBabylonAdapters({
      cameraRuntime,
      combatRuntime,
      navigationRuntime,
      drivingRuntime,
      vehicleChallengeRuntime,
      sceneStagingRuntime,
      storyFrameHandoff,
      retainPackageMusic:(packageId,owner,startImmediately)=>cutsceneDirector.retainPackageMusic(packageId,owner,startImmediately),
      playerMotionRuntime,
      playerXmptRuntime,
      scheduledActors,
      getArea,
      getPlayerPosition,
      beginCameraPresentation: cameraPresentation.begin,
      abortCameraPresentation: cameraPresentation.abort,
      acquireMovementLock,
      startActivity: (activity, context) => (
        activityRunner.start(activity, context)
      ),
      cancelActivity: (_activity, reason) => activityRunner.cancel(reason),
      telephoneRuntime,
      motionCueRuntime,
    }),
  });
  const dialoguePresenter = createScriptEventDialoguePresenter({
    root: dom.dialogueOverlay,
    speaker: dom.dialogueSpeaker,
    sourceText: dom.dialogueSource,
    japaneseText: dom.dialogueJapanese,
    options: dom.dialogueOptions,
    audioSettings: dialogueAudio,
    resolveSpeaker: tag => resolveScriptEventSpeaker(tag, sceneStagingRuntime.active?.scene),
    facialPresentation: new NativeVoiceFacialPresentation({
      scene, catalog: nativeFaceCatalog,
      speakWithStagedFace:(...args)=>sceneStagingRuntime.speakWithStagedFace(...args),
      loadAsset: path => fetchAssetBuffer(runtimeAssetUrl(path)),
      getActor: tag => {
        const model = tag === "AKIR" ? getPlayerModel()
          : sceneStagingRuntime.active?.actors?.activeActor(tag)?.model || scheduledActors.dialogueActorModel(tag);
        // An off-stage voice (or a non-Ryo Free roam avatar) must not acquire
        // another character's surface just because the subtitle says Ryo.
        if (!model || (tag === "AKIR" && model.modelCode !== nativeFaceCatalog.facialAssets.AKIR.bodyModelCode)) return null;
        return { actorCode: tag, root: model.root, model };
      },
    }),
    onAdvance: () => controller?.advanceLine(),
    onSelect: optionId => controller?.selectOption(optionId),
    onChallengeStart: (id,elapsedSeconds) => sceneStagingRuntime.startChallengeClock(id,elapsedSeconds),
    onChallengeResponse: (action,token,outcome) => controller?.challengeResponse(action,token,outcome),
    qteSound: (() => {
      const qteSounds = new QteSounds();
      return (cue) => qteSounds.play(cue);
    })(),
    getInputDevice,
    onCombatAction:action=>combatRuntime.action(action),
    onCombatGuard:guard=>combatRuntime.setGuard(guard),
    onNavigationUse:()=>navigationRuntime.use(),
    onNavigationHide:hide=>navigationRuntime.hide(hide),
    onNavigationDirection:(x,z)=>navigationRuntime.direction(x,z),
    onDrivingControl:(name,value)=>drivingRuntime.control(name,value),
    onLineShow: (detail, event) => {
      talkCameraDirector?.onScriptLine({
        speakerCode: detail.speakerCode,
        lineIndex: event?.lineIndex ?? 0,
        previousSpeakerCode: event?.previousSpeakerCode ?? null,
        sceneKey: event?.sceneKey || event?.scriptSlug || null,
        actorCodes: event?.actorCode ? [event.actorCode] : [],
        actorInstanceId: event?.actorInstanceId || null,
      });
      sceneStagingRuntime.refreshCamera();
    },
    onHide: () => {
      talkCameraDirector?.onScriptDialogueEnd();
    },
    onActiveChanged: setDialogueControlsActive,
  });
  controller = createScriptEventController({
    client: {
      startScriptEvent: (...args) => (
        getMultiplayerClient()?.startScriptEvent(...args) === true
      ),
      advanceScriptEvent: (...args) => (
        getMultiplayerClient()?.advanceScriptEvent(...args) === true
      ),
    },
    presentation,
    dialogue: dialoguePresenter,
    prepareStart: options => dialoguePersistence.beginServerEvent(options),
    onStarted: identity => {
      if (localDebug) console.info("[Script started]", identity);
    },
    onError: error => {
      console.error("Database script event stopped:", error);
      addSystemMessage(
        "That scripted interaction could not be presented completely.",
      );
    },
  });
  const automaticEvents = createScriptAutomaticEventRuntime({
    controller,
    pollNative: async ({ area, context }) => {
      if (!nativeRuntime.hasAutomaticEvents(area)) {
        return { status: "not-matched", reason: "native-route-missing", area };
      }
      const result = await nativeRuntime.pollAutomaticEvents({
        area,
        context: context.nativeContext,
      });
      if (nativeAutomaticGateInputUnavailable(result)) {
        return {
          status: "not-matched",
          reason: "native-gate-input-unavailable",
          area,
          unavailable: result.reason.result.reason,
        };
      }
      if (result.status === "stopped") {
        console.warn("Native automatic event gate stopped:", result);
      }
      return result;
    },
    onError: error => {
      console.error("Database automatic script event stopped:", error);
      transientNotice.show("An automatic story event could not start.");
    },
  });

  return {
    combatRuntime,
    activityRunner,
    telephoneRuntime,
    motionCueRuntime,
    presentation,
    sceneStagingRuntime,
    dialoguePresenter,
    controller,
    automaticEvents,
  };
}
