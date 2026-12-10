import { gamepadPreferences } from "./GamepadPreferences.js";

export const STANDARD_GAMEPAD_CONTROLS = Object.freeze({
  onFoot: Object.freeze([
    ["Left Stick", "Move"],
    ["Right Stick", "Look"],
    ["LT", "Hold run / walk"],
    ["LB", "Toggle run"],
    ["RT / RB", "Toggle camera"],
    ["A", "Interact"],
    ["B", "Advance dialogue"],
    ["X", "Open notebook"],
    ["Y", "Open inventory"],
    ["A / B / X / D-pad", "Story & Excite QTE prompts"],
    ["Menu", "Open settings"],
  ]),
  forklift: Object.freeze([
    ["Left Stick", "Steer"],
    ["RT / LT", "Forward / reverse"],
    ["A / B", "Raise / lower forks"],
    ["Right Stick", "Look"],
    ["LB / RB", "Zoom out / in"],
    ["X", "Toggle camera"],
    ["Y", "Exit forklift"],
  ]),
  pool: Object.freeze([
    ["Left Stick", "Aim / power"],
    ["A", "Line up / shoot / confirm"],
    ["B", "Reset spin"],
    ["X", "Toggle low view"],
    ["Y", "Move cue ball"],
    ["Menu", "Leave table"],
  ]),
  combat: Object.freeze([
    ["Left Stick", "Move / strafe"],
    ["Right Stick", "Orbit camera"],
    ["D-pad Up / Down", "Move directions"],
    ["X", "Hand strike"],
    ["A", "Leg strike"],
    ["B", "Throw"],
    ["Y", "Hold guard / counter"],
    ["LT", "Dash / running move"],
    ["RT", "Evade / sidestep / duck"],
    ["LB / RB", "Switch target"],
    ["View", "Toggle combat (Practice)"],
    ["Menu", "Open settings"],
  ]),
});

export function applyGamepadDeadzone(value, deadzone) {
  const input = Number(value) || 0;
  if (Math.abs(input) <= deadzone) return 0;
  const magnitude = (Math.abs(input) - deadzone) / (1 - deadzone);
  return Math.sign(input) * Math.min(1, magnitude);
}

const XBOX_ID_PATTERN =
  /x-?box|045e|xinput|microsoft.*(?:pad|controller|028e|02d1|02dd|02e0|02e3|02ea|02fd|0b00|0b05|0b12|0b13|0b20|0b22)/i;
const CONTROLLER_ID_PATTERN =
  /gamepad|controller|x-?box|045e|xinput|microsoft.*pad|dualshock|dualsense|playstation|nintendo|joy-con|pro controller|8bitdo|steam deck|logitech|razer|powera|hori|gamesir|gulikit|scuf|backbone/i;
const NON_CONTROLLER_ID_PATTERN =
  /mouse|keyboard|touchpad|trackpad|passthrough|consumer control|virtual device|virtual pointer|keyd|\bpointer\b|tablet|stylus|wacom|accelerometer|gyro|lid switch|power button|video bus|hotkey|headset|\baudio\b/i;

export function isXboxControllerId(id) {
  return XBOX_ID_PATTERN.test(String(id || ""));
}

function readRawButton(gamepad, index) {
  const button = gamepad?.buttons?.[index];
  const value = Number(button?.value) || 0;
  const pressed = Boolean(button && (button.pressed || value > 0.55));
  return { pressed, value: pressed ? Math.max(value, 1) : value };
}

function normalizeRawTriggerAxis(rawValue, axisIndex, calibratedAxes = null) {
  const value = Number(rawValue) || 0;
  if (value < -0.25) calibratedAxes?.add(axisIndex);
  const calibrated = calibratedAxes ? calibratedAxes.has(axisIndex) : value < -0.25;
  if (calibrated) {
    const normalized = Math.max(0, Math.min(1, (value + 1) / 2));
    return { pressed: normalized > 0.55, value: normalized };
  }
  // Linux evdev drivers can report 0.0 for untouched triggers before first pull
  // (then -1.0 at rest afterwards). Ignore resting zero so input readiness never stalls.
  if (Math.abs(value) <= 0.05) return { pressed: false, value: 0 };
  const clamped = Math.max(0, Math.min(1, value));
  return { pressed: clamped > 0.55, value: clamped };
}

function hatButton(axisValue, predicate) {
  const pressed = predicate(Number(axisValue) || 0);
  return { pressed, value: pressed ? 1 : 0 };
}

export function detectXboxRawLayout(gamepad) {
  if (!gamepad || gamepad.mapping === "standard" || !isXboxControllerId(gamepad.id)) {
    return null;
  }
  const axes = gamepad.axes || [];
  const buttons = gamepad.buttons || [];
  if (axes.length < 6 || buttons.length < 10) return null;
  const id = String(gamepad.id || "");
  const axis2RestingTrigger = (Number(axes[2]) || 0) < -0.5;
  if (
    !axis2RestingTrigger
    && axes.length >= 8
    && buttons.length >= 15
    && ((Number(axes[4]) || 0) < -0.5 || (Number(axes[5]) || 0) < -0.5 || /02fd|0b13|0b20|0b22|wireless/i.test(id))
  ) {
    return "xbox-linux-bt-hid";
  }
  return "xbox-linux-xpad";
}

export function normalizeGamepad(gamepad, calibratedAxes = null) {
  if (!gamepad) return null;
  const layout = detectXboxRawLayout(gamepad);
  if (!layout) return gamepad;
  const axes = gamepad.axes || [];
  const rawButtons = gamepad.buttons || [];
  const hasHat = axes.length >= 8;
  const dpadUp = hasHat
    ? hatButton(axes[7], (v) => v < -0.5)
    : readRawButton(gamepad, 13);
  const dpadDown = hasHat
    ? hatButton(axes[7], (v) => v > 0.5)
    : readRawButton(gamepad, 14);
  const dpadLeft = hasHat
    ? hatButton(axes[6], (v) => v < -0.5)
    : readRawButton(gamepad, 11);
  const dpadRight = hasHat
    ? hatButton(axes[6], (v) => v > 0.5)
    : readRawButton(gamepad, 12);

  if (layout === "xbox-linux-bt-hid") {
    const lt = normalizeRawTriggerAxis(axes[5], 5, calibratedAxes);
    const rt = normalizeRawTriggerAxis(axes[4], 4, calibratedAxes);
    return {
      id: gamepad.id,
      index: gamepad.index,
      connected: gamepad.connected,
      timestamp: gamepad.timestamp,
      mapping: "standard",
      rawMapping: gamepad.mapping || "",
      rawLayout: layout,
      rawAxes: axes,
      axes: [
        Number(axes[0]) || 0,
        Number(axes[1]) || 0,
        Number(axes[2]) || 0,
        Number(axes[3]) || 0,
      ],
      buttons: [
        readRawButton(gamepad, 0),  // A
        readRawButton(gamepad, 1),  // B
        readRawButton(gamepad, 3),  // X
        readRawButton(gamepad, 4),  // Y
        readRawButton(gamepad, 6),  // LB
        readRawButton(gamepad, 7),  // RB
        lt,                         // LT
        rt,                         // RT
        readRawButton(gamepad, 10), // View
        readRawButton(gamepad, 11), // Menu
        readRawButton(gamepad, 13), // L3
        readRawButton(gamepad, 14), // R3
        dpadUp,
        dpadDown,
        dpadLeft,
        dpadRight,
      ],
    };
  }

  // Standard Linux xpad / xone / xpadneo raw evdev layout:
  // axes[0,1]=LS, axes[2]=LT (-1..1), axes[3,4]=RS, axes[5]=RT (-1..1), axes[6,7]=D-pad
  const lt = normalizeRawTriggerAxis(axes[2], 2, calibratedAxes);
  const rt = normalizeRawTriggerAxis(axes[5], 5, calibratedAxes);
  return {
    id: gamepad.id,
    index: gamepad.index,
    connected: gamepad.connected,
    timestamp: gamepad.timestamp,
    mapping: "standard",
    rawMapping: gamepad.mapping || "",
    rawLayout: layout,
    rawAxes: axes,
    axes: [
      Number(axes[0]) || 0,
      Number(axes[1]) || 0,
      Number(axes[3]) || 0,
      Number(axes[4]) || 0,
    ],
    buttons: [
      readRawButton(gamepad, 0),                           // A
      readRawButton(gamepad, 1),                           // B
      readRawButton(gamepad, 2),                           // X
      readRawButton(gamepad, 3),                           // Y
      readRawButton(gamepad, 4),                           // LB
      readRawButton(gamepad, 5),                           // RB
      lt,                                                  // LT
      rt,                                                  // RT
      readRawButton(gamepad, 6),                           // View / Back
      readRawButton(gamepad, 7),                           // Menu / Start
      readRawButton(gamepad, rawButtons.length > 9 ? 9 : 8),  // L3
      readRawButton(gamepad, rawButtons.length > 10 ? 10 : 9), // R3
      dpadUp,
      dpadDown,
      dpadLeft,
      dpadRight,
    ],
  };
}

export function gamepadSuitabilityScore(gamepad) {
  if (!gamepad || gamepad.connected === false) return -Infinity;
  const id = String(gamepad.id || "");
  let score = 0;
  if (gamepad.mapping === "standard") score += 100;
  if (CONTROLLER_ID_PATTERN.test(id)) score += 50;
  if (NON_CONTROLLER_ID_PATTERN.test(id)) score -= 250;
  if ((gamepad.axes?.length || 0) >= 4) score += 20;
  if ((gamepad.buttons?.length || 0) >= 12) score += 20;
  return score;
}

export function selectPreferredGamepad(gamepads, selectedGamepadId = null) {
  const connected = Array.from(gamepads || []).filter(
    (gamepad) => gamepad && gamepad.connected !== false,
  );
  const sorted = connected.sort(
    (left, right) => gamepadSuitabilityScore(right)
      - gamepadSuitabilityScore(left),
  );
  const best = sorted[0] || null;
  if (selectedGamepadId) {
    const selected = connected.find(
      (gamepad) => gamepad.id === selectedGamepadId,
    );
    if (selected) {
      // Never stay trapped on a virtual pointer / non-controller when a real
      // controller is connected.
      if (
        gamepadSuitabilityScore(selected) < 0
        && best
        && gamepadSuitabilityScore(best) >= 0
      ) {
        return best;
      }
      return selected;
    }
  }
  return best && gamepadSuitabilityScore(best) >= 0 ? best : null;
}

function buttonPressed(gamepad, index) {
  const button = gamepad?.buttons?.[index];
  return Boolean(button && (button.pressed || button.value > 0.55));
}

function buttonValue(gamepad, index) {
  return Number(gamepad?.buttons?.[index]?.value) || 0;
}

export function gamepadHasActiveInput(rawGamepad, state) {
  const gamepad = normalizeGamepad(rawGamepad);
  if (!gamepad) return false;
  const movementDeadzone = state?.movementDeadzone ?? 0.22;
  const lookDeadzone = state?.lookDeadzone ?? 0.16;
  const lookXAxis = state?.lookXAxis ?? 2;
  const lookYAxis = state?.lookYAxis ?? 3;
  const useRawLookAxes = Boolean(
    gamepad.rawAxes && (lookXAxis !== 2 || lookYAxis !== 3),
  );
  const axes = gamepad.axes || [];
  const lookAxes = useRawLookAxes ? gamepad.rawAxes : axes;
  if (
    applyGamepadDeadzone(axes[0], movementDeadzone) !== 0
    || applyGamepadDeadzone(axes[1], movementDeadzone) !== 0
    || applyGamepadDeadzone(
      lookAxes[lookXAxis],
      lookDeadzone,
    ) !== 0
    || applyGamepadDeadzone(
      lookAxes[lookYAxis],
      lookDeadzone,
    ) !== 0
  ) return true;
  return Array.from(gamepad.buttons || []).some(
    (button) => button?.pressed || Number(button?.value) > 0.55,
  );
}

export class GamepadInput {
  constructor({
    preferences = gamepadPreferences,
    getGamepads = () => navigator.getGamepads?.() || [],
    requestFrame = (callback) => requestAnimationFrame(callback),
    cancelFrame = (handle) => cancelAnimationFrame(handle),
    actions = null,
    getController = () => null,
    isForkliftMounted = () => false,
    isPoolActive = () => false,
    isCombatActive = () => false,
    getCombatInput = () => null,
    isIntroPromptActive = () => false,
    onIntroContinue = () => {},
    onToggleCombat = () => {},
    isPaused = () => false,
    isMenuActive = () => false,
    isStoryQteActive = () => false,
    onStoryQteButton = () => {},
    isArcadeQteActive = () => false,
    onArcadeQteInput = () => {},
    onMenuDirection = () => {},
    onMenuAccept = () => {},
    onMenuBack = () => {},
    onInteract = () => {},
    onDialogueAdvance = () => {},
    onOpenNotebook = () => {},
    onOpenInventory = () => {},
    onOpenMenu = () => {},
    onExitForklift = () => {},
    onPoolDirection = () => {},
    onPoolAction = () => {},
    onStatusChange = () => {},
    onActiveInput = () => {},
  } = {}) {
    this.preferences = preferences;
    this.getGamepads = getGamepads;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.actions = actions;
    this.getController = getController;
    this.isForkliftMounted = isForkliftMounted;
    this.isPoolActive = isPoolActive;
    this.isCombatActive = isCombatActive;
    this.getCombatInput = getCombatInput;
    this.isIntroPromptActive = isIntroPromptActive;
    this.onIntroContinue = onIntroContinue;
    this.onToggleCombat = onToggleCombat;
    this.isPaused = isPaused;
    this.isMenuActive = isMenuActive;
    this.isStoryQteActive = isStoryQteActive;
    this.onStoryQteButton = onStoryQteButton;
    this.isArcadeQteActive = isArcadeQteActive;
    this.onArcadeQteInput = onArcadeQteInput;
    this.onMenuDirection = onMenuDirection;
    this.onMenuAccept = onMenuAccept;
    this.onMenuBack = onMenuBack;
    this.onInteract = onInteract;
    this.onDialogueAdvance = onDialogueAdvance;
    this.onOpenNotebook = onOpenNotebook;
    this.onOpenInventory = onOpenInventory;
    this.onOpenMenu = onOpenMenu;
    this.onExitForklift = onExitForklift;
    this.onPoolDirection = onPoolDirection;
    this.onPoolAction = onPoolAction;
    this.onStatusChange = onStatusChange;
    this.onActiveInput = onActiveInput;
    this.previousButtons = new Map();
    this.activeIndex = null;
    this.frameHandle = null;
    this.previousTimestamp = null;
    this.previousPadId = null;
    this.activePadKey = null;
    this.inputReady = false;
    this.neutralInputFrames = 0;
    this.previousMenuDirection = null;
    this.menuRepeatAt = 0;
    this.zoomAccumulator = 0;
    this.storyQteActive = false;
    this.storyQteHeld = new Set();
    this.storyQteSuppressed = new Set();
    this.arcadeQteActive = false;
    this.arcadeQteHeld = new Set();
    this.arcadeQteSuppressed = new Set();
    this.combatActive = false;
    this.combatSuppressed = new Set();
    this.combatStickVerticalZone = 0;
    this.lastCombatInput = null;
    this.rawTriggerCalibrated = new Set();
    this.unsubscribePreferences = this.preferences.subscribe((state) => {
      if (!state.enabled) {
        this.#endStoryQte();
        this.#endArcadeQte();
        this.#endCombat();
        this.release();
      }
    });
  }

  start() {
    if (this.frameHandle !== null) return;
    this.frameHandle = this.requestFrame((timestamp) => this.#frame(timestamp));
  }

  dispose() {
    if (this.frameHandle !== null) this.cancelFrame(this.frameHandle);
    this.frameHandle = null;
    this.unsubscribePreferences?.();
    this.#endStoryQte();
    this.#endArcadeQte();
    this.#endCombat();
    this.release();
  }

  update(timestamp = 0) {
    const deltaSeconds = this.previousTimestamp === null
      ? 0
      : Math.min(0.05, Math.max(0, (timestamp - this.previousTimestamp) / 1000));
    this.previousTimestamp = timestamp;
    const rawGamepad = this.#selectGamepad();
    this.#syncGamepadConnection(rawGamepad);
    this.#reportStatus(rawGamepad);
    const state = this.preferences.getState();
    if (!state.enabled || !rawGamepad) {
      this.#endStoryQte();
      this.#endArcadeQte();
      this.#endCombat();
      this.release();
      return;
    }
    const gamepad = normalizeGamepad(rawGamepad, this.rawTriggerCalibrated);
    if (!this.#updateInputReadiness(gamepad, state)) {
      this.#endStoryQte();
      this.#endArcadeQte();
      this.#endCombat();
      this.release();
      this.#recordButtons(gamepad);
      return;
    }
    if (gamepadHasActiveInput(gamepad, state)) this.onActiveInput("gamepad");
    if (this.isIntroPromptActive()) {
      this.#endStoryQte();
      this.#endArcadeQte();
      this.#endCombat();
      this.release();
      const continuePressed = (
        this.#pressedThisFrame(gamepad, 0)
        || this.#pressedThisFrame(gamepad, 9)
      );
      this.#recordButtons(gamepad);
      if (continuePressed) this.onIntroContinue();
      return;
    }
    if (this.isStoryQteActive() && !this.isPaused()) {
      this.#endArcadeQte();
      this.#endCombat();
      this.release();
      this.#updateStoryQte(gamepad, state);
      this.#recordButtons(gamepad);
      return;
    }
    if (this.#endStoryQte()) {
      // Do not carry a held QTE direction or face button into exploration.
      this.inputReady = false;
      this.neutralInputFrames = 0;
      this.release();
      this.#recordButtons(gamepad);
      return;
    }
    if (this.isMenuActive()) {
      this.#endArcadeQte();
      this.#endCombat();
      this.release();
      this.#updateMenu(gamepad, timestamp, state);
      return;
    }
    if (this.isArcadeQteActive()) {
      this.#endCombat();
      this.release();
      this.#updateArcadeQte(gamepad, state);
      this.#recordButtons(gamepad);
      return;
    }
    if (this.#endArcadeQte()) {
      this.inputReady = false;
      this.neutralInputFrames = 0;
      this.release();
      this.#recordButtons(gamepad);
      return;
    }
    if (this.isPoolActive()) {
      this.#endCombat();
      this.release();
      this.#updatePool(gamepad, state);
      return;
    }
    if (this.isPaused()) {
      this.#endCombat();
      this.release();
      this.#recordButtons(gamepad);
      return;
    }
    if (this.isCombatActive()) {
      this.previousMenuDirection = null;
      this.#updateCombat(gamepad, deltaSeconds, state);
      return;
    }
    this.#endCombat();
    this.previousMenuDirection = null;
    this.#updateGameplay(gamepad, deltaSeconds, state);
  }

  release() {
    const controller = this.getController();
    this.actions?.clearDevice("gamepad");
    controller?.setGamepadLookActive?.(false);
    this.onPoolDirection(0, 0);
  }

  #frame(timestamp) {
    this.frameHandle = null;
    this.update(timestamp);
    this.frameHandle = this.requestFrame((next) => this.#frame(next));
  }

  #selectGamepad() {
    const pads = Array.from(this.getGamepads?.() || []);
    const selectedGamepadId = this.preferences.getState().selectedGamepadId;
    const next = selectPreferredGamepad(pads, selectedGamepadId);
    this.activeIndex = next?.index ?? null;
    if (next?.id && gamepadSuitabilityScore(next) >= 0) {
      const savedPad = selectedGamepadId
        ? pads.find((pad) => pad && pad.connected !== false && pad.id === selectedGamepadId)
        : null;
      if (!selectedGamepadId || (savedPad && gamepadSuitabilityScore(savedPad) < 0)) {
        this.preferences.setSelectedGamepadId?.(next.id);
      }
    }
    return next;
  }

  #reportStatus(gamepad) {
    const id = gamepad?.id || null;
    if (id === this.previousPadId) return;
    this.previousPadId = id;
    this.onStatusChange({
      connected: Boolean(gamepad),
      id,
      mapping: gamepad?.mapping || "",
    });
  }

  #syncGamepadConnection(gamepad) {
    const nextKey = gamepad
      ? `${gamepad.index}:${gamepad.id}`
      : null;
    if (nextKey === this.activePadKey) return;
    this.#endStoryQte();
    this.#endArcadeQte();
    this.#endCombat();
    this.activePadKey = nextKey;
    this.inputReady = false;
    this.neutralInputFrames = 0;
    this.previousButtons.clear();
    this.previousMenuDirection = null;
    this.rawTriggerCalibrated.clear();
  }

  #endCombat() {
    if (!this.combatActive && !this.lastCombatInput) return false;
    this.lastCombatInput?.clearVirtualState?.();
    this.getCombatInput()?.clearVirtualState?.();
    this.lastCombatInput = null;
    this.combatActive = false;
    this.combatSuppressed.clear();
    this.combatStickVerticalZone = 0;
    return true;
  }

  #updateCombat(gamepad, deltaSeconds, state) {
    const controller = this.getController();
    const combatInput = this.getCombatInput();
    if (this.lastCombatInput && this.lastCombatInput !== combatInput) {
      this.lastCombatInput.clearVirtualState?.();
    }
    this.lastCombatInput = combatInput || null;

    const horizontal = applyGamepadDeadzone(
      gamepad.axes?.[0],
      state.movementDeadzone,
    );
    const vertical = applyGamepadDeadzone(
      gamepad.axes?.[1],
      state.movementDeadzone,
    );
    const dpadX = (buttonPressed(gamepad, 15) ? 1 : 0) - (buttonPressed(gamepad, 14) ? 1 : 0);
    const dpadY = (buttonPressed(gamepad, 12) ? 1 : 0) - (buttonPressed(gamepad, 13) ? 1 : 0);
    const moveX = horizontal !== 0 ? horizontal : dpadX;
    const moveY = vertical !== 0 ? -vertical : dpadY;
    const runHeld = buttonPressed(gamepad, 6);
    const guardHeld = buttonPressed(gamepad, 3);

    this.actions?.setValue("gamepad", "moveX", moveX);
    this.actions?.setValue("gamepad", "moveY", moveY);
    this.actions?.setButton("gamepad", "run", runHeld);
    this.actions?.setButton("gamepad", "runModifier", runHeld);
    this.actions?.setButton("gamepad", "liftRaise", false);
    this.actions?.setButton("gamepad", "liftLower", false);

    if (controller) {
      this.#updateCamera(controller, gamepad, deltaSeconds, state);
    }

    // Suppress face buttons held during the transition into combat so dialogue
    // advance or menu confirmation does not trigger a frame-0 strike.
    if (!this.combatActive) {
      this.combatActive = true;
      this.combatSuppressed.clear();
      for (const index of [0, 1, 2, 3, 4, 5, 12, 13]) {
        if (buttonPressed(gamepad, index)) this.combatSuppressed.add(index);
      }
      this.combatStickVerticalZone = Math.abs(vertical) > 0.65
        ? Math.sign(-vertical)
        : 0;
    }
    for (const index of [...this.combatSuppressed]) {
      if (!buttonPressed(gamepad, index)) this.combatSuppressed.delete(index);
    }

    const edge = (index) => {
      const pressed = this.#pressedThisFrame(gamepad, index);
      return pressed && !this.combatSuppressed.has(index);
    };

    const legPressed = edge(0);      // A -> Leg (Dreamcast A)
    const throwPressed = edge(1);    // B -> Throw (Dreamcast B)
    const handPressed = edge(2);     // X -> Hand (Dreamcast X)
    this.#pressedThisFrame(gamepad, 3); // Y -> Guard (held)
    const targetLeftPressed = edge(4);  // LB -> Target left
    const targetRightPressed = edge(5); // RB -> Target right
    this.#pressedThisFrame(gamepad, 6);
    const evadePressed = edge(7);       // RT -> Evade / sidestep / combat dash
    const viewPressed = edge(8);        // View -> Toggle combat (Practice)
    const menuPressed = edge(9);
    const dpadUpPressed = edge(12);
    const dpadDownPressed = edge(13);

    if (combatInput) {
      combatInput.setVirtualRun?.(runHeld);
      combatInput.setVirtualGuard?.(guardHeld && !this.combatSuppressed.has(3));
      if (dpadUpPressed) combatInput.pressDirection?.("up");
      if (dpadDownPressed) combatInput.pressDirection?.("down");

      // Crisp forward/back left-stick flick (outside diagonal strafing) also
      // emits a single directional command tap without repeating while held.
      const stickForward = -vertical;
      if (Math.abs(stickForward) < 0.28 || Math.abs(horizontal) > 0.45) {
        this.combatStickVerticalZone = 0;
      } else if (this.combatStickVerticalZone === 0 && Math.abs(stickForward) >= 0.78) {
        this.combatStickVerticalZone = Math.sign(stickForward);
        combatInput.pressDirection?.(stickForward > 0 ? "up" : "down");
      }

      if (targetLeftPressed) combatInput.pressTargetChange?.("left");
      if (targetRightPressed) combatInput.pressTargetChange?.("right");
      if (evadePressed) {
        const evadeId = Math.abs(moveX) > Math.abs(moveY) && Math.abs(moveX) >= 0.35
          ? (moveX < 0 ? "evadeLeft" : "evadeRight")
          : moveY >= 0.35
            ? "dashForward"
            : moveY <= -0.35
              ? "evadeBack"
              : "evadeDuck";
        combatInput.pressEvade?.(evadeId);
      }
      if (handPressed) combatInput.pressAttack?.("hand");
      if (legPressed) combatInput.pressAttack?.("leg");
      if (throwPressed) combatInput.pressAttack?.("throw");
    }

    if (viewPressed) this.onToggleCombat();
    if (menuPressed) this.onOpenMenu();
  }

  #endArcadeQte() {
    const wasActive = this.arcadeQteActive;
    this.arcadeQteHeld.clear();
    this.arcadeQteSuppressed.clear();
    this.arcadeQteActive = false;
    return wasActive;
  }

  #updateArcadeQte(gamepad, state) {
    const horizontal = applyGamepadDeadzone(gamepad.axes?.[0], state.movementDeadzone);
    const vertical = applyGamepadDeadzone(gamepad.axes?.[1], state.movementDeadzone);
    const pressed = new Set([
      ...(buttonPressed(gamepad, 0) ? ["A"] : []),
      ...(buttonPressed(gamepad, 1) ? ["B"] : []),
      ...(buttonPressed(gamepad, 8) ? ["exit"] : []),
      ...(buttonPressed(gamepad, 9) ? ["Start"] : []),
      ...(buttonPressed(gamepad, 12) || vertical < -0.55 ? ["Up"] : []),
      ...(buttonPressed(gamepad, 13) || vertical > 0.55 ? ["Down"] : []),
      ...(buttonPressed(gamepad, 14) || horizontal < -0.55 ? ["Left"] : []),
      ...(buttonPressed(gamepad, 15) || horizontal > 0.55 ? ["Right"] : []),
    ]);
    if (!this.arcadeQteActive) {
      this.arcadeQteActive = true;
      this.arcadeQteSuppressed = new Set(pressed);
    }
    for (const code of [...this.arcadeQteHeld]) {
      if (!pressed.has(code)) this.arcadeQteHeld.delete(code);
    }
    for (const code of [...this.arcadeQteSuppressed]) {
      if (!pressed.has(code)) this.arcadeQteSuppressed.delete(code);
    }
    for (const code of pressed) {
      if (!this.arcadeQteHeld.has(code) && !this.arcadeQteSuppressed.has(code)) {
        this.arcadeQteHeld.add(code);
        this.onArcadeQteInput(code);
      }
    }
  }

  #endStoryQte() {
    const wasActive = this.storyQteActive;
    for (const code of this.storyQteHeld) this.onStoryQteButton(code, false);
    this.storyQteHeld.clear();
    this.storyQteSuppressed.clear();
    this.storyQteActive = false;
    return wasActive;
  }

  #updateStoryQte(gamepad, state) {
    const horizontal = applyGamepadDeadzone(gamepad.axes?.[0], state.movementDeadzone);
    const vertical = applyGamepadDeadzone(gamepad.axes?.[1], state.movementDeadzone);
    const pressed = new Set([
      ...(buttonPressed(gamepad, 0) ? ["A"] : []),
      ...(buttonPressed(gamepad, 1) ? ["B"] : []),
      ...(buttonPressed(gamepad, 2) ? ["X"] : []),
      ...(buttonPressed(gamepad, 12) || vertical < -0.55 ? ["Up"] : []),
      ...(buttonPressed(gamepad, 13) || vertical > 0.55 ? ["Down"] : []),
      ...(buttonPressed(gamepad, 14) || horizontal < -0.55 ? ["Left"] : []),
      ...(buttonPressed(gamepad, 15) || horizontal > 0.55 ? ["Right"] : []),
    ]);
    if (!this.storyQteActive) {
      // A dialogue-advance or movement input held through the handoff must
      // be released before it can count as a new, timed QTE response.
      this.storyQteActive = true;
      this.storyQteSuppressed = new Set(pressed);
    }
    for (const code of this.storyQteHeld) {
      if (!pressed.has(code)) {
        this.storyQteHeld.delete(code);
        this.onStoryQteButton(code, false);
      }
    }
    for (const code of [...this.storyQteSuppressed]) {
      if (!pressed.has(code)) this.storyQteSuppressed.delete(code);
    }
    for (const code of pressed) {
      if (!this.storyQteHeld.has(code) && !this.storyQteSuppressed.has(code)) {
        this.storyQteHeld.add(code);
        this.onStoryQteButton(code, true);
      }
    }
  }

  #updateInputReadiness(gamepad, state) {
    if (this.inputReady) return true;
    if (gamepadHasActiveInput(gamepad, state)) {
      this.neutralInputFrames = 0;
      return false;
    }
    this.neutralInputFrames += 1;
    if (this.neutralInputFrames < 2) return false;
    this.inputReady = true;
    return true;
  }

  #pressedThisFrame(gamepad, index) {
    const key = `${gamepad.index}:${index}`;
    const pressed = buttonPressed(gamepad, index);
    const previous = this.previousButtons.get(key) || false;
    this.previousButtons.set(key, pressed);
    return pressed && !previous;
  }

  #recordButtons(gamepad) {
    for (let index = 0; index < gamepad.buttons.length; index += 1) {
      this.#pressedThisFrame(gamepad, index);
    }
  }

  #menuDirection(gamepad, state) {
    const horizontal = applyGamepadDeadzone(
      gamepad.axes?.[0],
      state.movementDeadzone,
    );
    const vertical = applyGamepadDeadzone(
      gamepad.axes?.[1],
      state.movementDeadzone,
    );
    if (buttonPressed(gamepad, 12) || vertical < -0.55) return "up";
    if (buttonPressed(gamepad, 13) || vertical > 0.55) return "down";
    if (buttonPressed(gamepad, 14) || horizontal < -0.55) return "left";
    if (buttonPressed(gamepad, 15) || horizontal > 0.55) return "right";
    return null;
  }

  #updateMenu(gamepad, timestamp, state) {
    const direction = this.#menuDirection(gamepad, state);
    if (!direction) {
      this.previousMenuDirection = null;
    } else if (
      direction !== this.previousMenuDirection
      || timestamp >= this.menuRepeatAt
    ) {
      this.onMenuDirection(direction);
      this.menuRepeatAt = timestamp + (
        direction === this.previousMenuDirection ? 110 : 360
      );
      this.previousMenuDirection = direction;
    }
    if (this.#pressedThisFrame(gamepad, 0)) this.onMenuAccept();
    if (this.#pressedThisFrame(gamepad, 1)) this.onMenuBack();
    if (this.#pressedThisFrame(gamepad, 9)) this.onOpenMenu();
    this.#pressedThisFrame(gamepad, 2);
    this.#pressedThisFrame(gamepad, 3);
  }

  #updateGameplay(gamepad, deltaSeconds, state) {
    const controller = this.getController();
    const mounted = this.isForkliftMounted();
    const horizontal = applyGamepadDeadzone(
      gamepad.axes?.[0],
      state.movementDeadzone,
    );
    const vertical = applyGamepadDeadzone(
      gamepad.axes?.[1],
      state.movementDeadzone,
    );
    const leftTrigger = buttonValue(gamepad, 6);
    const rightTrigger = buttonValue(gamepad, 7);
    // 1ST_READ 0x0c0c9776 reads the original pad independently of locomotion:
    // either trigger, any D-pad direction, or a left-stick byte outside [126,130].
    const stickActive = [0, 1].some(axis => {
      const value = gamepad.axes?.[axis] || 0;
      const byte = 128 + Math.round(value * (value < 0 ? 128 : 127));
      return byte < 126 || byte > 130;
    });
    const directionHeld = [12, 13, 14, 15].some(index => buttonPressed(gamepad, index));
    this.actions?.setButton("gamepad", "nativePadActivity", !mounted && (
      stickActive || directionHeld || Math.round(255 * Math.max(leftTrigger, rightTrigger)) > 0
    ));
    this.actions?.setValue("gamepad", "moveX", horizontal);
    this.actions?.setValue(
      "gamepad",
      "moveY",
      mounted ? rightTrigger - leftTrigger : -vertical,
    );
    this.actions?.setButton(
      "gamepad",
      "run",
      !mounted && buttonPressed(gamepad, 6),
    );
    this.actions?.setButton(
      "gamepad",
      "runModifier",
      !mounted && buttonPressed(gamepad, 6),
    );
    this.actions?.setButton(
      "gamepad",
      "liftRaise",
      mounted && buttonPressed(gamepad, 0),
    );
    this.actions?.setButton(
      "gamepad",
      "liftLower",
      mounted && buttonPressed(gamepad, 1),
    );
    if (!controller) {
      this.#recordButtons(gamepad);
      return;
    }
    this.#updateCamera(controller, gamepad, deltaSeconds, state);
    if (mounted) this.#updateZoom(controller, gamepad, deltaSeconds);

    const leftShoulderPressed = this.#pressedThisFrame(gamepad, 4);
    const rightShoulderPressed = this.#pressedThisFrame(gamepad, 5);
    const rightTriggerPressed = this.#pressedThisFrame(gamepad, 7);
    const interactPressed = this.#pressedThisFrame(gamepad, 0);
    const dialoguePressed = this.#pressedThisFrame(gamepad, 1);
    const notebookPressed = this.#pressedThisFrame(gamepad, 2);
    const inventoryPressed = this.#pressedThisFrame(gamepad, 3);
    const viewPressed = this.#pressedThisFrame(gamepad, 8);
    const menuPressed = this.#pressedThisFrame(gamepad, 9);

    if (!mounted && leftShoulderPressed) {
      controller.toggleRun?.();
    }
    const cameraToggleRequested = (
      !mounted
      && (rightShoulderPressed || rightTriggerPressed)
    );
    if (cameraToggleRequested) {
      controller.setFirstPerson?.(!controller.firstPerson);
    }

    if (interactPressed && !mounted) this.onInteract();
    if (dialoguePressed && !mounted) {
      this.onDialogueAdvance();
    }
    if (notebookPressed) {
      if (mounted) controller.setFirstPerson?.(!controller.firstPerson);
      else this.onOpenNotebook();
    }
    if (inventoryPressed) {
      if (mounted) this.onExitForklift();
      else this.onOpenInventory();
    }
    if (viewPressed && !mounted) this.onToggleCombat();
    if (menuPressed) this.onOpenMenu();
  }

  #updatePool(gamepad, state) {
    const horizontal = applyGamepadDeadzone(
      gamepad.axes?.[0],
      state.movementDeadzone,
    );
    const vertical = applyGamepadDeadzone(
      gamepad.axes?.[1],
      state.movementDeadzone,
    );
    this.onPoolDirection(horizontal, -vertical);
    if (this.#pressedThisFrame(gamepad, 0)) this.onPoolAction("primary");
    if (this.#pressedThisFrame(gamepad, 1)) this.onPoolAction("resetSpin");
    if (this.#pressedThisFrame(gamepad, 2)) this.onPoolAction("lowView");
    if (this.#pressedThisFrame(gamepad, 3)) this.onPoolAction("moveCueBall");
    if (this.#pressedThisFrame(gamepad, 9)) this.onPoolAction("leave");
  }

  #updateCamera(controller, gamepad, deltaSeconds, state) {
    const lookXAxis = state.lookXAxis ?? 2;
    const lookYAxis = state.lookYAxis ?? 3;
    const lookAxes = (gamepad.rawAxes && (lookXAxis !== 2 || lookYAxis !== 3))
      ? gamepad.rawAxes
      : gamepad.axes;
    const horizontal = applyGamepadDeadzone(
      (lookAxes?.[lookXAxis] || 0)
        * (state.lookXAxisSign ?? 1),
      state.lookDeadzone,
    );
    const vertical = applyGamepadDeadzone(
      (lookAxes?.[lookYAxis] || 0)
        * (state.lookYAxisSign ?? 1),
      state.lookDeadzone,
    );
    const verticalDirection = state.invertLookY ? -1 : 1;
    const active = horizontal !== 0 || vertical !== 0;
    controller.setGamepadLookActive?.(active);
    controller.orbitBy?.(
      horizontal * state.lookSensitivity * 2.4 * deltaSeconds,
      vertical * verticalDirection * state.lookSensitivity * 1.8 * deltaSeconds,
    );
  }

  #updateZoom(controller, gamepad, deltaSeconds) {
    const zoomOut = buttonPressed(gamepad, 4);
    const zoomIn = buttonPressed(gamepad, 5);
    if (zoomOut === zoomIn) {
      this.zoomAccumulator = 0;
      return;
    }
    this.zoomAccumulator += deltaSeconds * 8;
    while (this.zoomAccumulator >= 1) {
      controller.applyCameraZoom?.(zoomOut ? 1 : -1);
      this.zoomAccumulator -= 1;
    }
  }

}
