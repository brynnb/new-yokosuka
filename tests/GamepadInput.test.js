import assert from "node:assert/strict";
import test from "node:test";

import {
  GamepadInput,
  applyGamepadDeadzone,
  detectXboxRawLayout,
  gamepadHasActiveInput,
  gamepadSuitabilityScore,
  isXboxControllerId,
  normalizeGamepad,
  selectPreferredGamepad,
} from "../play/input/GamepadInput.js";
import {
  INPUT_CONTEXTS,
  InputActionSystem,
  createGameplayActionMaps,
} from "../play/input/InputActions.js";
import { StoryQteRuntime } from "../play/scripts/StoryQteRuntime.js";

function pad({ axes = [0, 0, 0, 0], pressed = [], values = {} } = {}) {
  return {
    id: "Standard Test Pad",
    index: 0,
    connected: true,
    mapping: "standard",
    axes,
    buttons: Array.from({ length: 16 }, (_, index) => ({
      pressed: pressed.includes(index),
      value: values[index] ?? (pressed.includes(index) ? 1 : 0),
    })),
  };
}

function preferences(overrides = {}) {
  const state = {
    enabled: true,
    selectedGamepadId: null,
    movementDeadzone: 0.2,
    lookDeadzone: 0.15,
    lookSensitivity: 1,
    invertLookY: false,
    lookXAxis: 2,
    lookYAxis: 3,
    lookXAxisSign: 1,
    lookYAxisSign: 1,
    ...overrides,
  };
  return {
    getState: () => state,
    subscribe: () => () => {},
    setSelectedGamepadId: (id) => {
      state.selectedGamepadId = id;
    },
  };
}

function controller() {
  return {
    keys: new Set(),
    firstPerson: false,
    cameraDistance: 3,
    thirdPersonCameraDistance: 3,
    options: { cameraMinDistance: 0.9 },
    movements: [],
    orbits: [],
    zooms: [],
    gamepadLookStates: [],
    runToggled: false,
    setTouchMovement(x, y, options) {
      this.movements.push([x, y, options]);
    },
    clearTouchMovement() {},
    orbitBy(x, y) {
      this.orbits.push([x, y]);
    },
    setGamepadLookActive(active) {
      this.gamepadLookStates.push(active);
    },
    applyCameraZoom(direction) {
      this.zooms.push(direction);
    },
    setFirstPerson(enabled) {
      this.firstPerson = enabled;
    },
    toggleRun() {
      this.runToggled = !this.runToggled;
    },
  };
}

test("gamepad deadzones rescale the usable analog range", () => {
  assert.equal(applyGamepadDeadzone(0.1, 0.2), 0);
  assert.equal(applyGamepadDeadzone(-0.1, 0.2), 0);
  assert.equal(applyGamepadDeadzone(1, 0.2), 1);
  assert.equal(applyGamepadDeadzone(-1, 0.2), -1);
  assert.ok(applyGamepadDeadzone(0.6, 0.2) > 0.49);
});

test("active gamepad input ignores stick and trigger drift", () => {
  const state = preferences().getState();
  assert.equal(gamepadHasActiveInput(pad({
    axes: [0.1, -0.1, 0.1, -0.1],
    values: { 6: 0.2 },
  }), state), false);
  assert.equal(gamepadHasActiveInput(pad({
    axes: [0, 0, 0.4, 0],
  }), state), true);
  assert.equal(gamepadHasActiveInput(pad({ pressed: [0] }), state), true);
});

test("source activity slot samples both triggers, every D-pad direction and the native left-stick byte bounds", () => {
  let current = pad();
  const actions = new InputActionSystem();
  const input = new GamepadInput({preferences: preferences(), getGamepads: () => [current], actions});
  let time = 0;
  const sample = options => {
    current = pad(options);
    input.update(time += 16);
    return actions.snapshot(INPUT_CONTEXTS.EXPLORATION).held("nativePadActivity");
  };
  sample();
  sample();
  for (const index of [12, 13, 14, 15]) assert.equal(sample({pressed: [index]}), true);
  for (const index of [6, 7]) assert.equal(sample({values: {[index]: 1 / 255}}), true);
  assert.equal(sample({axes: [0, 0, 1, -1], pressed: [0, 1, 2, 3]}), false);
  const axis = byte => (byte - 128) / (byte < 128 ? 128 : 127);
  assert.equal(sample({axes: [axis(126), axis(130)]}), false);
  assert.equal(sample({axes: [axis(125), 0]}), true);
  assert.equal(sample({axes: [0, axis(131)]}), true);
  assert.equal(sample(), false);
  input.dispose();
});

test("gamepad selection prefers a real standard controller over passthrough input", () => {
  const passthrough = {
    ...pad(),
    id: "Mouse passthrough (absolute)",
    index: 0,
    mapping: "",
  };
  const xbox = {
    ...pad(),
    id: "Xbox Wireless Controller",
    index: 1,
  };
  assert.ok(
    gamepadSuitabilityScore(xbox) > gamepadSuitabilityScore(passthrough),
  );
  assert.equal(selectPreferredGamepad([passthrough, xbox]), xbox);
});

test("gamepad selection retains an available saved controller", () => {
  const xbox = { ...pad(), id: "Xbox Wireless Controller", index: 0 };
  const saved = {
    ...pad(),
    id: "My Raw Gamepad",
    index: 1,
    mapping: "",
  };
  assert.equal(
    selectPreferredGamepad([xbox, saved], saved.id),
    saved,
  );
});

test("standard gamepad drives analog movement, camera, and actions", () => {
  let currentPad = pad();
  const activePad = pad({
    axes: [0.6, -0.8, 0.5, -0.4],
    pressed: [0],
    values: { 6: 0.9 },
  });
  const player = controller();
  const actionSystem = new InputActionSystem();
  const actions = [];
  const activeDevices = [];
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [currentPad],
    actions: actionSystem,
    getController: () => player,
    onActiveInput: (device) => activeDevices.push(device),
    onInteract: () => actions.push("interact"),
  });
  input.update(0);
  input.update(16);
  currentPad = activePad;
  input.update(32);
  const snapshot = actionSystem.snapshot(INPUT_CONTEXTS.EXPLORATION);
  assert.ok(snapshot.value("moveX") > 0);
  assert.ok(snapshot.value("moveY") > 0);
  assert.equal(snapshot.held("run"), true);
  assert.ok(player.orbits.at(-1)[0] > 0);
  assert.ok(player.orbits.at(-1)[1] < 0);
  assert.equal(player.gamepadLookStates.at(-1), true);
  assert.deepEqual(activeDevices, ["gamepad"]);
  assert.deepEqual(actions, ["interact"]);

  currentPad = pad();
  input.update(48);
  currentPad = pad({ values: { 7: 1 } });
  input.update(64);
  assert.equal(player.firstPerson, true);
  currentPad = pad();
  input.update(80);
  currentPad = pad({ pressed: [5] });
  input.update(96);
  assert.equal(player.firstPerson, false);
  input.dispose();
  assert.equal(player.gamepadLookStates.at(-1), false);
});

test("Story QTE owns gamepad buttons and does not inherit or leak held input", () => {
  let currentPad=pad(),qteVisible=false;
  const results=[],actions=[],player=controller(),actionSystem=new InputActionSystem();
  const qte=new StoryQteRuntime({now:()=>0,schedule:()=>1,cancel(){},present(){},finish:outcome=>results.push(outcome)});
  const input=new GamepadInput({preferences:preferences(),getGamepads:()=>[currentPad],getController:()=>player,
    actions:actionSystem,isStoryQteActive:()=>qteVisible,onStoryQteButton:(code,pressed)=>pressed?qte.press(code):qte.release(code),
    onInteract:()=>actions.push("interact"),onDialogueAdvance:()=>actions.push("advance"),onOpenNotebook:()=>actions.push("notebook")});
  input.update(0);input.update(16);
  currentPad=pad({pressed:[1]});input.update(32);assert.deepEqual(actions,["advance"]);
  qteVisible=true;qte.start({buttons:["B","A","B","A"],windowMs:2000});
  input.update(48);assert.equal(qte.active.index,0); // Held dialogue B is suppressed.
  for(const [at,pressed] of [[64,[]],[80,[1]],[96,[]],[112,[0]],[128,[]],[144,[1]],[160,[]],[176,[0]]]) {
    currentPad=pad({pressed});input.update(at);
  }
  assert.deepEqual(results,["success"]);assert.deepEqual(actions,["advance"]);
  assert.equal(actionSystem.snapshot(INPUT_CONTEXTS.EXPLORATION).value("moveY"),0);
  qteVisible=false;input.update(192);input.update(208); // A remains held after the QTE.
  assert.deepEqual(actions,["advance"]);
  currentPad=pad();input.update(224);input.update(240);
  currentPad=pad({pressed:[0]});input.update(256);
  assert.deepEqual(actions,["advance","interact"]);input.dispose();
});

test("Story QTE directions merge stick and d-pad and support held chords", () => {
  let currentPad=pad(),active=true;
  const results=[],events=[];
  const qte=new StoryQteRuntime({now:()=>0,schedule:()=>1,cancel(){},present(){},finish:outcome=>results.push(outcome)});
  const input=new GamepadInput({preferences:preferences(),getGamepads:()=>[currentPad],isStoryQteActive:()=>active,
    onStoryQteButton:(code,pressed)=>{events.push([code,pressed]);if(pressed)qte.press(code);else qte.release(code);}});
  input.update(0);input.update(16);
  qte.start({steps:[{buttons:["Left","A"],windowMs:2000},{buttons:["Right"],windowMs:2000}]});
  currentPad=pad({axes:[-1,0,0,0]});input.update(32);
  currentPad=pad({axes:[-1,0,0,0],pressed:[0,14]});input.update(48);
  assert.equal(qte.active.index,1);
  currentPad=pad({pressed:[14]});input.update(64); // Stick released; d-pad still holds Left.
  assert.equal(events.filter(([code,pressed])=>code==="Left"&&!pressed).length,0);
  currentPad=pad();input.update(80);
  currentPad=pad({pressed:[15]});input.update(96);
  assert.deepEqual(results,["success"]);
  active=false;input.update(112);input.dispose();
});

test("disconnecting or disabling a gamepad releases a held Story QTE button", () => {
  let currentPad=pad(),active=true;
  const events=[],prefs=preferences();
  const input=new GamepadInput({preferences:prefs,getGamepads:()=>currentPad?[currentPad]:[],isStoryQteActive:()=>active,
    onStoryQteButton:(code,pressed)=>events.push([code,pressed])});
  input.update(0);input.update(16);currentPad=pad({pressed:[0]});input.update(32);
  currentPad=null;input.update(48);assert.deepEqual(events,[["A",true],["A",false]]);
  currentPad=pad();input.update(64);input.update(80);currentPad=pad({pressed:[1]});input.update(96);
  prefs.getState().enabled=false;input.update(112);
  assert.deepEqual(events.slice(-2),[["B",true],["B",false]]);input.dispose();
});

test("Dreamcast-style gamepad buttons open notebook, inventory, and settings", () => {
  let currentPad = pad();
  const actions = [];
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [currentPad],
    getController: () => controller(),
    onOpenNotebook: () => actions.push("notebook"),
    onOpenInventory: () => actions.push("inventory"),
    onOpenMenu: () => actions.push("settings"),
  });

  input.update(0);
  input.update(8);
  currentPad = pad({ pressed: [2] });
  input.update(16);
  currentPad = pad();
  input.update(32);
  currentPad = pad({ pressed: [3] });
  input.update(48);
  currentPad = pad();
  input.update(64);
  currentPad = pad({ pressed: [9] });
  input.update(80);

  assert.deepEqual(actions, ["notebook", "inventory", "settings"]);
  input.dispose();
});

test("left shoulder toggles the persistent run preference", () => {
  let currentPad = pad();
  const player = controller();
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [currentPad],
    getController: () => player,
  });

  input.update(0);
  input.update(8);
  currentPad = pad({ pressed: [4] });
  input.update(16);
  input.update(32);
  assert.equal(player.runToggled, true);
  currentPad = pad();
  input.update(48);
  currentPad = pad({ pressed: [4] });
  input.update(64);
  assert.equal(player.runToggled, false);
  input.dispose();
});

test("left trigger drift does not pull the camera into first person", () => {
  const player = controller();
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [pad({ values: { 6: 0.2 } })],
    getController: () => player,
  });
  input.update(0);
  input.update(1000);
  assert.equal(player.cameraDistance, 3);
  assert.equal(player.firstPerson, false);
  input.dispose();
});

test("camera look uses the saved raw-controller axes and directions", () => {
  const player = controller();
  let currentPad = pad();
  const input = new GamepadInput({
    preferences: preferences({
      lookXAxis: 5,
      lookYAxis: 4,
      lookXAxisSign: -1,
      lookYAxisSign: -1,
    }),
    getGamepads: () => [currentPad],
    getController: () => player,
  });
  input.update(0);
  input.update(16);
  currentPad = pad({ axes: [0, 0, 0, 0, 0.7, -0.8] });
  input.update(32);
  assert.ok(player.orbits.at(-1)[0] > 0);
  assert.ok(player.orbits.at(-1)[1] < 0);
  input.dispose();
});

test("forklift mapping uses triggers for travel and face buttons for forks", () => {
  const player = controller();
  const actionSystem = new InputActionSystem();
  let currentPad = pad();
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [currentPad],
    actions: actionSystem,
    getController: () => player,
    isForkliftMounted: () => true,
  });
  input.update(0);
  input.update(16);
  currentPad = pad({
    axes: [-0.5, 0, 0, 0],
    pressed: [0],
    values: { 6: 0.25, 7: 0.8 },
  });
  input.update(32);
  const snapshot = actionSystem.snapshot(INPUT_CONTEXTS.FORKLIFT);
  assert.ok(snapshot.value("steering") < 0);
  assert.equal(snapshot.value("throttle"), 0.55);
  assert.equal(snapshot.value("lift"), 1);
  assert.equal(player.keys.has("KeyR"), false);
  input.dispose();
});

test("gamepad release never clears keyboard-owned forklift controls", () => {
  const player = controller();
  player.keys.add("KeyE");
  const actionSystem = new InputActionSystem({
    actionMaps: createGameplayActionMaps(),
  });
  actionSystem.setButton("keyboard", "KeyE", true);
  const input = new GamepadInput({
    preferences: preferences({ enabled: false }),
    getGamepads: () => [pad()],
    actions: actionSystem,
    getController: () => player,
    isForkliftMounted: () => true,
  });
  input.update(0);
  assert.equal(player.keys.has("KeyE"), true);
  assert.equal(
    actionSystem.snapshot(INPUT_CONTEXTS.FORKLIFT).value("lift"),
    1,
  );
  input.dispose();
});

test("menu mode repeats directions and maps A and B to navigation actions", () => {
  let currentPad = pad();
  const actions = [];
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [currentPad],
    isMenuActive: () => true,
    onMenuDirection: (direction) => actions.push(direction),
    onMenuAccept: () => actions.push("accept"),
    onMenuBack: () => actions.push("back"),
  });
  input.update(0);
  input.update(16);
  currentPad = pad({ axes: [0, 1, 0, 0], pressed: [0] });
  input.update(100);
  input.update(500);
  currentPad = pad({ pressed: [1] });
  input.update(600);
  assert.deepEqual(actions, ["down", "accept", "down", "back"]);
  input.dispose();
});

test("pool mapping uses the left stick and dedicated face-button actions", () => {
  const directions = [];
  const actions = [];
  let currentPad = pad();
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [currentPad],
    isPoolActive: () => true,
    onPoolDirection: (horizontal, vertical) => {
      directions.push([horizontal, vertical]);
    },
    onPoolAction: (action) => actions.push(action),
  });
  input.update(0);
  input.update(16);
  currentPad = pad({
    axes: [0.6, -0.7, 0, 0],
    pressed: [0, 2],
  });
  input.update(32);
  assert.ok(directions.at(-1)[0] > 0);
  assert.ok(directions.at(-1)[1] > 0);
  assert.deepEqual(actions, ["primary", "lowView"]);
  input.dispose();
});

test("a connecting gamepad cannot emit phantom menu actions", () => {
  let currentPad = null;
  const actions = [];
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => currentPad ? [currentPad] : [],
    isMenuActive: () => true,
    onMenuBack: () => actions.push("back"),
    onOpenMenu: () => actions.push("settings"),
  });

  input.update(0);
  currentPad = pad({ pressed: [1, 9] });
  input.update(16);
  input.update(32);
  currentPad = pad();
  input.update(48);
  input.update(64);
  assert.deepEqual(actions, []);

  currentPad = pad({ pressed: [9] });
  input.update(80);
  assert.deepEqual(actions, ["settings"]);
  input.dispose();
});

test("combat gamepad mode routes Dreamcast buttons to combat and blocks exploration menus", () => {
  let currentPad = pad();
  let inCombat = true;
  const explorationActions = [];
  const combatEvents = [];
  const combatInput = {
    virtualGuard: false,
    virtualRun: false,
    setVirtualGuard(v) { this.virtualGuard = v; },
    setVirtualRun(v) { this.virtualRun = v; },
    clearVirtualState() { this.virtualGuard = false; this.virtualRun = false; },
    pressDirection(d) { combatEvents.push(`dir:${d}`); },
    pressTargetChange(d) { combatEvents.push(`target:${d}`); },
    pressAttack(a) { combatEvents.push(`atk:${a}`); },
  };
  const actionSystem = new InputActionSystem();
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [currentPad],
    actions: actionSystem,
    getController: () => controller(),
    isCombatActive: () => inCombat,
    getCombatInput: () => combatInput,
    onInteract: () => explorationActions.push("interact"),
    onDialogueAdvance: () => explorationActions.push("dialogue"),
    onOpenNotebook: () => explorationActions.push("notebook"),
    onOpenInventory: () => explorationActions.push("inventory"),
    onOpenMenu: () => explorationActions.push("menu"),
  });

  // Neutral readiness frames
  input.update(0);
  input.update(16);

  // X (hand), A (leg), B (throw), Y (guard), LT (run), LB/RB (target), D-pad up
  currentPad = pad({ axes: [0.5, -0.85, 0, 0], pressed: [2, 3, 4, 12], values: { 6: 0.9 } });
  input.update(32);
  assert.equal(combatInput.virtualGuard, true);
  assert.equal(combatInput.virtualRun, true);
  assert.ok(combatEvents.includes("atk:hand"));
  assert.ok(combatEvents.includes("target:left"));
  assert.ok(combatEvents.includes("dir:up"));
  assert.deepEqual(explorationActions, []);
  assert.ok(actionSystem.value("gamepad", "moveX") > 0);
  assert.ok(actionSystem.value("gamepad", "moveY") > 0);

  currentPad = pad({ pressed: [0, 1, 5, 13] });
  input.update(48);
  assert.ok(combatEvents.includes("atk:leg"));
  assert.ok(combatEvents.includes("atk:throw"));
  assert.ok(combatEvents.includes("target:right"));
  assert.ok(combatEvents.includes("dir:down"));
  assert.deepEqual(explorationActions, []);

  // Leaving combat releases held virtual guard/run cleanly.
  currentPad = pad({ pressed: [3], values: { 6: 0.9 } });
  input.update(64);
  assert.equal(combatInput.virtualGuard, true);
  inCombat = false;
  input.update(80);
  assert.equal(combatInput.virtualGuard, false);
  assert.equal(combatInput.virtualRun, false);
  input.dispose();
});

test("virtual pointers like keyd are ignored and never trap selection over an Xbox controller", () => {
  const keyd = {
    id: "keyd virtual pointer",
    index: 0,
    connected: true,
    mapping: "",
    axes: [0, 0],
    buttons: Array.from({ length: 8 }, () => ({ pressed: false, value: 0 })),
  };
  const xpad = {
    id: "Microsoft X-Box 360 pad",
    index: 1,
    connected: true,
    mapping: "",
    axes: [0, 0, -1, 0, 0, -1, 0, 0],
    buttons: Array.from({ length: 11 }, () => ({ pressed: false, value: 0 })),
  };
  assert.equal(isXboxControllerId(xpad.id), true);
  assert.ok(gamepadSuitabilityScore(keyd) < 0);
  assert.ok(gamepadSuitabilityScore(xpad) > 0);
  assert.equal(selectPreferredGamepad([keyd]), null);
  assert.equal(selectPreferredGamepad([keyd, xpad], keyd.id), xpad);
});

test("raw Linux xpad Xbox controllers normalize resting triggers, right stick, D-pad, View, and Menu", () => {
  const rawXpad = ({ axes = [0, 0, -1, 0, 0, -1, 0, 0], pressed = [] } = {}) => ({
    id: "Microsoft X-Box 360 pad",
    index: 0,
    connected: true,
    mapping: "",
    axes,
    buttons: Array.from({ length: 11 }, (_, index) => ({
      pressed: pressed.includes(index),
      value: pressed.includes(index) ? 1 : 0,
    })),
  });
  assert.equal(detectXboxRawLayout(rawXpad()), "xbox-linux-xpad");
  // Resting -1.0 triggers must NOT look like active stick input.
  assert.equal(gamepadHasActiveInput(rawXpad(), preferences().getState()), false);

  let current = rawXpad();
  const player = controller();
  const actionSystem = new InputActionSystem();
  const events = [];
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [current],
    actions: actionSystem,
    getController: () => player,
    onOpenMenu: () => events.push("menu"),
    onToggleCombat: () => events.push("toggleCombat"),
  });

  // Neutral readiness must pass immediately even with -1.0 resting trigger axes.
  input.update(0);
  input.update(16);
  assert.equal(input.inputReady, true);

  // Pull LT (axes[2]=+1), move Right Stick right (axes[3]=0.8), press View (raw 6) & Menu (raw 7)
  current = rawXpad({ axes: [0.5, -0.6, 1, 0.8, 0, -1, -1, 0], pressed: [6, 7] });
  input.update(32);
  const snapshot = actionSystem.snapshot(INPUT_CONTEXTS.EXPLORATION);
  assert.ok(snapshot.value("moveX") > 0);
  assert.ok(snapshot.value("moveY") > 0);
  assert.equal(snapshot.held("run"), true);
  assert.ok(player.orbits.at(-1)[0] > 0);
  assert.deepEqual(events, ["toggleCombat", "menu"]);

  // D-pad hat on axes[6]/axes[7] normalizes into standard buttons 12..15.
  const norm = normalizeGamepad(rawXpad({ axes: [0, 0, -1, 0, 0, -1, -1, 1] }));
  assert.equal(norm.buttons[14].pressed, true); // Left
  assert.equal(norm.buttons[13].pressed, true); // Down
  assert.equal(norm.buttons[12].pressed, false);
  input.dispose();
});

test("raw Linux Bluetooth hid-generic Xbox Wireless controllers map face buttons, triggers, and Menu", () => {
  const rawBt = {
    id: "045e-0b13-Xbox Wireless Controller",
    index: 0,
    connected: true,
    mapping: "",
    axes: [0, 0, 0.6, -0.5, 1, -1, 0, -1],
    buttons: Array.from({ length: 16 }, (_, index) => ({
      pressed: [3, 4, 6, 11].includes(index), // X, Y, LB, Menu
      value: [3, 4, 6, 11].includes(index) ? 1 : 0,
    })),
  };
  assert.equal(detectXboxRawLayout(rawBt), "xbox-linux-bt-hid");
  const norm = normalizeGamepad(rawBt);
  assert.equal(norm.buttons[2].pressed, true);  // X
  assert.equal(norm.buttons[3].pressed, true);  // Y
  assert.equal(norm.buttons[4].pressed, true);  // LB
  assert.equal(norm.buttons[6].pressed, false); // LT resting at -1
  assert.equal(norm.buttons[7].pressed, true);  // RT pulled to +1
  assert.equal(norm.buttons[9].pressed, true);  // Menu
  assert.equal(norm.buttons[12].pressed, true); // D-pad Up
  assert.equal(norm.axes[2], 0.6);
  assert.equal(norm.axes[3], -0.5);
});

test("Xbox A or Menu continues past the Press Any Key intro prompt", () => {
  let current = pad();
  let introVisible = true;
  let continued = 0;
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [current],
    isIntroPromptActive: () => introVisible,
    onIntroContinue: () => {
      continued += 1;
      introVisible = false;
    },
  });
  input.update(0);
  input.update(16);
  current = pad({ pressed: [0] });
  input.update(32);
  assert.equal(continued, 1);
  input.dispose();
});

test("Excite QTE arcade cabinet maps Xbox A/B/D-pad/Start/View cleanly without leaking entry press", () => {
  let current = pad();
  let arcadeQteOpen = false;
  const actions = [];
  const exploration = [];
  const input = new GamepadInput({
    preferences: preferences(),
    getGamepads: () => [current],
    getController: () => controller(),
    isPaused: () => arcadeQteOpen,
    isArcadeQteActive: () => arcadeQteOpen,
    onArcadeQteInput: (code) => actions.push(code),
    onInteract: () => exploration.push("interact"),
  });

  // Neutral readiness frames
  input.update(0);
  input.update(16);

  // Hold A to interact with the Excite QTE cabinet, then open Excite QTE while A is still held.
  current = pad({ pressed: [0] });
  input.update(32);
  assert.deepEqual(exploration, ["interact"]);
  arcadeQteOpen = true;
  input.update(48); // Held A on entry must be suppressed
  assert.deepEqual(actions, []);

  // Release A, then press Start -> Down -> A -> B -> Left -> View (exit)
  current = pad();
  input.update(64);
  for (const [t, state] of [
    [80, { pressed: [9] }],
    [96, {}],
    [112, { pressed: [13] }],
    [128, {}],
    [144, { pressed: [0] }],
    [160, {}],
    [176, { pressed: [1] }],
    [192, {}],
    [208, { axes: [-0.9, 0, 0, 0] }],
    [224, {}],
    [240, { pressed: [8] }],
  ]) {
    current = pad(state);
    input.update(t);
  }
  assert.deepEqual(actions, ["Start", "Down", "A", "B", "Left", "exit"]);

  // Exiting Excite QTE while button 8/0 is held must not trigger exploration interact.
  arcadeQteOpen = false;
  current = pad({ pressed: [0] });
  input.update(256);
  assert.deepEqual(exploration, ["interact"]);
  input.dispose();
});
