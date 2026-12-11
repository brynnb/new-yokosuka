// Client-side Lightyear + deterministic Rapier 3D forklift & crate physics
// runtime. Implements the ForkliftCargoPhysics surface while executing
// Lightyear's exact client-side prediction, ping/RTT timeline sync, 5-tick
// redundant inputs, rollback + replay, Avian 3D cubic Hermite frame
// interpolation, and exponential visual correction.

import * as BABYLON from "./rendering/babylonCore.js";
import { FORKLIFT_MAXIMUM_LIFT, createForkliftState } from "./ForkliftRig.js";
import {
  DEFAULT_INPUT_REDUNDANCY,
  InputBuffer,
  LocalTimelineSync,
  PingManager,
  RemoteTimeline,
  RollbackController,
  VisualSmoothingPipeline,
  applyInputMessage,
  encodeInputMessage,
  quatNormalize,
} from "./netcode/lightyear/index.js";
import {
  FORK_CARGO_OFF_GROUND_LIFT,
  LIVE_FORKLIFT_TUNING,
  PHYSICS_FIXED_DT,
  RapierForkliftWorld,
  yawFromQuat,
} from "./physics/RapierForkliftWorld.js";

const ZERO_COMPACT_INPUT = Object.freeze({ t: 0, s: 0, l: 0 });
const MAX_FRAME_DT_SECS = 0.1;
const MAX_FIXED_STEPS_PER_FRAME = 4;
const MODEL_FACING_CORRECTION = BABYLON.Quaternion.RotationAxis(
  BABYLON.Axis.Y,
  Math.PI,
);

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(min, Math.min(max, n));
}

function sanitizeCompactInput(raw) {
  if (!raw || typeof raw !== "object") return { t: 0, s: 0, l: 0 };
  return {
    t: clamp(raw.t ?? raw.throttle ?? 0, -1, 1),
    s: clamp(raw.s ?? raw.steering ?? 0, -1, 1),
    l: clamp(raw.l ?? raw.lift ?? 0, -1, 1),
  };
}

function compactToStepInput(compact) {
  if (!compact) return { throttle: 0, steering: 0, lift: 0 };
  return {
    throttle: compact.t || 0,
    steering: compact.s || 0,
    lift: compact.l || 0,
  };
}

function toBabylonVec3(v) {
  return new BABYLON.Vector3(v.x, v.y, v.z);
}

function toBabylonQuat(q) {
  return new BABYLON.Quaternion(q.x, q.y, q.z, q.w).normalize();
}

function fromNetworkBody(body) {
  return {
    position: { x: body.p[0], y: body.p[1], z: body.p[2] },
    rotation: quatNormalize({
      x: body.r[0],
      y: body.r[1],
      z: body.r[2],
      w: body.r[3],
    }),
    linearVelocity: { x: body.lv[0], y: body.lv[1], z: body.lv[2] },
    angularVelocity: { x: body.av[0], y: body.av[1], z: body.av[2] },
  };
}

export class LightyearForkliftPhysics {
  static async create(
    scene,
    {
      worldId = "",
      groundY = 0,
      terrainTrimesh = null,
      wallTrimesh = null,
      tuning = LIVE_FORKLIFT_TUNING,
      getMultiplayerClient = () => null,
      localPlayerId = () => null,
      pickWithRay = null,
      nowSeconds = () => performance.now() / 1000,
    } = {},
  ) {
    const sim = await RapierForkliftWorld.create({
      groundY,
      terrainTrimesh,
      wallTrimesh,
      tuning,
      fixedDt: PHYSICS_FIXED_DT,
    });
    return new LightyearForkliftPhysics(scene, {
      sim,
      worldId,
      groundY,
      getMultiplayerClient,
      localPlayerId,
      pickWithRay,
      nowSeconds,
    });
  }

  constructor(
    scene,
    {
      sim,
      worldId = "",
      groundY = 0,
      getMultiplayerClient = () => null,
      localPlayerId = () => null,
      pickWithRay = null,
      nowSeconds = () => performance.now() / 1000,
    },
  ) {
    this.scene = scene;
    this.sim = sim;
    this.worldId = String(worldId || "");
    this.groundY = Number(groundY) || 0;
    this.getMultiplayerClient = getMultiplayerClient;
    this.localPlayerId = localPlayerId;
    this.pickWithRay = pickWithRay || ((...args) => this.scene.pickWithRay(...args));
    this.nowSeconds = nowSeconds;

    this.isLightyearPhysics = true;
    this.serverAuthoritative = true;
    this.disposed = false;

    // Public crate registry matching ForkliftCargoPhysics (`entries.get(id)`).
    this.entries = new Map();
    this.forkliftActive = false;
    this.activeForkliftId = null;
    this.excludedForkliftIds = new Set();
    this.localInput = { t: 0, s: 0, l: 0 };

    // Lightyear netcode subsystems.
    this.pingManager = new PingManager({ pingIntervalSecs: 0.1 });
    this.remoteTimeline = new RemoteTimeline();
    this.timelineSync = new LocalTimelineSync();
    this.rollback = new RollbackController({
      policy: { state: "check", input: "check", maxRollbackTicks: 20 },
    });
    this.smoothing = new VisualSmoothingPipeline();
    this.inputBuffers = new Map(); // forkliftId -> InputBuffer<{t,s,l}>

    this.localTick = 0;
    this.accumulatorSecs = 0;
    this.latestConfirmedTick = null;
    this.pendingServerStates = [];
    this.receivedLightyearState = false;
    this.lastVisualPoses = new Map();
  }

  // Compatibility no-op: Rapier uses deterministic ground + native COLI trimesh.
  addStaticTerrain() {
    return 0;
  }

  // Havok stays idle while Rapier + Lightyear drives all forklift & crate physics.
  needsSimulation() {
    return false;
  }

  setTuning(tuningOverrides = {}) {
    if (!tuningOverrides || this.disposed) return;
    this.sim.setTuning(tuningOverrides);
  }

  setLocalInput(forkliftId, controls) {
    if (!forkliftId || forkliftId !== this.activeForkliftId) return;
    this.localInput = sanitizeCompactInput(controls);
  }

  #inputBuffer(forkliftId) {
    let buf = this.inputBuffers.get(forkliftId);
    if (!buf) {
      buf = new InputBuffer();
      this.inputBuffers.set(forkliftId, buf);
    }
    return buf;
  }

  // ==========================================================================
  // Crate lifecycle (matches ForkliftCargoPhysics surface)
  // ==========================================================================

  addCargo({
    id,
    visualRoot,
    dimensions,
    position,
    orientation = BABYLON.Quaternion.Identity(),
    state = null,
  }) {
    if (this.entries.has(id)) return this.entries.get(id);
    const node = new BABYLON.TransformNode(`cargo_physics_${id}`, this.scene);
    node.position.copyFrom(position);
    node.rotationQuaternion = orientation.clone().normalize();
    visualRoot.parent = node;
    visualRoot.position.setAll(0);
    visualRoot.rotationQuaternion = null;
    visualRoot.rotation.setAll(0);

    const dims = {
      x: Number(dimensions?.x) || 1.02,
      y: Number(dimensions?.y) || 1.02,
      z: Number(dimensions?.z) || 1.02,
    };
    if (!this.sim.crates.has(id)) {
      this.sim.addCrate({
        id,
        position: { x: position.x, y: position.y, z: position.z },
        orientation: {
          x: orientation.x,
          y: orientation.y,
          z: orientation.z,
          w: orientation.w,
        },
        linearVelocity: {
          x: Number(state?.velocityX) || 0,
          y: Number(state?.velocityY) || 0,
          z: Number(state?.velocityZ) || 0,
        },
        angularVelocity: {
          x: Number(state?.angularVelocityX) || 0,
          y: Number(state?.angularVelocityY) || 0,
          z: Number(state?.angularVelocityZ) || 0,
        },
        dimensions: dims,
        style: state?.style || "standard",
      });
      // Invalidate older worldSnapshots so a rollback can never erase this new crate.
      this.rollback.worldSnapshots.clear();
    }
    const initialPose = this.sim.getCratePose(id);
    if (initialPose) {
      node.position.set(
        initialPose.position.x,
        initialPose.position.y,
        initialPose.position.z,
      );
      node.rotationQuaternion = toBabylonQuat(initialPose.rotation);
      this.smoothing.recordFixedTick(id, initialPose);
      this.smoothing.recordFixedTick(id, initialPose);
    }

    const entry = {
      id,
      node,
      visualRoot,
      dimensions: new BABYLON.Vector3(dims.x, dims.y, dims.z),
      ownerId: "",
      localOwner: false,
      forkSupportActive: false,
      targetPosition: position.clone(),
      targetOrientation: orientation.clone().normalize(),
    };
    this.entries.set(id, entry);
    return entry;
  }

  removeCargo(id) {
    const entry = this.entries.get(id);
    if (this.sim.removeCrate(id)) {
      this.rollback.worldSnapshots.clear();
    }
    this.rollback.removeEntity(id);
    this.smoothing.removeEntity(id);
    this.lastVisualPoses.delete(id);
    if (!entry) return null;
    entry.node.dispose();
    this.entries.delete(id);
    return entry;
  }

  // Legacy `cargo_state` updates (e.g. initial snapshot or auto-right).
  // Once Lightyear `ly_state` is flowing, `ly_state` owns authoritative physics
  // reconciliation so legacy 20 Hz updates do not fight rollback!
  applyServerState(state) {
    if (!state?.id) return false;
    const entry = this.entries.get(state.id);
    if (!entry) return false;
    if (this.receivedLightyearState && !state.autoRight) {
      return true;
    }
    const pos = {
      x: Number.isFinite(state.x) ? state.x : entry.node.position.x,
      y: Number.isFinite(state.y) ? state.y : entry.node.position.y,
      z: Number.isFinite(state.z) ? state.z : entry.node.position.z,
    };
    const rot = quatNormalize({
      x: Number(state.qx) || 0,
      y: Number(state.qy) || 0,
      z: Number(state.qz) || 0,
      w: Number.isFinite(state.qw) && Math.hypot(state.qx || 0, state.qy || 0, state.qz || 0, state.qw) >= 0.5
        ? state.qw
        : 1,
    });
    const confirmed = new Map([
      [
        state.id,
        {
          position: pos,
          rotation: rot,
          linearVelocity: {
            x: Number(state.velocityX) || 0,
            y: Number(state.velocityY) || 0,
            z: Number(state.velocityZ) || 0,
          },
          angularVelocity: {
            x: Number(state.angularVelocityX) || 0,
            y: Number(state.angularVelocityY) || 0,
            z: Number(state.angularVelocityZ) || 0,
          },
        },
      ],
    ]);
    this.sim.applyConfirmedStates(confirmed);
    const updated = this.sim.getCratePose(state.id);
    if (updated) {
      this.smoothing.recordFixedTick(state.id, updated);
      entry.node.position.set(updated.position.x, updated.position.y, updated.position.z);
      entry.node.rotationQuaternion = toBabylonQuat(updated.rotation);
    }
    return true;
  }

  // ==========================================================================
  // Forklift lifecycle (matches ForkliftCargoPhysics surface)
  // ==========================================================================

  hasDynamicForklift(id) {
    return Boolean(id && id === this.activeForkliftId && this.sim.forklifts.has(id));
  }

  activateDynamicForklift(
    id,
    {
      position,
      orientation,
      linearVelocity = BABYLON.Vector3.Zero(),
      angularVelocity = BABYLON.Vector3.Zero(),
      tuning = null,
      forkLift = 0,
    } = {},
  ) {
    if (tuning) this.setTuning(tuning);
    const localId = this.localPlayerId() || "local";
    if (!this.sim.forklifts.has(id)) {
      this.sim.addForklift({
        id,
        position: { x: position.x, y: position.y, z: position.z },
        orientation: orientation
          ? { x: orientation.x, y: orientation.y, z: orientation.z, w: orientation.w }
          : null,
        linearVelocity: {
          x: linearVelocity.x,
          y: linearVelocity.y,
          z: linearVelocity.z,
        },
        angularVelocity: {
          x: angularVelocity.x,
          y: angularVelocity.y,
          z: angularVelocity.z,
        },
        forkLift,
        driverId: localId,
      });
      this.rollback.worldSnapshots.clear();
      const initial = this.sim.getForkliftPose(id);
      if (initial) {
        this.smoothing.recordFixedTick(id, initial);
        this.smoothing.recordFixedTick(id, initial);
      }
    } else {
      this.sim.setForkliftDriver(id, localId);
    }
    this.activeForkliftId = id;
    this.forkliftActive = true;
    this.localInput = { t: 0, s: 0, l: 0 };
    this.#inputBuffer(id);
    return this.dynamicForkliftPose(id);
  }

  deactivateDynamicForklift(id) {
    const pose = this.dynamicForkliftPose(id);
    if (this.activeForkliftId === id) {
      this.activeForkliftId = null;
      this.forkliftActive = false;
      this.localInput = { t: 0, s: 0, l: 0 };
    }
    if (this.sim.forklifts.has(id)) {
      this.sim.setForkliftDriver(id, "");
      const buf = this.inputBuffers.get(id);
      if (buf) buf.set(this.localTick, { t: 0, s: 0, l: 0 });
    }
    return pose;
  }

  teleportForklift(
    id,
    {
      position,
      orientation,
      forkLift = 0,
      steeringAngle = 0,
      wheelRoll = 0,
    },
  ) {
    if (!id || !this.sim.forklifts.has(id)) return;
    const confirmed = new Map([
      [
        id,
        {
          position: { x: position.x, y: position.y, z: position.z },
          rotation: quatNormalize({
            x: orientation.x,
            y: orientation.y,
            z: orientation.z,
            w: orientation.w,
          }),
          linearVelocity: { x: 0, y: 0, z: 0 },
          angularVelocity: { x: 0, y: 0, z: 0 },
          forkLift,
          targetLift: forkLift,
          steeringAngle,
          wheelRoll,
        },
      ],
    ]);
    this.sim.applyConfirmedStates(confirmed);
    this.rollback.worldSnapshots.clear();
    this.rollback.predictionHistory(id).clear();
    const buf = this.inputBuffers.get(id);
    if (buf) buf.set(this.localTick, { t: 0, s: 0, l: 0 });
    const updated = this.sim.getForkliftPose(id);
    if (updated) {
      this.smoothing.repairPostRollback(id, updated, updated);
    }
  }

  // Called by ForkliftModeRuntime.update(dt): records driver controls and
  // returns the live canonical pose from Rapier.
  stepDynamicForklift(id, input = {}) {
    if (!id || !this.sim.forklifts.has(id)) return null;
    if (input.tuning) this.setTuning(input.tuning);
    if (id === this.activeForkliftId) {
      this.localInput = sanitizeCompactInput({
        throttle: input.throttle ?? 0,
        steering: input.steering ?? 0,
        lift: input.lift ?? 0,
      });
    }
    return this.dynamicForkliftPose(id);
  }

  dynamicForkliftPose(id) {
    const pose = this.sim.getForkliftPose(id);
    if (!pose) return null;
    return {
      position: toBabylonVec3(pose.position),
      orientation: toBabylonQuat(pose.rotation),
      linearVelocity: toBabylonVec3(pose.linearVelocity),
      angularVelocity: toBabylonVec3(pose.angularVelocity),
      forkLift: pose.forkLift,
      targetLift: pose.targetLift,
      steeringAngle: pose.steeringAngle,
      wheelRoll: pose.wheelRoll,
      forwardSpeed: pose.forwardSpeed,
      yaw: pose.yaw,
      upDot: pose.upDot,
      tiltAngle: Math.acos(clamp(pose.upDot, -1, 1)),
      tireSlipSpeed: pose.tireSlipSpeed,
    };
  }

  consumeDynamicForkliftGroundImpact(id) {
    return this.sim.consumeForkliftGroundImpact(id);
  }

  activeForkliftLoad() {
    if (!this.forkliftActive || !this.activeForkliftId) {
      return { count: 0, lift: 0, offGround: false };
    }
    const flPose = this.sim.getForkliftPose(this.activeForkliftId);
    const lift = flPose?.forkLift || 0;
    let count = 0;
    for (const crate of this.sim.crates.values()) {
      if (crate.supportedByForkliftId === this.activeForkliftId) {
        count += 1;
      }
    }
    return {
      count,
      lift,
      offGround: count > 0 && lift > FORK_CARGO_OFF_GROUND_LIFT,
    };
  }

  syncForkliftPoses(fleet, activeForkliftId = null, excludedForkliftIds = []) {
    this.forkliftActive = Boolean(activeForkliftId);
    this.activeForkliftId = activeForkliftId;
    this.excludedForkliftIds = new Set(excludedForkliftIds || []);

    const localId = this.localPlayerId() || "local";
    const seen = new Set();

    for (const entry of fleet || []) {
      if (!entry?.id) continue;
      seen.add(entry.id);
      const driverId =
        entry.id === activeForkliftId
          ? localId
          : String(entry.networkOwnerId || "");

      if (!this.sim.forklifts.has(entry.id)) {
        const pos =
          entry.networkTarget?.position ||
          entry.root?.getAbsolutePosition?.() ||
          BABYLON.Vector3.Zero();
        const yaw = Number.isFinite(entry.yaw) ? entry.yaw : 0;
        const orientation = entry.networkTarget?.orientation || null;
        this.sim.addForklift({
          id: entry.id,
          position: { x: pos.x, y: pos.y, z: pos.z },
          yaw,
          orientation: orientation
            ? {
                x: orientation.x,
                y: orientation.y,
                z: orientation.z,
                w: orientation.w,
              }
            : null,
          forkLift: Number(entry.state?.lift) || 0,
          steeringAngle: Number(entry.state?.steeringAngle) || 0,
          wheelRoll: Number(entry.state?.wheelRoll) || 0,
          driverId,
        });
        this.rollback.worldSnapshots.clear();
        const initPose = this.sim.getForkliftPose(entry.id);
        if (initPose) {
          this.smoothing.recordFixedTick(entry.id, initPose);
          this.smoothing.recordFixedTick(entry.id, initPose);
        }
      } else {
        this.sim.setForkliftDriver(entry.id, driverId);
      }
    }

    for (const existingId of [...this.sim.forklifts.keys()]) {
      if (!seen.has(existingId)) {
        this.sim.removeForklift(existingId);
        this.rollback.worldSnapshots.clear();
        this.inputBuffers.delete(existingId);
        this.rollback.removeEntity(existingId);
        this.smoothing.removeEntity(existingId);
        this.lastVisualPoses.delete(existingId);
      }
    }
  }

  // ==========================================================================
  // Lightyear Networking Handlers (ly_pong + ly_state)
  // ==========================================================================

  handleLightyearPong(msg) {
    if (this.disposed || !msg) return;
    const nowSecs = this.nowSeconds();
    this.pingManager.receivePong(
      {
        pingId: msg.pingId,
        serverProcessMs: msg.serverProcessMs,
      },
      nowSecs,
    );
  }

  handleLightyearState(msg) {
    if (this.disposed || !msg || msg.worldId !== this.worldId) return;
    this.receivedLightyearState = true;
    this.pendingServerStates.push(msg);
    if (this.pendingServerStates.length > 8) {
      this.pendingServerStates.splice(0, this.pendingServerStates.length - 8);
    }
  }

  handleDisconnect() {
    this.pingManager.reset();
    this.remoteTimeline.reset();
    this.timelineSync.reset();
    this.pendingServerStates.length = 0;
    this.receivedLightyearState = false;
    this.latestConfirmedTick = null;
  }

  // ==========================================================================
  // Lightyear Fixed Simulation & Visual Pipeline
  // ==========================================================================

  // Called during Babylon's fixed step; keeps crate support flags updated.
  simulate() {
    if (this.disposed) return;
    for (const [id, entry] of this.entries.entries()) {
      const crate = this.sim.crates.get(id);
      entry.forkSupportActive = Boolean(
        crate &&
          this.activeForkliftId &&
          crate.supportedByForkliftId === this.activeForkliftId,
      );
      entry.localOwner = false;
    }
  }

  // Main Lightyear frame pump called once per render frame in Presentation!
  // Executes:
  //   1. PingManager (10 Hz ly_ping) + RemoteTimeline.advance
  //   2. PreUpdate: ingest ly_state -> LocalTimelineSync -> Rollback + Replay
  //   3. FixedUpdate: paced by LocalTimelineSync.relativeSpeed -> ly_input -> Rapier step
  //   4. PostUpdate: Hermite FrameInterpolation -> VisualCorrection -> Babylon meshes
  updatePresentation(
    deltaSeconds,
    {
      fleet = null,
      modeRuntime = null,
      remotePlayers = null,
    } = {},
  ) {
    if (this.disposed) return;
    const dtSecs = clamp(deltaSeconds, 0, MAX_FRAME_DT_SECS);
    const nowSecs = this.nowSeconds();
    const client = this.getMultiplayerClient?.();

    // 1. Lightyear PingManager (10 Hz while connected in a Lightyear world)
    if (client?.canSend?.() && this.worldId) {
      const ping = this.pingManager.maybeCreatePing(dtSecs, nowSecs);
      if (ping) {
        client.sendLightyearPing(ping);
      }
    }

    // Advance RemoteTimeline continuous reference clock.
    this.remoteTimeline.advance(dtSecs, PHYSICS_FIXED_DT);

    // 2. PreUpdate: Process incoming authoritative `ly_state` packets.
    this.#processPendingServerStates(nowSecs);

    // 3. FixedUpdate: Advance local simulation paced by `LocalTimelineSync.relativeSpeed`.
    const speed = this.timelineSync.isSynced()
      ? this.timelineSync.relativeSpeed
      : 1.0;
    this.accumulatorSecs += dtSecs * speed;

    let steps = 0;
    while (
      this.accumulatorSecs >= PHYSICS_FIXED_DT &&
      steps < MAX_FIXED_STEPS_PER_FRAME
    ) {
      this.accumulatorSecs -= PHYSICS_FIXED_DT;
      steps += 1;
      this.#stepFixedTick(client);
    }
    if (this.accumulatorSecs > PHYSICS_FIXED_DT * MAX_FIXED_STEPS_PER_FRAME) {
      this.accumulatorSecs = 0;
    }

    // 4. PostUpdate: Steps A (Hermite) -> B (Create Correction) -> C (Decay) -> D (Babylon).
    const overstep = clamp(this.accumulatorSecs / PHYSICS_FIXED_DT, 0, 1);
    this.#applyVisualSmoothing({
      overstep,
      dtSecs,
      nowSecs,
      fleet,
      modeRuntime,
      remotePlayers,
    });

    // PostUpdate prune confirmed histories & client input buffers.
    if (this.latestConfirmedTick !== null) {
      this.rollback.pruneConfirmedHistories(
        this.localTick,
        this.latestConfirmedTick,
      );
    }
    const inputPruneTick =
      this.localTick - Math.max(this.rollback.policy.maxRollbackTicks + 4, 24);
    for (const buf of this.inputBuffers.values()) {
      buf.popKeepingLast(inputPruneTick);
    }
  }

  #stepFixedTick(client) {
    const nextTick = this.localTick + 1;

    // Record local forklift input into its 64-slot InputBuffer and transmit
    // a 5-tick redundant compressed Lightyear `ly_input` packet!
    if (this.activeForkliftId && this.sim.forklifts.has(this.activeForkliftId)) {
      const buf = this.#inputBuffer(this.activeForkliftId);
      const compact = sanitizeCompactInput(this.localInput);
      buf.set(nextTick, compact);
      if (client?.canSend?.() && this.worldId) {
        const encoded = encodeInputMessage(buf, nextTick, {
          redundancy: DEFAULT_INPUT_REDUNDANCY,
        });
        client.sendLightyearInput({
          worldId: this.worldId,
          forkliftId: this.activeForkliftId,
          endTick: encoded.endTick,
          items: encoded.items,
        });
      }
    }

    const stepInputs = this.#buildStepInputsForTick(nextTick);
    this.sim.step(stepInputs);
    this.localTick = nextTick;
    this.rollback.currentTick = nextTick;

    const bodies = this.sim.captureBodyStates();
    if (this.timelineSync.isSynced()) {
      this.rollback.recordPredictionTick(
        nextTick,
        bodies,
        this.sim.takeSnapshot(),
      );
    }
    for (const [id, st] of bodies) {
      this.smoothing.recordFixedTick(id, st);
    }
  }

  #buildStepInputsForTick(tick) {
    const out = new Map();
    for (const [id, fl] of this.sim.forklifts.entries()) {
      if (!fl.driverId) {
        out.set(id, { throttle: 0, steering: 0, lift: 0 });
        continue;
      }
      const buf = this.inputBuffers.get(id);
      const compact = buf ? buf.predict(tick, PHYSICS_FIXED_DT) : null;
      out.set(id, compactToStepInput(compact));
    }
    return out;
  }

  #ensureCratesFromServerState(msg) {
    let topologyChanged = false;
    for (const cr of msg.crates || []) {
      if (!cr?.id || this.sim.crates.has(cr.id)) continue;
      const base = fromNetworkBody(cr);
      this.sim.addCrate({
        id: cr.id,
        position: base.position,
        orientation: base.rotation,
        linearVelocity: base.linearVelocity,
        angularVelocity: base.angularVelocity,
        style: cr.style || "standard",
      });
      const pose = this.sim.getCratePose(cr.id);
      if (pose) {
        this.smoothing.recordFixedTick(cr.id, pose);
        this.smoothing.recordFixedTick(cr.id, pose);
      }
      topologyChanged = true;
    }
    if (topologyChanged) {
      this.rollback.worldSnapshots.clear();
    }
  }

  #confirmedMapFromServerState(msg) {
    this.#ensureCratesFromServerState(msg);
    const map = new Map();
    for (const fl of msg.forklifts || []) {
      if (!this.sim.forklifts.has(fl.id)) continue;
      const base = fromNetworkBody(fl);
      map.set(fl.id, {
        ...base,
        forkLift: clamp(fl.lift, 0, FORKLIFT_MAXIMUM_LIFT),
        targetLift: clamp(fl.targetLift ?? fl.lift, 0, FORKLIFT_MAXIMUM_LIFT),
        steeringAngle: Number(fl.steer) || 0,
        wheelRoll: Number(fl.roll) || 0,
      });
    }
    for (const cr of msg.crates || []) {
      if (!this.sim.crates.has(cr.id)) continue;
      const base = fromNetworkBody(cr);
      map.set(cr.id, {
        ...base,
        supportedByForkliftId: cr.carrier || null,
      });
    }
    return map;
  }

  #processPendingServerStates(nowSecs = this.nowSeconds()) {
    if (this.pendingServerStates.length === 0) return;
    const packets = this.pendingServerStates.splice(0, this.pendingServerStates.length);

    let earliestInputMismatch = null;
    let latestPacket = null;

    for (const msg of packets) {
      latestPacket = msg;
      this.remoteTimeline.receiveRemoteTick(
        msg.tick,
        this.pingManager.rttSecs(),
        this.pingManager.jitterSecs(),
        PHYSICS_FIXED_DT,
        this.pingManager.latencySamplesRecv,
      );

      // Apply rebroadcast remote forklift inputs into our InputBuffers.
      if (msg.inputs && typeof msg.inputs === "object") {
        for (const [forkliftId, inputMsg] of Object.entries(msg.inputs)) {
          if (forkliftId === this.activeForkliftId) continue;
          if (!this.sim.forklifts.has(forkliftId)) continue;
          const buf = this.#inputBuffer(forkliftId);
          const applied = applyInputMessage(buf, inputMsg, {
            tickDurationSecs: PHYSICS_FIXED_DT,
            defaultValue: ZERO_COMPACT_INPUT,
          });
          if (
            applied.earliestMismatchTick !== null &&
            (earliestInputMismatch === null ||
              applied.earliestMismatchTick < earliestInputMismatch)
          ) {
            earliestInputMismatch = applied.earliestMismatchTick;
          }
        }
      }

      const confirmed = this.#confirmedMapFromServerState(msg);
      this.rollback.recordConfirmedCheckpoint(msg.tick, confirmed);
      this.latestConfirmedTick =
        this.latestConfirmedTick === null
          ? msg.tick
          : Math.max(this.latestConfirmedTick, msg.tick);
    }

    if (!latestPacket) return;

    // Run Lightyear LocalTimelineSync!
    const overstep = clamp(this.accumulatorSecs / PHYSICS_FIXED_DT, 0, 1);
    const syncResult = this.timelineSync.sync(
      this.localTick + overstep,
      this.remoteTimeline,
      this.pingManager,
      PHYSICS_FIXED_DT,
    );

    if (syncResult.action === "waiting") {
      // Pre-handshake (~first 200ms): gently mirror server poses without jumping.
      const confirmed = this.#confirmedMapFromServerState(latestPacket);
      if (confirmed.size > 0) {
        this.#saveAllPreviousVisuals(overstep);
        this.sim.applyConfirmedStates(confirmed);
        for (const [id, st] of this.sim.captureBodyStates()) {
          this.smoothing.repairPostRollback(id, st, st);
        }
        this.smoothing.commitRollbackCorrections({
          overstep,
          sampleDeltaSecs: PHYSICS_FIXED_DT,
          nowSecs,
        });
      }
      return;
    }

    if (syncResult.action === "resync") {
      // Initial sync or large discontinuity (> 10 ticks):
      // Save visuals, snap Rapier to latest confirmed state at `latestPacket.tick`,
      // jump `localTick` to target (`latestPacket.tick + leadTicks`), and
      // fast-forward deterministically to rebuild clean rollback history!
      this.#saveAllPreviousVisuals(overstep);
      const targetTick = Math.max(
        latestPacket.tick + 1,
        Math.round(syncResult.objective),
      );
      const confirmed = this.#confirmedMapFromServerState(latestPacket);
      this.sim.applyConfirmedStates(confirmed);
      this.rollback.reset();
      this.localTick = latestPacket.tick;
      this.rollback.currentTick = latestPacket.tick;
      this.rollback.lastProcessedConfirmedTick = latestPacket.tick;
      this.rollback.recordConfirmedCheckpoint(latestPacket.tick, confirmed);
      this.rollback.recordPredictionTick(
        latestPacket.tick,
        this.sim.captureBodyStates(),
        this.sim.takeSnapshot(),
      );

      // Shift/reset local input buffers cleanly to the synced timeline.
      for (const buf of this.inputBuffers.values()) {
        buf.shiftTicks(syncResult.tickDelta);
      }

      // Fast-forward up to 20 lead ticks so our predicted state sits cleanly
      // ahead of the server by the exact Lightyear objective!
      const leadSteps = Math.min(
        this.rollback.policy.maxRollbackTicks,
        Math.max(0, targetTick - latestPacket.tick),
      );
      for (let i = 0; i < leadSteps; i += 1) {
        const t = this.localTick + 1;
        this.sim.step(this.#buildStepInputsForTick(t));
        this.localTick = t;
        this.rollback.currentTick = t;
        this.rollback.recordPredictionTick(
          t,
          this.sim.captureBodyStates(),
          this.sim.takeSnapshot(),
        );
      }
      const finalBodies = this.sim.captureBodyStates();
      for (const [id, curr] of finalBodies) {
        const prev = this.rollback.predictionHistory(id).get(this.localTick - 1) || curr;
        this.smoothing.repairPostRollback(id, prev, curr);
      }
      this.smoothing.commitRollbackCorrections({
        overstep,
        sampleDeltaSecs: PHYSICS_FIXED_DT,
        nowSecs,
      });
      return;
    }

    // Normal synced Lightyear rollback check & replay!
    const latestConfirmed = this.#confirmedMapFromServerState(latestPacket);
    const decision = this.rollback.checkRollback({
      currentTick: this.localTick,
      confirmedTick: latestPacket.tick,
      confirmedEntityIds: [...latestConfirmed.keys()],
      inputMismatchTick: earliestInputMismatch,
    });
    if (!decision) return;

    if (decision.rejected) {
      // Outside rollback window (e.g. tab pause): snap cleanly with visual correction!
      if (decision.reason === "exceeds_max_rollback_ticks") {
        this.#saveAllPreviousVisuals(overstep);
        const confirmed = this.#confirmedMapFromServerState(latestPacket);
        this.sim.applyConfirmedStates(confirmed);
        const bodies = this.sim.captureBodyStates();
        this.rollback.recordPredictionTick(
          this.localTick,
          bodies,
          this.sim.takeSnapshot(),
        );
        for (const [id, st] of bodies) {
          this.smoothing.repairPostRollback(id, st, st);
        }
        this.smoothing.commitRollbackCorrections({
          overstep,
          sampleDeltaSecs: PHYSICS_FIXED_DT,
          nowSecs,
        });
      }
      return;
    }

    this.rollback.executeRollback({
      rollbackTick: decision.rollbackTick,
      currentTick: this.localTick,
      kind: decision.kind,
      savePreviousVisuals: () => this.#saveAllPreviousVisuals(overstep),
      restoreWorldAtTick: (_tick, snap) => {
        if (snap) this.sim.restoreSnapshot(snap);
      },
      applyConfirmedAtTick: (_tick, confirmedMap) => {
        this.sim.applyConfirmedStates(confirmedMap);
      },
      stepSimulationAtTick: (stepTick) => {
        this.sim.step(this.#buildStepInputsForTick(stepTick));
      },
      captureBodies: () => this.sim.captureBodyStates(),
      captureWorldSnapshot: () => this.sim.takeSnapshot(),
      repairFrameInterpolation: (id, prev, curr) => {
        this.smoothing.repairPostRollback(id, prev, curr);
      },
    });
    this.smoothing.commitRollbackCorrections({
      overstep,
      sampleDeltaSecs: PHYSICS_FIXED_DT,
      nowSecs,
    });
  }

  #saveAllPreviousVisuals(overstep = null) {
    for (const [id, st] of this.sim.captureBodyStates()) {
      this.smoothing.savePreviousVisual(id, st, {
        overstep,
        sampleDeltaSecs: PHYSICS_FIXED_DT,
      });
    }
  }

  #applyVisualSmoothing({
    overstep,
    dtSecs,
    nowSecs,
    fleet,
    modeRuntime,
    remotePlayers,
  }) {
    // 1. Crates
    for (const [id, entry] of this.entries.entries()) {
      const rendered = this.smoothing.computeVisualPose(id, {
        overstep,
        sampleDeltaSecs: PHYSICS_FIXED_DT,
        dtSecs,
        nowSecs,
      });
      if (!rendered) continue;
      this.lastVisualPoses.set(id, rendered);
      entry.node.position.set(
        rendered.position.x,
        rendered.position.y,
        rendered.position.z,
      );
      entry.node.rotationQuaternion = toBabylonQuat(rendered.rotation);
    }

    // 2. Forklifts (local driven, remote driven, and parked)
    const fleetMap = fleet instanceof Map ? fleet : null;
    for (const id of this.sim.forklifts.keys()) {
      if (
        this.excludedForkliftIds.has(id) &&
        !(id === this.activeForkliftId && modeRuntime?.driving)
      ) {
        continue;
      }
      const rendered = this.smoothing.computeVisualPose(id, {
        overstep,
        sampleDeltaSecs: PHYSICS_FIXED_DT,
        dtSecs,
        nowSecs,
      });
      if (!rendered) continue;
      this.lastVisualPoses.set(id, rendered);

      const babylonPose = {
        position: toBabylonVec3(rendered.position),
        orientation: toBabylonQuat(rendered.rotation),
        linearVelocity: toBabylonVec3(rendered.linearVelocity),
        angularVelocity: toBabylonVec3(rendered.angularVelocity),
        forkLift: rendered.forkLift ?? 0,
        steeringAngle: rendered.steeringAngle ?? 0,
        wheelRoll: rendered.wheelRoll ?? 0,
        yaw: yawFromQuat(rendered.rotation),
      };

      if (id === this.activeForkliftId && modeRuntime?.driving) {
        modeRuntime.applyLightyearVisualPose?.(babylonPose);
        continue;
      }

      const entry = fleetMap?.get(id);
      if (entry && entry.networkOwnerId && remotePlayers) {
        // Remote player is driving this forklift — lock their avatar + forklift
        // model directly onto our Lightyear-smoothed pose!
        remotePlayers.applyVehiclePoseOverride?.(id, babylonPose);
      } else if (entry && !entry.righting && entry.fadeRemaining <= 0) {
        // Parked forklift: smoothly update its Babylon root & rig!
        entry.root.parent = null;
        entry.root.position.copyFrom(babylonPose.position);
        entry.root.rotation.setAll(0);
        entry.root.rotationQuaternion = babylonPose.orientation
          .multiply(MODEL_FACING_CORRECTION)
          .normalize();
        entry.yaw = babylonPose.yaw;
        entry.state = createForkliftState({
          ...entry.state,
          lift: babylonPose.forkLift,
          steeringAngle: babylonPose.steeringAngle,
          wheelRoll: babylonPose.wheelRoll,
        });
        if (modeRuntime?.chassisStateFromPhysics) {
          entry.chassisState = modeRuntime.chassisStateFromPhysics(
            babylonPose,
            entry.chassisState,
          );
        }
        entry.rig?.apply(entry.state);
      }
    }
  }

  // Diagnostic telemetry for automated verification & debugging.
  debugStats() {
    return {
      worldId: this.worldId,
      localTick: this.localTick,
      synced: this.timelineSync.isSynced(),
      relativeSpeed: this.timelineSync.relativeSpeed,
      rttMs: this.pingManager.rttSecs() * 1000,
      jitterMs: this.pingManager.jitterSecs() * 1000,
      latencySamples: this.pingManager.latencySamplesRecv,
      latestConfirmedTick: this.latestConfirmedTick,
      rollbackCount: this.rollback.rollbackCount,
      lastRollbackTicks: this.rollback.lastRollbackTicks,
      activeCorrections: this.smoothing.corrections.size,
      forkliftCount: this.sim.forklifts.size,
      crateCount: this.sim.crates.size,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.entries.values()) {
      entry.node.dispose();
    }
    this.entries.clear();
    this.inputBuffers.clear();
    this.smoothing.clear();
    this.rollback.reset();
    this.sim.dispose();
  }
}
