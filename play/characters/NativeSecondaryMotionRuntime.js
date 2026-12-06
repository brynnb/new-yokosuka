import * as BABYLON from "../../src/rendering/babylonCore.js";

import {
  NativeArticulatedSurfaceMotion,
} from "./NativeArticulatedSurfaceMotion.js";
import { NativeSecondaryMotionSurface } from "./NativeSecondaryMotionSurface.js";
import {
  NATIVE_OSAG_CHAIN_NODE_TYPE,
  NATIVE_OSAG_RADIAL_SURFACE_NODE_TYPE,
  nativeSecondaryMotionNodeTypes,
  nativeSecondaryMotionProfile,
} from "./NativeSecondaryMotionProfiles.js";
import {
  buildNativeActorCollisionProxy,
  nativeSecondaryMotionCollisionProfile,
  nativeSecondaryMotionRadialProfile,
  nativeSecondaryMotionNodeCollisionParameters,
  resolveNativeActorCollision,
} from "./NativeSecondaryMotionCollision.js";

const NATIVE_FRAME_SECONDS = 1 / 30;
// Match CLTH's bounded catch-up policy; a stalled tab must not queue seconds
// of secondary simulation before it can render again.
const MAXIMUM_CATCH_UP_STEPS = 5;
const EPSILON = 1e-8;
const MODEL_STATES = new WeakMap();

function nodeType(node) {
  return (node?.flag ?? -1) & 0xffff;
}

function finiteMatrix(value) {
  return (
    value !== null
    && typeof value === "object"
    && value.length === 16
    && value.every(Number.isFinite)
  );
}

function positionFromMatrix(matrix) {
  return new BABYLON.Vector3(matrix[12], matrix[13], matrix[14]);
}

function renderSpace(model) {
  return (
    model.renderRoot?._mt5CharacterContentRoot
    || model.renderRoot
  );
}

function transformPoint(point, matrix) {
  return BABYLON.Vector3.TransformCoordinates(point, matrix);
}

function perpendicularTo(direction) {
  const candidate = Math.abs(direction.y) < 0.9
    ? BABYLON.Axis.Y
    : BABYLON.Axis.X;
  return BABYLON.Vector3.Cross(direction, candidate).normalize();
}

function rotationBetween(fromValue, toValue) {
  const from = fromValue.normalizeToNew();
  const to = toValue.normalizeToNew();
  const dot = BABYLON.Scalar.Clamp(BABYLON.Vector3.Dot(from, to), -1, 1);
  if (dot > 1 - EPSILON) return BABYLON.Matrix.Identity();
  const axis = dot < -1 + EPSILON
    ? perpendicularTo(from)
    : BABYLON.Vector3.Cross(from, to).normalize();
  return BABYLON.Matrix.RotationAxis(axis, Math.acos(dot));
}

function multiplyMatrices(left, right) {
  const result = new Array(16).fill(0);
  for (let row = 0; row < 4; row += 1) {
    for (let column = 0; column < 4; column += 1) {
      for (let inner = 0; inner < 4; inner += 1) {
        result[row * 4 + column] += (
          left[row * 4 + inner] * right[inner * 4 + column]
        );
      }
    }
  }
  return result;
}

function clampVectorLength(vector, maximum) {
  const lengthSquared = vector.lengthSquared();
  if (lengthSquared <= maximum * maximum) return vector;
  return vector.scale(maximum / Math.sqrt(lengthSquared));
}

function constrainDirection(directionValue, restValue, maximumRadians) {
  const direction = directionValue.normalizeToNew();
  const rest = restValue.normalizeToNew();
  const dot = BABYLON.Scalar.Clamp(
    BABYLON.Vector3.Dot(rest, direction),
    -1,
    1,
  );
  const angle = Math.acos(dot);
  if (angle <= maximumRadians) return direction;
  const axis = dot < -1 + EPSILON
    ? perpendicularTo(rest)
    : BABYLON.Vector3.Cross(rest, direction).normalize();
  return BABYLON.Vector3.TransformNormal(
    rest,
    BABYLON.Matrix.RotationAxis(axis, maximumRadians),
  ).normalize();
}

export function buildNativeSecondaryMotionRestPoints(
  nodeWorldOrigins,
  nodeParameters,
  singleNodeDirection = null,
) {
  if (
    !Array.isArray(nodeWorldOrigins)
    || nodeWorldOrigins.length < 1
    || nodeWorldOrigins.length !== nodeParameters?.length
  ) {
    throw new TypeError(
      "native secondary-motion rest data must match the OSAG nodes",
    );
  }
  const points = [nodeWorldOrigins[0].clone()];
  for (let index = 0; index < nodeWorldOrigins.length; index += 1) {
    const authoredDirection = nodeWorldOrigins.length === 1 ? singleNodeDirection
      : index < nodeWorldOrigins.length - 1
      ? nodeWorldOrigins[index + 1].subtract(nodeWorldOrigins[index])
      : nodeWorldOrigins[index].subtract(nodeWorldOrigins[index - 1]);
    if (!authoredDirection || authoredDirection.lengthSquared() <= EPSILON) {
      throw new Error("native secondary-motion segment direction is unavailable");
    }
    points.push(
      points[index].add(
        authoredDirection.normalize().scale(nodeParameters[index].radius),
      ),
    );
  }
  return points;
}

export function discoverNativeSecondaryMotionChains(
  modelRoot,
  { nodeTypes = [NATIVE_OSAG_CHAIN_NODE_TYPE], includeSingleNodes = false } = {},
) {
  const supportedTypes = new Set(nodeTypes);
  const nodes = modelRoot?._mt5Nodes || [];
  const byAddress = new Map(nodes.map(node => [node.addr, node]));
  const roots = nodes.filter(node => (
    supportedTypes.has(nodeType(node))
    && (nodeType(byAddress.get(node.parentAddr)) !== nodeType(node)
      || byAddress.get(node.parentAddr)?.child !== node.addr)
  ));
  const chains = [];
  for (const root of roots) {
    const chain = [];
    const visited = new Set();
    let current = root;
    while (
      current
      && nodeType(current) === nodeType(root)
      && !visited.has(current.addr)
    ) {
      chain.push(current);
      visited.add(current.addr);
      current = byAddress.get(current.child);
    }
    if (chain.length >= (includeSingleNodes ? 1 : 2)) chains.push(Object.freeze([...chain]));
  }
  return Object.freeze(chains);
}

export class NativeSecondaryMotionChain {
  constructor(nodes, profile, turbulenceSeed = 0) {
    this.nodes = nodes;
    this.profile = profile;
    this.points = null;
    this.previousPoints = null;
    this.segmentLengths = null;
    this.frame = 0;
    this.turbulenceSeed = Number(turbulenceSeed) | 0;
  }

  reset(baseWorldPoints) {
    this.points = baseWorldPoints.map(point => point.clone());
    this.previousPoints = baseWorldPoints.map(point => point.clone());
    this.segmentLengths = baseWorldPoints.slice(1).map(
      (point, index) => BABYLON.Vector3.Distance(
        baseWorldPoints[index],
        point,
      ),
    );
    this.frame = 0;
  }

  #turbulence(index) {
    if (!(this.profile.turbulenceStep > 0)) return BABYLON.Vector3.Zero();
    // The native 0x79 handler obtains a fresh random vector for each node.
    // Use a deterministic integer hash so seek/replay is stable while
    // retaining that per-node stochastic contract. Magnitudes come from the
    // live OP02 handler capture above; the native PRNG seed is intentionally
    // not treated as authored cutscene data.
    let state = Math.imul(this.frame + 1, 0x9e3779b1)
      ^ Math.imul(index + 1, 0x85ebca6b)
      ^ this.turbulenceSeed;
    const component = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return ((state >>> 0) / 0xffffffff) * 2 - 1;
    };
    const vector = new BABYLON.Vector3(
      component(),
      component() * (this.profile.turbulenceVerticalScale ?? 1),
      component(),
    );
    if (vector.lengthSquared() <= EPSILON) return BABYLON.Vector3.Zero();
    return vector.normalize().scale(this.profile.turbulenceStep);
  }

  update(baseWorldPoints, collision = null) {
    if (
      !this.points
      || this.points.length !== baseWorldPoints.length
      || BABYLON.Vector3.Distance(
        this.points[0],
        baseWorldPoints[0],
      ) > this.profile.resetDistance
    ) {
      this.reset(baseWorldPoints);
      if (collision) this.#resolveCollision(collision, baseWorldPoints);
      return this.points;
    }

    const next = [baseWorldPoints[0].clone()];
    for (let index = 1; index < this.points.length; index += 1) {
      const current = this.points[index];
      const velocity = current.subtract(this.previousPoints[index]).scale(
        this.profile.damping,
      );
      const restoring = baseWorldPoints[index].subtract(current).scale(
        this.profile.restoring,
      );
      const nativeGravityStep = this.profile.gravityStepByMode
        ? (
            this.profile.gravityStepByMode[index - 1]
            ?? this.profile.gravityStepByMode.default
          )
        : this.profile.gravity * NATIVE_FRAME_SECONDS * NATIVE_FRAME_SECONDS;
      const gravityStep = new BABYLON.Vector3(0, -nativeGravityStep, 0);
      const displacement = clampVectorLength(
        velocity.add(restoring).add(gravityStep).add(this.#turbulence(index)),
        this.profile.maximumStepDistance,
      );
      next.push(current.add(displacement));
    }

    for (
      let iteration = 0;
      iteration < this.profile.constraintIterations;
      iteration += 1
    ) {
      next[0].copyFrom(baseWorldPoints[0]);
      for (let index = 1; index < next.length; index += 1) {
        this.#constrainPoint(next, index, baseWorldPoints);
      }
    }

    this.previousPoints = this.points;
    this.points = next;
    this.frame += 1;
    if (collision) this.#resolveCollision(collision, baseWorldPoints);
    return this.points;
  }

  #constrainPoint(points, index, baseWorldPoints) {
    const delta = points[index].subtract(points[index - 1]);
    if (delta.lengthSquared() <= EPSILON) {
      const fallback = baseWorldPoints[index]
        .subtract(baseWorldPoints[index - 1])
        .normalize()
        .scale(this.segmentLengths[index - 1]);
      points[index].copyFrom(points[index - 1].add(fallback));
      return;
    }
    const restDirection = baseWorldPoints[index]
      .subtract(baseWorldPoints[index - 1]);
    const constrainedDirection = constrainDirection(
      delta,
      restDirection,
      this.profile.maximumDeflectionRadians,
    );
    points[index].copyFrom(
      points[index - 1].add(
        constrainedDirection.scale(this.segmentLengths[index - 1]),
      ),
    );
  }

  #resolveCollision({
    spans,
    nodeParameters,
    projection,
  }, baseWorldPoints) {
    if (nodeParameters.length !== this.points.length - 1) {
      throw new Error("native collision data do not match the OSAG chain");
    }
    // Each native OSAG record owns the endpoint following its rendered node
    // origin. Resolve root-to-tip so an endpoint corrected against the body is
    // immediately the origin used to constrain the following native record.
    // The root origin itself is body-animated and is never a collision query.
    for (let index = 0; index < nodeParameters.length; index += 1) {
      const pointIndex = index + 1;
      this.#constrainPoint(this.points, pointIndex, baseWorldPoints);
      const resolved = resolveNativeActorCollision(
        this.points[index],
        this.points[pointIndex],
        spans,
        {
          nodeRadius: nodeParameters[index].radius,
          clearance: nodeParameters[index].clearance,
          projection,
        },
      );
      if (!resolved.hit) continue;
      // FUN_0c132e14 stores the corrected endpoint at OSAG +0x68 while the
      // preceding endpoint remains at +0x5c. Contact therefore participates
      // in the next native inertia calculation; do not rewrite prior state.
      this.points[pointIndex].copyFrom(resolved.point);
    }
  }
}

export class NativeSecondaryMotionModelState {
  constructor(model) {
    this.model = model;
    this.collisionProfile = nativeSecondaryMotionCollisionProfile(
      model.modelCode,
    );
    this.runtimeMode = Number.isSafeInteger(
      model.nativeSecondaryMotionRuntimeMode,
    ) ? model.nativeSecondaryMotionRuntimeMode : 0;
    const supportedNodeTypes = nativeSecondaryMotionNodeTypes({
      modelCode: model.modelCode,
      runtimeMode: this.runtimeMode,
    });
    const bindMatrices = model.loader.characterRigWorldMatrices(model.renderRoot);
    this.surfaces = (model.renderRoot._mt5Nodes || []).filter(node => (
      nodeType(node) === NATIVE_OSAG_RADIAL_SURFACE_NODE_TYPE && node.model?.nbVertex > 0
    )).map(node => new NativeSecondaryMotionSurface(model, node));
    this.radialProfile = this.surfaces.length ? nativeSecondaryMotionRadialProfile(model.modelCode) : null;
    this.chains = discoverNativeSecondaryMotionChains(model.renderRoot, {
      nodeTypes: supportedNodeTypes.filter(type => type !== NATIVE_OSAG_RADIAL_SURFACE_NODE_TYPE),
      includeSingleNodes: true,
    }).map(
      (nodes, chainIndex) => {
        const profile = nativeSecondaryMotionProfile({
          modelCode: model.modelCode,
          nodeType: nodeType(nodes[0]),
          runtimeMode: this.runtimeMode,
        });
        const solver = ["articulated-surface", "angular-inertia"].includes(profile.behavior)
          ? new NativeArticulatedSurfaceMotion(nodes, profile)
          : new NativeSecondaryMotionChain(
              nodes,
              profile,
              Math.imul(chainIndex + 1, 0xc2b2ae35),
            );
        // FUN_0c13161c sets mode bit 0x20 from the bind-world X sign. Children
        // inherit that bit and increment the low-five-bit segment index.
        const channel = bindMatrices.get(nodes[0].addr)[12] > 0 ? 1 : 0;
        return { nodes, profile, solver, channel };
      },
    );
    this.presentationOwner = null;
    this.clockSeconds = 0;
    this.localMatrices = null;
    this.presentationKind = null;
  }

  get active() {
    return this.chains.length > 0 || this.surfaces.length > 0;
  }

  baseMatrices() {
    return this.model.loader.characterRigWorldMatrices(
      this.model.renderRoot,
      this.model.latestRetargetedRoutes || null,
    );
  }

  restoreBasePose() {
    for (const surface of this.surfaces) surface.release();
    return this.model.loader.applyCharacterRigResolvedWorldMatrices(
      this.model.renderRoot,
      this.baseMatrices(),
    );
  }

  reset() {
    for (const surface of this.surfaces) surface.release();
    for (const chain of this.chains) {
      chain.solver = ["articulated-surface", "angular-inertia"].includes(chain.profile.behavior)
        ? new NativeArticulatedSurfaceMotion(chain.nodes, chain.profile)
        : new NativeSecondaryMotionChain(chain.nodes, chain.profile, chain.solver.turbulenceSeed);
    }
    this.clockSeconds = 0;
    this.localMatrices = null;
  }

  beginPresentation(owner) {
    if (owner == null) throw new TypeError("native secondary-motion owner is required");
    if (this.presentationOwner !== null) return this.presentationOwner === owner;
    if (this.presentationKind !== "auth") this.reset();
    this.presentationKind = "auth";
    this.presentationOwner = owner;
    return true;
  }

  endPresentation(owner) {
    if (this.presentationOwner !== owner) return false;
    this.presentationOwner = null;
    this.restoreBasePose();
    return true;
  }

  release() {
    if (this.presentationOwner !== null) return false;
    this.reset();
    this.presentationKind = null;
    if (!this.model.renderRoot.isDisposed()) this.restoreBasePose();
    return true;
  }

  update(deltaSeconds = NATIVE_FRAME_SECONDS, owner = null, controls = null) {
    if (!this.active || (this.presentationOwner !== null && this.presentationOwner !== owner)) return false;
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) throw new TypeError("secondary-motion delta must be nonnegative");
    if (owner === null && this.presentationKind !== "gameplay") {
      this.reset();
      this.presentationKind = "gameplay";
    }
    this.clockSeconds = Math.min(this.clockSeconds + deltaSeconds, NATIVE_FRAME_SECONDS * MAXIMUM_CATCH_UP_STEPS);
    const steps = Math.floor((this.clockSeconds + 1e-10) / NATIVE_FRAME_SECONDS);
    this.clockSeconds = Math.max(0, this.clockSeconds - steps * NATIVE_FRAME_SECONDS);
    if (steps > 0 || this.localMatrices === null) {
      let matrices;
      for (let index = 0; index < Math.max(1, steps); index++) matrices = this.solve(controls);
      return this.applyPose(matrices);
    }
    // Body animation re-applies the rig every render frame. Carry the latest
    // solved special nodes with their current body attachment between ticks,
    // without advancing a 30 Hz solver at the monitor's refresh rate.
    const matrices = this.baseMatrices();
    for (const [address, { local, anchor }] of this.localMatrices) {
      matrices.set(address, multiplyMatrices(local, matrices.get(anchor)));
    }
    return this.applyPose(matrices);
  }

  applyPose(matrices) {
    const applied = this.model.loader.applyCharacterRigResolvedWorldMatrices(this.model.renderRoot, matrices);
    if (this.surfaces.length) {
      const proxy = buildNativeActorCollisionProxy({ profile: this.radialProfile,
        controllerFamily: this.model.latestControllerFamily, controllerMatrices: this.model.latestControllerMatrices,
        spaceMatrix: renderSpace(this.model).computeWorldMatrix(true) });
      for (const surface of this.surfaces) surface.update(proxy?.points[0], proxy?.worldScale);
    }
    return applied;
  }

  solve(controls) {
    const baseMatrices = this.baseMatrices();
    const resolvedMatrices = new Map(baseMatrices);
    const space = renderSpace(this.model);
    const spaceMatrix = space.computeWorldMatrix(true).clone();
    const inverseSpaceMatrix = BABYLON.Matrix.Invert(spaceMatrix);
    const collisionProxy = buildNativeActorCollisionProxy({
      profile: this.collisionProfile,
      controllerFamily: this.model.latestControllerFamily,
      controllerMatrices: this.model.latestControllerMatrices,
      spaceMatrix,
    });

    for (const chain of this.chains) {
      if (chain.profile.behavior === "angular-inertia") {
        chain.solver.resolveInertialMatrices(baseMatrices, resolvedMatrices, spaceMatrix);
        continue;
      }
      if (chain.profile.controlled) {
        chain.solver.resolveControlledMatrices(baseMatrices, resolvedMatrices, controls, chain.channel);
        continue;
      }
      const baseSourcePoints = chain.nodes.map((node) => {
        const matrix = baseMatrices.get(node.addr);
        if (!finiteMatrix(matrix)) {
          throw new Error(
            `native secondary-motion node 0x${node.addr.toString(16)} has no matrix`,
          );
        }
        return positionFromMatrix(matrix);
      });
      const usesBodyCollision = (
        nodeType(chain.nodes[0]) === NATIVE_OSAG_CHAIN_NODE_TYPE
      );
      const nodeParameters = collisionProxy && usesBodyCollision
        ? nativeSecondaryMotionNodeCollisionParameters(
            chain.nodes,
            this.collisionProfile,
            spaceMatrix,
          )
        : null;
      const solverParameters = nodeParameters || chain.nodes.map(
        (node, index) => {
          const source = chain.nodes[index + 1] || node;
          return Object.freeze({
            radius: Math.hypot(source.pos.x, source.pos.y, source.pos.z),
          });
        },
      );
      let baseWorldPoints;
      try {
        baseWorldPoints = buildNativeSecondaryMotionRestPoints(
          baseSourcePoints.map(point => transformPoint(point, spaceMatrix)),
          solverParameters,
          chain.nodes.length === 1 ? BABYLON.Vector3.TransformNormal(
            new BABYLON.Vector3(chain.nodes[0].pos.x, chain.nodes[0].pos.y, chain.nodes[0].pos.z),
            BABYLON.Matrix.FromArray(baseMatrices.get(chain.nodes[0].parentAddr)).multiply(spaceMatrix),
          ) : null,
        );
      } catch (error) {
        throw new Error(`${this.model.modelCode} OSAG 0x${nodeType(chain.nodes[0]).toString(16)} at 0x${chain.nodes[0].addr.toString(16)}: ${error.message}`, { cause: error });
      }
      const collision = collisionProxy && nodeParameters
        ? {
            spans: collisionProxy.spans,
            nodeParameters,
            projection: collisionProxy.projection,
          }
        : null;
      const simulatedWorldPoints = chain.solver.update(
        baseWorldPoints,
        collision,
      );
      const baseSolverSourcePoints = baseWorldPoints.map(
        point => transformPoint(point, inverseSpaceMatrix),
      );
      const simulatedSourcePoints = simulatedWorldPoints.map(
        point => transformPoint(point, inverseSpaceMatrix),
      );

      for (let index = 0; index < chain.nodes.length; index += 1) {
        const node = chain.nodes[index];
        const baseMatrix = baseMatrices.get(node.addr);
        const baseDirection = baseSolverSourcePoints[index + 1]
          .subtract(baseSolverSourcePoints[index]);
        const simulatedDirection = simulatedSourcePoints[index + 1]
          .subtract(simulatedSourcePoints[index]);
        if (
          baseDirection.lengthSquared() <= EPSILON
          || simulatedDirection.lengthSquared() <= EPSILON
        ) continue;
        const deltaRotation = rotationBetween(
          baseDirection,
          simulatedDirection,
        );
        const resolved = multiplyMatrices(
          baseMatrix,
          deltaRotation.asArray(),
        );
        resolved[12] = simulatedSourcePoints[index].x;
        resolved[13] = simulatedSourcePoints[index].y;
        resolved[14] = simulatedSourcePoints[index].z;
        resolvedMatrices.set(node.addr, resolved);
      }
    }

    this.localMatrices = new Map();
    for (const { nodes } of this.chains) {
      const anchor = nodes[0].parentAddr;
      const inverse = BABYLON.Matrix.Invert(BABYLON.Matrix.FromArray(baseMatrices.get(anchor))).asArray();
      for (const node of nodes) {
        // An inactive scripted sleeve has no override at all. Preserve its
        // exact authored body matrix instead of round-tripping it through an
        // unnecessary inverse (and do not retain an earlier forced sleeve).
        if (resolvedMatrices.get(node.addr) === baseMatrices.get(node.addr)) continue;
        this.localMatrices.set(node.addr, {
          anchor, local: multiplyMatrices(resolvedMatrices.get(node.addr), inverse),
        });
      }
    }
    return resolvedMatrices;
  }
}

export function nativeSecondaryMotionStateForModel(model, { create = true } = {}) {
  let state = MODEL_STATES.get(model);
  if (!state && create) {
    state = new NativeSecondaryMotionModelState(model);
    MODEL_STATES.set(model, state);
  }
  return state;
}

export class NativeSecondaryMotionPresentation {
  constructor({ actors, readControls = () => null } = {}) {
    if (typeof actors?.activeActor !== "function") {
      throw new TypeError(
        "native secondary-motion presentation requires actor resolution",
      );
    }
    this.actors = actors;
    this.readControls = readControls;
    this.modelStates = new WeakMap();
    this.states = new Set();
    this.active = null;
  }

  reset() {
    if (this.active) return false;
    for (const state of this.states) state.release();
    this.states.clear();
    this.modelStates = new WeakMap();
    return true;
  }

  begin(owner, actorTags) {
    if (this.active) {
      throw new Error("native secondary motion is already owned");
    }
    const states = [];
    for (const actorTag of actorTags) {
      const model = this.actors.activeActor(actorTag)?.model;
      if (
        !model?.loader
        || !model?.renderRoot
        || model.characterAssetFormat === "MT7"
      ) continue;
      let state = this.modelStates.get(model);
      if (!state) {
        state = nativeSecondaryMotionStateForModel(model);
        state.release();
        this.modelStates.set(model, state);
        this.states.add(state);
      }
      if (state.active && !states.includes(state)) {
        if (!state.beginPresentation(owner)) throw new Error("native secondary-motion model is already owned");
        states.push(state);
      }
    }
    this.active = { owner, states };
    return true;
  }

  apply(owner) {
    if (this.active?.owner !== owner) return false;
    for (const state of this.active.states) {
      if (state.update(NATIVE_FRAME_SECONDS, owner, this.readControls()) !== true) return false;
    }
    return true;
  }

  end(owner) {
    if (this.active?.owner !== owner) return false;
    const states = this.active.states;
    this.active = null;
    for (const state of states) state.endPresentation(owner);
    return true;
  }
}

export function createNativeSecondaryMotionPresentation(options) {
  return new NativeSecondaryMotionPresentation(options);
}
