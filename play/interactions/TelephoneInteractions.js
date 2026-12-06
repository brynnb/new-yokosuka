import * as BABYLON from "../../src/rendering/babylonCore.js";
import { telephoneReceiverBindingForTag } from "../scripts/TelephoneReceiverBindings.js";

export const TELEPHONE_STATES = Object.freeze({
  IDLE: "idle",
  APPROACHING: "approaching",
  PICKING_UP: "picking_up",
  DIALING: "dialing",
  RINGING: "ringing",
  HANGING_UP: "hanging_up",
});

export const TELEPHONE_MAX_DIGITS = 11;
export const TELEPHONE_TICK_RATE = 30;

// Native Dreamcast sound cues from 1ST_READ.BIN TELM controller (0x0c16d40a..0x0c16fbc2),
// SYSTEM1.SND (group ab05), and F1OMOYAA.SND (group ab06).
export const TELEPHONE_AUDIO_CUES = Object.freeze({
  pickup: Object.freeze({ bank: "f1omoyaa", commandHex: "ab060000", extension: "wav" }),
  hangup: Object.freeze({ bank: "f1omoyaa", commandHex: "ab060100", extension: "webm" }),
  dialTone: Object.freeze({ bank: "system1", commandHex: "ab050600", extension: "webm" }),
  rotaryWind: Object.freeze({ bank: "system1", commandHex: "ab050000", extension: "webm" }),
  rotaryReturn: Object.freeze({ bank: "system1", commandHex: "ab050100", extension: "webm" }),
  keypadPress: Object.freeze({ bank: "system1", commandHex: "ab050200", extension: "webm" }),
  keypadRelease: Object.freeze({ bank: "system1", commandHex: "ab050300", extension: "webm" }),
  ringback: Object.freeze({ bank: "system1", commandHex: "ab050400", extension: "webm" }),
  coinInsert: Object.freeze({ bank: "system1", commandHex: "ab050800", extension: "webm" }),
  busyTone: Object.freeze({ bank: "system1", commandHex: "ab050900", extension: "webm" }),
});

// Native Shenmue I telephone profiles across Hazuki Residence, Dobuita, and Harbor/Sakuragaoka.
// Motion names match M_FREE.BIN; receiver render key is 3 on TELS514G, TELM402G, and TELM405G.
export const TELEPHONE_PROFILES = Object.freeze({
  hazuki: Object.freeze({
    id: "hazuki",
    label: "Telephone",
    dialMode: "rotary",
    payphone: false,
    receiverTag: "TEL_",
    emoteId: "phoneHazuki",
    pickupFrames: 122,
    pickupAttachTick: 36,
    hangupFrames: 104,
    hangupDetachTick: 62,
    standOffset: Object.freeze([0, 0, 0.72]),
    camera: Object.freeze({
      yawOffset: 0.42,
      pitch: 0.16,
      distance: 1.55,
      fov: 0.96, // ~55 deg, matching JOMO ECAM 3035
    }),
  }),
  dobuita: Object.freeze({
    id: "dobuita",
    label: "Payphone",
    dialMode: "rotary",
    payphone: true,
    receiverTag: "TEL0",
    emoteId: "phoneCounter",
    pickupFrames: 110,
    pickupAttachTick: 34,
    hangupFrames: 110,
    hangupDetachTick: 66,
    standOffset: Object.freeze([0, 0, 0.68]),
    camera: Object.freeze({
      yawOffset: 0.38,
      pitch: 0.14,
      distance: 1.5,
      fov: 0.96,
    }),
  }),
  booth: Object.freeze({
    id: "booth",
    label: "Telephone booth",
    dialMode: "keypad",
    payphone: true,
    receiverTag: "BTEL",
    emoteId: "phoneBooth",
    pickupFrames: 103,
    pickupAttachTick: 32,
    hangupFrames: 69,
    hangupDetachTick: 42,
    standOffset: Object.freeze([0, 0, 0.64]),
    camera: Object.freeze({
      yawOffset: 0.34,
      pitch: 0.12,
      distance: 1.35,
      fov: 1.0, // ~57 deg for tight booth framing
    }),
  }),
});

export const SHENMUE_DIRECTORY_NUMBERS = Object.freeze({
  "117": "Time service (117)",
  "177": "Weather forecast (177)",
  "104": "Directory assistance (104)",
  "0468615647": "Master Chen · Warehouse 8",
  "615647": "Master Chen · Warehouse 8",
});

function signedRenderKey(node) {
  if (Number.isInteger(node?.renderKey)) return node.renderKey;
  const low16 = Number(node?.flag) & 0xffff;
  return low16 >= 0x8000 ? low16 - 0x10000 : low16;
}

export function resolveTelephoneProfile(inspectable) {
  if (!inspectable) return null;
  const tag = inspectable.objectTag
    || inspectable.root?._runtimePlacementRecord?.runtime?.objectTag
    || "";
  const model = inspectable.root?._filename
    || inspectable.root?._runtimePlacementRecord?.model
    || "";
  if (tag === "TEL_" || /TELS514G/i.test(model)) return TELEPHONE_PROFILES.hazuki;
  if (tag === "TEL0" || /TELM402G/i.test(model)) return TELEPHONE_PROFILES.dobuita;
  if (
    tag === "BTEL"
    || tag === "TBOX"
    || /TELM404G|TELM405G/i.test(model)
  ) {
    return TELEPHONE_PROFILES.booth;
  }
  return null;
}

export function telephoneInteractionPose(phoneRoot, profile) {
  if (!phoneRoot) return null;
  const [ox, oy, oz] = profile?.standOffset || [0, 0, 0.68];
  const world = phoneRoot.computeWorldMatrix?.(true);
  if (world) {
    const position = BABYLON.Vector3.TransformCoordinates(
      new BABYLON.Vector3(ox, oy, oz),
      world,
    );
    position.y = 0;
    const facing = BABYLON.Vector3.TransformNormal(
      new BABYLON.Vector3(0, 0, -1),
      world,
    );
    return { position, yaw: Math.atan2(facing.x, facing.z) };
  }
  const base = phoneRoot.getAbsolutePosition?.() || phoneRoot.position;
  if (!base) return null;
  const yaw = phoneRoot.rotation?.y ?? 0;
  return {
    position: new BABYLON.Vector3(
      base.x + Math.sin(yaw) * oz,
      0,
      base.z + Math.cos(yaw) * oz,
    ),
    yaw: yaw + Math.PI,
  };
}

export function telephoneCameraFraming(profile, actorYaw) {
  const cfg = profile?.camera || TELEPHONE_PROFILES.hazuki.camera;
  return {
    cameraYaw: actorYaw + Math.PI + cfg.yawOffset,
    cameraPitch: cfg.pitch,
    cameraDistance: cfg.distance,
    firstPerson: false,
    fov: cfg.fov,
  };
}

export function rotaryDialAngleRadians(digit) {
  const numeric = digit === "0" ? 10 : Number(digit);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 10) return 0;
  // Standard rotary dial sweep: ~54 deg for 1 up to ~270 deg for 0.
  return ((numeric + 1) / 12) * Math.PI * 1.5;
}

function findDialNode(root) {
  const nodes = root?._mt5Nodes || [];
  const match = nodes.find(node => signedRenderKey(node) === 1 && node.mesh);
  return match?.mesh || null;
}

function captureCameraState(controller, camera) {
  if (!controller) return null;
  return {
    cameraYaw: controller.cameraYaw,
    cameraPitch: controller.cameraPitch,
    cameraDistance: controller.cameraDistance,
    firstPerson: Boolean(controller.firstPerson),
    fov: Number.isFinite(camera?.fov) ? camera.fov : null,
  };
}

function applyCameraState(controller, camera, snapshot) {
  if (!controller || !snapshot) return;
  if (Number.isFinite(snapshot.cameraYaw)) controller.cameraYaw = snapshot.cameraYaw;
  if (Number.isFinite(snapshot.cameraPitch)) controller.cameraPitch = snapshot.cameraPitch;
  if (Number.isFinite(snapshot.cameraDistance)) controller.cameraDistance = snapshot.cameraDistance;
  if (typeof snapshot.firstPerson === "boolean") controller.firstPerson = snapshot.firstPerson;
  if (camera && Number.isFinite(snapshot.fov)) camera.fov = snapshot.fov;
}

function parseDialKey(event) {
  const code = event?.code || "";
  const key = event?.key || "";
  if (/^Digit([0-9])$/.test(code)) return code.slice(5);
  if (/^Numpad([0-9])$/.test(code)) return code.slice(6);
  if (/^[0-9*#]$/.test(key)) return key;
  return null;
}

export class TelephoneInteractions {
  constructor({
    getController,
    getCamera = () => null,
    getActorRoot = () => null,
    resolveTelephoneRoot = () => null,
    receiverAdapter = null,
    playEmote,
    clearEmote = () => {},
    runtimeEmotes = [],
    playSound = () => false,
    showHint = () => {},
    approach = null,
    onActiveChanged = () => {},
  } = {}) {
    this.getController = getController;
    this.getCamera = getCamera;
    this.getActorRoot = getActorRoot;
    this.resolveTelephoneRoot = resolveTelephoneRoot;
    this.receiverAdapter = receiverAdapter;
    this.playEmote = playEmote;
    this.clearEmote = clearEmote;
    this.runtimeEmotes = runtimeEmotes;
    this.playSound = playSound;
    this.showHint = showHint;
    this.approach = approach;
    this.onActiveChanged = onActiveChanged;
    this.active = null;
    this.generation = 0;
  }

  get state() {
    return this.active?.state || TELEPHONE_STATES.IDLE;
  }

  get busy() {
    return this.active !== null;
  }

  canHandle(inspectable) {
    return resolveTelephoneProfile(inspectable) !== null;
  }

  async enter(inspectable) {
    const profile = resolveTelephoneProfile(inspectable);
    if (!profile) return false;
    if (this.active) {
      if (this.active.inspectable === inspectable && this.active.state === TELEPHONE_STATES.DIALING) {
        return this.hangup();
      }
      return false;
    }

    const controller = this.getController?.();
    const camera = this.getCamera?.();
    const emote = this.runtimeEmotes.find(item => item.id === profile.emoteId) || null;
    const phoneRoot = this.resolveTelephoneRoot(profile.receiverTag) || inspectable.root;
    const binding = telephoneReceiverBindingForTag(profile.receiverTag);
    const dialNode = findDialNode(phoneRoot);
    const generation = ++this.generation;
    const abort = new AbortController();

    const session = {
      generation,
      owner: `telephone:${profile.id}:${generation}`,
      inspectable,
      profile,
      phoneRoot,
      binding,
      emote,
      abort,
      state: TELEPHONE_STATES.APPROACHING,
      elapsedSeconds: 0,
      phaseElapsedSeconds: 0,
      receiverAttached: false,
      pickupCuePlayed: false,
      dialTonePlayed: false,
      hangupCuePlayed: false,
      dialedNumber: "",
      dialWheelNode: dialNode,
      dialWheelInitialZ: dialNode?.rotation?.z ?? null,
      dialWheelPulse: null,
      ringCount: 0,
      ringTimer: 0,
      previousCamera: captureCameraState(controller, camera),
      previousMovementLocked: Boolean(controller?.movementLocked),
      actorYaw: this.getActorRoot?.()?.rotation?.y ?? 0,
    };

    this.active = session;
    this.onActiveChanged(true, session);
    controller?.keys?.clear?.();
    controller?.setMovementLocked?.(true);

    try {
      const pose = telephoneInteractionPose(phoneRoot, profile);
      if (pose && typeof this.approach === "function") {
        await this.approach(pose, abort.signal);
        if (this.active !== session) return false;
        session.actorYaw = pose.yaw;
      } else if (pose) {
        session.actorYaw = pose.yaw;
      }

      if (this.active !== session) return false;
      applyCameraState(
        controller,
        camera,
        telephoneCameraFraming(profile, session.actorYaw),
      );

      session.state = TELEPHONE_STATES.PICKING_UP;
      session.phaseElapsedSeconds = 0;

      if (profile.payphone) {
        this.playSound(TELEPHONE_AUDIO_CUES.coinInsert, session.owner);
      }

      if (emote && typeof this.playEmote === "function") {
        this.playEmote(emote, null, { telephone: session, inspectable });
      }
      this.showHint(`${profile.label} · Picking up…`);
      return true;
    } catch {
      if (this.active === session) {
        this.cancel({ immediate: true });
      }
      return false;
    }
  }

  update(deltaSeconds) {
    const session = this.active;
    if (!session || !Number.isFinite(deltaSeconds) || deltaSeconds < 0) return false;
    session.elapsedSeconds += deltaSeconds;
    session.phaseElapsedSeconds += deltaSeconds;

    this.#updateDialWheel(session, deltaSeconds);

    if (session.state === TELEPHONE_STATES.PICKING_UP) {
      const tick = session.phaseElapsedSeconds * TELEPHONE_TICK_RATE;
      if (!session.pickupCuePlayed && tick >= session.profile.pickupAttachTick) {
        this.#attachReceiver(session);
      }
      if (tick >= session.profile.pickupFrames) {
        this.#enterDialing(session);
      }
      return true;
    }

    if (session.state === TELEPHONE_STATES.RINGING) {
      session.ringTimer += deltaSeconds;
      // Native Shenmue ring cadence: 1.5s ring + 2.0s pause (3.5s cycle), 2 rings max.
      if (session.ringTimer >= 1.8) {
        session.ringTimer = 0;
        session.ringCount += 1;
        if (session.ringCount >= 2) {
          this.playSound(TELEPHONE_AUDIO_CUES.busyTone, session.owner);
          const known = SHENMUE_DIRECTORY_NUMBERS[session.dialedNumber];
          this.showHint(
            known
              ? `${known} · Line busy.`
              : `No answer (${session.dialedNumber}). Dial again or hang up.`,
          );
          session.state = TELEPHONE_STATES.DIALING;
          session.phaseElapsedSeconds = 0;
          session.dialedNumber = "";
        } else {
          this.playSound(TELEPHONE_AUDIO_CUES.ringback, session.owner);
        }
      }
      return true;
    }

    if (session.state === TELEPHONE_STATES.HANGING_UP) {
      const tick = session.phaseElapsedSeconds * TELEPHONE_TICK_RATE;
      if (!session.hangupCuePlayed && tick >= session.profile.hangupDetachTick) {
        this.#detachReceiver(session, { playHangupSound: true });
      }
      if (tick >= session.profile.hangupFrames) {
        this.#finalizeSession(session);
      }
      return true;
    }

    return true;
  }

  updatePose({ state = null, tick = null } = {}) {
    const session = this.active;
    if (!session) return false;
    const emoteId = session.profile.emoteId;

    if (session.state === TELEPHONE_STATES.PICKING_UP) {
      if (state === `${emoteId}:entry` && Number.isFinite(tick)) {
        if (!session.pickupCuePlayed && tick >= session.profile.pickupAttachTick) {
          this.#attachReceiver(session);
        }
      } else if (state === `${emoteId}:loop`) {
        if (!session.pickupCuePlayed) this.#attachReceiver(session);
        this.#enterDialing(session);
      }
    } else if (session.state === TELEPHONE_STATES.HANGING_UP) {
      if (state === `${emoteId}:exit` && Number.isFinite(tick)) {
        if (!session.hangupCuePlayed && tick >= session.profile.hangupDetachTick) {
          this.#detachReceiver(session, { playHangupSound: true });
        }
      }
    }

    if (session.receiverAttached && session.binding && this.receiverAdapter) {
      this.receiverAdapter.update(session.binding, session.owner);
    }
    return true;
  }

  dialDigit(digit) {
    const session = this.active;
    if (!session || session.state !== TELEPHONE_STATES.DIALING) return false;
    const normalized = String(digit ?? "");
    const allowed = session.profile.dialMode === "rotary"
      ? /^[0-9]$/
      : /^[0-9*#]$/;
    if (!allowed.test(normalized)) return false;
    if (session.dialedNumber.length >= TELEPHONE_MAX_DIGITS) return false;

    session.dialedNumber += normalized;
    if (session.profile.dialMode === "rotary") {
      this.playSound(TELEPHONE_AUDIO_CUES.rotaryWind, session.owner);
      this.playSound(TELEPHONE_AUDIO_CUES.rotaryReturn, session.owner);
      session.dialWheelPulse = {
        targetAngle: rotaryDialAngleRadians(normalized),
        elapsed: 0,
        duration: 0.42,
      };
    } else {
      this.playSound(TELEPHONE_AUDIO_CUES.keypadPress, session.owner);
      this.playSound(TELEPHONE_AUDIO_CUES.keypadRelease, session.owner);
    }

    this.showHint(`Dialing: ${session.dialedNumber} · Enter to call, Esc to hang up`);

    if (SHENMUE_DIRECTORY_NUMBERS[session.dialedNumber]) {
      this.submitDial();
    }
    return true;
  }

  backspaceDigit() {
    const session = this.active;
    if (!session || session.state !== TELEPHONE_STATES.DIALING || !session.dialedNumber) {
      return false;
    }
    session.dialedNumber = session.dialedNumber.slice(0, -1);
    this.showHint(
      session.dialedNumber
        ? `Dialing: ${session.dialedNumber}`
        : `${session.profile.label} · Dial 0-9 or Esc to hang up`,
    );
    return true;
  }

  submitDial() {
    const session = this.active;
    if (!session || session.state !== TELEPHONE_STATES.DIALING || !session.dialedNumber) {
      return false;
    }
    session.state = TELEPHONE_STATES.RINGING;
    session.phaseElapsedSeconds = 0;
    session.ringCount = 0;
    session.ringTimer = 0;
    this.playSound(TELEPHONE_AUDIO_CUES.ringback, session.owner);
    const known = SHENMUE_DIRECTORY_NUMBERS[session.dialedNumber];
    this.showHint(
      known
        ? `Calling ${known}…`
        : `Calling ${session.dialedNumber}…`,
    );
    return true;
  }

  hangup() {
    const session = this.active;
    if (!session) return false;
    if (session.state === TELEPHONE_STATES.APPROACHING) {
      return this.cancel({ immediate: true });
    }
    if (session.state === TELEPHONE_STATES.HANGING_UP) {
      return this.cancel({ immediate: true });
    }
    session.state = TELEPHONE_STATES.HANGING_UP;
    session.phaseElapsedSeconds = 0;
    this.#resetDialWheel(session);
    this.showHint(`${session.profile.label} · Hanging up…`);
    // Clearing an emote with an exit phase transitions AnimationStateMachine into :exit.
    this.clearEmote();
    return true;
  }

  cancel({ immediate = true } = {}) {
    const session = this.active;
    if (!session) return false;
    if (!immediate && (
      session.state === TELEPHONE_STATES.DIALING
      || session.state === TELEPHONE_STATES.RINGING
    )) {
      return this.hangup();
    }
    session.abort.abort();
    this.#detachReceiver(session, { playHangupSound: false });
    this.#resetDialWheel(session);
    this.#finalizeSession(session);
    return true;
  }

  onEmoteCleared(emote) {
    const session = this.active;
    if (!session) return false;
    if (emote && session.emote && emote.id !== session.emote.id) return false;
    if (session.state === TELEPHONE_STATES.HANGING_UP) {
      if (!session.hangupCuePlayed) {
        this.#detachReceiver(session, { playHangupSound: true });
      }
      this.#finalizeSession(session);
      return true;
    }
    if (
      session.state === TELEPHONE_STATES.PICKING_UP
      || session.state === TELEPHONE_STATES.DIALING
      || session.state === TELEPHONE_STATES.RINGING
    ) {
      this.#detachReceiver(session, { playHangupSound: false });
      this.#resetDialWheel(session);
      this.#finalizeSession(session);
      return true;
    }
    return false;
  }

  handleKeyDown(event) {
    const session = this.active;
    if (!session) return false;
    const code = event?.code || "";
    if (code === "Escape" || code === "KeyX") {
      event?.preventDefault?.();
      if (
        session.state === TELEPHONE_STATES.DIALING
        || session.state === TELEPHONE_STATES.RINGING
      ) {
        this.hangup();
      } else {
        this.cancel({ immediate: true });
      }
      return true;
    }
    if (session.state !== TELEPHONE_STATES.DIALING) return false;
    if (code === "Backspace") {
      event?.preventDefault?.();
      return this.backspaceDigit();
    }
    if (code === "Enter" || code === "NumpadEnter") {
      event?.preventDefault?.();
      return this.submitDial();
    }
    const digit = parseDialKey(event);
    if (digit !== null) {
      event?.preventDefault?.();
      return this.dialDigit(digit);
    }
    return false;
  }

  clear() {
    this.cancel({ immediate: true });
  }

  #attachReceiver(session) {
    session.pickupCuePlayed = true;
    this.playSound(TELEPHONE_AUDIO_CUES.pickup, session.owner);
    if (session.binding && this.receiverAdapter) {
      session.receiverAttached = Boolean(
        this.receiverAdapter.attach(session.binding, session.owner),
      );
    }
  }

  #detachReceiver(session, { playHangupSound = false } = {}) {
    if (playHangupSound && !session.hangupCuePlayed) {
      session.hangupCuePlayed = true;
      this.playSound(TELEPHONE_AUDIO_CUES.hangup, session.owner);
    }
    if (session.receiverAttached && session.binding && this.receiverAdapter) {
      this.receiverAdapter.detach(session.binding, session.owner);
      session.receiverAttached = false;
    }
  }

  #enterDialing(session) {
    if (session.state === TELEPHONE_STATES.DIALING) return;
    session.state = TELEPHONE_STATES.DIALING;
    session.phaseElapsedSeconds = 0;
    if (!session.dialTonePlayed) {
      session.dialTonePlayed = true;
      this.playSound(TELEPHONE_AUDIO_CUES.dialTone, session.owner);
    }
    this.showHint(`${session.profile.label} · Dial 0-9 or Esc to hang up`);
  }

  #updateDialWheel(session, deltaSeconds) {
    const pulse = session.dialWheelPulse;
    const node = session.dialWheelNode;
    if (!pulse || !node || node.isDisposed?.()) return;
    pulse.elapsed += deltaSeconds;
    const progress = Math.min(1, pulse.elapsed / pulse.duration);
    // Smooth wind forward (0..0.45) then spring return (0.45..1.0).
    const factor = progress < 0.45
      ? progress / 0.45
      : 1 - (progress - 0.45) / 0.55;
    if (node.rotation) {
      node.rotation.z = (session.dialWheelInitialZ ?? 0) + pulse.targetAngle * factor;
    }
    if (progress >= 1) {
      this.#resetDialWheel(session);
    }
  }

  #resetDialWheel(session) {
    session.dialWheelPulse = null;
    if (
      session.dialWheelNode
      && !session.dialWheelNode.isDisposed?.()
      && session.dialWheelNode.rotation
      && Number.isFinite(session.dialWheelInitialZ)
    ) {
      session.dialWheelNode.rotation.z = session.dialWheelInitialZ;
    }
  }

  #finalizeSession(session) {
    if (this.active !== session) return;
    this.active = null;
    this.#resetDialWheel(session);
    const controller = this.getController?.();
    const camera = this.getCamera?.();
    applyCameraState(controller, camera, session.previousCamera);
    controller?.setMovementLocked?.(session.previousMovementLocked);
    this.clearEmote();
    this.onActiveChanged(false, session);
  }
}
