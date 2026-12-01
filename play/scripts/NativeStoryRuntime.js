export class NativeStoryRuntime {
  constructor({
    dialoguePersistence,
    dialogueOverlay,
    dialogueFaces,
    roomScripts,
    scriptedEvents,
    automaticEvents,
    eventController,
    cutscenes,
    sceneResources,
    mapClipState,
    mapRenderPreparation,
    mapLayerState,
    sceneLighting,
    composeRoomScene,
    getRoomComposition,
    getGameDate,
    getGameplayState,
    getActivityRunner,
    sendDiagnostic,
    isStartupPresentationActive = () => false,
    updateReview = () => {},
    storyRegions = null,
    storyObjects = null,
    talkCameraDirector = null,
  }) {
    this.dialoguePersistence = dialoguePersistence;
    this.dialogueOverlay = dialogueOverlay;
    this.dialogueFaces = dialogueFaces;
    this.roomScripts = roomScripts;
    this.scriptedEvents = scriptedEvents;
    this.automaticEvents = automaticEvents;
    this.eventController = eventController;
    this.cutscenes = cutscenes;
    this.sceneResources = sceneResources;
    this.mapClipState = mapClipState;
    this.mapRenderPreparation = mapRenderPreparation;
    this.mapLayerState = mapLayerState;
    this.sceneLighting = sceneLighting;
    this.composeRoomScene = composeRoomScene;
    this.getRoomComposition = getRoomComposition;
    this.getGameDate = getGameDate;
    this.getGameplayState = getGameplayState;
    this.getActivityRunner = getActivityRunner;
    this.sendDiagnostic = sendDiagnostic;
    this.isStartupPresentationActive = isStartupPresentationActive;
    this.updateReview = updateReview;
    this.storyRegions = storyRegions;
    this.storyObjects = storyObjects;
    this.talkCameraDirector = talkCameraDirector;
    this.diagnosticElapsed = 0;
  }

  get ownsPlayerPresentation() {
    return Boolean(this.isStartupPresentationActive() || this.cutscenes.ownsPlayerPresentation
      || this.eventController.ownsPlayerPresentation);
  }

  get presentationActive() {
    return Boolean(this.isStartupPresentationActive()
      || this.eventController.ownsPlayerPresentation
      || this.cutscenes.active || this.getActivityRunner()?.active);
  }

  activateWorld(world, meshes, signal, { nativeArrival = null } = {}) {
    this.roomScripts.activateArea(world.nativeArea);
    if (nativeArrival) this.roomScripts.applyArrival(nativeArrival);
    const composition = this.getRoomComposition();
    this.composeRoomScene(this.roomScripts.sceneState, composition);
    for (const resource of composition.resources) {
      this.sceneResources.register(resource);
    }
    this.mapLayerState.load(world, meshes, this.getGameDate());
    this.roomScripts.sceneState.configureNativeOperation0120Records(
      this.mapClipState.load(world, meshes),
    );
    this.mapRenderPreparation.load(world, meshes);
    this.storyObjects?.load(world.nativeArea, meshes);
    return this.sceneLighting.create(world, { signal });
  }

  clearWorld(world) {
    this.talkCameraDirector?.dispose();
    this.cutscenes.stop("world-change");
    this.dialogueOverlay.stop("world-change");
    this.automaticEvents.leaveArea();
    this.storyRegions?.reset();
    this.eventController.reset("world-change");
    this.storyObjects?.clear();
    this.scriptedEvents.cancel("world-change");
    this.scriptedEvents.resetRoomControllers();
    this.roomScripts.deactivateArea();
    this.mapClipState.clear();
    this.mapRenderPreparation.clear();
    this.sceneResources.clear();
    this.cutscenes.clearWorld(world.id);
  }

  updateOverlay(nowMs) {
    this.dialogueOverlay.update(nowMs);
  }

  updateEventController(deltaSeconds) {
    this.eventController.update(deltaSeconds);
    this.updateReview(deltaSeconds);
  }

  updateFaces(deltaSeconds) {
    this.dialogueFaces.update(deltaSeconds);
  }

  updateCutscenes(deltaSeconds) { this.cutscenes.update(deltaSeconds); }
  updateScriptedEvents(deltaSeconds) { this.scriptedEvents.update(deltaSeconds); }

  updateAutomatic({ world, enabled, roomRunning = enabled, playerPosition, playerYaw, deltaSeconds }) {
    // An owned tableau may temporarily expose a recess. Reapply durable
    // presentation after cleanup, never over an in-flight preview.
    if (!this.presentationActive) this.storyObjects?.update();
    const startupActive = this.isStartupPresentationActive();
    this.storyRegions?.update({
      area: world.nativeArea, worldId: world.id, playerPosition, playerYaw, deltaSeconds,
      enabled: enabled && !startupActive, roomRunning: roomRunning && !startupActive,
    });
    const gameplayState = this.getGameplayState();
    this.automaticEvents.update({
      area: world.nativeArea,
      enabled: enabled && !this.isStartupPresentationActive() && Boolean(gameplayState),
      context: {
        nativeContext: {
          dialogueState: gameplayState?.dialogueState,
          nativePersistentScriptBitState:
            gameplayState?.persistentScriptBitState,
          gameDate: this.getGameDate(),
          playerPosition,
          playerYaw,
        },
      },
    });
  }

  updateDiagnostics(wallDeltaSeconds, snapshot) {
    if (!this.getActivityRunner()?.active) {
      this.diagnosticElapsed = 0;
      return;
    }
    this.diagnosticElapsed += wallDeltaSeconds;
    if (this.diagnosticElapsed < 1) return;
    this.diagnosticElapsed = 0;
    this.sendDiagnostic(snapshot());
  }

  resetAfterDisconnect() {
    this.talkCameraDirector?.endStandalone();
    this.storyRegions?.reset();
    this.dialogueOverlay.stop("disconnect");
    this.eventController.reset("disconnect");
    this.dialoguePersistence.clear();
  }

  applyDialogueState(state) {
    if (state) this.dialoguePersistence.hydrate(state);
    else this.dialoguePersistence.clear();
  }

  applyScriptSettlement(state) {
    if (!state?.nativeDialogue) return false;
    try {
      return this.dialoguePersistence.acceptServerSnapshot(state.nativeDialogue);
    } catch (error) {
      // Never continue story decisions from a malformed/ambiguous receipt.
      // A fresh welcome loads the durable snapshot even if the reply was lost.
      this.eventController.reset("invalid-story-settlement");
      this.dialoguePersistence.clear();
      console.error("Story settlement could not be applied; reconnect required:", error);
      return false;
    }
  }

  dispose() {
    this.talkCameraDirector?.dispose();
    this.cutscenes.dispose();
    this.dialogueOverlay.dispose();
    this.eventController.reset("disposed");
    this.storyObjects?.clear();
    this.dialoguePersistence.clear();
  }
}
