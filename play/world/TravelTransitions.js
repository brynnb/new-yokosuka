import { BoundaryTransitionDetector } from "../../src/BoundaryTransitions.js";

export class TravelTransitions {
  constructor({
    worlds,
    doorInteractions,
    getController,
    isSwitchingWorld,
    selectWorld,
    persistPlayerLocation,
    authorizeTransition = null,
    commitTransition = null,
    getTransitionRestriction = () => null,
    onTransitionDenied = () => {},
    onTransitionArrived = null,
    onApproachBoundary = null,
    vignettes = null,
  }) {
    this.worlds = worlds;
    this.doorInteractions = doorInteractions;
    this.getController = getController;
    this.isSwitchingWorld = isSwitchingWorld;
    this.selectWorld = selectWorld;
    this.persistPlayerLocation = persistPlayerLocation;
    this.authorizeTransition = authorizeTransition;
    this.commitTransition = commitTransition;
    this.getTransitionRestriction = getTransitionRestriction;
    this.onTransitionDenied = onTransitionDenied;
    this.onTransitionArrived = typeof onTransitionArrived === "function"
      ? onTransitionArrived
      : null;
    this.onApproachBoundary = typeof onApproachBoundary === "function"
      ? onApproachBoundary
      : null;
    this.vignettes = vignettes;
    this.boundaryDetector = new BoundaryTransitionDetector();
    this.pending = null;
    this.lastApproachCheckMs = 0;
  }

  resetBoundary(worldId, position) {
    this.boundaryDetector.reset(worldId, position);
  }

  beginDoor(door, transition) {
    if (!door || !transition || this.pending || this.isSwitchingWorld()) {
      return false;
    }
    const destinationWorld = this.worlds[transition.destination.worldId];
    if (!destinationWorld) return false;

    const restriction = this.getTransitionRestriction(transition);
    if (restriction) {
      this.onTransitionDenied({...restriction, transition});
      return true;
    }

    const controller = this.getController();
    const requiresAuthorization = (
      transition.authorization?.kind === "server-timed-transition"
    );
    const pending = {
      door,
      transition,
      destinationWorld,
      controllerState: controller?.captureTravelState() || null,
      phase: requiresAuthorization ? "authorizing" : "animating",
      authorization: null,
    };
    this.pending = pending;
    controller?.setMovementLocked(true);
    if (requiresAuthorization) {
      if (!this.authorizeTransition) {
        this.denyDoor(pending, {
          reason: "server_unavailable",
          message: "This entrance requires a server connection.",
        });
        return true;
      }
      void Promise.resolve()
        .then(() => this.authorizeTransition(transition))
        .then((authorization) => {
          if (this.pending !== pending) return;
          if (!authorization?.authorized) {
            this.denyDoor(pending, authorization);
            return;
          }
          pending.authorization = authorization;
          this.startDoorAnimation(pending);
        })
        .catch((error) => {
          this.denyDoor(pending, {
            reason: "server_unavailable",
            message: error?.message || "The entrance could not be checked.",
          });
        });
      return true;
    }
    if (this.vignettes?.hasPreDoor?.(transition)) {
      pending.phase = "vignette";
      void Promise.resolve(this.vignettes.runPreDoor(transition))
        .then((continued) => {
          if (this.pending !== pending) return;
          if (continued === false) {
            this.pending = null;
            this.getController()?.setMovementLocked(false);
            return;
          }
          this.startDoorAnimation(pending);
        })
        .catch(() => {
          if (this.pending !== pending) return;
          this.pending = null;
          this.getController()?.setMovementLocked(false);
        });
      return true;
    }
    this.startDoorAnimation(pending);
    return true;
  }

  startDoorAnimation(pending) {
    if (this.pending !== pending) return false;
    const { door } = pending;
    pending.phase = "animating";
    if (door.state !== "closed") {
      this.doorInteractions.setPose(door, { progress: 0 });
      door.state = "closed";
      door.elapsed = 0;
      door.openedByPlayer = false;
    }
    this.doorInteractions.toggle(door);
    return true;
  }

  denyDoor(pending, denial = {}) {
    if (this.pending !== pending) return false;
    this.pending = null;
    const { door } = pending;
    if (door.state === "open") {
      this.doorInteractions.toggle(door);
    } else if (door.state !== "closed") {
      this.doorInteractions.setPose(door, { progress: 0 });
      door.state = "closed";
      door.elapsed = 0;
      door.openedByPlayer = false;
      this.doorInteractions.syncCollisionStates?.();
    }
    this.getController()?.setMovementLocked(false);
    this.onTransitionDenied({
      reason: denial?.reason || "denied",
      message: denial?.message || "This entrance is unavailable.",
      transition: pending.transition,
    });
    return true;
  }

  completeDoor(pending, serverDepartureCommitted = false) {
    if (this.pending !== pending) return false;
    const {
      transition,
      destinationWorld,
      controllerState,
    } = pending;
    this.pending = null;
    const options = {
      transition,
      controllerState,
    };
    if (serverDepartureCommitted) options.serverDepartureCommitted = true;
    const executeWarp = () => Promise.resolve(this.selectWorld(destinationWorld, options))
      .finally(() => {
        const unlock = () => {
          this.getController()?.setMovementLocked(false);
          this.persistPlayerLocation();
          this.onTransitionArrived?.(transition);
        };
        if (this.vignettes?.runPostArrival) {
          return Promise.resolve(this.vignettes.runPostArrival(transition)).finally(unlock);
        }
        unlock();
      });
    if (this.vignettes?.runPreWarpFade) {
      void Promise.resolve(this.vignettes.runPreWarpFade(transition))
        .catch(() => {})
        .then(executeWarp);
    } else {
      void executeWarp();
    }
    return true;
  }

  finishDoor() {
    const pending = this.pending;
    if (!pending) return false;
    const { door } = pending;
    if (door.state !== "open") return false;
    if (!pending.authorization) return this.completeDoor(pending);
    if (pending.phase !== "animating") return false;
    pending.phase = "committing";
    if (!this.commitTransition) {
      return this.denyDoor(pending, {
        reason: "server_unavailable",
        message: "The multiplayer connection was lost before travel.",
      });
    }
    void Promise.resolve()
      .then(() => this.commitTransition(pending.authorization))
      .then((result) => {
        if (this.pending !== pending) return;
        if (!result?.committed) {
          this.denyDoor(pending, result);
          return;
        }
        this.completeDoor(pending, true);
      })
      .catch((error) => {
        this.denyDoor(pending, {
          reason: "server_unavailable",
          message: error?.message || "Travel could not be committed.",
        });
      });
    return true;
  }

  beginBoundary(transition) {
    const controller = this.getController();
    if (
      !transition
      || this.isSwitchingWorld()
      || this.pending
      || !controller
    ) {
      return false;
    }
    const destinationWorld = this.worlds[transition.destination.worldId];
    if (!destinationWorld) return false;

    const controllerState = controller.captureTravelState();
    controller.setMovementLocked(true);
    const executeWarp = () => Promise.resolve(this.selectWorld(destinationWorld, {
      transition,
      controllerState,
    })).finally(async () => {
      try {
        await this.vignettes?.runPostArrival?.(transition);
      } finally {
        this.getController()?.setMovementLocked(false);
        this.persistPlayerLocation();
        this.onTransitionArrived?.(transition);
      }
    });
    if (this.vignettes?.runPreWarpFade) {
      void Promise.resolve(this.vignettes.runPreWarpFade(transition))
        .catch(() => {})
        .then(executeWarp);
    } else {
      void executeWarp();
    }
    return true;
  }

  updateBoundary(worldId, position) {
    const crossed = this.boundaryDetector.update(worldId, position);
    if (crossed) {
      return this.beginBoundary(crossed);
    }
    if (this.onApproachBoundary && !this.isSwitchingWorld() && !this.pending) {
      const now = performance.now();
      if (now - this.lastApproachCheckMs >= 400) {
        this.lastApproachCheckMs = now;
        const approaching = this.boundaryDetector.findApproaching(worldId, position, 14);
        const targetId = approaching?.destination?.worldId;
        if (targetId && this.worlds[targetId]) {
          this.onApproachBoundary(this.worlds[targetId]);
        }
      }
    }
    return false;
  }
}
