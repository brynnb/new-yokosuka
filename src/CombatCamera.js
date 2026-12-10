import {
  exponentialResponse,
  shortestAngleDelta,
} from "./ThirdPersonControllerRules.js";

const BASE_SIDE_ANGLE = 0.88; // ~50° three-quarter side angle
const NORMAL_PITCH = 0.24;
const DRAMATIC_PITCH = 0.19;
const DEFAULT_FOCUS_HEIGHT = 1.12;
const DRAMATIC_FOCUS_HEIGHT = 0.98;
const CROWD_RADIUS = 5.5;
const OBSTRUCTION_FLIP_DISTANCE = 1.85;
const OBSTRUCTION_FLIP_COOLDOWN_SECONDS = 0.45;
const SHAKE_TRAUMA_DECAY_PER_SECOND = 2.8;
const MAX_SHAKE_OFFSET = 0.15;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function viewportAspectForController(controller) {
  const engine = controller?.scene?.getEngine?.();
  const width = engine?.getRenderWidth?.();
  const height = engine?.getRenderHeight?.();
  if (width > 0 && height > 0) return width / height;
  return 16 / 9;
}

function reducedMotionPreferred() {
  try {
    return Boolean(
      globalThis.window?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches,
    );
  } catch {
    return false;
  }
}

/**
 * Dedicated Free Battle camera shared by Combat Practice and Story Combat.
 *
 * Frames both Ryo and his locked opponent from a Shenmue-style three-quarter
 * side angle, pulls back dynamically when surrounded by multiple opponents,
 * punches in gently on synchronized throws / counters / KOs, applies damped
 * impact camera shake, and preserves any manual orbit chosen by the player.
 */
export class CombatCamera {
  constructor({
    mode = "practice",
    reducedMotion = reducedMotionPreferred,
  } = {}) {
    this.mode = mode;
    this.reducedMotion = reducedMotion;
    this.reset();
  }

  reset() {
    this.initialized = false;
    this.sideSign = 1;
    this.lastBehindYaw = null;
    this.lastAppliedYaw = null;
    this.manualRelativeOffset = null;
    this.lastTargetId = null;
    this.currentDistance = null;
    this.currentPitch = null;
    this.trauma = 0;
    this.shakePhase = 0;
    this.koHoldRemaining = 0;
    this.obstructionSeconds = 0;
  }

  /**
   * Capture an externally chosen opening camera yaw (such as Story Combat's
   * obstruction-checked opening shot) as the initial relative side offset so
   * the camera smoothly maintains that side angle without snapping.
   */
  syncFromOpeningPose(controller, encounter) {
    if (!controller || !encounter) return;
    const player = encounter.playerActor?.position?.();
    const target = encounter.enemyActor?.position?.();
    if (!player || !target) return;
    const behindYaw = Math.atan2(player.x - target.x, player.z - target.z);
    const relative = normalizeAngle(controller.cameraYaw - behindYaw);
    this.initialized = true;
    this.sideSign = relative < 0 ? -1 : 1;
    this.lastBehindYaw = behindYaw;
    this.lastAppliedYaw = controller.cameraYaw;
    this.manualRelativeOffset = relative;
    this.lastTargetId = encounter.player?.targetId ?? null;
    this.currentDistance = Number.isFinite(controller.cameraDistance)
      ? controller.cameraDistance
      : 4;
    this.currentPitch = Number.isFinite(controller.cameraPitch)
      ? controller.cameraPitch
      : NORMAL_PITCH;
    this.obstructionSeconds = 0;
  }

  recordImpact({
    type = "hit",
    heavy = false,
    knockdown = false,
    defeated = false,
    counter = false,
    paired = false,
  } = {}) {
    const added = type === "guarded"
      ? (heavy ? 0.2 : 0.13)
      : defeated
        ? 0.72
        : (knockdown || counter || paired || heavy)
          ? 0.48
          : 0.26;
    this.trauma = Math.min(1, this.trauma + added);
    if (defeated) {
      this.koHoldRemaining = Math.max(this.koHoldRemaining, 0.75);
    }
  }

  update(controller, encounter, deltaSeconds) {
    if (!controller || !encounter || !encounter.active || !encounter.controlsActive) {
      return null;
    }
    const dt = Math.min(0.1, Math.max(0, Number(deltaSeconds) || 0));
    this.trauma = Math.max(0, this.trauma - dt * SHAKE_TRAUMA_DECAY_PER_SECOND);
    this.koHoldRemaining = Math.max(0, this.koHoldRemaining - dt);
    this.shakePhase += dt * 52;

    const playerPos = encounter.playerActor?.position?.();
    const targetEntry = encounter.selectedEnemy;
    const targetPos = targetEntry?.actor?.position?.();
    if (
      !playerPos
      || !targetPos
      || !Number.isFinite(playerPos.x)
      || !Number.isFinite(targetPos.x)
    ) {
      return null;
    }

    const dx = playerPos.x - targetPos.x;
    const dz = playerPos.z - targetPos.z;
    const fighterDistance = Math.hypot(dx, dz);
    const behindYaw = fighterDistance > 1e-4
      ? Math.atan2(dx, dz)
      : (this.lastBehindYaw ?? controller.cameraYaw ?? 0);

    const activeAction = encounter.player?.action;
    const activeMove = encounter.combat?.actionDefinition?.(activeAction);
    const enemyPaired = encounter.opponents?.some(
      (entry) => Boolean(entry.combatant?.action?.pairedTargetId),
    ) || false;
    const isPairedAction = Boolean(
      activeMove?.synchronizedVictim
      || activeMove?.kind === "counter"
      || activeAction?.pairedTargetId
      || encounter.player?.reaction?.pairedAttackerId
      || enemyPaired,
    );
    const dramatic = isPairedAction || this.koHoldRemaining > 0;

    // Collect nearby living opponents to frame crowds cleanly.
    const nearbyLiving = [];
    let crowdSpread = 0;
    for (const entry of encounter.opponents || []) {
      if (entry.combatant?.defeated) continue;
      const pos = entry.actor?.position?.();
      if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) continue;
      const d = Math.hypot(pos.x - playerPos.x, pos.z - playerPos.z);
      if (d <= CROWD_RADIUS) {
        nearbyLiving.push(pos);
        crowdSpread = Math.max(crowdSpread, d);
      }
    }

    // Two-fighter focus point (slightly weighted toward Ryo so he stays
    // grounded near the foreground while keeping the opponent in clear view).
    let focusX = playerPos.x * 0.62 + targetPos.x * 0.38;
    let focusZ = playerPos.z * 0.62 + targetPos.z * 0.38;
    if (nearbyLiving.length >= 2) {
      let cx = 0;
      let cz = 0;
      for (const pos of nearbyLiving) {
        cx += pos.x;
        cz += pos.z;
      }
      cx /= nearbyLiving.length;
      cz /= nearbyLiving.length;
      focusX = focusX * 0.85 + cx * 0.15;
      focusZ = focusZ * 0.85 + cz * 0.15;
    }
    const baseY = Number.isFinite(playerPos.y) ? playerPos.y : 0;
    const focusY = baseY + (dramatic ? DRAMATIC_FOCUS_HEIGHT : DEFAULT_FOCUS_HEIGHT);

    // Detect manual camera orbit (mouse drag, right stick, touch drag, or
    // external yaw assignment) and preserve that relative framing angle.
    const manualInputActive = Boolean(
      controller.rightMouseDown
      || controller.gamepadLookActive
      || controller.touchLookPointerId !== null,
    );
    const currentYaw = Number.isFinite(controller.cameraYaw) ? controller.cameraYaw : behindYaw;
    const externallyMoved = (
      this.initialized
      && this.lastAppliedYaw !== null
      && Math.abs(shortestAngleDelta(this.lastAppliedYaw, currentYaw)) > 1e-4
    );

    const aspect = viewportAspectForController(controller);
    const aspectScale = Math.min(1, Math.sqrt(aspect / (16 / 9)));
    const preferredSideOffset = BASE_SIDE_ANGLE * aspectScale;
    const targetId = encounter.player?.targetId ?? null;
    const targetSwitched = this.initialized && targetId !== this.lastTargetId;

    if (!this.initialized) {
      const initialRel = normalizeAngle(currentYaw - behindYaw);
      this.sideSign = initialRel < 0 ? -1 : 1;
      this.initialized = true;
      this.lastBehindYaw = behindYaw;
      this.lastTargetId = targetId;
      this.currentDistance = Number.isFinite(controller.cameraDistance)
        ? controller.cameraDistance
        : 4;
      this.currentPitch = Number.isFinite(controller.cameraPitch)
        ? controller.cameraPitch
        : NORMAL_PITCH;
    }

    if (manualInputActive || externallyMoved) {
      this.manualRelativeOffset = normalizeAngle(currentYaw - behindYaw);
      this.sideSign = this.manualRelativeOffset < 0 ? -1 : 1;
      this.obstructionSeconds = 0;
    } else if (!controller.firstPerson) {
      // If the camera was severely clipped against a wall on one side, flip
      // smoothly to the opposite three-quarter side after a brief grace window.
      const resolved = controller.cameraResolvedDistance;
      const desiredRef = this.currentDistance || controller.cameraDistance || 4;
      if (
        Number.isFinite(resolved)
        && resolved < Math.min(OBSTRUCTION_FLIP_DISTANCE, desiredRef * 0.5)
        && !dramatic
      ) {
        this.obstructionSeconds += dt;
        if (this.obstructionSeconds >= OBSTRUCTION_FLIP_COOLDOWN_SECONDS) {
          this.sideSign = -this.sideSign;
          if (this.manualRelativeOffset !== null) {
            this.manualRelativeOffset = -this.manualRelativeOffset;
          }
          this.obstructionSeconds = 0;
        }
      } else {
        this.obstructionSeconds = Math.max(0, this.obstructionSeconds - dt * 2);
      }

      const behindDelta = this.lastBehindYaw !== null
        ? Math.abs(shortestAngleDelta(this.lastBehindYaw, behindYaw))
        : 0;
      if (this.mode === "story" && this.manualRelativeOffset !== null) {
        // In Story mode, preserve manual/opening yaw when stationary, and
        // smoothly track if fighters rotate around each other or swap targets.
        if (behindDelta > 1e-4 || targetSwitched) {
          const desiredYaw = behindYaw + this.manualRelativeOffset;
          const response = targetSwitched ? 7 : 4.5;
          controller.cameraYaw = currentYaw + shortestAngleDelta(
            currentYaw,
            desiredYaw,
          ) * exponentialResponse(response, dt);
        }
      } else {
        const relativeTarget = this.manualRelativeOffset !== null
          ? this.manualRelativeOffset
          : this.sideSign * preferredSideOffset;
        const desiredYaw = behindYaw + relativeTarget;
        const response = targetSwitched ? 7 : 4.2;
        controller.cameraYaw = currentYaw + shortestAngleDelta(
          currentYaw,
          desiredYaw,
        ) * exponentialResponse(response, dt);
      }
    }

    this.lastBehindYaw = behindYaw;
    this.lastAppliedYaw = controller.cameraYaw;
    this.lastTargetId = targetId;

    // Dynamic distance: base duel framing + crowd pullback - throw/KO punch-in.
    const baseDist = clamp(3.35 + fighterDistance * 0.42, 3.6, 5.4);
    const crowdBonus = nearbyLiving.length >= 2
      ? Math.min(1.45, (nearbyLiving.length - 1) * 0.42 + Math.max(0, crowdSpread - 2) * 0.16)
      : 0;
    const minBase = Number.isFinite(controller.cameraDistance) && this.mode === "story"
      ? Math.max(baseDist, Math.min(controller.cameraDistance, 6.2))
      : baseDist;
    const desiredDistance = clamp(
      minBase + crowdBonus - (dramatic ? 0.65 : 0),
      2.75,
      7.2,
    );
    const desiredPitch = dramatic ? DRAMATIC_PITCH : NORMAL_PITCH;
    const frameLerp = exponentialResponse(dramatic ? 7.5 : 4.5, dt);
    this.currentDistance = this.currentDistance === null
      ? desiredDistance
      : this.currentDistance + (desiredDistance - this.currentDistance) * frameLerp;
    this.currentPitch = this.currentPitch === null
      ? desiredPitch
      : this.currentPitch + (desiredPitch - this.currentPitch) * frameLerp;

    // Compute damped camera shake offset.
    let shakeOffset = null;
    if (this.trauma > 1e-4 && !this.reducedMotion()) {
      const mag = this.trauma * this.trauma * MAX_SHAKE_OFFSET;
      const yaw = controller.cameraYaw || 0;
      const lateral = Math.sin(this.shakePhase * 1.17) * mag;
      const vertical = Math.cos(this.shakePhase * 1.73) * mag * 0.72;
      shakeOffset = {
        x: Math.cos(yaw) * lateral,
        y: vertical,
        z: -Math.sin(yaw) * lateral,
      };
    }

    return {
      target: { x: focusX, y: focusY, z: focusZ },
      distance: this.currentDistance,
      pitch: this.currentPitch,
      shakeOffset,
      dramatic,
      crowdCount: nearbyLiving.length,
    };
  }
}
