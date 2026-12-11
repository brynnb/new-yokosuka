import * as BABYLON from "../src/rendering/babylonCore.js";
import { setCutsceneReviewSession, updateCutsceneReviewTransport } from "./ui/react/cutsceneReviewStore.js";
import { configureCassettePlayerUi, syncCassettePlayerState } from "./ui/react/cassettePlayerStore.js";
import { fetchAssetBuffer as fetchArrayBuffer } from "../src/AssetCache.js";
import {
  applyGlobalWaterTimeOfDay,
} from "../src/GlobalWater.js";
import {
  createDobuitaCinemaPoster,
  suppressDobuitaCinemaFacadeFaces,
} from "./world/DobuitaCinemaPoster.js";
import {
  DEFAULT_FORKLIFT_TUNING_CONTROLS,
} from "./forklift/ForkliftTuningControls.js";
import {
  applyTimeOfDay,
  applyTimeOfDayLighting,
  clearStoryAmbientFill,
} from "../src/lighting.js";
import { RYO_YK_RENDER_MATRIX_ROUTES } from "../src/RuntimeMatrixRecording.js";
import { StuckMovementDetector } from "../src/StuckMovementDetector.js";
import state from "../src/state.js";
import {scheduledActorStoryVisible} from "../src/ScheduledActorPresentation.js";
import {
  DEFAULT_THIRD_PERSON_CONTROLLER_OPTIONS,
  ENHANCED_FIRST_PERSON_MIN_PITCH,
} from "../src/ThirdPersonController.js";
import { updateModelVisibility } from "../src/variants.js";
import { GAME_DAY_MS } from "../src/WorldTime.js";
import {
  CHARACTER_BY_ID,
  SELECTABLE_CHARACTERS,
} from "./config/characters.js";
import {
  EMOTES,
  LOCOMOTION_BLEND_SECONDS,
  NETWORK_EMOTE_IDS,
  RUNTIME_EMOTES,
} from "./config/animations.js";
import {
  YOU_ARCADE_SPOT_LIGHTS,
} from "./config/arcadeFixtures.js";
import {
  createYouArcadeBacklitSigns,
  createYouArcadeDigitalDisplays,
  createYouArcadePosters,
  hideYouArcadeScreenFaces,
  keepOnlyYouArcadeMap01Jukebox,
} from "./arcade/ArcadeFixtures.js";
import { PlayArcadeAssembly } from "./arcade/PlayArcadeAssembly.js";
import { PlayDebugAssembly } from "./debug/PlayDebugAssembly.js";
import { ViteReloadGuard } from "./debug/ViteReloadGuard.js";
import { ForkliftRaceRuntime } from "./forklift/ForkliftRaceRuntime.js";
import {
  PlayForkliftAssembly,
} from "./forklift/PlayForkliftAssembly.js";
import { ensureForkliftPhysics } from "../src/ForkliftPhysicsBodies.js";
import {
  supportsPlayableEmotes,
} from "./characters/PlayableLocomotionRuntime.js";
import {
  ScheduledActorNetworkState,
} from "./characters/ScheduledActorNetworkState.js";
import {
  PlayCharacterAssembly,
} from "./characters/PlayCharacterAssembly.js";
import { MjqPoolRuntime } from "./pool/MjqPoolRuntime.js";
import {
  configurePoolUi,
  openPoolChooser,
} from "./ui/react/poolStore.js";
import { TravelTransitions } from "./world/TravelTransitions.js";
import { TransitionVignetteRuntime } from "./world/TransitionVignetteRuntime.js";
import { EverydayAuthVignetteRuntime } from "./world/EverydayAuthVignetteRuntime.js";
import { WorldActionVignetteRuntime } from "./world/WorldActionVignetteRuntime.js";
import {
  SpatialActionTriggerRuntime,
  expectedOutdoorFootwearForWorldPosition,
} from "./world/SpatialActionTriggerRuntime.js";
import { GenkanShoeChoreography } from "./world/GenkanShoeChoreography.js";
import { storyTravelRestriction } from "./world/StoryTravelRestrictions.js";
import {
  ScheduledSceneObjectRuntime,
} from "./world/ScheduledSceneObjectRuntime.js";
import { WorldClock } from "./world/WorldClock.js";
import { WorldWeatherRuntime } from "./world/WorldWeatherRuntime.js";
import { WorldMapLayerState } from "../src/rendering/WorldMapLayerState.js";
import { NativeMapClipState } from "./world/NativeMapClipState.js";
import {
  NativeMapRenderPreparationState,
} from "./world/NativeMapRenderPreparationState.js";
import { NativeSceneLighting } from "../src/rendering/NativeSceneLighting.js";
import {
  WorldLoadCancelledError,
  WorldLoader,
} from "./world/WorldLoader.js";
import { WorldRuntime } from "./world/WorldRuntime.js";
import { PlayWorldLifecycle } from "./world/PlayWorldLifecycle.js";
import {
  WorldEnvironmentRuntime,
} from "./world/WorldEnvironmentRuntime.js";
import {
  PlayInteractionAssembly,
} from "./interactions/PlayInteractionAssembly.js";
import {
  createNativeDialogueAssembly,
} from "./dialogue/NativeDialogueAssembly.js";
import {
  createTalkCameraDirector,
} from "./camera/TalkCameraDirector.js";
import {
  createNativePlayerSceneAssembly,
  createNativeRoomScriptAssembly,
  createNativeScriptedEventAssembly,
} from "./events/NativeEventAssembly.js";
import {
  createNativeSelectedObjectActionController,
} from "./scripts/NativeSelectedObjectActionController.js";
import {
  createNativeCutsceneAssembly,
} from "./cutscenes/NativeCutsceneAssembly.js";
import {
  createNativeActorLookPointSceneControl,
} from "./events/NativeAseqActorLookPointPresentation.js";
import {
  composeNativeRoomScene,
} from "./events/NativeRoomSceneComposition.js";
import {
  createNativeSceneResourceRegistry,
} from "./events/NativeSceneResourceRegistry.js";
import {
  FORKLIFT_DRIVER_HORIZONTAL_OFFSET,
  FORKLIFT_FIRST_PERSON_CAMERA_BACK_OFFSET,
} from "./config/forklifts.js";
import { availableCutscene } from "./config/cutscenes.js";
import { WORLDS } from "./config/worlds.js";
import { LoadingScreen } from "./ui/LoadingScreen.js";
import {
  WorldHud,
  formatGameTime,
} from "./ui/WorldHud.js";
import { SelectionMenus } from "./ui/SelectionMenus.js";
import { MobileControls } from "./ui/MobileControls.js";
import { PlayInterfaceAssembly } from "./ui/PlayInterfaceAssembly.js";
import { audioPreferences } from "./audio/AudioPreferences.js";
import { PlayAudioAssembly } from "./audio/PlayAudioAssembly.js";
import {
  isPersistentPlayerWorld,
  PlayerPersistence,
} from "./state/PlayerPersistence.js";
import {
  formatControlBinding,
  generalPreferences,
} from "./settings/GeneralPreferences.js";
import {
  graphicsPreferences,
  renderPixelRatioCap,
} from "../src/rendering/GraphicsPreferences.js";
import {
  PlayMultiplayerRuntime,
} from "./multiplayer/PlayMultiplayerRuntime.js";
import {
  PlayMultiplayerAdapter,
} from "./multiplayer/PlayMultiplayerAdapter.js";
import { ContractMismatchMonitor } from "./multiplayer/ContractMismatchBanner.js";
import { CLIENT_SERVER_CONTRACT } from "virtual:new-yokosuka-contract";
import {
  SCRIPT_DEBUG_SCENARIOS,
  scriptDebugScenarioById,
} from "./scripts/ScriptDebugScenarios.js";
import {
  ScriptDebugScenarioRuntime,
} from "./debug/ScriptDebugScenarioRuntime.js";
import {
  scriptEventPlayerMotionDefinitions,
} from "./scripts/ScriptEventPresentationCatalog.js";
import {
  createScriptEventAssembly,
} from "./scripts/ScriptEventAssembly.js";
import { StoryRegionRuntime } from "./scripts/StoryRegionRuntime.js";
import {nativePrimaryStateOneAvailable} from "./events/NativePrimaryRuntimeState.js";
import { warehouseDirectorAvailable } from "./scripts/WarehouseVisitClock.js";
import { StoryFrameHandoff } from "./scripts/StoryFrameHandoff.js";
import {StoryObjectPresentation} from "./scripts/StoryObjectPresentation.js";
import { NativeStoryRuntime } from "./scripts/NativeStoryRuntime.js";
import {
  CutscenePreviewRuntime,
} from "./cutscenes/CutscenePreviewRuntime.js";
import { CombatHud } from "./combat/CombatHud.js";
import { accountSession } from "./account/AccountSession.js";
import { useAccountStore } from "./account/react/accountStore.js";
import { PlayModeSession } from "./account/PlayModeSession.js";
import { NEW_CHARACTER_OPENING_ARRIVAL, needsNewCharacterOpening, playNewCharacterOpening } from "./cutscenes/NewCharacterOpening.js";
import { PlayLoopRuntime } from "./PlayLoopRuntime.js";
import { PlaySceneRuntime } from "./PlaySceneRuntime.js";
import { PlaySimulationRuntime } from "./PlaySimulationRuntime.js";
import { PlayPresentationRuntime } from "./PlayPresentationRuntime.js";
const INITIAL_SERVER_CONNECT_TIMEOUT_MS = 2_000;
const RENDER_MATRIX_BY_KEY = new Map(RYO_YK_RENDER_MATRIX_ROUTES);

// Runtime state belongs to one application lifetime. Keep cross-domain wiring
// here; domain modules own the player, world, story, and network behavior.
function createPlayRuntime() {
  let playModeSession = null;
  const LOCAL_DEBUG = import.meta.env.DEV && [
    "127.0.0.1",
    "localhost",
    "::1",
  ].includes(window.location.hostname);
  const contractMonitor = new ContractMismatchMonitor({
    clientContract: CLIENT_SERVER_CONTRACT,
    localDebug: LOCAL_DEBUG,
  });
  if (LOCAL_DEBUG) {
    void contractMonitor.checkLocalDevServer();
  }
  const MOBILE_UI_QUERY = window.matchMedia("(max-width: 850px)");
  const lifetime = new AbortController();
  let disposed = false;

  let controller = null;
  let poolRuntime = null;
  let audioRuntime = null;
  let scriptEventDialoguePresenter = null;
  let playerRuntime = null;
  let scriptEventsRef = null;
  const interfaceRuntime = new PlayInterfaceAssembly({
    localDebug: LOCAL_DEBUG,
    getController: () => controller,
    getMenuSounds: () => audioRuntime.menuSounds,
    getWorldReady: () => worldRuntime.ready,
    getArcadeGames: () => arcadeGames,
    getForkliftMode: () => forkliftModeRuntime,
    getPoolRuntime: () => poolRuntime,
    isCombatActive: () => Boolean(
      scriptEventsRef?.combatRuntime?.controlsActive
      || (playerRuntime?.combat?.active && playerRuntime.combat.controlsActive),
    ),
    getCombatInput: () => (
      scriptEventsRef?.combatRuntime?.controlsActive
        ? scriptEventsRef.combatRuntime.combatInput
        : (playerRuntime?.combat?.active && playerRuntime.combat.controlsActive
          ? playerRuntime.combat.encounter?.input
          : null)
    ),
    onToggleCombat: () => {
      if (scriptEventsRef?.combatRuntime?.controlsActive) return;
      if (playerRuntime?.combat?.active) {
        playerRuntime.combat.encounter?.input?.requestControlsToggle?.();
      }
    },
    getStoryQtePresenter: () => scriptEventDialoguePresenter,
    onUnstuck: () => multiplayerAdapter?.recoverFromCollision({ enforceCooldown: true }),
    onReturnToCharacterSelect: () => accountSession.returnToCharacterSelect({
      saveBeforeExit: async () => {
        await nativeDialoguePersistence?.save?.();
        persistPlayerLocation();
      },
      beforeReload: () => teardownForReload(),
    }),
    resetAudio: () => {
      audioRuntime.musicControls.reset();
      audioRuntime.dialogueAudioControls.reset();
      arcadeAudioControls.reset();
    },
    mobileUiQuery: MOBILE_UI_QUERY,
  });
  const {
    dom,
    transientNotice,
    displayOptions,
    playUi,
    playInput,
  } = interfaceRuntime;
  function focusGameSurface() {
    return interfaceRuntime.focusGameSurface();
  }

  audioRuntime = new PlayAudioAssembly({
    dom,
    audioPreferences,
    dialogueAudioEnabled: generalPreferences.getState().dialogueAudio,
    getCharacter: () => accountSession.character,
    canPlayWorldMusicCue: () => Boolean(accountSession.character)
      && worldRuntime.ready && !worldRuntime.switching
      && !nativeCutsceneDirector?.active && !playModeSession?.pending
      && !scriptEvents.combatRuntime.encounter && !playerRuntime.combat?.encounter,
    ninePmWorldIds: [
      WORLDS.exterior.id,
      WORLDS.yamanose.id,
      WORLDS.sakuragaoka.id,
      WORLDS.dobuita.id,
      WORLDS.mfbt.id,
      WORLDS.mfsy.id,
      WORLDS.mksg.id,
      WORLDS.ma00.id,
    ],
    getActiveForkliftId: () => forkliftModeRuntime?.activeId,
    sendForkliftSound: (forkliftId, cue) => (
      multiplayerRuntime.client?.sendForkliftSound(forkliftId, cue)
    ),
  });
  const {
    preferenceState: audioPreferenceState,
    menuSounds,
    combatSounds,
    poolSounds,
    worldSounds,
    forkliftSounds,
    musicControls,
    ambientDirector,
    dialogueAudio,
    dialogueAudioControls,
    explorationMusic,
    cassettePlayer,
  } = audioRuntime;
  cassettePlayer.onStateChange = syncCassettePlayerState;
  syncCassettePlayerState(cassettePlayer.getState());
  configureCassettePlayerUi({
    play: (tapeKey) => cassettePlayer.play(tapeKey),
    pause: () => cassettePlayer.pause(),
    togglePlayPause: () => cassettePlayer.togglePlayPause(),
    stop: () => cassettePlayer.stop(),
    nextTrack: () => cassettePlayer.nextTrack(),
    previousTrack: () => cassettePlayer.previousTrack(),
    fastForward: () => cassettePlayer.fastForward(),
    rewind: () => cassettePlayer.rewind(),
    stopSeek: (options) => cassettePlayer.stopSeek(options),
    seekTo: (seconds) => cassettePlayer.seekTo(seconds),
    selectTape: (tapeKey, options) => cassettePlayer.selectTape(tapeKey, options),
    toggleRepeatOne: () => cassettePlayer.toggleRepeatOne(),
  });
  const cassetteSeekTimer = window.setInterval(() => {
    const { state: cassetteState } = cassettePlayer;
    if (cassetteState === "fast_forwarding" || cassetteState === "rewinding") {
      cassettePlayer.update(0.1);
    }
  }, 100);
  const playerPersistence = new PlayerPersistence();

  function applyArcadeEmulatorAudioPreferences(state) {
    try {
      dom.arcadeEmulatorFrame.contentWindow
        ?.__newYokosukaSetArcadeAudioPreferences?.(state);
    } catch {
      // The same-origin emulator may still be navigating.
    }
  }

  window.addEventListener("message", (event) => {
    if (
      event.origin !== window.location.origin
      || event.source !== dom.arcadeEmulatorFrame.contentWindow
      || event.data?.source !== "new-yokosuka-arcade"
      || event.data?.type !== "started"
    ) {
      return;
    }
    // A preloaded emulator can focus its iframe while it initializes even though
    // the player has not entered arcade mode. Return keyboard control to the
    // world once that background boot finishes.
    window.requestAnimationFrame(focusGameSurface);
  }, { signal: lifetime.signal });

  const sceneRuntime = new PlaySceneRuntime({ dom, graphicsPreferences });
  const {
    engine,
    scene,
    camera,
    actorRoot,
    forkliftChassisPose,
    modelOffset,
    combatEnemyRoot,
    combatEnemyModelOffset,
  } = sceneRuntime;
  interfaceRuntime.attachEngine(engine);
  const remoteForkliftSounds = audioRuntime.attachScene(scene, audioPreferences);

  let arcadeGames = null;
  const mobileControls = new MobileControls({
    dom,
    engine,
    mediaQuery: MOBILE_UI_QUERY,
    getController: () => controller,
    getArcadeGames: () => arcadeGames,
    exitForklift: () => forkliftModeRuntime.exit(),
    exitCinemaSeat: () => cinemaSeatInteractions.exit(),
    advanceCutscene: () => storyCutsceneReview?.advance() || nativeCutsceneDirector?.seekBySeconds(5),
    skipCutscene: () => skipCutscene(),
  });
  mobileControls.initialize();
  const arcadeAssembly = new PlayArcadeAssembly({
    scene,
    engine,
    camera,
    dom,
    worldId: WORLDS.arcade.id,
    getWorld: () => worldRuntime.activeWorld,
    getActorPosition: () => actorRoot.position,
    getCurrentMeshes: () => state.currentMeshes,
    getSkybox: () => state.currentSkybox,
    getServerWallTimeMs: currentServerWallTimeMs,
    isPickerActive: () => trianglePicker.active || collisionPicker?.active,
    isPresentationActive: () => Boolean(
      !accountSession.character
      || cutscenePreviewRuntime?.starting || cutscenePreviewRuntime?.active
      || nativeCutsceneDirector?.active,
    ),
    getController: () => controller,
    accountSession,
    mobileControls,
    audioPreferences,
    audio: audioRuntime,
    setEmulatorAudio: applyArcadeEmulatorAudioPreferences,
  });
  const {
    cabinetView: arcadeCabinetView,
    attractScreens: arcadeAttractScreens,
    audioControls: arcadeAudioControls,
    audioSettingsControls,
    lighting: arcadeLighting,
    performance: arcadePerformance,
    coordinator: arcadeCoordinator,
    controlsHud: arcadeControlsHud,
    paddleRuntime: paddleReactionRuntime,
    dartsRuntime: dartsPhysicalRuntime,
  } = {
    ...arcadeAssembly,
    paddleRuntime: arcadeAssembly.coordinator.paddleRuntime,
    dartsRuntime: arcadeAssembly.coordinator.dartsRuntime,
  };
  let playLoop = null;
  let debugPanelRef = null;
  function teardownForReload() {
    if (playLoop) playLoop.dispose();
    else disposeRuntime();
  }
  const viteReloadGuard = new ViteReloadGuard({
    hot: LOCAL_DEBUG ? import.meta.hot : null,
    beforeReload: () => teardownForReload(),
    onStateChange: (reloadState) => {
      debugPanelRef?.syncViteReloadState(reloadState);
      if (reloadState.paused && reloadState.pendingReloadCount > 0) {
        transientNotice.show(
          "Code updated — auto-reload paused in Local Debug.",
          3500,
        );
      }
    },
  });
  const handlePageUnload = () => teardownForReload();
  accountSession.setBeforeReload(() => teardownForReload());

  const debugAssembly = new PlayDebugAssembly({
    scene,
    dom,
    enabled: LOCAL_DEBUG,
    getActorPosition: () => actorRoot.position,
    getReferenceTargetMeshes: () => (
      arcadeLighting.targetMeshes(YOU_ARCADE_SPOT_LIGHTS[0])
    ),
    refreshLightTargets: light => arcadeLighting.refreshTargets(light),
    getSkybox: () => state.currentSkybox,
    getWorld: () => worldRuntime.activeWorld,
    getArcadeGames: () => arcadeGames,
    getPlayerCollider: () => controller?.collider || null,
    getWorldEnvironment: () => worldEnvironment,
    synchronizeWorldTime,
    onSeasonChange: mode => {
      const seasonIdx = mode === "winter" ? 1 : mode === "summer" ? 0 : null;
      worldEnvironment.setDebugSeasonIndex(seasonIdx);
      synchronizeWorldTime();
      if (worldRuntime.ready && !worldRuntime.switching && worldRuntime.activeWorld) {
        const active = worldRuntime.activeWorld;
        const pos = controller?.collider?.position;
        const yaw = controller?.actorRoot?.rotation?.y;
        void selectWorld(active, {
          forceReload: true,
          ...(pos ? {
            debugSpawn: {
              position: [pos.x, pos.y, pos.z],
              yaw: Number.isFinite(yaw) ? yaw : active.yaw,
            },
          } : {}),
        });
      }
    },
    refreshLoadingDateTime,
    setRunSpeedMultiplier: multiplier => {
      debugRunSpeedMultiplier = multiplier;
      if (controller) controller.options.runSpeedMultiplier = multiplier;
    },
    playerPersistence,
    getScheduledActorNetworkState: () => scheduledActorNetworkState,
    getPoolRuntime: () => poolRuntime,
    getForkliftMode: () => forkliftModeRuntime,
    persistPhysicsTuning: persistDebugForkliftPhysicsTuning,
    scriptScenarios: SCRIPT_DEBUG_SCENARIOS,
    applyScriptScenario: scenarioId => scriptDebugScenarios.apply(scenarioId),
    resetScriptScenario: () => scriptDebugScenarios.reset(),
    getCutsceneDirector: () => nativeCutsceneDirector,
    viteReloadGuard,
  });
  const {
    light: lightDebugger,
    triangle: trianglePicker,
    collisions: collisionDebugger,
    collisionPicker,
    panel: debugPanel,
  } = debugAssembly;
  debugPanelRef = debugPanel;
  let everydayAuthVignettes = null;
  const interactionAssembly = new PlayInteractionAssembly({
    scene,
    sceneState: state,
    modelOffset,
    dom,
    fetchArrayBuffer,
    signedRenderKey,
    getActorRoot: () => actorRoot,
    getCharacterRoot: () => playerRuntime.modelRoot,
    getCharacterRuntime: () => characterRuntime,
    dialogueAudio,
    getBinding: action => generalPreferences.binding(action),
    getCharacterPoseAt: (clipState, tick) => {
      const pose = playerRuntime.animation.clipPoseAt(clipState, tick);
      return characterRuntime.retarget(new Map([...characterRuntime.renderMatrixByKey]
        .map(([key, index]) => [key, pose[index]])));
    },
    getController: () => controller,
    getCamera: () => camera,
    worldSounds,
    getMultiplayerClient: () => multiplayerRuntime.client,
    getAccountSession: () => accountSession,
    publishPresence: force => publishLocalPresence(force),
    playEmote,
    runtimeEmotes: RUNTIME_EMOTES,
    fallbackEmotes: EMOTES,
    getAnimation: () => animation,
    getRetargetMatrices: () => characterRuntime.activeRetargetByRenderKey,
    getNativeSceneState: () => nativeRoomScriptRuntime?.sceneState,
    arcadeCoordinator,
    getPoolRuntime: () => poolRuntime,
    transientNotice,
    onVendingPurchaseComplete: purchase => {
      everydayAuthVignettes?.onVendingPurchaseCompleted({
        worldId: worldRuntime.activeWorld?.id,
        ...purchase,
      });
    },
    onTelephoneActiveChanged: () => {
      syncExitControlHint();
      syncAnimationMenuAvailability();
    },
    onItemInspectionActiveChanged: () => {
      syncExitControlHint();
      syncAnimationMenuAvailability();
    },
    setPlayerModelVisible: visible => playerRuntime.setModelVisible(visible),
    localDebug: LOCAL_DEBUG,
  });
  const {
    clock: clockInteractions,
    drawer: drawerInteractions,
    door: doorInteractions,
    inspectable: inspectableInteractions,
    authMovement: authMovementRuntime,
    vending: vendingInteractions,
    telephone: telephoneInteractions,
    manager: interactionManager,
    dobuitaProps: dobuitaInteractionProps,
    placement: placementRuntime,
  } = interactionAssembly;
  const forkliftRace = new ForkliftRaceRuntime({
    scene,
    dom,
    getWorldId: () => worldRuntime.activeWorld.id,
    getActorPosition: () => (
      forkliftModeRuntime.driving ? actorRoot.position : null
    ),
    setMovementLocked: (locked) => controller?.setMovementLocked(locked),
    addWorldMesh: (mesh) => state.currentMeshes.push(mesh),
  });
  const dialogueControlModes = new Set();
  function setDialogueControlsActive(mode, active) {
    if (active) dialogueControlModes.add(mode);
    else dialogueControlModes.delete(mode);
    const dialogueActive = dialogueControlModes.size > 0;
    document.body.classList.toggle("dialogue-active", dialogueActive);
    dom.dialogueControlsHud.hidden = !dialogueActive;
  }
  function setCutscenePresentationActive(active) {
    document.body.classList.toggle("cutscene-active", Boolean(active));
    mobileControls.setCutsceneActive(active || document.body.classList.contains("cutscene-starting"));
    setDialogueControlsActive("cutscene", active);
    cassettePlayer.setCutsceneActive(Boolean(active));
  }

  function setCutsceneStarting(active) {
    document.body.classList.toggle("cutscene-starting", Boolean(active));
    mobileControls.setCutsceneActive(active || document.body.classList.contains("cutscene-active"));
  }

  let nativeCutsceneDirector = null;
  let nativeScriptedEventRuntime = null;
  let cutscenePreviewRuntime = null;
  let storyCutsceneReview = null;
  let reviewCutscenes = null;
  let reviewControls = null;
  let lastReviewClockUpdate = -Infinity;
  let openingSequenceActive = false;

  async function ensureCutscenePreviewCharacter({ signal } = {}) {
    signal?.throwIfAborted();
    if (playerRuntime.activeCharacterId === "ryo") return true;
    await switchCharacter(CHARACTER_BY_ID.get("ryo"), { persist: false, signal });
    signal?.throwIfAborted();
    if (playerRuntime.activeCharacterId !== "ryo") {
      throw new Error("Cutscene preview could not load Ryo's authored actor model");
    }
    return true;
  }
  let scriptDebugScenarios = null;
  let worldLifecycle = null;
  const worldRuntime = new WorldRuntime({
    initialWorld: WORLDS.exterior,
    initialSpawn: BABYLON.Vector3.Zero(),
    invalidatePendingLoads: () => { state.currentLoadId += 1; },
    isCancellation: (error, signal) => (
      signal.aborted || error instanceof WorldLoadCancelledError
    ),
    createCancellationError: () => new WorldLoadCancelledError(),
    vectorFromArray: values => BABYLON.Vector3.FromArray(values),
    leaveRaceWorld: world => {
      if (world !== WORLDS.ma00race) forkliftModeRuntime.leaveRaceWorld();
    },
    hasPendingTransition: () => travelTransitions.pending,
    collapseSidebar: () => mobileControls.collapseSidebar(),
    beginLoading,
    loadWorldAssets,
    clearWorld: clearActiveWorldRuntime,
    initializeWorld: initializeLoadedWorld,
    ensurePlayerLoaded: ensurePlayableCharacterRuntime,
    getController: () => controller,
    resetPlayer: resetPlayerAtActiveWorldSpawn,
    leaveServerWorld: () => multiplayerRuntime.client?.leaveWorld(),
    clearRemotePlayers: () => multiplayerRuntime.remotePlayers?.clear(),
    clearCollisionDebug: () => collisionDebugger.clear(),
    syncAnimationMenu: syncAnimationMenuAvailability,
    syncCombat: syncCombatForActiveWorld,
    advanceLoading: advanceLoadingProgress,
    warmScene: warmActiveWorldScene,
    finishLoading,
    showLoadingError: setLoadingError,
    persistLocation: persistPlayerLocation,
    markPresenceDirty: () => { multiplayerRuntime.markPresenceDirty(); },
    exitCinemaSeat: () => cinemaSeatInteractions.exit({ restorePosition: false }),
  });
  poolRuntime = new MjqPoolRuntime({
    scene,
    camera,
    canvas: dom.canvas,
    dom,
    getWorldId: () => worldRuntime.activeWorld.id,
    setMovementLocked: (locked) => controller?.setMovementLocked(locked),
    getLeaveBinding: () => generalPreferences.binding("cancel") || "KeyX",
    sounds: poolSounds,
    onActiveChange: (active) => {
      if (active) {
        musicControls.playTemporaryTrack("mjq-jazz-bar", {
          gain: 0.68,
          loop: true,
        });
      } else {
        musicControls.stopTemporaryTrack("mjq-jazz-bar");
        focusGameSurface();
      }
    },
  });
  configurePoolUi({
    onChoose: (mode) => {
      const started = poolRuntime.start(mode);
      if (started) playUi.handoffModal("pool-chooser");
      return started;
    },
    onCancel: () => {
      playUi.closeModal("pool-chooser");
      focusGameSurface();
    },
    onPowerChange: (value) => poolRuntime.setPower(value),
    onSpinChange: (value) => poolRuntime.setSideSpin(value),
    onTopSpinChange: (value) => poolRuntime.setTopSpin(value),
    onShoot: () => poolRuntime.shoot(),
    onPrimaryAction: () => poolRuntime.primaryAction(),
    onConfirmPlacement: () => poolRuntime.confirmPlacement(),
    onRestart: () => poolRuntime.restart(),
    onLeave: () => poolRuntime.close(),
  });
  let multiplayerAdapter = null;
  const multiplayerRuntime = new PlayMultiplayerRuntime({
    getSessionOptions: () => ({
      scene,
      dom,
      worlds: WORLDS,
      createAvatar: (characterId, initialPosition) => (
        characterAssembly.createRemoteAvatar(characterId, initialPosition)
      ),
      stopBlendSeconds: LOCOMOTION_BLEND_SECONDS,
      getWorld: () => worldRuntime.activeWorld,
      getActor: () => actorRoot,
      getController: () => controller,
      arcadeActive: () => arcadeGames?.active,
      characterId: accountSession.character?.id,
    }),
    getCallbacks: () => multiplayerAdapter.callbacks(),
    canPublishPresence: () => (
      Boolean(controller)
      && worldRuntime.ready
      && isPersistentPlayerWorld(worldRuntime.activeWorld)
      && !cutscenePreviewRuntime?.gameplayPreview
      && !playModeSession?.pending
    ),
    getPlayerPresence: () => multiplayerAdapter.playerPresence(),
    getVehiclePresence: () => multiplayerAdapter.vehiclePresence(),
    onSessionReplaced: message => {
      // Our own mode switch already owns input locking and full teardown.
      // Other tabs still need the terminal screen, but do not flash it here.
      if (playModeSession?.pending) return;
      cutscenePreviewRuntime?.cancel("disposed");
      worldLifecycle.unloadForReplacedSession(message);
    },
  });
  let debugRunSpeedMultiplier = 1;
  const worldClock = new WorldClock({
    getPlayMode: () => accountSession.character?.playMode,
    onClockChanged: () => arcadeAttractScreens.markClockChanged(),
  });
  const worldWeather = new WorldWeatherRuntime({ scene });
  const worldEnvironment = new WorldEnvironmentRuntime({
    clock: worldClock,
    weather: worldWeather,
    sceneState: state,
    getNativeWeather: () => accountSession.character?.playMode === "story"
      ? nativeRoomScriptRuntime?.readWeatherState() ?? null : null,
    getNativeWeatherEnvironment: () => accountSession.character?.playMode === "story"
      ? nativeRoomScriptRuntime?.readWeatherEnvironment() ?? null : null,
    getWorld: () => worldRuntime.activeWorld,
    getReady: () => worldRuntime.ready,
    isSwitching: () => worldRuntime.switching,
    getWater: () => worldRuntime.water,
    getMeshes: () => state.currentMeshes,
    getCutsceneLightingPreset: () => (
      nativeCutsceneDirector?.activeLightingPresetIndex ?? null
    ),
    getCutscenePrecipitation: () => nativeCutsceneDirector?.activePrecipitation ?? null,
    getCutsceneLightingOverride: () => nativeCutsceneDirector?.activeLightingOverride ?? null,
    dailyMusicCue: explorationMusic,
    onGameDateTick: (date, worldId) => {
      everydayAuthVignettes?.updateGameDate(date, worldId);
    },
    setWorldDate: date => worldHud.setWorldDate(date),
    updateDebugClock: ({ serverDate, date, clock }) => {
      if (!LOCAL_DEBUG) return;
      const isStoryMode = accountSession.character?.playMode === "story";
      if (isStoryMode) {
        if (clock.debugHour !== null) clock.setDebugHour(null);
        if (clock.debugSeasonIndex !== null) clock.setDebugSeasonIndex(null);
        dom.debugTimeOfDay.value = String(
          serverDate.getUTCHours() + serverDate.getUTCMinutes() / 60,
        );
        dom.debugTimeOfDay.disabled = true;
        dom.debugTimeOfDay.title = "Disabled in Story mode; use Wait until in the sidebar.";
        dom.debugTimeOfDayValue.value = `Story · ${formatGameTime(serverDate)}`;
        dom.debugLiveClock.disabled = true;
        if (dom.debugSeason) {
          dom.debugSeason.value = "auto";
          dom.debugSeason.disabled = true;
        }
        return;
      }
      if (dom.debugSeason) {
        dom.debugSeason.disabled = false;
        dom.debugSeason.value = clock.debugSeasonIndex === 1
          ? "winter"
          : clock.debugSeasonIndex === 0
            ? "summer"
            : "auto";
      }
      dom.debugTimeOfDay.title = "";
      if (!dom.debugTimeOfDay.dataset.updating) {
        dom.debugTimeOfDay.disabled = false;
      }
      if (clock.debugHour === null) {
        dom.debugTimeOfDay.value = String(
          serverDate.getUTCHours() + serverDate.getUTCMinutes() / 60,
        );
        dom.debugTimeOfDayValue.value = `Live · ${formatGameTime(serverDate)}`;
        dom.debugLiveClock.disabled = true;
        return;
      }
      dom.debugTimeOfDayValue.value = formatGameTime(date);
      dom.debugLiveClock.disabled = false;
    },
    showDayRollover: (world, date, signal) => (
      loadingScreen.showDayRollover(world, date, signal)
    ),
    acquireMovementLock: () => controller.acquireMovementLock(),
    updateSceneLighting: () => nativeSceneLighting.update(),
    applyTimeOfDay,
    updateModelVisibility,
    updateMapLayer: (date, changed) => worldMapLayerState.update(date, changed),
    applyTimeOfDayLighting,
    clearStoryAmbientFill,
    applyWaterTimeOfDay: applyGlobalWaterTimeOfDay,
  });
  worldRuntime.setEnvironment(worldEnvironment);
  const worldMapLayerState = new WorldMapLayerState();
  const nativeSceneLighting = new NativeSceneLighting({
    scene,
    getActorPosition: () => actorRoot.position,
  });
  const nativeMapClipState = new NativeMapClipState();
  const nativeMapRenderPreparationState = new NativeMapRenderPreparationState({
    lightDirtyFlag: BABYLON.Material.LightDirtyFlag,
  });
  const scheduledActorNetworkState = new ScheduledActorNetworkState({
    getServerWallTimeMs: currentServerWallTimeMs,
    getDayLengthMs: () => worldEnvironment.dayLengthMs(),
  });
  const scheduledSceneObjects = new ScheduledSceneObjectRuntime({
    scene,
    state,
    getGameDate: () => worldEnvironment.gameDate(),
  });
  const characterAssembly = new PlayCharacterAssembly({
    scene,
    sceneState: state,
    renderMatrixByKey: RENDER_MATRIX_BY_KEY,
    fetchArrayBuffer,
    getWorld: () => worldRuntime.activeWorld,
    getGameDate: () => (
      worldEnvironment.lightingState(worldRuntime.activeWorld).date
    ),
    getCameraOcclusionTarget: () => (
      controller?.cameraTarget
      || actorRoot.position.add(new BABYLON.Vector3(0, 1.4, 0))
    ),
    getCameraFadeEnabled: () => !nativeCutsceneDirector?.active,
    isActorPresent: (definition,gameDate) => scheduledActorStoryVisible(definition,accountSession.character,gameDate),
    networkState: scheduledActorNetworkState,
    localDebug: LOCAL_DEBUG,
    remoteAvatar: {
      isKnownEmote: emoteId => NETWORK_EMOTE_IDS.has(emoteId),
      forkliftModelForId,
      chassisTiltFromOrientation,
      quaternionFromNetworkState,
      getForkliftEffects: () => forkliftEffects,
    },
  });
  const {
    characterRuntime,
    motionRuntime: scheduledActorMotionRuntime,
    locomotionRuntime: playableLocomotionRuntime,
    scheduledActors,
  } = characterAssembly;
  scheduledActors.setDoorInteractions(doorInteractions);
  sceneRuntime.enhancedLighting?.setNpcPositionsProvider(() => {
    const positions = [];
    for (const entry of scheduledActors.entries || []) {
      const root = entry?.model?.root;
      if (root && !root.isDisposed?.() && root.isEnabled?.()) {
        positions.push(root.position);
      }
    }
    return positions;
  });
  const combatProficiencyScope = () => (
    accountSession.character?.id != null
      ? `char:${accountSession.character.id}`
      : "local"
  );
  const getCombatMoveProficiency = () => (
    playerPersistence.readMoveProficiency(combatProficiencyScope())
  );
  const saveCombatMoveProficiency = (map) => {
    playerPersistence.saveMoveProficiency(combatProficiencyScope(), map);
  };
  let genkanShoeChoreography = null;
  // Player construction must precede menus and story adapters that read its
  // initial character and animation state synchronously.
  playerRuntime = characterAssembly.createPlayer({
    scene,
    camera,
    actorRoot,
    modelOffset,
    combatEnemyRoot,
    combatEnemyModelOffset,
    getWorld: () => worldRuntime.activeWorld,
    getRaycastIndex: () => worldRuntime.raycastIndex,
    getSpawn: () => worldRuntime.spawn,
    getSpawnYaw: () => worldRuntime.spawnYaw,
    getRunSpeedMultiplier: () => debugRunSpeedMultiplier,
    getMouseSensitivity: () => generalPreferences.getState().mouseSensitivity,
    getBinding: action => generalPreferences.binding(action),
    getMoveProficiency: getCombatMoveProficiency,
    saveMoveProficiency: saveCombatMoveProficiency,
    noClipEnabled: LOCAL_DEBUG,
    presentationMotionDefinitions: scriptEventPlayerMotionDefinitions,
    applySupplementalPose: ({ frame, nextFrame, amount, state, tick }) => {
      dobuitaInteractionProps.update(frame, nextFrame, amount);
      vendingInteractions.updateProp(frame, nextFrame, amount, state);
      genkanShoeChoreography?.updatePose({ state, tick });
      telephoneInteractions.updatePose({ state, tick });
    },
    onActionCue: event => worldSounds.handleActionCue(event),
    onEmoteCleared: (emote) => {
      dobuitaInteractionProps.restore();
      inspectableInteractions.finishAnimation(emote);
      telephoneInteractions.onEmoteCleared(emote);
      if (NETWORK_EMOTE_IDS.has(emote?.id)) {
        vendingInteractions.finishAnimation();
        multiplayerRuntime.markPresenceDirty();
      }
    },
    onEmoteStarted: (emote) => {
      if (NETWORK_EMOTE_IDS.has(emote.id)) {
        multiplayerAdapter.markAnimationChanged();
      }
    },
    closeEmoteMenu: () => selectionMenus.setAnimationOpen(false),
    setActiveEmote: emoteId => selectionMenus.setActiveEmote(emoteId),
    setCharacterDisabled: disabled => selectionMenus.setCharacterDisabled(disabled),
    isReady: () => worldRuntime.ready,
    setActiveCharacter: characterId => selectionMenus.setActiveCharacter(characterId),
    shouldUseOutdoorFootwear: characterId => (
      characterId === "ryo"
      && expectedOutdoorFootwearForWorldPosition(
        worldRuntime.activeWorld,
        controller?.collider?.position || actorRoot?.position || null,
      )
    ),
    persistRunToggle,
    persistLocation: () => persistPlayerLocation(),
    markPresenceDirty: () => { multiplayerRuntime.markPresenceDirty(); },
    syncWorldMode: () => syncForkliftMode(),
    onFirstPersonChanged: (firstPerson) => {
      if (forkliftModeRuntime.driving && !firstPerson) {
        forkliftController.cameraManuallyPositioned = false;
      }
    },
    onLoaded: () => initializeArcadeGames(),
    combatSounds,
    onCombatStateChanged: snapshot => combatHud.update(snapshot),
  });
  const animation = playerRuntime.animation;
  const selectionMenus = new SelectionMenus({
    emotes: EMOTES,
    characters: SELECTABLE_CHARACTERS,
    getActiveCharacterId: () => playerRuntime.activeCharacterId,
    getDefaultCharacterId: () => (
      accountSession.character?.avatarId || "ryo"
    ),
    onTravel: (worldId) => void travelToWorld(worldId),
    onCutscene: cutsceneId => void cutscenePreviewRuntime.requestInGame(cutsceneId),
    onEmote: playEmote,
    onCharacter: switchCharacter,
    onPlayMode: mode => playModeSession.switchTo(mode),
    onStoryWait: async id => {
      if (accountSession.character?.playMode !== "story" || !playModeSession?.canSwitch() || playModeSession.pending || scriptEventController.status !== "idle") {
        transientNotice.show("Finish your current activity before waiting.");
        return;
      }
      try {
        const result = await scriptEventController.start({ kind:"activity",activity:id },{ area:worldRuntime.activeWorld.nativeArea });
        if (result.outcome === "declined") transientNotice.show("That time has already passed today.");
        else if (result.outcome === "rejected") transientNotice.show(result.error.message);
      } catch (error) { transientNotice.show("Could not wait right now. Please try again."); }
    },
    onSelectionCommitted: focusGameSurface,
  });
  let nativeEventCameraRuntimeRef = null;
  const talkCameraDirector = createTalkCameraDirector({
    camera,
    getRaycastTarget: () => worldRuntime.raycastIndex || scene,
    getPlayerActor: () => {
      if (!playerRuntime.characterLoader || !playerRuntime.modelRoot) {
        return actorRoot ? { root: actorRoot, model: null } : null;
      }
      const model = characterRuntime.presentationModel(
        playerRuntime.characterLoader,
        playerRuntime.modelRoot,
        actorRoot,
      );
      return { root: actorRoot, model };
    },
    getScheduledActor: (code, preferredInstanceId) => {
      const model = scheduledActors.dialogueActorModel(code, preferredInstanceId);
      return model ? { root: model.root, model } : null;
    },
    getController: () => controller,
    setPlayerModelVisible: visible => playerRuntime.setModelVisible(visible),
    isExternalCameraActive: () => Boolean(
      nativeEventCameraRuntimeRef?.activeRequest
      || nativeCutsceneDirector?.active
      || cutscenePreviewRuntime?.active,
    ),
    isStagedSceneActive: () => Boolean(
      scriptEventsRef?.sceneStagingRuntime?.active,
    ),
  });
  if (import.meta.env.DEV) {
    window.__newYokosukaTalkCamera = talkCameraDirector;
  }
  const nativeDialogue = createNativeDialogueAssembly({
    scheduledActors,
    networkState: scheduledActorNetworkState,
    getWorldId: () => worldRuntime.activeWorld.id,
    saveSnapshot: snapshot => (
      multiplayerRuntime.client.saveDialogueState(snapshot)
    ),
    addSystemMessage: message => multiplayerRuntime.chat?.addSystem(message),
    getController: () => controller,
    getScriptedEvents: () => nativeScriptedEventRuntime,
    dom,
    dialogueAudio,
    setControlsActive: active => setDialogueControlsActive("native", active),
    transientNotice,
    talkCameraDirector,
  });
  const {
    readActorRuntimeValue: readNativeDialogueActorRuntimeValue,
    persistence: nativeDialoguePersistence,
    persistMutation: persistNativeDialogueMutation,
    sceneStaging: nativeDialogueSceneStaging,
    freeConversationState: nativeFreeConversationState,
    faces: nativeDialogueFaces,
    overlay: nativeDialogueOverlay,
  } = nativeDialogue;
  const nativePlayerScene = createNativePlayerSceneAssembly({
    getAnimation: () => animation,
    actorRoot,
    getController: () => controller,
    getRoomScripts: () => nativeRoomScriptRuntime,
    camera,
    vectorFromArray: values => BABYLON.Vector3.FromArray(values),
    musicControls,
  });
  const {
    playerMotion: nativePlayerScriptedMotionRuntime,
    syncMomtState: syncNativePlayerMomtState,
    playerXmpt: nativePlayerXmptRuntime,
    eventCamera: nativeEventCameraRuntime,
    roomMusic: nativeRoomMusicRuntime,
    cameraPresentation: nativeCameraPresentation,
  } = nativePlayerScene;
  nativeEventCameraRuntimeRef = nativeEventCameraRuntime;
  const controlNativeActorLookPoint = createNativeActorLookPointSceneControl({
    getSceneState: () => nativeRoomScriptRuntime.sceneState,
  });
  const storyFrameHandoff=new StoryFrameHandoff({
    captureFrame:owner=>loadingScreen.captureFrame(owner),
    releaseFrame:owner=>loadingScreen.releaseFrame(owner),
    afterRender:signal=>new Promise((resolve,reject)=>{
      if(signal?.aborted){reject(signal.reason);return;}
      let observer;
      const abort=()=>{scene.onAfterRenderObservable.remove(observer);reject(signal.reason);};
      observer=scene.onAfterRenderObservable.addOnce(()=>{signal?.removeEventListener("abort",abort);resolve();});
      signal?.addEventListener("abort",abort,{once:true});
    }),
  });
  nativeCutsceneDirector = createNativeCutsceneAssembly({
    acquireEnvironmentIsolation: () => worldEnvironment.acquireIsolatedStage(),
    scene,
    camera,
    scheduledActors,
    motionRuntime: scheduledActorMotionRuntime,
    audioPreferences,
    dialogueAudio,
    dialogueDom: {
      root: dom.dialogueOverlay,
      speaker: dom.dialogueSpeaker,
      sourceText: dom.dialogueSource,
      japaneseText: dom.dialogueJapanese,
      options: dom.dialogueOptions,
    },
    musicControls,
    fetchArrayBuffer,
    getSkybox: () => state.currentSkybox,
    controlActorLookPoint: controlNativeActorLookPoint,
    getPlayerModel: () => {
      const character = CHARACTER_BY_ID.get(playerRuntime.activeCharacterId);
      if (
        character?.nativeActorTag !== "AKIR"
        || !playerRuntime.characterLoader
        || !playerRuntime.modelRoot
      ) return null;
      return characterRuntime.presentationModel(
        playerRuntime.characterLoader,
        playerRuntime.modelRoot,
        actorRoot,
      );
    },
    syncPlayerTransform: () => {
      controller?.collider?.position.copyFrom(actorRoot.position);
    },
    getController: () => controller,
    setPresentationActive: setCutscenePresentationActive,
    synchronizeWorldTime,
    getNativeRuntime: () => nativeScriptedEventRuntime,
    getRoomScripts: () => nativeRoomScriptRuntime,
    getWorldId: () => worldRuntime.activeWorld.id,
    getPreviewRuntime: () => cutscenePreviewRuntime,
    coverLoading: () => loadingScreen.cover(lifetime.signal),
    finishLoading,
    storyFrameHandoff,
    programScreenFade: {
      present: (owner, alpha, rgb) => {
        if (!loadingScreen.canRender) return;
        loadingScreen.presentStoryFade(owner, alpha, rgb);
      },
      clear: owner => loadingScreen.clearStoryOverlay(owner),
    },
    worldMapLayerState,
    transientNotice,
    getWorld: worldId => WORLDS[worldId],
    selectWorld,
  });
  const nativeCutsceneActivityAdapter = nativeCutsceneDirector
    .nativeActivityAdapter(() => worldRuntime.activeWorld.id);
  const nativeAseqActorTags = nativeCutsceneDirector.actorTags();
  const nativeSceneResourceRegistry = createNativeSceneResourceRegistry();
  const nativeSelectedObjectActionController =
    createNativeSelectedObjectActionController();
  const nativeRoomScriptRuntime = createNativeRoomScriptAssembly({
    dialoguePersistence: nativeDialoguePersistence,
    scheduledActors,
    currentGameDate: currentServerGameDate,
    sceneResourceRegistry: nativeSceneResourceRegistry,
    cutsceneActivityAdapter: nativeCutsceneActivityAdapter,
    mapClipState: nativeMapClipState,
    mapRenderPreparationState: nativeMapRenderPreparationState,
    cutsceneDirector: nativeCutsceneDirector,
    selectedObjectActionController: nativeSelectedObjectActionController,
    eventCamera: nativeEventCameraRuntime,
    playerMotion: nativePlayerScriptedMotionRuntime,
    syncPlayerMomtState: syncNativePlayerMomtState,
    playerXmpt: nativePlayerXmptRuntime,
    actorLookPoint: controlNativeActorLookPoint,
    worldSounds,
    roomMusic: nativeRoomMusicRuntime,
    freeConversationState: nativeFreeConversationState,
    getController: () => controller,
    cameraPresentation: nativeCameraPresentation,
  });
  let nativeScriptActivityRunner = null;
  nativeScriptedEventRuntime = createNativeScriptedEventAssembly({
    dialoguePersistence: nativeDialoguePersistence,
    dialogueOverlay: nativeDialogueOverlay,
    freeConversationState: nativeFreeConversationState,
    roomScripts: nativeRoomScriptRuntime,
    actorTags: nativeAseqActorTags,
    actorRoot,
    getActivityRunner: () => nativeScriptActivityRunner,
    persistDialogueMutation: persistNativeDialogueMutation,
    addSystemMessage: message => multiplayerRuntime.chat?.addSystem(message),
    localDebug: LOCAL_DEBUG,
  });
  const scriptEvents = createScriptEventAssembly({
    storyFrameHandoff,
    beginCutsceneLoading: signal => loadingScreen.beginCutsceneLoading(signal),
    screenFadeAdapters: {
      present: (owner,alpha) => loadingScreen.presentStoryFade(owner,alpha),
      clear: owner => loadingScreen.cancelStoryFade(owner),
      handoff: owner => loadingScreen.takeStoryCover(owner),
    },
    acquireEnvironmentIsolation: () => worldEnvironment.acquireIsolatedStage(),
    getCharacter: () => accountSession.character,
    getMoveProficiency: getCombatMoveProficiency,
    saveMoveProficiency: saveCombatMoveProficiency,
    getInputDevice: () => interfaceRuntime.playUi.activeControlHintDevice,
    menuSounds,
    playerRuntime,
    onCombatStateChanged: snapshot => combatHud.update(snapshot),
    scene,
    musicControls,
    getForklifts:()=>forkliftAssembly,
    getController:()=>controller,
    getBinding:action=>generalPreferences.binding(action),
    playInput,
    updateSecondaryMotion: (renderRoot, dt) => characterRuntime.updateSecondaryMotion(renderRoot, dt),
    camera,
    getPlayerModel: () => characterRuntime.presentationModel(playerRuntime.characterLoader, playerRuntime.modelRoot, actorRoot),
    syncPlayerTransform: () => controller?.collider?.position.copyFrom(actorRoot.position),
    motionRuntime: scheduledActorMotionRuntime,
    capturePlayerState:()=>worldLifecycle.capturePlayerReturnState(),
    restorePlayerState:snapshot=>worldLifecycle.restorePlayerPose(snapshot),
    cutsceneDirector: nativeCutsceneDirector,
    nativeRuntime: nativeScriptedEventRuntime,
    getArea: () => worldRuntime.activeWorld.nativeArea,
    dialoguePersistence: nativeDialoguePersistence,
    selectedObjectActionController: nativeSelectedObjectActionController,
    modelOffset,
    currentMeshes: () => state.currentMeshes,
    renderMatrixByKey: RENDER_MATRIX_BY_KEY,
    animation,
    retargetCharacterMatrices: routes => (
      characterAssembly.retargetMatrices(routes)
    ),
    worldSounds,
    roomScripts: nativeRoomScriptRuntime,
    playerXmptRuntime: nativePlayerXmptRuntime,
    playerMotionRuntime: nativePlayerScriptedMotionRuntime,
    cameraRuntime: nativeEventCameraRuntime,
    scheduledActors,
    getPlayerPosition: () => [
      actorRoot.position.x,
      actorRoot.position.y,
      actorRoot.position.z,
    ],
    cameraPresentation: nativeCameraPresentation,
    acquireMovementLock: () => controller.acquireMovementLock(),
    dom,
    dialogueAudio,
    setDialogueControlsActive: active => (
      setDialogueControlsActive("server-script", active)
    ),
    getMultiplayerClient: () => multiplayerRuntime.client,
    addSystemMessage: message => multiplayerRuntime.chat?.addSystem(message),
    transientNotice,
    talkCameraDirector,
    localDebug: LOCAL_DEBUG,
  });
  scriptEventsRef = scriptEvents;
  const {
    activityRunner: assembledActivityRunner,
    dialoguePresenter: assembledScriptEventDialoguePresenter,
    controller: scriptEventController,
    automaticEvents: scriptAutomaticEventRuntime,
  } = scriptEvents;
  scriptEventDialoguePresenter = assembledScriptEventDialoguePresenter;
  nativeScriptActivityRunner = assembledActivityRunner;
  const nativeStoryRuntime = new NativeStoryRuntime({
    storyObjects: new StoryObjectPresentation({
      getCharacter: () => accountSession.character,
      getGameDate: currentServerGameDate,
    }),
    storyRegions: new StoryRegionRuntime({ controller: scriptEventController,
      hasPrimaryControl: () => nativePrimaryStateOneAvailable(nativeRoomScriptRuntime.sceneState.readPrimaryRuntimeState()),
      warehouseControls: () => {
        const input = playInput.currentSnapshot;
        const sceneState = nativeRoomScriptRuntime.sceneState;
        const byte = offset => sceneState.readNativeField({offset, width: 1});
        // 1ST_READ 0x0c0c983a: slot 0 requires an enabled controller, no
        // 0x0194 suspension and either held controls or the FREE talk flag.
        const activityEnabled = byte(0x0c224e2d) !== 0 && !byte(0x0c2178c3);
        return {
          paused: document.hidden || !controller || playUi.lockOwners.size > 0,
          directorAvailable: warehouseDirectorAvailable(sceneState, activityEnabled),
          occupied: controller?.movementLocked || nativeStoryRuntime.presentationActive || nativeScriptedEventRuntime.busy,
          input: activityEnabled && input && (
            input.value("turn") || input.value("moveX") || input.value("moveY")
            || input.held("run") || input.held("nativePadActivity")
          ),
          freeConversation: activityEnabled && byte(0x0c20bfd9) === 1,
          schedulerSlot: sceneState.readNativeField({offset: 0x1b8, width: 4}),
        };
      },
      hasNativeFlag: index => nativeDialoguePersistence.sessionOptions()?.dialogueState.read(2, index) === 1,
      getCharacter: () => accountSession.character,
      acquireMovementLock: () => controller.acquireMovementLock(),
      getGameDate: currentServerGameDate,
      publishPresence: () => { multiplayerRuntime.markPresenceDirty(); return multiplayerRuntime.publishPresence(true); },
      onError: error => { console.warn("Story region did not start:", error); transientNotice.show("This story scene could not start. Leave the area and approach again to retry."); },
    }),
    isStartupPresentationActive: () => openingSequenceActive
      || Boolean(cutscenePreviewRuntime?.gameplayPreview || (reviewCutscenes && !accountSession.character)),
    updateReview: deltaSeconds => storyCutsceneReview?.update(deltaSeconds),
    dialoguePersistence: nativeDialoguePersistence,
    dialogueOverlay: nativeDialogueOverlay,
    dialogueFaces: nativeDialogueFaces,
    roomScripts: nativeRoomScriptRuntime,
    scriptedEvents: nativeScriptedEventRuntime,
    automaticEvents: scriptAutomaticEventRuntime,
    eventController: scriptEventController,
    cutscenes: nativeCutsceneDirector,
    talkCameraDirector,
    sceneResources: nativeSceneResourceRegistry,
    mapClipState: nativeMapClipState,
    mapRenderPreparation: nativeMapRenderPreparationState,
    mapLayerState: worldMapLayerState,
    sceneLighting: nativeSceneLighting,
    composeRoomScene: composeNativeRoomScene,
    getRoomComposition: () => dobuitaInteractionProps.nativeSceneComposition(),
    getGameDate: currentServerGameDate,
    getGameplayState: () => nativeDialoguePersistence.gameplayState(),
    getActivityRunner: () => nativeScriptActivityRunner,
    sendDiagnostic: ({ payload, runId }) => {
      multiplayerRuntime.client?.sendClientDiagnostic?.(
        "native-script-activity",
        payload,
        { runId },
      );
    },
  });
  scriptDebugScenarios = new ScriptDebugScenarioRuntime({
    scenarios: SCRIPT_DEBUG_SCENARIOS,
    scenarioById: scriptDebugScenarioById,
    worlds: WORLDS,
    worldRuntime,
    getController: () => controller,
    actorRoot,
    dialoguePersistence: nativeDialoguePersistence,
    scriptEventController,
    nativeScriptedEvents: nativeScriptedEventRuntime,
    selectWorld,
    enabled: LOCAL_DEBUG,
  });
  function skipCutscene() {
    if (cutscenePreviewRuntime?.cancel()) return true;
    if (!nativeCutsceneDirector?.active) return false;
    void nativeCutsceneDirector.end("user-cancelled").catch(error => {
      console.error("Cutscene ending failed:", error);
    });
    return true;
  }

  function handleDialogueControlKeyDown(event) {
    if (
      event.repeat
      || event.ctrlKey
      || event.metaKey
      || event.altKey
      || (
        !nativeDialogueOverlay.active
        && !scriptEventDialoguePresenter.active
        && !nativeCutsceneDirector?.active
        && !cutscenePreviewRuntime?.starting
        && !storyCutsceneReview?.active
      )
    ) {
      return;
    }
    const tag = event.target?.tagName;
    if (
      tag === "INPUT"
      || tag === "TEXTAREA"
      || tag === "SELECT"
      || tag === "BUTTON"
    ) return;
    const advances = event.code === generalPreferences.binding(
      "dialogueAdvance",
    );
    const stops = event.code === generalPreferences.binding("cancel");
    if (!advances && !stops) return;
    // During active Free Battle, Space is dedicated to Evade/Sidestep rather than dialogue skipping.
    if (advances && (
      scriptEventsRef?.combatRuntime?.controlsActive
      || (playerRuntime?.combat?.active && playerRuntime.combat.controlsActive)
    )) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    if (stops) {
      if (skipCutscene()) return;
      if (scriptEventDialoguePresenter.active) {
        scriptEventController.cancel("user-cancelled");
        return;
      }
      if (nativeDialogueOverlay.stop("user-cancelled")) {
        nativeDialoguePersistence.rollback();
      }
      return;
    }
    if (storyCutsceneReview?.advance()) return;
    if (nativeCutsceneDirector?.active) {
      nativeCutsceneDirector.seekBySeconds(5);
      return;
    }
    if (scriptEventDialoguePresenter.active) {
      scriptEventController.advanceLine();
      return;
    }
    nativeDialogueOverlay.advance();
  }
  window.addEventListener("keydown", handleDialogueControlKeyDown, true);

  const NATIVE_EVENT_CANCEL_INPUT_MASK = 0x0200;

  function handleNativeEventControlKey(event) {
    if (
      event.repeat
      || event.ctrlKey
      || event.metaKey
      || event.altKey
      || !nativeScriptActivityRunner?.active
      || nativeDialogueOverlay.active
      || scriptEventDialoguePresenter.active
      || event.code !== generalPreferences.binding("cancel")
      || !nativeRoomScriptRuntime.sceneState.readCurrentEventControlRecord()
    ) {
      return;
    }
    const tag = event.target?.tagName;
    if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    nativeRoomScriptRuntime.sceneState.writeCurrentEventControllerInput(
      event.type === "keydown" ? NATIVE_EVENT_CANCEL_INPUT_MASK : 0,
    );
  }

  window.addEventListener("keydown", handleNativeEventControlKey, true);
  window.addEventListener("keyup", handleNativeEventControlKey, true);
  const worldLoader = new WorldLoader({
    scene,
    state,
    placementRuntime,
    scheduledActors,
    scheduledSceneObjects,
    // Development uses rebuildable local output; production pins immutable R2
    // versions through the checked-in catalog. Keep the comparison switch.
    preparedScenery: new URLSearchParams(window.location.search).get("scenery") !== "original"
      ? {baseUrl: import.meta.env.DEV ? "/scenery-output" : null, allowMissing: import.meta.env.DEV} : null,
    onProgress: setLoadingProgress,
    beforePlacements: async (world, meshes) => {
      if (world.id === WORLDS.dobuita.id) {
        suppressDobuitaCinemaFacadeFaces(meshes);
      }
      if (world.id === WORLDS.arcade.id) {
        arcadeCoordinator.beginWorldLoad();
        keepOnlyYouArcadeMap01Jukebox(meshes);
        hideYouArcadeScreenFaces(meshes);
      }
    },
    afterPlacements: async (world, meshes) => {
      // AUTH scene objects may be resident map geometry, runtime placements, or
      // scheduled scene props. Resolve package ownership only after all three
      // sources have populated the shared world-root collection.
      await nativeCutsceneDirector.loadWorld(world.id, meshes);
      if (world.id === WORLDS.dobuita.id) {
        createDobuitaCinemaPoster(scene, meshes);
        return;
      }
      if (world.id !== WORLDS.arcade.id) return;
      await arcadeCoordinator.finishWorldLoad();
      createYouArcadeBacklitSigns(scene, meshes);
      createYouArcadePosters(scene, meshes);
      createYouArcadeDigitalDisplays(scene);
      arcadeCoordinator.redrawLoadedHighScores();
    },
  });

  // Desktop-only lobby/menu preloading (inspired by TerraSunder's LobbyContinentPreload):
  // quietly warm the selected character's destination scenery bundle while on
  // Character Select or Graphics Mode so clicking Enter loads nearly instantly.
  let lastLobbyPrefetchWorldId = null;
  useAccountStore.subscribe((next) => {
    if (next.screen !== "characters" && next.screen !== "graphicsMode") return;
    const selectedChar = (next.characters || []).find((c) => c.id === next.selectedCharacterId)
      || next.characters?.[0];
    const targetWorldId = next.selectedDestinationWorldId || selectedChar?.worldId || null;
    if (!targetWorldId || targetWorldId === lastLobbyPrefetchWorldId) return;
    const targetWorld = WORLDS[targetWorldId];
    if (targetWorld && worldLoader.preparedScenery?.prefetchWorld(targetWorld)) {
      lastLobbyPrefetchWorldId = targetWorldId;
    }
  });
  function pickWorldWithRay(...args) {
    return (worldRuntime.raycastIndex || scene).pickWithRay(...args);
  }

  function syncControlHints() {
    for (const keycap of document.querySelectorAll("[data-control-binding]")) {
      keycap.textContent = formatControlBinding(
        generalPreferences.binding(keycap.dataset.controlBinding),
      );
    }
    if (forkliftModeRuntime.driving) {
      dom.runControlKey.textContent = [
        generalPreferences.binding("forkliftLower"),
        generalPreferences.binding("forkliftRaise"),
      ].map(formatControlBinding).join("/");
    }
  }

  function applyGeneralPreferences(state = generalPreferences.getState()) {
    document.body.classList.toggle(
      "dialogue-captions-disabled",
      !state.dialogueCaptions,
    );
    dialogueAudio.setEnabled(state.dialogueAudio);
    if (controller) {
      controller.options.cameraSensitivity = (
        DEFAULT_THIRD_PERSON_CONTROLLER_OPTIONS.cameraSensitivity
        * state.mouseSensitivity
      );
    }
    playInput.refreshBindings();
    syncControlHints();
  }

  const forkliftAssembly = new PlayForkliftAssembly({
    scene,
    sceneState: state,
    raceWorld: WORLDS.ma00race,
    race: forkliftRace,
    getWorld: () => worldRuntime.activeWorld,
    isSwitchingWorld: () => worldRuntime.switching,
    getClient: () => multiplayerRuntime.client,
    getRemotePlayers: () => multiplayerRuntime.remotePlayers,
    getController: () => controller,
    getMobileLiftInput: () => mobileControls.forkLiftInput,
    getInputSnapshot: () => playInput.forkliftSnapshot(),
    pickWorldWithRay,
    actorRoot,
    chassisPose: forkliftChassisPose,
    modelOffset,
    sounds: forkliftSounds,
    syncMode: syncForkliftMode,
    markPresenceDirty: () => { multiplayerRuntime.markPresenceDirty(); },
    publishPresence: force => publishLocalPresence(force),
    persistLocation: persistPlayerLocation,
  });
  const {
    vehicleController: forkliftController,
    effects: forkliftEffects,
    fleet: forkliftFleet,
    cargo: forkliftCargo,
    network: forkliftNetwork,
    mode: forkliftModeRuntime,
  } = forkliftAssembly;
  const cinemaSeatInteractions = interactionAssembly.createCinemaSeat({
    getController: () => controller,
    getActorRoot: () => actorRoot,
    playEmote,
    clearEmote: clearActiveEmote,
    sitEmote: RUNTIME_EMOTES.find((emote) => emote.id === "cinemaSit"),
    onPositionChanged: () => {
      multiplayerRuntime.markPresenceDirty();
    },
    onActiveChanged: (active) => {
      syncAnimationMenuAvailability();
      selectionMenus.setCharacterDisabled(active || !worldRuntime.ready);
      mobileControls.setCinemaSeated(active);
      syncExitControlHint();
    },
  });
  const stuckMovementDetector = new StuckMovementDetector({
    durationSeconds: 1,
    minimumDistance: 0.5,
    minimumVisibleSeconds: 0.5,
  });
  const isDailyAllowanceAvailable = () => {
    const character = accountSession.character;
    if (character?.playMode !== "story") return false;
    if (character.storyFlags?.["story.s1.first-allowance.completed"] !== true) return false;
    const day = Math.floor((currentServerGameDate?.()?.getTime() ?? NaN) / GAME_DAY_MS);
    if (!Number.isSafeInteger(day)) return false;
    const receipt = character.allowanceLastPaidDay;
    return !(Number.isSafeInteger(receipt) && receipt > 0 && receipt >= day);
  };
  genkanShoeChoreography = new GenkanShoeChoreography({
    getWorld: () => worldRuntime.activeWorld,
    getMeshes: () => state.currentMeshes,
    setFootwearState: footwearState => playerRuntime.setOutdoorFootwearState(footwearState),
    isOutdoorFootwear: () => playerRuntime.isOutdoorFootwear(),
  });
  const syncJomoGenkanShoes = (outdoorFootwear, details = {}) => {
    genkanShoeChoreography.syncFloorShoes(outdoorFootwear, details);
  };
  const approachFootwearPose = (pose, signal) => {
    if (!controller) return Promise.resolve();
    playerRuntime.clearEmote();
    return controller.approachTo(
      new BABYLON.Vector3(pose.position[0], pose.position[1], pose.position[2]),
      pose.yaw,
      { signal },
    );
  };
  const acquireVignetteThirdPersonView = () => (
    controller?.acquireThirdPersonVignetteView?.() || null
  );
  const transitionVignettes = new TransitionVignetteRuntime({
    playEmote,
    approach: approachFootwearPose,
    setOutdoorFootwear: enabled => playerRuntime.setOutdoorFootwear(enabled),
    isOutdoorFootwear: () => playerRuntime.isOutdoorFootwear(),
    supportsOutdoorFootwear: () => playerRuntime.hasOutdoorFootwear(),
    acquireThirdPersonView: acquireVignetteThirdPersonView,
    onSequenceStart: ({ motionId }) => genkanShoeChoreography.prepareForSequence(motionId),
    onFootwearChanged: syncJomoGenkanShoes,
    isDailyAllowanceAvailable,
    showHint: message => inspectableInteractions.showHint(message),
  });
  const spatialActionTriggers = new SpatialActionTriggerRuntime({
    playEmote,
    approach: approachFootwearPose,
    setOutdoorFootwear: enabled => playerRuntime.setOutdoorFootwear(enabled),
    isOutdoorFootwear: () => playerRuntime.isOutdoorFootwear(),
    supportsOutdoorFootwear: () => playerRuntime.hasOutdoorFootwear(),
    isDailyAllowanceAvailable,
    acquireMovementLock: () => controller?.acquireMovementLock?.() || null,
    acquireThirdPersonView: acquireVignetteThirdPersonView,
    onSequenceStart: ({ motionId }) => genkanShoeChoreography.prepareForSequence(motionId),
    onFootwearChanged: syncJomoGenkanShoes,
  });
  const worldActionVignettes = new WorldActionVignetteRuntime({
    playEmote,
    showHint: message => inspectableInteractions.showHint(message),
    acquireThirdPersonView: acquireVignetteThirdPersonView,
  });
  everydayAuthVignettes = new EverydayAuthVignetteRuntime({
    startCutscene: cutscene => nativeCutsceneDirector.start(cutscene, {
      beginLoading: signal => loadingScreen.beginCutsceneLoading(signal),
    }),
    canPlay: () => Boolean(
      accountSession.character
      && worldRuntime.ready
      && !worldRuntime.switching
      && !openingSequenceActive
      && !controller?.movementLocked
      && !nativeCutsceneDirector?.active
      && !cutscenePreviewRuntime?.active
      && !cutscenePreviewRuntime?.starting
      && !playModeSession?.pending
      && scriptEventController?.status === "idle"
      && !scriptEvents?.combatRuntime?.encounter
      && !playerRuntime.combat?.encounter
      && !arcadeGames?.active
      && !poolRuntime?.active
      && !forkliftModeRuntime?.driving
      && dialogueControlModes.size === 0,
    ),
    getGameDate: currentServerGameDate,
    getCharacter: () => accountSession.character,
    getWorldId: () => worldRuntime.activeWorld?.id,
    onError: error => {
      if (LOCAL_DEBUG) console.warn("Everyday AUTH vignette skipped:", error);
    },
  });
  const travelTransitions = new TravelTransitions({
    worlds: WORLDS,
    doorInteractions,
    getController: () => controller,
    isSwitchingWorld: () => worldRuntime.switching,
    selectWorld: (...args) => selectWorld(...args),
    persistPlayerLocation,
    vignettes: transitionVignettes,
    onApproachBoundary: destinationWorld => {
      worldLoader?.preparedScenery?.prefetchWorld?.(destinationWorld);
    },
    onTransitionArrived: transition => {
      everydayAuthVignettes?.onTransitionArrived(transition);
    },
    getTransitionRestriction: transition => storyTravelRestriction(transition, accountSession.character),
    authorizeTransition: (transition) => {
      if (!multiplayerRuntime.client) {
        return Promise.reject(
          new Error("This entrance requires a server connection."),
        );
      }
      // WebSocket ordering ensures this exact transform reaches the server
      // before the transition request that consumes it for proximity.
      publishLocalPresence(true);
      return multiplayerRuntime.client.requestTransition(transition);
    },
    commitTransition: (authorization) => {
      if (!multiplayerRuntime.client) {
        return Promise.reject(
          new Error("The multiplayer connection was lost before travel."),
        );
      }
      return multiplayerRuntime.client.commitTransition(authorization);
    },
    onTransitionDenied: ({ message, voiceAsset }) => {
      inspectableInteractions.showHint(message);
      if (voiceAsset) dialogueAudio.playOneShot(voiceAsset);
    },
  });

  const worldHud = new WorldHud(dom);
  const loadingScreen = new LoadingScreen({
    dom,
    getDate: currentServerGameDate,
    worldHud,
    onFinished: focusGameSurface,
  });

  function setLoadingProgress(completed, total) {
    loadingScreen.setProgress(completed, total);
  }

  function advanceLoadingProgress(amount = 1) {
    loadingScreen.advance(amount);
  }

  function setLoadingError(message) {
    loadingScreen.setError(message);
  }

  function beginLoading(world, signal = null, presentation = null) {
    worldEnvironment.abortRollover();
    return loadingScreen.begin(world, signal, presentation);
  }

  async function warmActiveWorldScene(signal = null) {
    if (signal?.aborted || !controller || !scene || scene.isDisposed) return;
    // Sweep 360 degrees around the spawn position while the opaque loading
    // overlay still covers the canvas so newly visible materials compile their
    // WebGL shaders behind the loading screen instead of hitching on first turn.
    const WARMUP_BUDGET_MS = 650;
    const READY_TIMEOUT_MS = 12_000;
    const startedAt = performance.now();
    const syncSky = () => {
      if (state.currentSkybox && !state.currentSkybox.isDisposed()) {
        state.currentSkybox.position.copyFrom(camera.position);
      }
    };
    const runSweep = () => {
      const savedYaw = controller.cameraYaw;
      try {
        for (const offset of [Math.PI * 0.5, Math.PI, Math.PI * 1.5, 0]) {
          if (signal?.aborted || performance.now() - startedAt >= WARMUP_BUDGET_MS) break;
          controller.cameraYaw = savedYaw + offset;
          controller.updateCamera(1);
          syncSky();
          scene.render(false, true);
        }
      } finally {
        controller.cameraYaw = savedYaw;
        controller.updateCamera(1);
        syncSky();
      }
    };
    if (typeof playLoop?.runWarmup === "function") {
      playLoop.runWarmup(runSweep);
    } else {
      runSweep();
    }
    if (signal?.aborted || scene.isDisposed) return;

    // Wait for all world textures, materials, and compiled shaders to be 100%
    // ready before dropping the loading screen so the full world renders on
    // frame 1 instead of only Ryo appearing while textures finish decoding.
    if (typeof scene.whenReadyAsync === "function") {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, READY_TIMEOUT_MS);
        signal?.addEventListener("abort", done, { once: true });
        Promise.resolve(scene.whenReadyAsync(true)).then(done, done);
      });
    }
    if (signal?.aborted || scene.isDisposed) return;

    // Render one complete, ready frame at the spawn camera before revealing.
    const renderReadyFrame = () => {
      controller.updateCamera(1);
      syncSky();
      scene.render(false, true);
    };
    if (typeof playLoop?.runWarmup === "function") {
      playLoop.runWarmup(renderReadyFrame);
    } else {
      renderReadyFrame();
    }
  }

  async function finishLoading(signal = null) {
    await loadingScreen.finish(signal);
  }

  worldEnvironment.start();

  function currentServerGameDate() {
    return worldEnvironment.gameDate();
  }

  function setServerWorldState(worldState, receivedAtMs = Date.now()) {
    worldEnvironment.setServerState(worldState, receivedAtMs);
  }

  function currentServerWallTimeMs() {
    return worldEnvironment.serverWallTimeMs();
  }

  function refreshLoadingDateTime() {
    loadingScreen.refreshDate();
  }

  function setWorldEnvironmentState(world) {
    return worldEnvironment.capture(world);
  }

  function synchronizeWorldTime(options = {}) {
    return worldEnvironment.synchronize(options);
  }

  async function fetchInitialServerWorldState() {
    if (accountSession.character?.playMode === "story") {
      // A connected story session already receives a live personal clock.
      // Re-reading its last database checkpoint during travel would rewind it.
      if (multiplayerRuntime.client?.connected && worldClock.worldState) return;
      const result = await accountSession.request(
        `/api/characters/${accountSession.character.id}/state`,
        { signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(10000)]) },
      );
      if (!result.worldState) throw new Error("The server did not supply your story clock.");
      worldEnvironment.setServerState(result.worldState);
      worldEnvironment.synchronize({ applyScene: false });
      refreshLoadingDateTime();
      return;
    }
    const loaded = await worldEnvironment.fetchInitial({
      timeoutMs: INITIAL_SERVER_CONNECT_TIMEOUT_MS,
    });
    if (loaded) refreshLoadingDateTime();
  }

  function readSavedRunToggle() {
    return playerPersistence.readRunToggle();
  }

  function persistRunToggle(runToggled) {
    playerPersistence.saveRunToggle(runToggled);
  }

  function readDebugForkliftPhysicsTuning() {
    return playerPersistence.readForkliftTuning(
      DEFAULT_FORKLIFT_TUNING_CONTROLS,
    );
  }

  function persistDebugForkliftPhysicsTuning() {
    playerPersistence.saveForkliftTuning({
      centerOfMassHeight: Number(dom.forkliftComHeight.value),
      springRate: Number(dom.forkliftSpringRate.value),
      shockDamping: Number(dom.forkliftShockDamping.value),
      loadInfluence: Number(dom.forkliftLoadInfluence.value),
      tireGrip: Number(dom.forkliftTireGrip.value),
      brakeForce: Number(dom.forkliftBrakeForce.value),
      driveForce: Number(dom.forkliftDriveForce.value),
      steeringResponse: Number(dom.forkliftSteeringResponse.value),
      highSpeedSteering: Number(dom.forkliftHighSpeedSteering.value),
      rollStiffness: Number(dom.forkliftRollStiffness.value),
    });
  }

  function persistPlayerLocation() {
    return worldLifecycle?.persistPlayerLocation() ?? false;
  }

  function signedRenderKey(node) {
    return characterRuntime.signedRenderKey(node);
  }


  async function switchCharacter(character, options = {}) {
    if (accountSession.character?.playMode === "story" && character.id !== "ryo") return false;
    return playerRuntime.switchCharacter(character, options);
  }

  function applyAnimationFrame(amount = 0) {
    playerRuntime.applyAnimationFrame(amount);
  }

  function updateAnimation(deltaSeconds, nextState) {
    playerRuntime.updateAnimation(deltaSeconds, nextState);
  }

  const combatHud = new CombatHud({
    dom,
    getController: () => controller,
    getEncounter: () => scriptEvents.combatRuntime.encounter || playerRuntime.combat?.encounter,
  });
  combatHud.initialize();

  function stateForMovement(movement) {
    return playerRuntime.stateForMovement(movement);
  }

  const simulationRuntime = new PlaySimulationRuntime({
    scene,
    worldRuntime,
    ownsPlayerPresentation: () => nativeStoryRuntime.ownsPlayerPresentation,
    getController: () => controller,
    actorRoot,
    playerRuntime,
    playInput,
    mobileControls,
    nativeActorTag: () => CHARACTER_BY_ID.get(
      playerRuntime.activeCharacterId,
    )?.nativeActorTag,
    // A presentation can change rooms before the rendered host world changes.
    // Do not borrow that room's actor property for the previous world's audio.
    nativeActorStepRecord: ({ area, actorTag }) => (
      actorTag && area === nativeRoomScriptRuntime.activeArea
        ? nativeRoomScriptRuntime.sceneState.associatedRecords.readStepRecord(actorTag)
        : null
    ),
    cinemaSeatInteractions,
    worldSounds,
    forkliftNetwork,
    forkliftModeRuntime,
    forkliftRace,
    forkliftFleet,
    forkliftCargo,
    remoteForkliftSounds,
    travelTransitions,
    spatialActionTriggers,
    stuckMovementDetector,
    recoverPlayerFromVoid,
    persistPlayerLocation,
    stateForMovement,
  });

  function quaternionFromNetworkState(state, yaw = 0, prefix = "") {
    return forkliftAssembly.quaternionFromNetworkState(state, yaw, prefix);
  }

  function chassisTiltFromOrientation(orientation) {
    return forkliftAssembly.chassisTiltFromOrientation(orientation);
  }

  function clearActiveEmote() {
    playerRuntime.clearEmote();
  }

  function playEmote(emote, option, context = null) {
    return playerRuntime.playEmote(emote, option, context);
  }

  function setActiveWorldUi(world) {
    worldHud.setWorld(world);
    selectionMenus.setTravelOpen(false);
  }

  function forkliftModelForId(id, world = worldRuntime.activeWorld) {
    return forkliftAssembly.modelForId(id, world);
  }



  function syncExitControlHint() {
    const forkliftActive = forkliftModeRuntime.driving
      && Boolean(forkliftModeRuntime.rig);
    const cinemaSeated = Boolean(cinemaSeatInteractions.active);
    const phoneActive = Boolean(telephoneInteractions.active);
    const inspectingItem = Boolean(inspectableInteractions.itemInspection?.active);
    dom.forkliftExitControlRow.hidden = !forkliftActive && !cinemaSeated && !phoneActive && !inspectingItem;
    dom.exitControlLabel.textContent = forkliftActive
      ? "Exit Forklift"
      : cinemaSeated
        ? "Stand Up"
        : phoneActive
          ? "Hang Up"
          : inspectingItem
            ? "Put Back"
            : "Exit";
  }

  function syncAnimationMenuAvailability() {
    const character = CHARACTER_BY_ID.get(playerRuntime.activeCharacterId);
    if (!worldRuntime.ready) {
      selectionMenus.setAnimationDisabled(true);
      return;
    }
    if (!supportsPlayableEmotes(character)) {
      selectionMenus.setAnimationDisabled(
        true,
        "Emotes are unavailable for animal avatars",
      );
      return;
    }
    if (cinemaSeatInteractions.active) {
      selectionMenus.setAnimationDisabled(true, "Stand up to select an emote");
      return;
    }
    if (telephoneInteractions.active) {
      selectionMenus.setAnimationDisabled(true, "Hang up the telephone to select an emote");
      return;
    }
    if (inspectableInteractions.itemInspection?.active) {
      selectionMenus.setAnimationDisabled(true, "Put the item back to select an emote");
      return;
    }
    if (forkliftModeRuntime.driving) {
      selectionMenus.setAnimationDisabled(true, "Exit the forklift to select an emote");
      return;
    }
    selectionMenus.setAnimationDisabled(false);
  }

  function syncForkliftMode() {
    const active = (
      forkliftModeRuntime.driving
      && Boolean(forkliftModeRuntime.rig)
    );
    dom.app.classList.toggle("forklift-mode", active);
    dom.movementControlLabel.textContent = active ? "Drive" : "Move";
    dom.runControlKey.textContent = active
      ? [
        generalPreferences.binding("forkliftLower"),
        generalPreferences.binding("forkliftRaise"),
      ].map(formatControlBinding).join("/")
      : formatControlBinding(generalPreferences.binding("run"));
    dom.autoRunControlRow.hidden = false;
    dom.cameraModeControlRow.hidden = false;
    dom.zoomControlRow.hidden = active;
    syncExitControlHint();
    mobileControls.forkLiftInput = 0;

    playerRuntime.setVehicleMode(active, FORKLIFT_DRIVER_HORIZONTAL_OFFSET);

    if (controller) {
      controller.options.inputContext = active ? "forklift" : "exploration";
      controller.keys.clear();
      controller.options.toggleAutoRunKey = "KeyQ";
      controller.options.toggleFirstPersonKey = "KeyR";
      controller.options.firstPersonEnabled = true;
      controller.options.firstPersonCameraBackOffset = active
        ? FORKLIFT_FIRST_PERSON_CAMERA_BACK_OFFSET
        : 0;
      controller.options.resetThirdPersonViewOnFirstPersonExit = active;
      if (active && controller.firstPerson) {
        controller.setFirstPerson(false, { resetThirdPersonView: true });
      }
      controller.autoRun = false;
      controller.collider.ellipsoid.set(
        active ? 0.68 : controller.options.playerRadius,
        active ? 0.95 : controller.options.playerHeight / 2,
        active ? 0.68 : controller.options.playerRadius,
      );
      controller.collider.ellipsoidOffset.set(
        0,
        active ? 0.95 : controller.options.playerHeight / 2,
        0,
      );
    }
    syncControlHints();
    syncAnimationMenuAvailability();
  }

  function updateArcadeAttractScreens(liveGameId = null) {
    return arcadeAssembly.updateAttractScreens(liveGameId);
  }


  function clearActiveWorldRuntime(options) {
    return worldLifecycle.clear(options);
  }

  function loadWorldAssets(world, signal = null) {
    return worldLifecycle.loadAssets(world, signal);
  }

  function initializeLoadedWorld(options) {
    return worldLifecycle.initializeLoadedWorld(options);
  }

  function initializeArcadeGames() {
    controller = playerRuntime.controller;
    arcadeGames = arcadeAssembly.initializeGames();
  }

  async function ensurePlayableCharacterRuntime(world, signal) {
    await playerRuntime.ensureLoaded();
    await playerRuntime.prepareWorld(world, signal);
  }

  function resetPlayerAtActiveWorldSpawn(...args) {
    return worldLifecycle.resetPlayer(...args);
  }

  function syncCombatForActiveWorld() {
    return worldLifecycle.syncCombat();
  }

  function recoverPlayerFromVoid() {
    return worldLifecycle.recoverPlayerFromVoid();
  }

  function selectWorld(world, options = {}) {
    dialogueAudio.stopOneShot();
    return worldRuntime.select(world, options);
  }

  function publishLocalPresence(force = false) {
    return multiplayerRuntime.publishPresence(force);
  }

  function initializeMultiplayer() {
    multiplayerRuntime.initialize();
  }

  function initialize(options = {}) {
    return worldLifecycle.initialize({
      ...options,
      fetchInitialServerWorldState,
    });
  }

  function travelToWorld(worldId) {
    return worldLifecycle.travelToWorld(worldId);
  }
  dom.raceStart.addEventListener("click", () => {
    if (worldRuntime.activeWorld !== WORLDS.ma00race || worldRuntime.switching) return;
    window.requestAnimationFrame(focusGameSurface);
    if (forkliftModeRuntime.driving) {
      if (forkliftModeRuntime.resetForRaceStart()) forkliftRace.start();
      return;
    }
    forkliftModeRuntime.requestRaceEntry({ startRace: true });
    forkliftModeRuntime.tryEnterPendingRaceForklift();
  }, { signal: lifetime.signal });
  dom.raceRestart.addEventListener("click", () => {
    window.requestAnimationFrame(focusGameSurface);
    if (!forkliftModeRuntime.resetForRaceStart()) return;
    forkliftRace.start();
  }, { signal: lifetime.signal });
  dom.raceQuit.addEventListener("click", () => {
    window.requestAnimationFrame(focusGameSurface);
    forkliftRace.abort();
    if (forkliftModeRuntime.driving) forkliftRace.holdVehicleUntilStart();
  }, { signal: lifetime.signal });
  selectionMenus.prepare();
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (inspectableInteractions.itemInspection?.active) {
        event.preventDefault();
        event.stopImmediatePropagation();
        inspectableInteractions.itemInspection.close();
        return;
      }
      if (arcadeGames?.active) {
        event.preventDefault();
        event.stopImmediatePropagation();
        arcadeGames.close();
        return;
      }
      if (arcadeCabinetView?.focusOnly) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const zoomingOut = arcadeCabinetView.setActive(false);
        controller?.setMovementLocked(zoomingOut);
        return;
      }
      selectionMenus.setTravelOpen(false);
      selectionMenus.setAnimationOpen(false);
      selectionMenus.setCharacterOpen(false);
      mobileControls.setChatOpen(false);
    }
    const tag = event.target?.tagName;
    if (
      telephoneInteractions.active
      && !event.repeat
      && !event.ctrlKey
      && !event.metaKey
      && !event.altKey
      && tag !== "INPUT"
      && tag !== "TEXTAREA"
      && tag !== "SELECT"
      && tag !== "BUTTON"
    ) {
      if (telephoneInteractions.handleKeyDown(event)) {
        return;
      }
    }
    if (
      (
        event.code === generalPreferences.binding("cancel")
        || (cinemaSeatInteractions.active && event.code === "Space")
      )
      && !event.repeat
      && !event.ctrlKey
      && !event.metaKey
      && !event.altKey
      && tag !== "INPUT"
      && tag !== "TEXTAREA"
      && tag !== "SELECT"
      && tag !== "BUTTON"
    ) {
      if (cinemaSeatInteractions.exit() || forkliftModeRuntime.exit()) {
        event.preventDefault();
      }
    }
    if (
      event.code === "KeyT"
      && !event.repeat
      && !event.ctrlKey
      && !event.metaKey
      && !event.altKey
      && tag !== "INPUT"
      && tag !== "TEXTAREA"
      && tag !== "SELECT"
      && tag !== "BUTTON"
      && worldRuntime.ready
      && !worldRuntime.switching
      && !controller?.movementLocked
      && !arcadeGames?.active
      && !poolRuntime?.active
      && !forkliftModeRuntime?.driving
      && !nativeCutsceneDirector?.active
      && !cutscenePreviewRuntime?.active
      && playUi.lockOwners.size === 0
      && dialogueControlModes.size === 0
      && scriptEventController?.status === "idle"
      && !playerRuntime.combat?.encounter
    ) {
      const nowDate = currentServerGameDate();
      const timeLabel = nowDate ? formatGameTime(nowDate) : null;
      const result = worldActionVignettes.triggerById("check-watch", {
        hint: timeLabel ? `Watch · ${timeLabel}` : undefined,
      });
      if (result?.played) event.preventDefault();
    }
  }, { signal: lifetime.signal });

  worldLifecycle = new PlayWorldLifecycle({
    worldRuntime,
    worldLoader,
    worldEnvironment,
    sceneState: state,
    scene,
    engine,
    nativeSceneLighting,
    characterAssembly,
    playerRuntime,
    actorRoot,
    getController: () => controller,
    nativeStoryRuntime,
    simulationRuntime,
    multiplayerRuntime,
    accountSession,
    loadingScreen,
    selectionMenus,
    mobileControls,
    collisionDebugger,
    trianglePicker,
    collisionPicker,
    lightDebugger,
    scheduledActors,
    scheduledSceneObjects,
    cinemaSeatInteractions,
    interactionManager,
    dobuitaInteractionProps,
    doorInteractions,
    onPlayerPoseReset: (world, position) => {
      playerRuntime.syncFootwear();
      genkanShoeChoreography.syncFloorShoes(playerRuntime.isOutdoorFootwear(), {
        animateShoeTurn: false,
      });
      spatialActionTriggers.reset(world?.id ?? null, position ?? null);
      travelTransitions.resetBoundary(world?.id ?? null, position ?? null);
    },
    setInteractionMetadata: (...args) => interactionAssembly.setMetadata(...args),
    poolRuntime,
    worldSounds,
    forkliftSounds,
    remoteForkliftSounds,
    forkliftAssembly,
    forkliftRace,
    arcade: {
      getGames: () => arcadeGames,
      attractScreens: arcadeAttractScreens,
      lighting: arcadeLighting,
      cabinetView: arcadeCabinetView,
      audioControls: arcadeAudioControls,
      updateAttractScreens: updateArcadeAttractScreens,
      clearResults: () => arcadeAssembly.clearResults(),
    },
    dom,
    travelTransitions,
    audio: {
      musicControls: explorationMusic,
      ambientDirector,
      dailyMusicCue: explorationMusic,
    },
    setWorldEnvironmentState,
    setActiveWorldUi,
    syncForkliftMode,
    clearActiveEmote,
    persistRunToggle,
    readSavedRunToggle,
    localDebug: LOCAL_DEBUG,
    worlds: WORLDS,
    characterById: CHARACTER_BY_ID,
    vectorFromArray: values => BABYLON.Vector3.FromArray(values),
  });
  multiplayerAdapter = new PlayMultiplayerAdapter({
    worldSounds,
    worlds: WORLDS,
    multiplayerRuntime,
    worldRuntime,
    worldLifecycle,
    playerRuntime,
    actorRoot,
    simulationRuntime,
    networkEmoteIds: NETWORK_EMOTE_IDS,
    forkliftAssembly,
    forkliftChassisPose,
    accountSession,
    nativeStoryRuntime,
    scheduledActorNetworkState,
    remoteForkliftSounds,
    arcadeCoordinator,
    scriptEventController,
    applyWorldState: setServerWorldState,
    synchronizeWorldTime,
    refreshLoadingDateTime,
    onServerContract: (serverContract, character) => {
      contractMonitor.checkWelcome(serverContract, character);
    },
    onKittenCareResult: result => interactionAssembly.kittenCare.handleResult(result),
    vectorFromArray: values => BABYLON.Vector3.FromArray(values),
    arcadeWorldId: WORLDS.arcade.id,
  });

  const worldInteractionDispatcher = interactionAssembly.createDispatcher({
    scripted: {
      accountSession,
      getActorRoot: () => actorRoot,
      getCurrentGameDate: currentServerGameDate,
      getMultiplayerClient: () => multiplayerRuntime.client,
      getPresentationOwned: () => (
        nativeStoryRuntime.presentationActive
        || inspectableInteractions.busy
        || telephoneInteractions.busy
        || spatialActionTriggers.active
      ),
      getWorld: () => worldRuntime.activeWorld,
      nativeDialogueOverlay,
      nativeDialoguePersistence,
      nativeRoomScriptRuntime,
      nativeScriptedEventRuntime,
      readNativeDialogueActorRuntimeValue,
      scheduledActorNetworkState,
      scriptEventController,
      transientNotice,
    },
    dispatcher: {
      arcade: {
        getGames: () => arcadeGames,
        cabinetView: arcadeCabinetView,
        paddleRuntime: paddleReactionRuntime,
        setMovementLocked: locked => controller?.setMovementLocked(locked),
      },
      camera,
      debug: {
        collisionPicker,
        debugPanel,
        enabled: LOCAL_DEBUG,
        lightDebugger,
        showLights: () => dom.showLights.checked,
        trianglePicker,
      },
      forklift: { mode: forkliftModeRuntime, network: forkliftNetwork },
      getActorPosition: () => actorRoot.position,
      getReady: () => worldRuntime.ready,
      getWorld: () => worldRuntime.activeWorld,
      openPoolChooser,
      playUi,
      poolRuntime,
      scene,
      travelTransitions,
      worldActionVignettes,
      worldMapLayerState,
      storyObjects: nativeStoryRuntime.storyObjects,
    },
  });
  debugPanel.initialize(
    readDebugForkliftPhysicsTuning(),
    playerPersistence.readDebugRunSpeed(),
    playerPersistence.readDebugNpcWalkSpeed(),
  );
  // Activate preference callbacks only after their player and vehicle owners exist.
  const unsubscribeGeneralPreferences =
    generalPreferences.subscribe(applyGeneralPreferences);
  applyGeneralPreferences();

  function disposeRuntime() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("pagehide", handlePageUnload);
    window.removeEventListener("beforeunload", handlePageUnload);
    viteReloadGuard.dispose();
    lifetime.abort();
    cutscenePreviewRuntime?.cancel("disposed");
    accountSession.connectionStatus.stop();
    // Controller reset temporarily clears the run toggle while a world is
    // loading. The user's actual choice is saved immediately when toggled, so
    // never let a refresh during that transient state overwrite it.
    if (worldRuntime.ready) {
      persistRunToggle(
        forkliftModeRuntime.driving
          && forkliftModeRuntime.runToggleBefore !== null
          ? forkliftModeRuntime.runToggleBefore
          : controller?.runToggled,
      );
    }
    persistPlayerLocation();
    worldRuntime.cancel();
    worldInteractionDispatcher.dispose();
    interfaceRuntime.dispose();
    multiplayerRuntime.dispose();
    forkliftCargo.clearWorld();
    forkliftModeRuntime.disposeWorld();
    playerRuntime.dispose();
    poolRuntime.dispose();
    poolSounds.dispose();
    worldSounds.reset({ stopPersistent: true });
    forkliftSounds.reset();
    remoteForkliftSounds.dispose();
    mobileControls.dispose();
    forkliftEffects.dispose();
    loadingScreen.dispose();
    nativeCutsceneDirector.dispose();
    window.clearInterval(cassetteSeekTimer);
    cassettePlayer.dispose();
    musicControls.dispose();
    audioRuntime.disposeActivation();
    ambientDirector.dispose();
    audioSettingsControls.dispose();
    unsubscribeDynamicResolutionPreference();
    unsubscribeGeneralPreferences();
    arcadeAudioControls.dispose();
    arcadeAssembly.disposeActivation();
    dialogueAudioControls.dispose();
    dialogueAudio.dispose();
    nativeDialogueOverlay.dispose();
    scriptEventController.reset("disposed");
    scriptEventDialoguePresenter.dispose();
    transientNotice.dispose();
    window.removeEventListener(
      "keydown",
      handleDialogueControlKeyDown,
      true,
    );
    window.removeEventListener("keydown", handleNativeEventControlKey, true);
    window.removeEventListener("keyup", handleNativeEventControlKey, true);
    dialogueControlModes.clear();
    document.body.classList.remove("dialogue-active");
    document.body.classList.remove("cutscene-active");
    worldEnvironment.dispose();
    // Dispose menu scene, Havok physics plugin, Babylon scene, engine, and
    // explicitly release the WebGL2 context LAST so no subsystem touches them.
    sceneRuntime.dispose();
  }

  const presentationRuntime = new PlayPresentationRuntime({
    story: {
      runtime: nativeStoryRuntime,
      animation,
      scriptedEvents: nativeScriptedEventRuntime,
      playerMotion: nativePlayerScriptedMotionRuntime,
      dialogueOverlay: nativeDialogueOverlay,
      roomScripts: nativeRoomScriptRuntime,
      eventController: scriptEventController,
      cutsceneDirector: nativeCutsceneDirector,
      talkCamera: talkCameraDirector,
    },
    world: {
      runtime: worldRuntime,
      scene,
      sceneState: state,
      scheduledActors,
      scheduledSceneObjects,
      interactions: interactionManager,
      travelTransitions,
      spatialActionTriggers,
    },
    player: {
      getController: () => controller,
      actorRoot,
      runtime: playerRuntime,
      simulation: simulationRuntime,
      updateAnimation,
      persistRunToggle,
      publishPresence: () => publishLocalPresence(),
    },
    forklifts: {
      network: forkliftNetwork,
      cargo: forkliftCargo,
      mode: forkliftModeRuntime,
      effects: forkliftEffects,
      race: forkliftRace,
      maximumLift: forkliftAssembly.maximumLift,
    },
    arcade: {
      performance: arcadePerformance,
      worldId: WORLDS.arcade.id,
      attractScreens: arcadeAttractScreens,
      lighting: arcadeLighting,
      debugPanel,
      cabinetView: arcadeCabinetView,
      getGames: () => arcadeGames,
      updateResults: () => arcadeAssembly.updateResults(),
    },
    poolRuntime,
    multiplayerRuntime,
    dom,
    transientNotice,
    toDegrees: radians => BABYLON.Angle.FromRadians(radians).degrees(),
  });

  function updateRenderFrame(timing) {
    presentationRuntime.update(timing);
    sceneRuntime.enhancedLighting?.updateFrame();
    genkanShoeChoreography?.update(timing.deltaSeconds);
    if (reviewControls && performance.now() - lastReviewClockUpdate >= 100) {
      lastReviewClockUpdate = performance.now();
      updateCutsceneReviewTransport(reviewControls.readTransport());
    }
  }

  playLoop = new PlayLoopRuntime({
    engine,
    scene,
    canvas: dom.canvas,
    fixedUpdate: timing => simulationRuntime.update(timing),
    fixedPostUpdate: () => forkliftModeRuntime.capturePhysicsPose(),
    frameUpdate: updateRenderFrame,
    render: () => scene.render(),
    shouldRender: () => worldRuntime.ready && loadingScreen.canRender,
    dispose: disposeRuntime,
    shouldAdaptResolution: () => worldRuntime.ready,
    adaptiveResolutionEnabled:
      graphicsPreferences.getState().dynamicResolution,
    maximumRenderPixelRatio: renderPixelRatioCap(
      graphicsPreferences.getState().renderResolution,
    ),
  });
  const unsubscribeDynamicResolutionPreference = graphicsPreferences.subscribe(
    ({ dynamicResolution, renderResolution, graphicsMode }) => {
      playLoop.setMaximumRenderPixelRatio(
        renderPixelRatioCap(renderResolution),
      );
      playLoop.setAdaptiveResolutionEnabled(dynamicResolution);
      playerRuntime.controller?.setFirstPersonMinPitch(
        graphicsMode === "enhanced" ? ENHANCED_FIRST_PERSON_MIN_PITCH : null,
      );
    },
  );
  let playRuntimeStarted = false;
  const forkliftPhysicsReady = ensureForkliftPhysics(scene).then(() => {
    if (!scene.isDisposed) scene.physicsEnabled = false;
  });
  // Register unload cleanup immediately (before the title/character-select
  // flow completes) so reloading from menus or mid-game always releases WebGL2,
  // MenuBackgroundScene, Havok WASM, and Rapier WASM cleanly.
  window.addEventListener("pagehide", handlePageUnload);
  window.addEventListener("beforeunload", handlePageUnload);

  function disposeMenuBackground() {
    sceneRuntime.disposeMenuBackground();
  }

  function startPlayRuntime() {
    if (playRuntimeStarted) return;
    playRuntimeStarted = true;
    playLoop.start();
  }

  cutscenePreviewRuntime = new CutscenePreviewRuntime({
    getCutscene: id => reviewCutscenes?.find(cutscene => cutscene.id === id) ?? availableCutscene(id),
    getWorld: worldId => WORLDS[worldId],
    getActiveWorld: () => worldRuntime.activeWorld,
    getController: () => controller,
    selectWorld,
    cancelWorld: () => worldRuntime.cancel(),
    initializeWorld: initialize,
    ensureCharacter: ensureCutscenePreviewCharacter,
    captureGameplay: () => worldLifecycle.capturePlayerReturnState(),
    restoreGameplay: (snapshot, options) => worldLifecycle.restorePlayerReturnState(snapshot, options),
    showRecoveryError: setLoadingError,
    startDirector: (cutscene, options) => nativeCutsceneDirector.start(cutscene, {
      beginLoading: signal => loadingScreen.beginCutsceneLoading(signal),
      ...options,
    }),
    startAuthored: (cutscene, options) => {
      // Some staging commands wait for a motion to finish. The frame loop
      // must already be running before we can reveal their first posed frame.
      loadingScreen.prepareReveal();
      return storyCutsceneReview.start(cutscene, options);
    },
    stopDirector: reason => nativeCutsceneDirector.stop(reason),
    endDirector: reason => nativeCutsceneDirector.end(reason),
    dialoguePersistence: nativeDialoguePersistence,
    physicsReady: forkliftPhysicsReady,
    startPlayRuntime,
    disposeMenuBackground,
    setStarting: setCutsceneStarting,
    beginLoading,
    finishLoading,
    showNotice: text => transientNotice.show(text),
  });

  playModeSession = new PlayModeSession({
    account: accountSession,
    signal: lifetime.signal,
    canSwitch: () => worldRuntime.ready && !worldRuntime.switching && !openingSequenceActive
      && !controller?.movementLocked && !forkliftModeRuntime.driving
      && !arcadeGames?.active && !poolRuntime.active
      && !cutscenePreviewRuntime.active && !cutscenePreviewRuntime.starting
      && !cutscenePreviewRuntime.gameplayPreview && dialogueControlModes.size === 0,
    saveDialogue: () => nativeDialoguePersistence.save(),
    beforeReload: () => teardownForReload(),
    lock: () => playUi.openModal("play-mode"),
    unlock: () => playUi.closeModal("play-mode"),
    onState: update => selectionMenus.setPlayModeState(update),
  });

  return {
    async start() {
      try {
        const reviewPage = ["/story-review", "/story-review/", "/story-review/index.html"].includes(window.location.pathname)
          || (import.meta.env.DEV && new URLSearchParams(window.location.search).get("cutscenes") === "1");
        if (reviewPage) {
          const [{ createStoryCutsceneReviewCatalog }, { StoryCutsceneReviewRuntime }, { default: voiceLines }] = await Promise.all([
            import("./cutscenes/StoryCutsceneReviewCatalog.js"),
            import("./cutscenes/StoryCutsceneReviewRuntime.js"),
            import("./cutscenes/story-cutscene-review-lines.generated.json"),
          ]);
          reviewCutscenes = createStoryCutsceneReviewCatalog();
          storyCutsceneReview = new StoryCutsceneReviewRuntime({
            presentation: scriptEvents.presentation,
            dialogue: scriptEvents.dialoguePresenter,
            getStage: () => scriptEvents.sceneStagingRuntime.active,
            voiceLines,
            setActive: setCutscenePresentationActive,
            setMusicPaused: paused => musicControls.setPlaybackPaused(paused),
            cover: signal => loadingScreen.cover(signal),
          });
        }
        await Promise.all([
          accountSession.start({
            reviewCutscenes,
            previewCutscene: async cutsceneId => {
              const entry = reviewCutscenes?.find(cutscene => cutscene.id === cutsceneId);
              const hour = entry?.review?.gameHour;
              const previous = worldClock.worldState;
              if (Number.isFinite(hour)) {
                worldEnvironment.setServerState({ gameTimeMs: Date.UTC(1986, 11, 3) + hour * 3_600_000, paused: true });
                synchronizeWorldTime();
              }
              if (entry) {
                const player = entry.review?.kind === "authored" ? storyCutsceneReview : nativeCutsceneDirector;
                reviewControls = {
                  id: entry.id,
                  label: entry.label,
                  reviewNumber: entry.reviewNumber,
                  readTransport: () => player.transportState(),
                  setPaused: paused => player.setPaused(paused),
                  captureCue: () => player.captureReviewCue?.(),
                  jumpTo: async (positionMs, cue) => {
                    const state = player.transportState();
                    if (!state.active || state.seeking || !state.canPause) return false;
                    if (!state.paused && !player.setPaused(true)) return false;
                    const seconds = positionMs / 1000;
                    if (player.seekToReviewTime) return player.seekToReviewTime(seconds, cue);
                    const delta = seconds - player.transportState().elapsedSeconds;
                    return Math.abs(delta) < 1 / 30 || await player.seekBySeconds(delta);
                  },
                  seek: seconds => void Promise.resolve()
                    .then(() => player.seekBySeconds(seconds))
                    .catch(error => transientNotice.show(error.message || "That frame could not be reached.")),
                  exit: () => skipCutscene(),
                };
                lastReviewClockUpdate = -Infinity;
                setCutsceneReviewSession(reviewControls);
              }
              try { await cutscenePreviewRuntime.playFromMenu(cutsceneId, { reviewTransport: Boolean(entry) }); }
              finally {
                if (entry) {
                  reviewControls = null;
                  setCutsceneReviewSession(null);
                }
                if (Number.isFinite(hour)) {
                  worldEnvironment.setServerState(previous);
                  synchronizeWorldTime();
                }
              }
            },
          }),
          forkliftPhysicsReady,
        ]);
      } catch (error) {
        disposeMenuBackground();
        throw error;
      }
      disposeMenuBackground();
      if (disposed) return;
      selectionMenus.setPlayModeState({
        playMode: accountSession.character.playMode,
        modeBusy: false, modeError: null,
      });
      startPlayRuntime();
      const chosenFreeRoamWorldId = accountSession.character?.playMode !== "story"
        ? accountSession.character?.selectedDestinationWorldId || null
        : null;
      const chosenFreeRoamWorld = chosenFreeRoamWorldId
        ? WORLDS[chosenFreeRoamWorldId] || null
        : null;
      openingSequenceActive = needsNewCharacterOpening(accountSession.character);
      if (openingSequenceActive) {
        await playNewCharacterOpening({
          character: accountSession.character,
          playCutscene: id => cutscenePreviewRuntime.playFromMenu(id),
          signal: lifetime.signal,
        });
        lifetime.signal.throwIfAborted();
        const result = await accountSession.request(
          `/api/characters/${accountSession.character.id}/opening-complete`, {
          method: "POST",
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(10000)]),
          body: JSON.stringify({ revision: accountSession.character.modeRevision }),
        });
        accountSession.applyWelcome(result.character);
        await initialize({
          initialWorldOverride: accountSession.character.playMode === "story"
            ? null
            : chosenFreeRoamWorld,
          initialNativeArrival: accountSession.character.playMode === "story"
            ? NEW_CHARACTER_OPENING_ARRIVAL.nativeArrival : null,
        });
        lifetime.signal.throwIfAborted();
        // Connect only after reaching the playable world. Cinematic positions
        // and Ryo's temporary avatar must never become multiplayer presence.
        initializeMultiplayer();
        openingSequenceActive = false;
      } else {
        initializeMultiplayer();
        await initialize({
          initialWorldOverride: chosenFreeRoamWorld,
        });
      }
    },

    showStartupError(error) {
      console.error(error);
      setLoadingError(
        "The game couldn’t be started.\nPlease refresh and try again.",
      );
    },

    dispose() {
      teardownForReload();
    },
  };
}

export class PlayApplication {
  constructor() {
    this.runtime = null;
    this.startPromise = null;
    this.disposed = false;
  }

  start() {
    if (this.disposed) return Promise.reject(new Error("Application is disposed"));
    // Deferring construction keeps import side effects out of application setup
    // and routes synchronous setup errors through the same startup error path.
    this.startPromise ??= Promise.resolve().then(() => {
      if (this.disposed) return;
      this.runtime = createPlayRuntime();
      return this.runtime.start();
    });
    return this.startPromise;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.runtime?.dispose();
  }

  showStartupError(error) {
    if (this.runtime) this.runtime.showStartupError(error);
    else console.error("The game couldn’t be initialized.", error);
  }
}
