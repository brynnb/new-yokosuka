const DEFAULT_BINDINGS = Object.freeze({
  toggle: "KeyF",
  controls: "KeyX",
  hand: "KeyJ",
  leg: "KeyK",
  throw: "KeyL",
  guard: "KeyI",
  run: "ShiftLeft",
  up: "KeyW",
  down: "KeyS",
  left: "KeyA",
  right: "KeyD",
  targetLeft: "KeyQ",
  targetRight: "KeyE",
});

const ARROW_MOVEMENT_CODES = Object.freeze([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

function isEditableTarget(target) {
  return Boolean(target?.closest?.(
    "button, input, textarea, select, [contenteditable='true']",
  ));
}

function isRunKey(code, activeBindings) {
  return code === activeBindings.run
    || (activeBindings.run === "ShiftLeft" && code === "ShiftRight");
}

function isStrafeHeld(held, activeBindings) {
  return Boolean(
    (activeBindings.left && held.has(activeBindings.left))
    || (activeBindings.right && held.has(activeBindings.right))
    || held.has("ArrowLeft")
    || held.has("ArrowRight"),
  );
}

export class CombatInput {
  constructor({
    target = window,
    bindings = DEFAULT_BINDINGS,
    getBindings = null,
    enableToggle = true,
    targetingEnabled = () => false,
    now = () => performance.now(),
    chordWindowMs = 75,
    sequentialAttackWindowMs = 250,
    spacingHoldMs = 220,
  } = {}) {
    this.target = target;
    this.bindings = bindings;
    this.getBindings = getBindings || (() => this.bindings);
    this.enableToggle = Boolean(enableToggle);
    this.targetingEnabled = targetingEnabled;
    this.targetChanges = [];
    this.evadeRequests = [];
    this.lastStrafeTap = null;
    this.now = now;
    this.chordWindowMs = chordWindowMs;
    this.sequentialAttackWindowMs = sequentialAttackWindowMs;
    this.spacingHoldMs = spacingHoldMs;
    this.held = new Set();
    this.virtualGuard = false;
    this.virtualRun = false;
    this.pressed = [];
    this.pendingAttack = null;
    this.lastAttack = null;
    this.activeDirectionHold = null;
    this.toggleRequested = false;
    this.controlsToggleRequested = false;
    this.isRunHeld = (activeBindings = this.getBindings()) => (
      this.virtualRun
      || this.held.has(activeBindings.run)
      || (activeBindings.run === "ShiftLeft" && this.held.has("ShiftRight"))
    );
    this.attackTokens = (command, activeBindings = this.getBindings()) => {
      const tokens = [];
      if (this.isRunHeld(activeBindings)) tokens.push("run");
      if (this.virtualGuard || this.held.has(activeBindings.guard)) {
        tokens.push("guard", "plus");
      }
      tokens.push(command);
      return tokens;
    };
    this.flushPendingAttack = () => {
      if (!this.pendingAttack) return false;
      this.pressed.push(...this.pendingAttack.tokens);
      this.lastAttack = {
        command: this.pendingAttack.command,
        timestamp: this.pendingAttack.timestamp,
      };
      this.pendingAttack = null;
      return true;
    };
    this.onKeyDown = (event) => {
      if (isEditableTarget(event.target)) return;
      const activeBindings = this.getBindings();
      const recognized = (
        Object.values(activeBindings).includes(event.code)
        || isRunKey(event.code, activeBindings)
        || ARROW_MOVEMENT_CODES.includes(event.code)
        || event.code === "Space"
      );
      if (!recognized) return;
      if (!event.repeat) this.held.add(event.code);
      if (event.repeat) return;
      if (event.code === "Space" && this.targetingEnabled()) {
        event.preventDefault?.();
        const leftHeld = (activeBindings.left && this.held.has(activeBindings.left)) || this.held.has("ArrowLeft");
        const rightHeld = (activeBindings.right && this.held.has(activeBindings.right)) || this.held.has("ArrowRight");
        const upHeld = (activeBindings.up && this.held.has(activeBindings.up)) || this.held.has("ArrowUp");
        const downHeld = (activeBindings.down && this.held.has(activeBindings.down)) || this.held.has("ArrowDown");
        const evadeId = leftHeld
          ? "evadeLeft"
          : rightHeld
            ? "evadeRight"
            : upHeld
              ? "dashForward"
              : downHeld
                ? "evadeBack"
                : "evadeDuck";
        this.pressEvade(evadeId);
        return;
      }
      // Double-tap Left or Right strafe triggers an instant sidestep evade
      // without interfering with W/S special-move command prefixes.
      if (this.targetingEnabled()) {
        const strafeDir = (
          event.code === activeBindings.left || event.code === "ArrowLeft"
            ? "left"
            : (event.code === activeBindings.right || event.code === "ArrowRight"
              ? "right"
              : null)
        );
        if (strafeDir) {
          const timestamp = this.now();
          if (
            this.lastStrafeTap
            && this.lastStrafeTap.direction === strafeDir
            && timestamp - this.lastStrafeTap.timestamp <= 240
          ) {
            this.lastStrafeTap = null;
            this.pressEvade(strafeDir === "left" ? "evadeLeft" : "evadeRight");
          } else {
            this.lastStrafeTap = { direction: strafeDir, timestamp };
          }
        }
      }
      for (const direction of ["left", "right"]) {
        const binding = direction === "left" ? "targetLeft" : "targetRight";
        if (event.code === activeBindings[binding] && this.targetingEnabled()) {
          this.targetChanges.push(direction);
          event.preventDefault?.();
          return;
        }
      }
      if (this.enableToggle && event.code === activeBindings.toggle) {
        this.toggleRequested = true;
      }
      if (event.code === activeBindings.controls) {
        this.controlsToggleRequested = true;
      }
      for (const direction of ["up", "down"]) {
        if (event.code === activeBindings[direction]) {
          // Pressing forward/back while actively strafing is diagonal spacing
          // footwork rather than a deliberate special-move direction tap.
          if (!isStrafeHeld(this.held, activeBindings)) {
            this.pressed.push(direction);
            this.activeDirectionHold = {
              direction,
              code: event.code,
              timestamp: this.now(),
            };
          }
        }
      }
      const attack = ["hand", "leg", "throw"].find(
        (command) => activeBindings[command] === event.code,
      );
      if (attack) {
        this.pressAttack(attack, activeBindings);
      }
    };
    this.onKeyUp = (event) => {
      this.held.delete(event.code);
      if (this.activeDirectionHold?.code === event.code) {
        this.activeDirectionHold = null;
      }
    };
    // Babylon's canvas keyboard handling can stop physical key events before
    // they bubble to window. Capture them on the way down instead, while
    // explicitly ignoring chat and other editable controls.
    target.addEventListener("keydown", this.onKeyDown, true);
    target.addEventListener("keyup", this.onKeyUp, true);
  }

  get guarding() {
    return this.virtualGuard || this.held.has(this.getBindings().guard);
  }

  get running() {
    return this.isRunHeld();
  }

  setVirtualGuard(held) {
    this.virtualGuard = Boolean(held);
  }

  setVirtualRun(held) {
    this.virtualRun = Boolean(held);
  }

  clearVirtualState() {
    this.virtualGuard = false;
    this.virtualRun = false;
  }

  requestControlsToggle() {
    this.controlsToggleRequested = true;
  }

  pressDirection(direction) {
    if (direction !== "up" && direction !== "down") return;
    this.pressed.push(direction);
    this.activeDirectionHold = null;
  }

  pressTargetChange(direction) {
    if (direction !== "left" && direction !== "right") return false;
    if (!this.targetingEnabled()) return false;
    this.targetChanges.push(direction);
    return true;
  }

  pressEvade(evadeId = "evadeDuck") {
    if (!evadeId) return false;
    this.evadeRequests.push(String(evadeId));
    this.activeDirectionHold = null;
    return true;
  }

  consumeEvades() {
    return this.evadeRequests.splice(0);
  }

  pressAttack(attack, activeBindings = this.getBindings()) {
    if (!["hand", "leg", "throw"].includes(attack)) return;
    this.activeDirectionHold = null;
    const tokens = this.attackTokens(attack, activeBindings);
    // Guard+attack is already a complete native chord (Y+A/Y+B), so emit
    // it atomically. A following attack remains a sequential command, as
    // required by Shadow Blade.
    if (tokens.includes("guard")) {
      this.flushPendingAttack();
      this.pressed.push(...tokens);
      this.lastAttack = { command: attack, timestamp: this.now() };
      return;
    }
    const timestamp = this.now();
    if (
      this.pendingAttack
      && timestamp - this.pendingAttack.timestamp <= this.chordWindowMs
    ) {
      const previous = this.pendingAttack;
      this.pendingAttack = null;
      if (previous.command === attack) {
        this.pressed.push(...previous.tokens, attack);
      } else {
        this.pressed.push(...previous.tokens, "plus", attack);
      }
      this.lastAttack = { command: attack, timestamp };
      return;
    }
    this.flushPendingAttack();
    // Once the chord window has elapsed, another attack is a sequential
    // command component rather than the start of a new ambiguous chord.
    // Emit it immediately so native sequences such as S, J, K do not
    // commit the shorter S, J move while K waits for a second timeout.
    if (
      this.lastAttack
      && timestamp - this.lastAttack.timestamp
        <= this.sequentialAttackWindowMs
    ) {
      this.pressed.push(...tokens);
      this.lastAttack = { command: attack, timestamp };
      return;
    }
    this.pendingAttack = {
      command: attack,
      timestamp,
      tokens,
    };
  }

  /**
   * Returns the held direction ("up" or "down") once the player has held it
   * continuously past the tap-intent threshold without pressing an attack,
   * signaling casual spacing locomotion rather than a move command prefix.
   */
  staleSpacingDirection() {
    if (!this.activeDirectionHold) return null;
    if (this.pendingAttack) return null;
    if (this.now() - this.activeDirectionHold.timestamp < this.spacingHoldMs) {
      return null;
    }
    return this.activeDirectionHold.direction;
  }

  consumeCommands() {
    if (
      this.pendingAttack
      && this.now() - this.pendingAttack.timestamp >= this.chordWindowMs
    ) {
      this.flushPendingAttack();
    }
    return this.pressed.splice(0);
  }

  discardCommands() {
    this.targetChanges.length = 0;
    this.evadeRequests.length = 0;
    this.pressed.length = 0;
    this.pendingAttack = null;
    this.lastAttack = null;
    this.activeDirectionHold = null;
    this.lastStrafeTap = null;
  }

  consumeToggle() {
    const requested = this.toggleRequested;
    this.toggleRequested = false;
    return requested;
  }

  consumeTargetChanges() {
    return this.targetChanges.splice(0);
  }

  consumeControlsToggle() {
    const requested = this.controlsToggleRequested;
    this.controlsToggleRequested = false;
    return requested;
  }

  dispose() {
    this.target.removeEventListener("keydown", this.onKeyDown, true);
    this.target.removeEventListener("keyup", this.onKeyUp, true);
    this.held.clear();
    this.clearVirtualState();
    this.targetChanges.length = 0;
    this.evadeRequests.length = 0;
    this.pressed.length = 0;
    this.pendingAttack = null;
    this.lastAttack = null;
    this.activeDirectionHold = null;
    this.lastStrafeTap = null;
    this.controlsToggleRequested = false;
  }
}

export { DEFAULT_BINDINGS as COMBAT_INPUT_BINDINGS };
