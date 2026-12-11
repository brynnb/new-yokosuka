export class PlayPresentationRuntime {
  constructor({
    story,
    world,
    player,
    forklifts,
    arcade,
    poolRuntime,
    multiplayerRuntime,
    dom,
    transientNotice,
    toDegrees,
    now = performance.now.bind(performance),
  }) {
    this.story = story;
    this.world = world;
    this.player = player;
    this.forklifts = forklifts;
    this.arcade = arcade;
    this.poolRuntime = poolRuntime;
    this.multiplayerRuntime = multiplayerRuntime;
    this.dom = dom;
    this.transientNotice = transientNotice;
    this.toDegrees = toDegrees;
    this.now = now;
  }

  diagnosticSnapshot() {
    const { story } = this;
    const activeMotion = story.animation.activeOneShot;
    return {
      payload: {
        native: story.scriptedEvents.diagnosticSnapshot(),
        animation: activeMotion ? {
          clipState: activeMotion.clipState,
          playbackRevision: activeMotion.playbackRevision,
          endNotified: activeMotion.endNotified,
          tick: story.animation.tick,
          accumulator: story.animation.accumulator,
        } : null,
        motionStatus: story.playerMotion.readMotionStatus({
          actorCode: "AKIR",
        }) ?? null,
        dialogue: {
          active: story.dialogueOverlay.active,
          status: story.dialogueOverlay.interaction?.status ?? null,
        },
        operation0050Active: Boolean(
          story.roomScripts.sceneState.readNativeOperation0050Activity(),
        ),
      },
      runId: story.eventController.active?.runId ?? null,
    };
  }

  update({
    deltaSeconds,
    wallDeltaSeconds,
    animationDeltaSeconds,
    gameplayDeltaSeconds = deltaSeconds,
    fixedStepAlpha,
  }) {
    const {
      story,
      world,
      player,
      forklifts,
      arcade,
    } = this;

    story.runtime.updateOverlay(this.now());
    this.poolRuntime.update(deltaSeconds);
    story.runtime.updateEventController(deltaSeconds);
    story.runtime.updateDiagnostics(
      wallDeltaSeconds,
      () => this.diagnosticSnapshot(),
    );

    const performanceChange = arcade.performance.observeFrame(
      wallDeltaSeconds,
      {
        active: world.runtime.ready
          && world.runtime.activeWorld.id === arcade.worldId,
      },
    );
    if (performanceChange) {
      arcade.attractScreens.setPerformanceVideosEnabled(
        performanceChange.videosEnabled,
      );
      arcade.lighting.setPerformanceLightsEnabled(
        performanceChange.lightsEnabled,
      );
    }
    arcade.debugPanel.updateArcadePerformance(
      arcade.performance.getDebugState(),
      arcade.attractScreens.getDebugState(),
    );
    this.multiplayerRuntime.remotePlayers?.update(deltaSeconds);

    const controller = player.getController();
    if (world.runtime.ready && controller) {
      if (!story.runtime.ownsPlayerPresentation) {
        forklifts.network.updatePresentation(animationDeltaSeconds);
      }
      world.scheduledActors.update(animationDeltaSeconds);
      story.runtime.updateFaces(animationDeltaSeconds);
      world.scheduledSceneObjects.update(animationDeltaSeconds);
      if (!story.runtime.ownsPlayerPresentation) {
        forklifts.cargo.physics?.updatePresentation(deltaSeconds, {
          fleet: forklifts.network.fleet,
          modeRuntime: forklifts.mode,
          remotePlayers: this.multiplayerRuntime.remotePlayers,
        });
      }
      forklifts.mode.applyPresentation(fixedStepAlpha);
      // ACAM owns the camera during AUTH presentation. The gameplay camera
      // runs at render frequency, so allowing both owners would replace the
      // authored view between native 30 Hz presentation frames.
      if (
        !this.poolRuntime.active
        && !world.runtime.activeWorld.cutsceneOnly
        && !story.runtime.ownsPlayerPresentation
        && !story.talkCamera?.ownsPlayerCamera
        && !world.interactions?.inspectables?.ownsPlayerCamera
      ) {
        const combatFraming = player.runtime.combat?.updateCameraFraming?.(
          controller,
          deltaSeconds,
        ) || null;
        controller.updateCamera(deltaSeconds, combatFraming);
      }
      story.talkCamera?.update();
      story.runtime.updateCutscenes(deltaSeconds);
      arcade.debugPanel.updateCutsceneTransport(
        story.cutsceneDirector.transportState(),
      );
      story.runtime.updateScriptedEvents(deltaSeconds);
      // Geometry can be ready before travel / avatar arrival has finished.
      const roomRunning = !world.runtime.activeWorld.cutsceneOnly
        && !world.runtime.switching && !player.runtime.characterSwitching;
      story.runtime.updateAutomatic({
        world: world.runtime.activeWorld,
        roomRunning,
        // Door travel and footwear-threshold staging own the player's pose;
        // a region scene must not take over mid-transition or mid-shoe-swap.
        enabled: (
          roomRunning
          && !world.travelTransitions.pending
          && !world.spatialActionTriggers?.active
          && !story.scriptedEvents.busy
        ),
        playerPosition: player.actorRoot.position,
        playerYaw: player.actorRoot.rotation.y,
        deltaSeconds: gameplayDeltaSeconds,
      });

      const movement = player.simulation.lastMovement;
      const vehicleActive = player.simulation.vehicleActive;
      if (movement) {
        this.updatePlayerPresentation({
          movement,
          vehicleActive,
          controller,
          wallDeltaSeconds,
          animationDeltaSeconds,
        });
      } else if (world.travelTransitions.pending) {
        // A cinematic owner suppresses the gameplay movement snapshot. An
        // already accepted door still has to finish its animation and travel.
        this.updateInteractiveTravel(wallDeltaSeconds);
      }
    }

    if (world.sceneState.currentSkybox && world.scene.activeCamera) {
      world.sceneState.currentSkybox.position.copyFrom(
        world.scene.activeCamera.position,
      );
    }
    arcade.cabinetView.updateTransition(
      () => player.getController()?.setMovementLocked(false),
    );
    arcade.cabinetView.updateScreen(arcade.getGames());
    arcade.updateResults?.();
  }

  updateInteractiveTravel(deltaSeconds) {
    this.world.interactions.update(deltaSeconds);
    this.world.travelTransitions.finishDoor();
  }

  updatePlayerPresentation({
    movement,
    vehicleActive,
    controller,
    wallDeltaSeconds,
    animationDeltaSeconds,
  }) {
    const { story, world, player, forklifts, arcade, dom } = this;
    if (!vehicleActive) {
      player.runtime.combat?.updateAnimation(animationDeltaSeconds);
    }
    if (vehicleActive && forklifts.mode.lastPhysicsMovement) {
      forklifts.effects.updateTireMarks(forklifts.mode.lastPhysicsMovement);
    } else {
      forklifts.effects.endTireMarks();
    }
    if (!story.runtime.ownsPlayerPresentation) {
      // Actor presentation owns visibility as well as motion. First-person
      // upkeep must not re-enable an avatar hidden by the current cinematic,
      // nor re-hide Ryo while the standalone Talk Camera Director reveals him
      // for an over-the-shoulder or reverse dialogue shot.
      if (
        !story.talkCamera?.ownsPlayerCamera
        && !world.interactions?.inspectables?.ownsPlayerCamera
        && player.runtime.modelRoot?.isEnabled() === movement.firstPerson
      ) {
        player.runtime.setModelVisible(!movement.firstPerson);
      }
      const playerAnimationDt = player.runtime.combat?.hitstopActive
        ? 0
        : animationDeltaSeconds;
      player.updateAnimation(
        playerAnimationDt,
        player.simulation.lastAnimationState,
      );
      player.runtime.updateSecondaryMotion(animationDeltaSeconds);
    }
    this.updateInteractiveTravel(wallDeltaSeconds);
    arcade.lighting.update(
      animationDeltaSeconds,
      world.runtime.activeWorld.id,
    );
    forklifts.race.updateHud();

    const hudCache = this._hudCache || (this._hudCache = {});
    const seatedTipped = Boolean(
      vehicleActive && forklifts.mode.chassisState.tipped,
    );
    let nearbyTippedParked = false;
    if (!vehicleActive && forklifts.network?.fleet && forklifts.mode?.needsRighting) {
      const px = player.actorRoot?.position?.x;
      const pz = player.actorRoot?.position?.z;
      if (Number.isFinite(px) && Number.isFinite(pz)) {
        for (const entry of forklifts.network.fleet.values()) {
          if (
            !entry?.root?.isEnabled?.()
            || entry.righting
            || forklifts.network.availableForLocalEntry?.(entry) === false
            || !forklifts.mode.needsRighting(entry)
          ) {
            continue;
          }
          const pos = entry.root.getAbsolutePosition?.() || entry.root.position;
          if (pos && Math.hypot(px - pos.x, pz - pos.z) <= 5) {
            nearbyTippedParked = true;
            break;
          }
        }
      }
    }
    const showForkliftTipHint = seatedTipped || nearbyTippedParked;
    const tipHintText = seatedTipped
      ? "Forklift tipped over — exit, then click it to upright."
      : "Forklift tipped over — click it to upright.";
    const tipHidden = !showForkliftTipHint;
    if (hudCache.tipHidden !== tipHidden) {
      hudCache.tipHidden = tipHidden;
      dom.forkliftTipHint.hidden = tipHidden;
    }
    if (showForkliftTipHint && hudCache.tipHintText !== tipHintText) {
      hudCache.tipHintText = tipHintText;
      dom.forkliftTipHint.textContent = tipHintText;
    }
    const noticeHidden = showForkliftTipHint || !this.transientNotice.active;
    if (hudCache.noticeHidden !== noticeHidden) {
      hudCache.noticeHidden = noticeHidden;
      dom.transientNotice.hidden = noticeHidden;
    }
    const stuckHidden = (
      showForkliftTipHint
      || this.transientNotice.active
      || !player.simulation.stuckHintVisible
    );
    if (hudCache.stuckHidden !== stuckHidden) {
      hudCache.stuckHidden = stuckHidden;
      dom.stuckHint.hidden = stuckHidden;
    }
    if (hudCache.noClip !== movement.noClip) {
      hudCache.noClip = movement.noClip;
      dom.noClipState.textContent = movement.noClip
        ? "No-clip on · E up / C down"
        : "No-clip off";
      dom.noClipState.classList.toggle("active", movement.noClip);
      dom.mobileStuckButton.classList.toggle("active", movement.noClip);
      dom.mobileStuckButton.setAttribute("aria-pressed", String(movement.noClip));
    }
    const runText = vehicleActive
      ? `Lift ${Math.round(
        forklifts.mode.state.lift / forklifts.maximumLift * 100,
      )}%`
      : movement.runToggled
        ? "Run on"
        : "Run off";
    const runActive = vehicleActive ? forklifts.mode.state.lift > 0 : movement.runToggled;
    if (hudCache.runText !== runText || hudCache.runActive !== runActive) {
      hudCache.runText = runText;
      hudCache.runActive = runActive;
      dom.runState.textContent = runText;
      dom.runState.classList.toggle("active", runActive);
    }
    // Controller resets intentionally clear transient movement state while a
    // world is loading. Preserve the user's saved preference until restore.
    player.persistRunToggle(
      vehicleActive && forklifts.mode.runToggleBefore !== null
        ? forklifts.mode.runToggleBefore
        : movement.runToggled,
    );
    const autoRunText = vehicleActive
      ? movement.autoRun ? "Auto-drive on" : "Auto-drive off"
      : movement.autoRun ? "Auto-run on" : "Auto-run off";
    if (hudCache.autoRunText !== autoRunText || hudCache.autoRun !== movement.autoRun) {
      hudCache.autoRunText = autoRunText;
      hudCache.autoRun = movement.autoRun;
      dom.autoRunState.textContent = autoRunText;
      dom.autoRunState.classList.toggle("active", movement.autoRun);
    }
    const coordsText = `${player.actorRoot.position.x.toFixed(2)}, ${player.actorRoot.position.y.toFixed(2)}, ${player.actorRoot.position.z.toFixed(2)}`;
    if (hudCache.coordsText !== coordsText) {
      hudCache.coordsText = coordsText;
      dom.worldCoordinates.textContent = coordsText;
    }
    const facingText = `${this.toDegrees(player.actorRoot.rotation.y).toFixed(2)}°`;
    if (hudCache.facingText !== facingText) {
      hudCache.facingText = facingText;
      dom.worldFacing.textContent = facingText;
    }
    const aYaw = player.actorRoot.rotation.y.toFixed(6);
    const cYaw = controller.cameraYaw.toFixed(6);
    const cPitch = controller.cameraPitch.toFixed(6);
    const cDist = controller.cameraDistance.toFixed(6);
    const fp = controller.firstPerson;
    const poseKey = `${aYaw}|${cYaw}|${cPitch}|${cDist}|${fp ? 1 : 0}`;
    if (hudCache.poseKey !== poseKey) {
      hudCache.poseKey = poseKey;
      dom.worldFacing.dataset.pose = `{"actorYaw":${Number(aYaw)},"cameraYaw":${Number(cYaw)},"cameraPitch":${Number(cPitch)},"cameraDistance":${Number(cDist)},"firstPerson":${fp}}`;
    }
    player.publishPresence();
  }
}
