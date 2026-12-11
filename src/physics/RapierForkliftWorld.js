// Shared deterministic Rapier 3D forklift + crate physics world.
// Runs identically in browser clients and the Go server's Node physics worker
// using `@dimforge/rapier3d-deterministic-compat`, enabling zero-ownership
// server-authoritative physics with Lightyear client-side prediction & rollback.

import RAPIER from "@dimforge/rapier3d-deterministic-compat";
import {
  quatConjugate,
  quatIdentity,
  quatMultiply,
  quatNormalize,
} from "../netcode/lightyear/Smoothing.js";

export const PHYSICS_FIXED_DT = 1 / 60;
export const FORKLIFT_CRATE_HEIGHT = 1.02;
export const FORKLIFT_ORIGINAL_MAXIMUM_LIFT = 2.1576;
export const FORKLIFT_MAXIMUM_LIFT =
  FORKLIFT_ORIGINAL_MAXIMUM_LIFT + FORKLIFT_CRATE_HEIGHT; // 3.1776m

export const COLLISION = Object.freeze({
  ground: 1 << 0,
  forkliftBody: 1 << 1,
  forkliftTine: 1 << 2,
  cargoUpper: 1 << 3,
  cargoLower: 1 << 4,
  forkliftSupport: 1 << 5,
  forkSupportedCargo: 1 << 6,
});

export const ALL_COLLISIONS =
  COLLISION.ground |
  COLLISION.forkliftBody |
  COLLISION.forkliftTine |
  COLLISION.cargoUpper |
  COLLISION.cargoLower |
  COLLISION.forkliftSupport |
  COLLISION.forkSupportedCargo;

export const CARGO_MASS = 38;
export const DEFAULT_CRATE_DIMENSIONS = Object.freeze({
  x: 1.02,
  y: 1.02,
  z: 1.02,
});

export const FORKLIFT_CHASSIS_CENTER = Object.freeze({ x: 0, y: 0.875, z: -0.08 });
export const FORKLIFT_CHASSIS_BOX_OFFSET_Y = 0.125;
export const FORKLIFT_CHASSIS_HALF_EXTENTS = Object.freeze({
  x: 0.64,
  y: 0.75,
  z: 0.675,
});

export const FORKLIFT_TINE_CENTER_X = 0.498;
export const FORKLIFT_TINE_CENTER_Y = 0.075;
export const FORKLIFT_TINE_CENTER_Z = 1.213;
export const FORKLIFT_TINE_HALF_EXTENTS = Object.freeze({
  x: 0.06,
  y: 0.0275,
  z: 0.545,
});
// Keep the physical tines' outer edge identical (`0.438 + 0.12 = 0.558m`) while
// extending inward slightly so horizontal overlap with a 1.02m crate (~19cm)
// always exceeds vertical insertion depth (~7cm), preventing sideways SAT
// pinching between the inner tine faces when lifting off the ground.
export const FORKLIFT_TINE_COLLIDER_CENTER_X = 0.438;
export const FORKLIFT_TINE_COLLIDER_HALF_X = 0.12;
// In logical vehicle space (+Z forward), the load backrest sits right behind
// the rear edge of the tines (`z = +0.63`, height center `y = 0.65`).
export const FORKLIFT_BACKREST_LOCAL_ON_FORK = Object.freeze({
  x: 0,
  y: 0.65 - FORKLIFT_TINE_CENTER_Y,
  z: 0.63 - FORKLIFT_TINE_CENTER_Z,
});
export const FORKLIFT_BACKREST_HALF_EXTENTS = Object.freeze({
  x: 0.59,
  y: 0.55,
  z: 0.04,
});

export const FORKLIFT_FORK_ASSEMBLY_MASS = 90;
export const FORKLIFT_HYDRAULIC_FORCE = 70000;
export const FORKLIFT_HYDRAULIC_STIFFNESS = 180000;
export const FORKLIFT_HYDRAULIC_DAMPING = 22000;
export const FORKLIFT_HALF_TRACK = 0.55;
export const FORKLIFT_HALF_WHEELBASE = 0.52;
export const FORKLIFT_UPRIGHT_FRICTION = 0.06;
export const FORKLIFT_TIPPED_FRICTION = 0.9;
export const FORKLIFT_FRICTION_ENGAGE_UP_DOT = 0.62;
export const FORKLIFT_FRICTION_RELEASE_UP_DOT = 0.78;
export const FORK_TINE_ENGAGEMENT_LIFT = 0.01;
export const FORK_CARGO_OFF_GROUND_LIFT = 0.025;
export const FORK_SUPPORT_CONTACT_MARGIN = 0.06;
export const FORK_SUPPORT_MEMORY_SECONDS = 0.18;
export const FORK_STACK_TRANSFER_GAP = 0.16;
export const FORK_STACK_RELEASE_COOLDOWN_SECONDS = 0.25;
export const FORK_STACK_RESTING_GAP = 0.004;
export const CARGO_AUTO_RIGHT_SECONDS = 2.0;
export const CARGO_UPRIGHT_DOT_THRESHOLD = 0.65;
export const CARGO_AUTO_RIGHT_MAX_LIN_SPEED = 0.35;
export const CARGO_AUTO_RIGHT_MAX_ANG_SPEED = 0.45;
export const FORKLIFT_UNOCCUPIED_VOID_Y = -12;
export const FORKLIFT_DRIVEN_FALLBACK_VOID_Y = -14;
export const CRATE_UNDERWATER_CLAMP_Y = -12;
export const FORK_SUPPORT_UPRIGHT_SPEED = 12;
export const FORK_SUPPORT_MAX_UPRIGHT_SPEED = 6;
export const FORK_SUPPORT_LATERAL_SPEED = 18;
export const FORK_SUPPORT_MAX_LATERAL_SPEED = 4;
export const FORK_SUPPORT_LONGITUDINAL_GRIP = 16;
export const FORK_SUPPORT_VERTICAL_SPEED = 24;
export const FORK_SUPPORT_MAX_CATCH_UP_SPEED = 0.2;
export const FORK_SUPPORT_MAX_CARRIER_SPEED = 1.5;
export const MAX_CARGO_LINEAR_SPEED = 10;
export const MAX_CARGO_ANGULAR_SPEED = 8;

// Live tuning defaults matching `ForkliftTuningControls.js` applied onto
// `DEFAULT_FORKLIFT_PHYSICS_TUNING` and `DEFAULT_FORKLIFT_OPTIONS`.
export const LIVE_FORKLIFT_TUNING = Object.freeze({
  mass: 3200,
  centerOfMassHeight: 0.26,
  driveAcceleration: 12.8,
  brakeAcceleration: 23,
  rollingDeceleration: 4.8,
  maximumForwardSpeed: 9,
  maximumReverseSpeed: 5.4,
  stopSpeed: 0.24,
  maximumSteeringAngle: 0.55,
  steeringResponse: 1.9,
  highSpeedSteeringResponseFraction: 0.2,
  wheelbase: 1.3,
  wheelRadius: 0.615,
  liftSpeed: 1.275,
  maximumLift: FORKLIFT_MAXIMUM_LIFT,
  minimumLiftSnapFraction: 0.01,
  tireGrip: 16,
  steeringGrip: 10,
  loadInfluence: 0.1,
  antiRollStiffness: 12000,
  antiRollDamping: 1200,
  speedControllerGain: 2.4,
  speedControllerDamping: 0.18,
  accelerationFilterResponse: 10,
  wheelMountHeight: 0.46,
  suspensionRestLength: 0.56,
  suspensionMaximumLength: 0.72,
  wheelSuspensionStiffness: 200000,
  wheelSuspensionDamping: 22500,
  wheelSuspensionMaximumForce: 32000,
  tireFrictionCoefficient: 2.1,
});

let rapierInitPromise = null;

export async function initRapier() {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  await rapierInitPromise;
  return RAPIER;
}

export function packCollisionGroups(membership, filter) {
  return (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function approach(current, target, maxChange) {
  if (current < target) return Math.min(target, current + maxChange);
  if (current > target) return Math.max(target, current - maxChange);
  return target;
}

function interpolationAlpha(dt, sharpness) {
  return 1 - Math.exp(-Math.max(0, dt) * Math.max(0, sharpness));
}

function rotateVec(q, v) {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

function quatAxes(q) {
  const n = quatNormalize(q);
  return [
    rotateVec(n, { x: 1, y: 0, z: 0 }),
    rotateVec(n, { x: 0, y: 1, z: 0 }),
    rotateVec(n, { x: 0, y: 0, z: 1 }),
  ];
}

function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function add3(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub3(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale3(v, s) {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function len3(v) {
  return Math.hypot(v.x, v.y, v.z);
}

function norm3(v) {
  const l = len3(v);
  if (l <= 1e-12) return { x: 0, y: 0, z: 0 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function quatFromYaw(yaw) {
  const half = (Number(yaw) || 0) * 0.5;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

export function yawFromQuat(q) {
  const fwd = rotateVec(quatNormalize(q), { x: 0, y: 0, z: 1 });
  return Math.atan2(fwd.x, fwd.z);
}

function forkTineCollideMask(lift) {
  return (
    COLLISION.ground |
    COLLISION.forkliftBody |
    (lift > FORK_TINE_ENGAGEMENT_LIFT ? COLLISION.cargoUpper : 0)
  );
}

function forkliftBodyCollideMask() {
  return (
    COLLISION.ground |
    COLLISION.forkliftBody |
    COLLISION.forkliftTine |
    COLLISION.cargoUpper |
    COLLISION.cargoLower
  );
}

function forkAnchorInChassis(lift = 0) {
  return {
    x: 0,
    y: FORKLIFT_TINE_CENTER_Y + Math.max(0, lift) - FORKLIFT_CHASSIS_CENTER.y,
    z: FORKLIFT_TINE_CENTER_Z - FORKLIFT_CHASSIS_CENTER.z,
  };
}

function measureConstrainedLift(chassisPos, forkPos, chassisRot) {
  const up = rotateVec(quatNormalize(chassisRot), { x: 0, y: 1, z: 0 });
  const baseY = FORKLIFT_TINE_CENTER_Y - FORKLIFT_CHASSIS_CENTER.y;
  const rel = sub3(forkPos, chassisPos);
  return clamp(dot3(rel, up) - baseY, 0, FORKLIFT_MAXIMUM_LIFT);
}

function cargoSupportedByTines(cratePos, crateRot, crateDims, forkPos, forkRot) {
  const axes = quatAxes(crateRot);
  const tineAxes = quatAxes(forkRot);
  const halfW = crateDims.x * 0.5;
  const halfD = crateDims.z * 0.5;
  const lowerCenterY = -crateDims.y * 0.45;
  const lowerHalfH = crateDims.y * 0.05;
  const margin = FORK_SUPPORT_CONTACT_MARGIN;

  const supportOffset = sub3(forkPos, cratePos);
  const centerX = dot3(supportOffset, axes[0]);
  const centerY = dot3(supportOffset, axes[1]);
  const centerZ = dot3(supportOffset, axes[2]);

  if (
    Math.abs(centerX) > halfW + margin * 3 ||
    Math.abs(centerZ) > halfD + margin * 2 ||
    Math.abs(centerY - lowerCenterY) >
      lowerHalfH + FORKLIFT_TINE_HALF_EXTENTS.y + margin * 1.5
  ) {
    return false;
  }

  for (const sideX of [-FORKLIFT_TINE_COLLIDER_CENTER_X, FORKLIFT_TINE_COLLIDER_CENTER_X]) {
    const tinePos = add3(forkPos, scale3(tineAxes[0], sideX));
    const offset = sub3(tinePos, cratePos);
    const localX = dot3(offset, axes[0]);
    const localY = dot3(offset, axes[1]);
    const orientedHalfW =
      FORKLIFT_TINE_COLLIDER_HALF_X * Math.abs(dot3(tineAxes[0], axes[0])) +
      FORKLIFT_TINE_HALF_EXTENTS.y * Math.abs(dot3(tineAxes[1], axes[0])) +
      FORKLIFT_TINE_HALF_EXTENTS.z * Math.abs(dot3(tineAxes[2], axes[0]));
    if (
      Math.abs(localX) > halfW + orientedHalfW + margin ||
      Math.abs(localY - lowerCenterY) >
        lowerHalfH + FORKLIFT_TINE_HALF_EXTENTS.y + margin * 1.5
    ) {
      return false;
    }
  }
  return true;
}

// Pure-JS 15-axis SAT test matching `ForkliftCargoRules.orientedBoxesIntersect`.
function orientedBoxesIntersect(first, second) {
  const firstAxes = quatAxes(first.rotation);
  const secondAxes = quatAxes(second.rotation);
  const firstSizes = [first.halfExtents.x, first.halfExtents.y, first.halfExtents.z];
  const secondSizes = [second.halfExtents.x, second.halfExtents.y, second.halfExtents.z];
  const rot = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const absRot = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      rot[i][j] = dot3(firstAxes[i], secondAxes[j]);
      absRot[i][j] = Math.abs(rot[i][j]) + 1e-6;
    }
  }
  const sep = sub3(second.position, first.position);
  const t = [
    dot3(sep, firstAxes[0]),
    dot3(sep, firstAxes[1]),
    dot3(sep, firstAxes[2]),
  ];

  for (let i = 0; i < 3; i += 1) {
    const r2 =
      secondSizes[0] * absRot[i][0] +
      secondSizes[1] * absRot[i][1] +
      secondSizes[2] * absRot[i][2];
    if (Math.abs(t[i]) > firstSizes[i] + r2) return false;
  }
  for (let j = 0; j < 3; j += 1) {
    const r1 =
      firstSizes[0] * absRot[0][j] +
      firstSizes[1] * absRot[1][j] +
      firstSizes[2] * absRot[2][j];
    const proj = Math.abs(
      t[0] * rot[0][j] + t[1] * rot[1][j] + t[2] * rot[2][j],
    );
    if (proj > r1 + secondSizes[j]) return false;
  }
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      const nextI = (i + 1) % 3;
      const lastI = (i + 2) % 3;
      const nextJ = (j + 1) % 3;
      const lastJ = (j + 2) % 3;
      const r1 =
        firstSizes[nextI] * absRot[lastI][j] +
        firstSizes[lastI] * absRot[nextI][j];
      const r2 =
        secondSizes[nextJ] * absRot[i][lastJ] +
        secondSizes[lastJ] * absRot[i][nextJ];
      const proj = Math.abs(
        t[lastI] * rot[nextI][j] - t[nextI] * rot[lastI][j],
      );
      if (proj > r1 + r2) return false;
    }
  }
  return true;
}

// Matches `ForkliftCargoRules.cargoNearSupportBelow` + `cargoRestingPoseOnSupport`.
function cargoRestingPoseOnSupport(
  cargo,
  support,
  maximumGap = FORK_STACK_TRANSFER_GAP,
) {
  const cargoAxes = quatAxes(cargo.rotation);
  const supportAxes = quatAxes(support.rotation);
  const cargoUp = cargoAxes[1];
  if (cargoUp.y < 0.65) return null;

  const supportOffset = sub3(support.position, cargo.position);
  const supportCenterAlongUp = dot3(supportOffset, cargoUp);
  if (supportCenterAlongUp >= 0) return null;

  const supportRadiusAlongUp =
    support.halfExtents.x * Math.abs(dot3(supportAxes[0], cargoUp)) +
    support.halfExtents.y * Math.abs(dot3(supportAxes[1], cargoUp)) +
    support.halfExtents.z * Math.abs(dot3(supportAxes[2], cargoUp));

  const gap = -cargo.halfExtents.y - (supportCenterAlongUp + supportRadiusAlongUp);
  const clearance = Math.max(0, Number(maximumGap) || 0);
  if (gap < -0.08 || gap > clearance) return null;

  const extendedCargo = {
    position: sub3(cargo.position, scale3(cargoUp, clearance * 0.5)),
    rotation: cargo.rotation,
    halfExtents: {
      x: cargo.halfExtents.x,
      y: cargo.halfExtents.y + clearance * 0.5,
      z: cargo.halfExtents.z,
    },
  };
  if (!orientedBoxesIntersect(extendedCargo, support)) return null;

  const supportRadiusY =
    support.halfExtents.x * Math.abs(supportAxes[0].y) +
    support.halfExtents.y * Math.abs(supportAxes[1].y) +
    support.halfExtents.z * Math.abs(supportAxes[2].y);

  return {
    position: {
      x: cargo.position.x,
      y:
        support.position.y +
        supportRadiusY +
        cargo.halfExtents.y +
        FORK_STACK_RESTING_GAP,
      z: cargo.position.z,
    },
    rotation: quatFromYaw(yawFromQuat(cargo.rotation)),
  };
}

function forkTinesOverlapCrate(cratePos, crateRot, crateDims, forkPos, forkRot) {
  return orientedBoxesIntersect(
    {
      position: cratePos,
      rotation: crateRot,
      halfExtents: {
        x: crateDims.x * 0.5 + 0.04,
        y: crateDims.y * 0.5 + 0.04,
        z: crateDims.z * 0.5 + 0.04,
      },
    },
    {
      position: forkPos,
      rotation: forkRot,
      halfExtents: {
        x: FORKLIFT_TINE_CENTER_X + FORKLIFT_TINE_HALF_EXTENTS.x + 0.02,
        y: FORKLIFT_TINE_HALF_EXTENTS.y + 0.04,
        z: FORKLIFT_TINE_HALF_EXTENTS.z + 0.02,
      },
    },
  );
}

export class RapierForkliftWorld {
  static async create(options = {}) {
    await initRapier();
    return new RapierForkliftWorld(options);
  }

  constructor({
    groundY = 0,
    terrainTrimesh = null,
    wallTrimesh = null,
    tuning = LIVE_FORKLIFT_TUNING,
    fixedDt = PHYSICS_FIXED_DT,
  } = {}) {
    this.groundY = Number(groundY) || 0;
    this.fixedDt = Number(fixedDt) || PHYSICS_FIXED_DT;
    this.tuning = { ...LIVE_FORKLIFT_TUNING, ...tuning };
    this.tick = 0;
    this.elapsedSeconds = 0;
    this.disposed = false;
    this.hasTerrainTrimesh = Boolean(
      terrainTrimesh?.vertices?.length >= 9 &&
        terrainTrimesh?.indices?.length >= 3,
    );

    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = this.fixedDt;

    this.staticGroundHandles = new Set();
    this.forklifts = new Map(); // id -> forklift metadata + handles
    this.crates = new Map(); // id -> crate metadata + handles

    this.#createStaticEnvironment(wallTrimesh, terrainTrimesh);
    // Run one empty step so Rapier populates its BVH query pipeline for raycasts.
    this.world.step();
  }

  #createStaticEnvironment(wallTrimesh, terrainTrimesh) {
    const groundBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const groundGroups = packCollisionGroups(
      COLLISION.ground,
      COLLISION.forkliftBody |
        COLLISION.forkliftTine |
        COLLISION.cargoUpper |
        COLLISION.cargoLower,
    );

    if (this.hasTerrainTrimesh) {
      // Mount the real 3D harbor/dock/pier/boat terrain trimesh instead of a
      // flat plane over the ocean so dock railings, boats, and warehouses block
      // vehicles and driving off open dock edges physically drops into the harbor.
      const terrainFlags =
        RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED |
        RAPIER.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES |
        RAPIER.TriMeshFlags.DELETE_DUPLICATE_TRIANGLES;
      const terrainCollider = this.world.createCollider(
        RAPIER.ColliderDesc.trimesh(
          terrainTrimesh.vertices,
          terrainTrimesh.indices,
          terrainFlags,
        )
          .setFriction(0.82)
          .setRestitution(0.01)
          .setCollisionGroups(groundGroups),
        groundBody,
      );
      this.staticGroundHandles.add(terrainCollider.handle);
    } else {
      const groundCollider = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(500, 0.5, 500)
          .setTranslation(0, this.groundY - 0.5, 0)
          .setFriction(0.82)
          .setRestitution(0.01)
          .setCollisionGroups(groundGroups),
        groundBody,
      );
      this.staticGroundHandles.add(groundCollider.handle);
    }

    if (
      wallTrimesh?.vertices?.length >= 9 &&
      wallTrimesh?.indices?.length >= 3
    ) {
      const wallCollider = this.world.createCollider(
        RAPIER.ColliderDesc.trimesh(wallTrimesh.vertices, wallTrimesh.indices)
          .setFriction(0.5)
          .setRestitution(0.01)
          .setCollisionGroups(groundGroups),
        groundBody,
      );
      this.staticGroundHandles.add(wallCollider.handle);
    }
  }

  setTuning(overrides = {}) {
    const prevMass = this.tuning.mass;
    const prevCom = this.tuning.centerOfMassHeight;
    this.tuning = { ...this.tuning, ...overrides };
    if (
      this.tuning.mass !== prevMass ||
      this.tuning.centerOfMassHeight !== prevCom
    ) {
      for (const fl of this.forklifts.values()) {
        const chassis = this.world.getRigidBody(fl.chassisHandle);
        if (chassis) this.#applyChassisMassProperties(chassis);
      }
    }
  }

  #applyChassisMassProperties(chassisBody) {
    const chassisMass = Math.max(
      1,
      this.tuning.mass - FORKLIFT_FORK_ASSEMBLY_MASS,
    );
    const comOffsetY = clamp(
      this.tuning.centerOfMassHeight - FORKLIFT_CHASSIS_CENTER.y,
      -0.8,
      0.2,
    );
    // Box principal inertia matching Havok's computeMassProperties() for the
    // 1.28 x 1.50 x 1.35m chassis cuboid, centered at the lowered local COM.
    const w = FORKLIFT_CHASSIS_HALF_EXTENTS.x * 2;
    const h = FORKLIFT_CHASSIS_HALF_EXTENTS.y * 2;
    const d = FORKLIFT_CHASSIS_HALF_EXTENTS.z * 2;
    const principalInertia = {
      x: (chassisMass / 12) * (h * h + d * d),
      y: (chassisMass / 12) * (w * w + d * d),
      z: (chassisMass / 12) * (w * w + h * h),
    };
    // Because the chassis collider carries zero mass (setDensity(0)), passing
    // the full chassisMass here places Rapier's localCom() at exact comOffsetY
    // (0.26m off the ground instead of 1.00m!). Recompute immediately so tick 0
    // already uses the lowered COM before the first world.step().
    chassisBody.setAdditionalMassProperties(
      chassisMass,
      { x: 0, y: comOffsetY, z: 0 },
      principalInertia,
      quatIdentity(),
      true,
    );
    chassisBody.recomputeMassPropertiesFromColliders();
  }

  addForklift({
    id,
    position = { x: 0, y: 0, z: 0 },
    yaw = 0,
    orientation = null,
    linearVelocity = { x: 0, y: 0, z: 0 },
    angularVelocity = { x: 0, y: 0, z: 0 },
    forkLift = 0,
    steeringAngle = 0,
    wheelRoll = 0,
    driverId = "",
  }) {
    if (!id) throw new Error("Forklift id is required");
    const prevSpawn = this.forklifts.get(id)?.spawnPosition || null;
    const prevSpawnRot = this.forklifts.get(id)?.spawnRotation || null;
    if (this.forklifts.has(id)) {
      this.removeForklift(id);
    }

    const rot = orientation ? quatNormalize(orientation) : quatFromYaw(yaw);
    const initialLift = clamp(Number(forkLift) || 0, 0, FORKLIFT_MAXIMUM_LIFT);
    const chassisPos = add3(position, rotateVec(rot, FORKLIFT_CHASSIS_CENTER));
    const forkPos = add3(
      position,
      rotateVec(rot, {
        x: 0,
        y: FORKLIFT_TINE_CENTER_Y + initialLift,
        z: FORKLIFT_TINE_CENTER_Z,
      }),
    );

    const chassisMass = Math.max(
      1,
      this.tuning.mass - FORKLIFT_FORK_ASSEMBLY_MASS,
    );
    const chassisBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(chassisPos.x, chassisPos.y, chassisPos.z)
        .setRotation(rot)
        .setLinvel(linearVelocity.x, linearVelocity.y, linearVelocity.z)
        .setAngvel({ x: angularVelocity.x, y: angularVelocity.y, z: angularVelocity.z })
        .setLinearDamping(0.06)
        .setAngularDamping(0.22)
        .setCanSleep(false),
    );
    const chassisCollider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        FORKLIFT_CHASSIS_HALF_EXTENTS.x,
        FORKLIFT_CHASSIS_HALF_EXTENTS.y,
        FORKLIFT_CHASSIS_HALF_EXTENTS.z,
      )
        .setTranslation(0, FORKLIFT_CHASSIS_BOX_OFFSET_Y, 0)
        .setDensity(0)
        .setFriction(FORKLIFT_UPRIGHT_FRICTION)
        .setRestitution(0.001)
        .setCollisionGroups(
          packCollisionGroups(COLLISION.forkliftBody, forkliftBodyCollideMask()),
        ),
      chassisBody,
    );

    this.#applyChassisMassProperties(chassisBody);

    const forkBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(forkPos.x, forkPos.y, forkPos.z)
        .setRotation(rot)
        .setLinvel(linearVelocity.x, linearVelocity.y, linearVelocity.z)
        .setAngvel({ x: angularVelocity.x, y: angularVelocity.y, z: angularVelocity.z })
        .setLinearDamping(0.04)
        .setAngularDamping(0.1)
        .setCanSleep(false),
    );
    const tineGroups = packCollisionGroups(
      COLLISION.forkliftTine,
      forkTineCollideMask(initialLift),
    );
    const leftTine = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        FORKLIFT_TINE_COLLIDER_HALF_X,
        FORKLIFT_TINE_HALF_EXTENTS.y,
        FORKLIFT_TINE_HALF_EXTENTS.z,
      )
        .setTranslation(-FORKLIFT_TINE_COLLIDER_CENTER_X, 0, 0)
        .setMass(FORKLIFT_FORK_ASSEMBLY_MASS * 0.45)
        .setFriction(0.68)
        .setRestitution(0.001)
        .setCollisionGroups(tineGroups),
      forkBody,
    );
    const rightTine = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        FORKLIFT_TINE_COLLIDER_HALF_X,
        FORKLIFT_TINE_HALF_EXTENTS.y,
        FORKLIFT_TINE_HALF_EXTENTS.z,
      )
        .setTranslation(FORKLIFT_TINE_COLLIDER_CENTER_X, 0, 0)
        .setMass(FORKLIFT_FORK_ASSEMBLY_MASS * 0.45)
        .setFriction(0.68)
        .setRestitution(0.001)
        .setCollisionGroups(tineGroups),
      forkBody,
    );
    const backrest = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        FORKLIFT_BACKREST_HALF_EXTENTS.x,
        FORKLIFT_BACKREST_HALF_EXTENTS.y,
        FORKLIFT_BACKREST_HALF_EXTENTS.z,
      )
        .setTranslation(
          FORKLIFT_BACKREST_LOCAL_ON_FORK.x,
          FORKLIFT_BACKREST_LOCAL_ON_FORK.y,
          FORKLIFT_BACKREST_LOCAL_ON_FORK.z,
        )
        .setMass(FORKLIFT_FORK_ASSEMBLY_MASS * 0.1)
        .setFriction(0.72)
        .setRestitution(0.001)
        .setCollisionGroups(
          packCollisionGroups(
            COLLISION.forkliftBody,
            COLLISION.cargoUpper | COLLISION.cargoLower,
          ),
        ),
      forkBody,
    );

    const jd = RAPIER.JointData.prismatic(
      forkAnchorInChassis(0),
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
    );
    jd.limitsEnabled = true;
    jd.limits = [0, FORKLIFT_MAXIMUM_LIFT];
    const joint = this.world.createImpulseJoint(jd, chassisBody, forkBody, true);
    joint.setContactsEnabled(false);
    joint.configureMotorModel(RAPIER.MotorModel.ForceBased);
    joint.setMotorMaxForce(FORKLIFT_HYDRAULIC_FORCE);
    joint.configureMotorPosition(
      initialLift,
      FORKLIFT_HYDRAULIC_STIFFNESS,
      FORKLIFT_HYDRAULIC_DAMPING,
    );

    const record = {
      id,
      driverId: String(driverId || ""),
      chassisHandle: chassisBody.handle,
      chassisColliderHandle: chassisCollider.handle,
      forkHandle: forkBody.handle,
      leftTineHandle: leftTine.handle,
      rightTineHandle: rightTine.handle,
      backrestHandle: backrest.handle,
      jointHandle: joint.handle,
      targetLift: initialLift,
      steeringAngle: Number(steeringAngle) || 0,
      wheelRoll: Number(wheelRoll) || 0,
      speed: 0,
      previousForwardSpeed: 0,
      filteredForwardAcceleration: 0,
      surfaceFriction: FORKLIFT_UPRIGHT_FRICTION,
      wheelHitDistances: {},
      prevForkPos: { ...forkPos },
      prevActualLift: initialLift,
      lastTireSlipSpeed: 0,
      lastUpDot: 1,
      lastGroundImpactImpulse: 0,
      prevChassisVelY: linearVelocity.y || 0,
      lastLiftInput: 0,
      spawnPosition: prevSpawn
        ? { ...prevSpawn }
        : { x: position.x, y: Math.max(this.groundY, position.y), z: position.z },
      spawnRotation: prevSpawnRot ? { ...prevSpawnRot } : quatFromYaw(yawFromQuat(rot)),
    };
    this.forklifts.set(id, record);
    return record;
  }

  removeForklift(id) {
    const fl = this.forklifts.get(id);
    if (!fl) return false;
    const joint = this.world.getImpulseJoint(fl.jointHandle);
    if (joint) this.world.removeImpulseJoint(joint, true);
    const fork = this.world.getRigidBody(fl.forkHandle);
    if (fork) this.world.removeRigidBody(fork);
    const chassis = this.world.getRigidBody(fl.chassisHandle);
    if (chassis) this.world.removeRigidBody(chassis);
    this.forklifts.delete(id);
    return true;
  }

  setForkliftDriver(id, driverId) {
    const fl = this.forklifts.get(id);
    if (!fl) return false;
    fl.driverId = String(driverId || "");
    return true;
  }

  addCrate({
    id,
    position = { x: 0, y: 0.51, z: 0 },
    orientation = null,
    linearVelocity = { x: 0, y: 0, z: 0 },
    angularVelocity = { x: 0, y: 0, z: 0 },
    dimensions = DEFAULT_CRATE_DIMENSIONS,
    style = "standard",
  }) {
    if (!id) throw new Error("Crate id is required");
    if (this.crates.has(id)) {
      this.removeCrate(id);
    }
    const rot = orientation ? quatNormalize(orientation) : quatIdentity();
    const dims = {
      x: Number(dimensions?.x) || DEFAULT_CRATE_DIMENSIONS.x,
      y: Number(dimensions?.y) || DEFAULT_CRATE_DIMENSIONS.y,
      z: Number(dimensions?.z) || DEFAULT_CRATE_DIMENSIONS.z,
    };

    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setRotation(rot)
        .setLinvel(linearVelocity.x, linearVelocity.y, linearVelocity.z)
        .setAngvel({ x: angularVelocity.x, y: angularVelocity.y, z: angularVelocity.z })
        .setLinearDamping(0.18)
        .setAngularDamping(0.5)
        .setCanSleep(false),
    );
    const upper = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(dims.x * 0.5, dims.y * 0.45, dims.z * 0.5)
        .setTranslation(0, dims.y * 0.05, 0)
        .setMass(CARGO_MASS * 0.9)
        .setFriction(0.86)
        .setRestitution(0.001)
        .setCollisionGroups(
          packCollisionGroups(COLLISION.cargoUpper, ALL_COLLISIONS),
        ),
      body,
    );
    const lower = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(dims.x * 0.5, dims.y * 0.05, dims.z * 0.5)
        .setTranslation(0, -dims.y * 0.45, 0)
        .setMass(CARGO_MASS * 0.1)
        .setFriction(0.86)
        .setRestitution(0.001)
        .setCollisionGroups(
          packCollisionGroups(
            COLLISION.cargoLower,
            ALL_COLLISIONS & ~COLLISION.forkliftTine,
          ),
        ),
      body,
    );

    const record = {
      id,
      style: String(style || "standard"),
      bodyHandle: body.handle,
      upperHandle: upper.handle,
      lowerHandle: lower.handle,
      dimensions: dims,
      supportedByForkliftId: null,
      forkSupportUntil: -Infinity,
      forkSupportReleaseUntil: -Infinity,
      forkSupportLateralOffset: 0,
      tineBypassForkliftId: null,
      tineBypassMinForkY: null,
      tippedIdleSeconds: 0,
    };
    this.crates.set(id, record);
    return record;
  }

  removeCrate(id) {
    const crate = this.crates.get(id);
    if (!crate) return false;
    const body = this.world.getRigidBody(crate.bodyHandle);
    if (body) this.world.removeRigidBody(body);
    this.crates.delete(id);
    return true;
  }

  // Deterministic sorted forklift & crate IDs for bit-identical iteration order.
  #sortedForkliftIds() {
    return [...this.forklifts.keys()].sort();
  }

  #sortedCrateIds() {
    return [...this.crates.keys()].sort();
  }

  // Advance one deterministic fixed tick (`1/60 s`).
  // `inputsByForkliftId`: Map or plain object mapping forkliftId -> `{ throttle, steering, lift }`.
  step(inputsByForkliftId = null) {
    const dt = this.fixedDt;
    const tuning = this.tuning;
    const forkliftIds = this.#sortedForkliftIds();
    const crateIds = this.#sortedCrateIds();

    // Pre-step: apply inputs, hydraulic motors, raycast wheel suspension,
    // anti-roll bar, PD longitudinal drive, steering couple, and fork support.
    for (const id of forkliftIds) {
      const fl = this.forklifts.get(id);
      const input =
        inputsByForkliftId instanceof Map
          ? inputsByForkliftId.get(id)
          : inputsByForkliftId?.[id];
      this.#applyForkliftForces(fl, input || null, dt, tuning);
    }

    // Stabilize crates cleanly seated on any raised forklift's tines
    // (zero-ownership: checks ALL forklifts symmetrically in sorted order!).
    this.#updateForkCargoSupport(forkliftIds, crateIds, dt);

    // Step Rapier deterministic solver.
    this.world.step();

    // Post-step: clamp extreme crate velocities, update wheel roll & telemetry.
    for (const id of crateIds) {
      const crate = this.crates.get(id);
      const body = this.world.getRigidBody(crate.bodyHandle);
      if (!body) continue;
      const lv = body.linvel();
      const lSpeed = len3(lv);
      if (lSpeed > MAX_CARGO_LINEAR_SPEED) {
        const s = MAX_CARGO_LINEAR_SPEED / lSpeed;
        body.setLinvel({ x: lv.x * s, y: lv.y * s, z: lv.z * s }, true);
      }
      const av = body.angvel();
      const aSpeed = len3(av);
      if (aSpeed > MAX_CARGO_ANGULAR_SPEED) {
        const s = MAX_CARGO_ANGULAR_SPEED / aSpeed;
        body.setAngvel({ x: av.x * s, y: av.y * s, z: av.z * s }, true);
      }
    }

    // Deterministically auto-right tipped, settled, untouched crates after 2s
    // identically on both client and server (zero rollbacks).
    this.#updateCargoAutoRight(forkliftIds, crateIds, dt);

    // Recover unoccupied/disconnected forklifts and clamp crates that plunge off
    // the harbor docks into deep water below VOID_RESET_HEIGHT.
    if (this.hasTerrainTrimesh) {
      this.#handleDockVoidBounds(forkliftIds, crateIds);
    }

    for (const id of forkliftIds) {
      const fl = this.forklifts.get(id);
      const chassis = this.world.getRigidBody(fl.chassisHandle);
      const fork = this.world.getRigidBody(fl.forkHandle);
      if (!chassis || !fork) continue;
      const rot = quatNormalize(chassis.rotation());
      const lv = chassis.linvel();
      const fwd = rotateVec(rot, { x: 0, y: 0, z: 1 });
      const forwardSpeed = dot3(lv, fwd);
      fl.speed = forwardSpeed;
      fl.wheelRoll -= (forwardSpeed * dt) / tuning.wheelRadius;
      const dvY = lv.y - fl.prevChassisVelY;
      if (dvY > 2.0) {
        fl.lastGroundImpactImpulse = Math.max(
          fl.lastGroundImpactImpulse,
          dvY * tuning.mass,
        );
      }
      fl.prevChassisVelY = lv.y;
      fl.prevForkPos = { ...fork.translation() };
      fl.prevActualLift = measureConstrainedLift(
        chassis.translation(),
        fork.translation(),
        rot,
      );
    }

    this.tick += 1;
    this.elapsedSeconds += dt;
  }

  #applyForkliftForces(fl, rawInput, dt, tuning) {
    const chassis = this.world.getRigidBody(fl.chassisHandle);
    const fork = this.world.getRigidBody(fl.forkHandle);
    const joint = this.world.getImpulseJoint(fl.jointHandle);
    if (!chassis || !fork || !joint) return;

    chassis.resetForces(true);
    chassis.resetTorques(true);
    fork.resetForces(true);
    fork.resetTorques(true);

    const rot = quatNormalize(chassis.rotation());
    const [right, up, forward] = quatAxes(rot);
    fl.lastUpDot = up.y;

    const canDrive = up.y >= 0.58;
    const throttle = canDrive ? clamp(Number(rawInput?.throttle) || 0, -1, 1) : 0;
    const steering = canDrive ? clamp(Number(rawInput?.steering) || 0, -1, 1) : 0;
    const liftInput = clamp(Number(rawInput?.lift) || 0, -1, 1);
    fl.lastLiftInput = liftInput;

    // Advance articulated target lift (with exact bottom 1% zero detent).
    let nextTargetLift = clamp(
      fl.targetLift + liftInput * tuning.liftSpeed * dt,
      0,
      tuning.maximumLift,
    );
    if (
      liftInput <= 0 &&
      nextTargetLift < tuning.maximumLift * tuning.minimumLiftSnapFraction
    ) {
      nextTargetLift = 0;
    }
    fl.targetLift = nextTargetLift;

    const chassisPos = chassis.translation();
    const forkPos = fork.translation();
    const actualLift = measureConstrainedLift(chassisPos, forkPos, rot);
    const collisionLift = Math.max(actualLift, nextTargetLift);
    const tineGroups = packCollisionGroups(
      COLLISION.forkliftTine,
      forkTineCollideMask(collisionLift),
    );
    const leftTine = this.world.getCollider(fl.leftTineHandle);
    const rightTine = this.world.getCollider(fl.rightTineHandle);
    if (leftTine) leftTine.setCollisionGroups(tineGroups);
    if (rightTine) rightTine.setCollisionGroups(tineGroups);

    joint.configureMotorPosition(
      nextTargetLift,
      FORKLIFT_HYDRAULIC_STIFFNESS,
      FORKLIFT_HYDRAULIC_DAMPING,
    );

    // Chassis upright/tipped friction hysteresis.
    let nextFriction = fl.surfaceFriction;
    if (up.y <= FORKLIFT_FRICTION_ENGAGE_UP_DOT) {
      nextFriction = FORKLIFT_TIPPED_FRICTION;
    } else if (up.y >= FORKLIFT_FRICTION_RELEASE_UP_DOT) {
      nextFriction = FORKLIFT_UPRIGHT_FRICTION;
    }
    if (nextFriction !== fl.surfaceFriction) {
      fl.surfaceFriction = nextFriction;
      const col = this.world.getCollider(fl.chassisColliderHandle);
      if (col) col.setFriction(nextFriction);
    }

    const tireContact = clamp(
      (up.y - FORKLIFT_FRICTION_ENGAGE_UP_DOT) /
        (FORKLIFT_FRICTION_RELEASE_UP_DOT - FORKLIFT_FRICTION_ENGAGE_UP_DOT),
      0,
      1,
    );

    const lv = chassis.linvel();
    const av = chassis.angvel();
    const forwardSpeed = dot3(lv, forward);
    const lateralSpeed = dot3(lv, right);

    // Steering angle progression (speed-sensitive like ForkliftRig.js).
    const speedLimit =
      forwardSpeed >= 0
        ? tuning.maximumForwardSpeed
        : tuning.maximumReverseSpeed;
    const speedFraction = clamp(
      Math.abs(forwardSpeed) / Math.max(0.001, speedLimit),
      0,
      1,
    );
    const steerScale =
      1 - speedFraction * (1 - clamp(tuning.highSpeedSteeringResponseFraction, 0, 1));
    fl.steeringAngle = approach(
      fl.steeringAngle,
      steering * tuning.maximumSteeringAngle,
      tuning.steeringResponse * steerScale * dt,
    );

    // PD longitudinal controller.
    const targetSpeed =
      throttle >= 0
        ? throttle * tuning.maximumForwardSpeed
        : throttle * tuning.maximumReverseSpeed;
    const changingDir =
      throttle !== 0 &&
      forwardSpeed !== 0 &&
      Math.sign(throttle) !== Math.sign(forwardSpeed);
    const maxResponse =
      throttle === 0
        ? tuning.rollingDeceleration
        : changingDir
          ? tuning.brakeAcceleration
          : tuning.driveAcceleration;
    const measuredAccel = (forwardSpeed - fl.previousForwardSpeed) / dt;
    fl.previousForwardSpeed = forwardSpeed;
    const accelAlpha = interpolationAlpha(dt, tuning.accelerationFilterResponse);
    fl.filteredForwardAcceleration +=
      (measuredAccel - fl.filteredForwardAcceleration) * accelAlpha;
    const desiredAcceleration = clamp(
      (targetSpeed - forwardSpeed) * tuning.speedControllerGain -
        fl.filteredForwardAcceleration * tuning.speedControllerDamping,
      -maxResponse,
      maxResponse,
    );

    // 4-wheel raycast suspension against static ground.
    const vehicleOrigin = sub3(chassisPos, rotateVec(rot, FORKLIFT_CHASSIS_CENTER));
    const worldCom = chassis.worldCom();
    const rayGroups = packCollisionGroups(COLLISION.forkliftBody, COLLISION.ground);
    const downDir = scale3(up, -1);
    const wheelContacts = [];

    for (const z of [-FORKLIFT_HALF_WHEELBASE, FORKLIFT_HALF_WHEELBASE]) {
      for (const x of [-FORKLIFT_HALF_TRACK, FORKLIFT_HALF_TRACK]) {
        const wheelKey = `${x > 0 ? "R" : "L"}${z > 0 ? "F" : "B"}`;
        const mount = add3(
          vehicleOrigin,
          rotateVec(rot, { x, y: tuning.wheelMountHeight, z }),
        );
        const ray = new RAPIER.Ray(mount, downDir);
        const hit = this.world.castRayAndGetNormal(
          ray,
          tuning.suspensionMaximumLength,
          true,
          undefined,
          rayGroups,
          undefined,
          chassis,
        );
        if (!hit || !this.staticGroundHandles.has(hit.collider.handle)) {
          delete fl.wheelHitDistances[wheelKey];
          continue;
        }
        const normal = norm3(hit.normal);
        if (normal.y < 0.65) continue;

        const prevDist = fl.wheelHitDistances[wheelKey];
        const smoothedDist = Number.isFinite(prevDist)
          ? clamp(hit.timeOfImpact, prevDist - 0.06, prevDist + 0.06)
          : hit.timeOfImpact;
        fl.wheelHitDistances[wheelKey] = smoothedDist;

        const point = add3(mount, scale3(downDir, hit.timeOfImpact));
        const rOff = sub3(point, worldCom);
        const pointVel = add3(lv, cross3(av, rOff));
        const normalSpeed = dot3(pointVel, normal);
        const compression = Math.max(0, tuning.suspensionRestLength - smoothedDist);
        const suspForce =
          compression > 0
            ? clamp(
                compression * tuning.wheelSuspensionStiffness -
                  normalSpeed * tuning.wheelSuspensionDamping,
                0,
                tuning.wheelSuspensionMaximumForce,
              )
            : 0;
        if (suspForce > 0) {
          chassis.addForceAtPoint(scale3(normal, suspForce), point, true);
        }
        wheelContacts.push({
          point,
          normal,
          front: z > 0,
          side: Math.sign(x),
          compression,
          compressionSpeed: -normalSpeed,
          suspensionForce: suspForce,
          normalForce: suspForce,
        });
      }
    }

    // Passive anti-roll bar per axle.
    for (const front of [false, true]) {
      let left = null;
      let rightW = null;
      for (const c of wheelContacts) {
        if (c.front !== front) continue;
        if (c.side < 0) left = c;
        else rightW = c;
      }
      if (!left || !rightW) continue;
      const rawBar =
        (left.compression - rightW.compression) * tuning.antiRollStiffness +
        (left.compressionSpeed - rightW.compressionSpeed) * tuning.antiRollDamping;
      const barForce = clamp(rawBar, -left.suspensionForce, rightW.suspensionForce);
      if (Math.abs(barForce) > 1e-6) {
        chassis.addForceAtPoint(scale3(up, barForce), left.point, true);
        chassis.addForceAtPoint(scale3(up, -barForce), rightW.point, true);
        left.normalForce += barForce;
        rightW.normalForce -= barForce;
      }
    }

    // Combined tire force per wheel clamped to friction circle.
    const frontContacts = wheelContacts.filter((c) => c.front);
    const rearContacts = wheelContacts.filter((c) => !c.front);
    const yawRate = dot3(av, up);
    // Static tire parking stiction: real rubber tires sitting idle on concrete
    // resist tiny internal weight-imbalance torques (such as an off-center
    // lifted crate) instead of creeping continuously under purely viscous drag.
    const parkedIdle =
      throttle === 0 &&
      wheelContacts.length >= 3 &&
      Math.abs(forwardSpeed) < 0.08 &&
      Math.abs(lateralSpeed) < 0.08 &&
      Math.abs(yawRate) < 0.08;
    const effectiveDriveAccel = parkedIdle
      ? clamp(-forwardSpeed * 28, -tuning.brakeAcceleration, tuning.brakeAcceleration)
      : desiredAcceleration;
    const lateralAcceleration =
      -lateralSpeed * (parkedIdle ? tuning.tireGrip * 2.5 : tuning.tireGrip) * tireContact;
    const desiredYawRate = parkedIdle
      ? 0
      : (forwardSpeed / (FORKLIFT_HALF_WHEELBASE * 2)) * Math.tan(fl.steeringAngle);
    const steeringAcceleration =
      (desiredYawRate - yawRate) *
      (parkedIdle ? tuning.steeringGrip * 4.5 : tuning.steeringGrip) *
      tireContact;
    fl.lastTireSlipSpeed = Math.hypot(
      lateralSpeed,
      (desiredYawRate - yawRate) * FORKLIFT_HALF_WHEELBASE,
    );

    for (const contact of wheelContacts) {
      const cFwdRaw = sub3(
        forward,
        scale3(contact.normal, dot3(forward, contact.normal)),
      );
      if (dot3(cFwdRaw, cFwdRaw) <= 1e-8) continue;
      const cFwd = norm3(cFwdRaw);
      const cRight = norm3(cross3(contact.normal, cFwd));

      const driveForce = parkedIdle
        ? (effectiveDriveAccel * tuning.mass * tireContact) / wheelContacts.length
        : contact.front && frontContacts.length > 0
          ? (effectiveDriveAccel * tuning.mass * tireContact) / frontContacts.length
          : 0;
      const latForce =
        wheelContacts.length > 0
          ? (lateralAcceleration * tuning.mass) / wheelContacts.length
          : 0;
      const steerForce =
        contact.front && frontContacts.length > 0
          ? (steeringAcceleration * tuning.mass * 0.5) / frontContacts.length
          : !contact.front && rearContacts.length > 0
            ? (-steeringAcceleration * tuning.mass * 0.5) / rearContacts.length
            : 0;

      let tireForce = add3(
        scale3(cFwd, driveForce),
        scale3(cRight, latForce + steerForce),
      );
      const maxForce =
        Math.max(0, contact.normalForce) * Math.max(0, tuning.tireFrictionCoefficient);
      const forceLen = len3(tireForce);
      if (forceLen > maxForce && forceLen > 0) {
        tireForce = scale3(tireForce, maxForce / forceLen);
      }
      chassis.addForceAtPoint(tireForce, contact.point, true);
    }
  }

  #setCrateUpperTineCollision(crate, collideWithTines) {
    const upper = this.world.getCollider(crate.upperHandle);
    if (!upper) return;
    const mask = collideWithTines
      ? ALL_COLLISIONS
      : ALL_COLLISIONS & ~COLLISION.forkliftTine;
    upper.setCollisionGroups(packCollisionGroups(COLLISION.cargoUpper, mask));
  }

  #cargoSupportBelow(crateId, cratePos, crateRot, crateDims, crateIds, maximumGap = FORK_STACK_TRANSFER_GAP) {
    const cargo = {
      position: cratePos,
      rotation: crateRot,
      halfExtents: {
        x: crateDims.x * 0.5,
        y: crateDims.y * 0.5,
        z: crateDims.z * 0.5,
      },
    };
    let nearest = null;
    for (const otherId of crateIds) {
      if (otherId === crateId) continue;
      const other = this.crates.get(otherId);
      const otherBody = other ? this.world.getRigidBody(other.bodyHandle) : null;
      if (!otherBody) continue;
      const pose = cargoRestingPoseOnSupport(
        cargo,
        {
          position: otherBody.translation(),
          rotation: quatNormalize(otherBody.rotation()),
          halfExtents: {
            x: other.dimensions.x * 0.5,
            y: other.dimensions.y * 0.5,
            z: other.dimensions.z * 0.5,
          },
        },
        maximumGap,
      );
      if (!pose) continue;
      const distance = Math.abs(pose.position.y - cratePos.y);
      if (!nearest || distance < nearest.distance) {
        nearest = { otherId, pose, distance };
      }
    }
    return nearest;
  }

  #updateForkCargoSupport(forkliftIds, crateIds, dt) {
    // Evaluate fork support symmetrically across ALL forklifts (zero ownership).
    const activeForks = [];
    const forksById = new Map();
    for (const flId of forkliftIds) {
      const fl = this.forklifts.get(flId);
      const chassis = this.world.getRigidBody(fl.chassisHandle);
      const fork = this.world.getRigidBody(fl.forkHandle);
      if (!chassis || !fork) continue;
      const cRot = quatNormalize(chassis.rotation());
      const actualLift = measureConstrainedLift(
        chassis.translation(),
        fork.translation(),
        cRot,
      );
      const fPos = fork.translation();
      const fCom = fork.worldCom();
      const fRot = quatNormalize(fork.rotation());
      const fVel = fork.linvel();
      const fAngVel = fork.angvel();
      const liftVel = (actualLift - fl.prevActualLift) / dt;
      const info = {
        id: flId,
        fl,
        fork,
        fPos,
        fCom,
        fRot,
        fVel,
        fAngVel,
        axes: quatAxes(fRot),
        actualLift,
        requestedLiftDelta: fl.targetLift - actualLift,
        liftInput: fl.lastLiftInput || 0,
        liftVel,
      };
      forksById.set(flId, info);
      if (actualLift > FORK_TINE_ENGAGEMENT_LIFT) {
        activeForks.push(info);
      }
    }

    let positionsModified = false;

    for (const crateId of crateIds) {
      const crate = this.crates.get(crateId);
      const body = this.world.getRigidBody(crate.bodyHandle);
      if (!body) continue;
      const cPos = body.translation();
      const cRot = quatNormalize(body.rotation());
      const crateUp = quatAxes(cRot)[1];

      // Clear temporary post-settle tine bypass once the releasing forklift
      // withdraws clear of the crate or explicitly raises the forks again.
      if (crate.tineBypassForkliftId) {
        const bypassFork = forksById.get(crate.tineBypassForkliftId);
        const raisingAgain =
          bypassFork &&
          this.elapsedSeconds >= crate.forkSupportReleaseUntil &&
          bypassFork.liftInput > 0;
        const stillOverlapping =
          bypassFork &&
          forkTinesOverlapCrate(cPos, cRot, crate.dimensions, bypassFork.fPos, bypassFork.fRot);
        if (!bypassFork || !stillOverlapping || raisingAgain) {
          crate.tineBypassForkliftId = null;
          crate.tineBypassMinForkY = null;
          this.#setCrateUpperTineCollision(crate, true);
        } else if (Number.isFinite(crate.tineBypassMinForkY)) {
          // Hold the fork at the middle of the stacked crate's pallet slot while
          // withdrawing so holding Lower slightly too long does not clamp the
          // tines onto the lower box's top face and drag the stack backward.
          const minLift = clamp(
            bypassFork.actualLift + (crate.tineBypassMinForkY - bypassFork.fPos.y),
            0,
            FORKLIFT_MAXIMUM_LIFT,
          );
          if (bypassFork.fl.targetLift < minLift) {
            bypassFork.fl.targetLift = minLift;
            const joint = this.world.getImpulseJoint(bypassFork.fl.jointHandle);
            if (joint) {
              joint.configureMotorPosition(
                minLift,
                FORKLIFT_HYDRAULIC_STIFFNESS,
                FORKLIFT_HYDRAULIC_DAMPING,
              );
            }
          }
        }
      }

      const bottomY = cPos.y - crate.dimensions.y * 0.5;
      const restingOnGround = crateUp.y >= 0.65 && bottomY <= this.groundY + 0.04;
      const stackedSupportTight = this.#cargoSupportBelow(
        crateId,
        cPos,
        cRot,
        crate.dimensions,
        crateIds,
        0.04,
      );
      const hasExternalSupport = restingOnGround || Boolean(stackedSupportTight);

      // The upper 90% collider starts at -0.4 * dims.y below crate center,
      // leaving the bottom 10% (0.102m) open as the pallet slot where the
      // tines ride. Targeting 0.4 * dims.y + tineHalfY keeps the tines seated
      // cleanly inside the pallet instead of pushing the box up onto them.
      const expectedVertOffset =
        crate.dimensions.y * 0.4 + FORKLIFT_TINE_HALF_EXTENTS.y;

      // Handle stack/ground transfer BEFORE re-evaluating support so lowering
      // a carried crate onto another crate immediately settles ("glues") it
      // upright on top and lets the tines back out cleanly without dragging it.
      if (crate.supportedByForkliftId) {
        const carrierFork = forksById.get(crate.supportedByForkliftId);
        const lowering = carrierFork && carrierFork.liftInput < 0;
        if (lowering) {
          const stackSupport = this.#cargoSupportBelow(
            crateId,
            cPos,
            cRot,
            crate.dimensions,
            crateIds,
            FORK_STACK_TRANSFER_GAP,
          );
          if (stackSupport) {
            const supportTopY =
              stackSupport.pose.position.y -
              crate.dimensions.y * 0.5 -
              FORK_STACK_RESTING_GAP;
            const slotCenterForkY =
              supportTopY + FORKLIFT_TINE_HALF_EXTENTS.y + 0.025;
            crate.supportedByForkliftId = null;
            crate.forkSupportUntil = -Infinity;
            crate.forkSupportReleaseUntil =
              this.elapsedSeconds + FORK_STACK_RELEASE_COOLDOWN_SECONDS;
            crate.tineBypassForkliftId = carrierFork.id;
            crate.tineBypassMinForkY = slotCenterForkY;
            this.#setCrateUpperTineCollision(crate, false);
            body.setTranslation(stackSupport.pose.position, true);
            body.setRotation(stackSupport.pose.rotation, true);
            body.setLinvel({ x: 0, y: 0, z: 0 }, true);
            body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            const minLift = clamp(
              carrierFork.actualLift + (slotCenterForkY - carrierFork.fPos.y),
              0,
              FORKLIFT_MAXIMUM_LIFT,
            );
            if (carrierFork.fl.targetLift < minLift) {
              carrierFork.fl.targetLift = minLift;
              const joint = this.world.getImpulseJoint(carrierFork.fl.jointHandle);
              if (joint) {
                joint.configureMotorPosition(
                  minLift,
                  FORKLIFT_HYDRAULIC_STIFFNESS,
                  FORKLIFT_HYDRAULIC_DAMPING,
                );
              }
            }
            positionsModified = true;
            continue;
          }
          if (restingOnGround) {
            crate.supportedByForkliftId = null;
            crate.forkSupportUntil = -Infinity;
            crate.forkSupportReleaseUntil =
              this.elapsedSeconds + FORK_STACK_RELEASE_COOLDOWN_SECONDS;
            crate.tineBypassForkliftId = carrierFork.id;
            crate.tineBypassMinForkY = null;
            this.#setCrateUpperTineCollision(crate, false);
            const lv = body.linvel();
            body.setLinvel({ x: lv.x, y: Math.min(0, lv.y), z: lv.z }, true);
            body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            continue;
          }
        }
      }

      // Check which raised forklifts currently support this crate.
      const supporting = [];
      for (const fk of activeForks) {
        const offset = sub3(cPos, fk.fPos);
        const vertOff = dot3(offset, fk.axes[1]);
        const longOff = dot3(offset, fk.axes[2]);
        const alreadySupported = crate.supportedByForkliftId === fk.id;
        const remainsOnFork =
          alreadySupported &&
          Math.abs(vertOff - expectedVertOffset) <= 0.24 &&
          Math.abs(longOff) <=
            crate.dimensions.z * 0.5 +
              FORKLIFT_TINE_HALF_EXTENTS.z -
              crate.dimensions.z * 0.25;
        const raising = fk.liftInput > 0;
        const newlyEngaged =
          this.elapsedSeconds >= crate.forkSupportReleaseUntil &&
          fk.liftInput >= 0 &&
          (!hasExternalSupport || raising) &&
          cargoSupportedByTines(cPos, cRot, crate.dimensions, fk.fPos, fk.fRot);
        if (newlyEngaged || remainsOnFork) {
          supporting.push({ fk, offset, expectedVertOffset });
        }
      }

      // If TWO forklifts simultaneously engage the same crate, let pure Rapier
      // rigid-body contacts resolve the tug-of-war without favoring either!
      if (supporting.length !== 1) {
        if (
          supporting.length === 0 &&
          crate.supportedByForkliftId &&
          this.elapsedSeconds > crate.forkSupportUntil
        ) {
          crate.supportedByForkliftId = null;
        } else if (supporting.length > 1) {
          crate.supportedByForkliftId = null;
          crate.forkSupportUntil = -Infinity;
        }
        continue;
      }

      const { fk, offset } = supporting[0];

      if (crate.tineBypassForkliftId) {
        crate.tineBypassForkliftId = null;
        crate.tineBypassMinForkY = null;
        this.#setCrateUpperTineCollision(crate, true);
      }

      if (crate.supportedByForkliftId !== fk.id) {
        crate.supportedByForkliftId = fk.id;
        crate.forkSupportLateralOffset = dot3(offset, fk.axes[0]);
      }
      crate.forkSupportUntil = this.elapsedSeconds + FORK_SUPPORT_MEMORY_SECONDS;

      // Apply momentum-conserving fork-surface grip using the fork's exact
      // rigid-body velocity at the crate's center (`fVel + cross(fAngVel, offset)`)
      // so carried crates ride smoothly during hard turns without fighting the
      // tines or injecting phantom yaw torque while parked.
      const latAxis = fk.axes[0];
      const upAxis = fk.axes[1];
      const longAxis = fk.axes[2];

      const tiltAxis = cross3(crateUp, upAxis);
      const tiltSin = len3(tiltAxis);
      let uprightCorr = { x: 0, y: 0, z: 0 };
      if (tiltSin > 0.006) {
        uprightCorr = scale3(tiltAxis, FORK_SUPPORT_UPRIGHT_SPEED);
        const uLen = len3(uprightCorr);
        if (uLen > FORK_SUPPORT_MAX_UPRIGHT_SPEED) {
          uprightCorr = scale3(uprightCorr, FORK_SUPPORT_MAX_UPRIGHT_SPEED / uLen);
        }
      }
      const av = body.angvel();
      const fkYawVel = dot3(fk.fAngVel, upAxis);
      const crateYawVel = dot3(av, upAxis);
      const yawStep = clamp(fkYawVel - crateYawVel, -30 * dt, 30 * dt);
      // Preserve fork pitch/roll rate around horizontal axes when level, plus
      // upright restoration when tilted.
      const fkHorizAng = sub3(fk.fAngVel, scale3(upAxis, fkYawVel));
      const uprightHoriz = sub3(uprightCorr, scale3(upAxis, dot3(uprightCorr, upAxis)));
      body.setAngvel(
        add3(add3(fkHorizAng, uprightHoriz), scale3(upAxis, crateYawVel + yawStep)),
        true,
      );

      const carrierPointVel = add3(
        fk.fVel,
        cross3(fk.fAngVel, sub3(cPos, fk.fCom)),
      );
      const prevLv = { ...body.linvel() };
      let lv = { ...prevLv };

      // Lateral grip relative to fork centerline offset (with small deadzone so
      // stationary resting crates never push sideways against the tines).
      const rawLatErr = crate.forkSupportLateralOffset - dot3(offset, latAxis);
      const latErr = Math.abs(rawLatErr) > 0.003 ? rawLatErr : 0;
      const desiredLatVel =
        dot3(carrierPointVel, latAxis) +
        clamp(
          latErr * FORK_SUPPORT_LATERAL_SPEED,
          -FORK_SUPPORT_MAX_LATERAL_SPEED,
          FORK_SUPPORT_MAX_LATERAL_SPEED,
        );
      lv = add3(lv, scale3(latAxis, desiredLatVel - dot3(lv, latAxis)));

      // Longitudinal friction matching exact fork surface velocity.
      const curLong = dot3(lv, longAxis);
      const fkLong = dot3(carrierPointVel, longAxis);
      const maxLongDelta = FORK_SUPPORT_LONGITUDINAL_GRIP * dt;
      lv = add3(
        lv,
        scale3(longAxis, clamp(fkLong - curLong, -maxLongDelta, maxLongDelta)),
      );

      // Vertical support (can push upward and damp bounce, never pulls downward).
      const curVert = dot3(lv, upAxis);
      const curVertOff = dot3(offset, upAxis);
      const carrierVert = clamp(
        dot3(carrierPointVel, upAxis),
        -FORK_SUPPORT_MAX_CARRIER_SPEED,
        FORK_SUPPORT_MAX_CARRIER_SPEED,
      );
      const rawVertErr = expectedVertOffset - curVertOff;
      const vertCorr =
        Math.abs(rawVertErr) > 0.002 ? rawVertErr * FORK_SUPPORT_VERTICAL_SPEED : 0;
      const maxUpVel = Math.max(0, carrierVert) + FORK_SUPPORT_MAX_CATCH_UP_SPEED;
      const upSupportVel = clamp(carrierVert + vertCorr, 0, maxUpVel);
      let desiredVert = curVert;
      if (curVert > upSupportVel) desiredVert = upSupportVel;
      else if (carrierVert > 0 || vertCorr > 0) desiredVert = upSupportVel;
      lv = add3(lv, scale3(upAxis, desiredVert - curVert));

      body.setLinvel(lv, true);

      // Conserve horizontal linear and angular momentum: any horizontal
      // velocity impulse applied to the crate is balanced by an equal and
      // opposite impulse on the fork at the crate's center so internal support
      // forces can never generate phantom yaw torque on a parked forklift.
      const dv = sub3(lv, prevLv);
      const dvHoriz = sub3(dv, scale3(upAxis, dot3(dv, upAxis)));
      if (dot3(dvHoriz, dvHoriz) > 1e-10) {
        fk.fork.applyImpulseAtPoint(scale3(dvHoriz, -CARGO_MASS), cPos, true);
      }
    }

    if (positionsModified) {
      this.world.propagateModifiedBodyPositionsToColliders();
    }
  }

  #crateOverlapsAnyForklift(cratePos, crateRot, crateDims, forkliftIds) {
    const crateBox = {
      position: cratePos,
      rotation: crateRot,
      halfExtents: {
        x: crateDims.x * 0.5 + 0.08,
        y: crateDims.y * 0.5 + 0.08,
        z: crateDims.z * 0.5 + 0.08,
      },
    };
    for (const flId of forkliftIds) {
      const fl = this.forklifts.get(flId);
      if (!fl) continue;
      const chassis = this.world.getRigidBody(fl.chassisHandle);
      const fork = this.world.getRigidBody(fl.forkHandle);
      if (fork) {
        if (
          forkTinesOverlapCrate(
            cratePos,
            crateRot,
            crateDims,
            fork.translation(),
            quatNormalize(fork.rotation()),
          )
        ) {
          return true;
        }
      }
      if (chassis) {
        const cRot = quatNormalize(chassis.rotation());
        const chassisBoxCenter = add3(
          chassis.translation(),
          rotateVec(cRot, { x: 0, y: FORKLIFT_CHASSIS_BOX_OFFSET_Y, z: 0 }),
        );
        if (
          orientedBoxesIntersect(crateBox, {
            position: chassisBoxCenter,
            rotation: cRot,
            halfExtents: {
              x: FORKLIFT_CHASSIS_HALF_EXTENTS.x + 0.06,
              y: FORKLIFT_CHASSIS_HALF_EXTENTS.y + 0.06,
              z: FORKLIFT_CHASSIS_HALF_EXTENTS.z + 0.06,
            },
          })
        ) {
          return true;
        }
      }
    }
    return false;
  }

  #updateCargoAutoRight(forkliftIds, crateIds, dt) {
    let positionsModified = false;
    for (const crateId of crateIds) {
      const crate = this.crates.get(crateId);
      const body = this.world.getRigidBody(crate.bodyHandle);
      if (!body) continue;
      if (crate.supportedByForkliftId) {
        crate.tippedIdleSeconds = 0;
        continue;
      }
      const cRot = quatNormalize(body.rotation());
      const crateUp = quatAxes(cRot)[1];
      if (crateUp.y >= CARGO_UPRIGHT_DOT_THRESHOLD) {
        crate.tippedIdleSeconds = 0;
        continue;
      }
      const lv = body.linvel();
      const av = body.angvel();
      if (
        len3(lv) > CARGO_AUTO_RIGHT_MAX_LIN_SPEED ||
        len3(av) > CARGO_AUTO_RIGHT_MAX_ANG_SPEED
      ) {
        crate.tippedIdleSeconds = 0;
        continue;
      }
      const cPos = body.translation();
      // Never auto-right crates that have fallen off the dock below floor level
      // (doing so would teleport an underwater crate back up to y=0.51 over water).
      if (cPos.y < this.groundY - 0.5) {
        crate.tippedIdleSeconds = 0;
        continue;
      }
      if (this.#crateOverlapsAnyForklift(cPos, cRot, crate.dimensions, forkliftIds)) {
        crate.tippedIdleSeconds = 0;
        continue;
      }

      crate.tippedIdleSeconds = (crate.tippedIdleSeconds || 0) + dt;
      if (crate.tippedIdleSeconds < CARGO_AUTO_RIGHT_SECONDS) {
        continue;
      }

      const uprightRot = quatFromYaw(yawFromQuat(cRot));
      let targetY = Math.max(cPos.y, this.groundY + crate.dimensions.y * 0.5);
      const support = this.#cargoSupportBelow(
        crateId,
        { x: cPos.x, y: targetY, z: cPos.z },
        uprightRot,
        crate.dimensions,
        crateIds,
        0.25,
      );
      if (support) {
        targetY = Math.max(targetY, support.pose.position.y);
      }
      body.setTranslation({ x: cPos.x, y: targetY, z: cPos.z }, true);
      body.setRotation(uprightRot, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      crate.tippedIdleSeconds = 0;
      positionsModified = true;
    }
    if (positionsModified) {
      this.world.propagateModifiedBodyPositionsToColliders();
    }
  }

  #handleDockVoidBounds(forkliftIds, crateIds) {
    let positionsModified = false;
    for (const id of forkliftIds) {
      const fl = this.forklifts.get(id);
      const chassis = this.world.getRigidBody(fl.chassisHandle);
      const fork = this.world.getRigidBody(fl.forkHandle);
      if (!chassis || !fork) continue;
      const rot = quatNormalize(chassis.rotation());
      const vehiclePos = sub3(chassis.translation(), rotateVec(rot, FORKLIFT_CHASSIS_CENTER));
      const limitY = fl.driverId
        ? FORKLIFT_DRIVEN_FALLBACK_VOID_Y
        : FORKLIFT_UNOCCUPIED_VOID_Y;
      if (vehiclePos.y >= limitY) continue;

      const spawnPos = fl.spawnPosition || { x: 0, y: this.groundY + 0.02, z: 0 };
      const spawnRot = quatNormalize(fl.spawnRotation || quatIdentity());
      const chassisPos = add3(spawnPos, rotateVec(spawnRot, FORKLIFT_CHASSIS_CENTER));
      const forkPos = add3(
        spawnPos,
        rotateVec(spawnRot, {
          x: 0,
          y: FORKLIFT_TINE_CENTER_Y,
          z: FORKLIFT_TINE_CENTER_Z,
        }),
      );
      chassis.setTranslation(chassisPos, true);
      chassis.setRotation(spawnRot, true);
      chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
      chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
      fork.setTranslation(forkPos, true);
      fork.setRotation(spawnRot, true);
      fork.setLinvel({ x: 0, y: 0, z: 0 }, true);
      fork.setAngvel({ x: 0, y: 0, z: 0 }, true);
      fl.targetLift = 0;
      fl.steeringAngle = 0;
      fl.speed = 0;
      fl.previousForwardSpeed = 0;
      fl.filteredForwardAcceleration = 0;
      fl.prevForkPos = { ...forkPos };
      fl.prevActualLift = 0;
      fl.prevChassisVelY = 0;
      fl.wheelHitDistances = {};
      const joint = this.world.getImpulseJoint(fl.jointHandle);
      if (joint) {
        joint.configureMotorPosition(
          0,
          FORKLIFT_HYDRAULIC_STIFFNESS,
          FORKLIFT_HYDRAULIC_DAMPING,
        );
      }
      positionsModified = true;
    }

    for (const id of crateIds) {
      const crate = this.crates.get(id);
      const body = this.world.getRigidBody(crate.bodyHandle);
      if (!body) continue;
      const pos = body.translation();
      if (pos.y >= CRATE_UNDERWATER_CLAMP_Y) continue;
      body.setTranslation({ x: pos.x, y: CRATE_UNDERWATER_CLAMP_Y, z: pos.z }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      crate.supportedByForkliftId = null;
      crate.forkSupportUntil = -Infinity;
      crate.tippedIdleSeconds = 0;
      positionsModified = true;
    }

    if (positionsModified) {
      this.world.propagateModifiedBodyPositionsToColliders();
    }
  }

  // Query pose for a single forklift in vehicle origin coordinates (matching
  // `ForkliftCargoPhysics.dynamicForkliftPose`).
  getForkliftPose(id) {
    const fl = this.forklifts.get(id);
    if (!fl) return null;
    const chassis = this.world.getRigidBody(fl.chassisHandle);
    const fork = this.world.getRigidBody(fl.forkHandle);
    if (!chassis || !fork) return null;
    const rot = quatNormalize(chassis.rotation());
    const cPos = chassis.translation();
    const fPos = fork.translation();
    const vehiclePos = sub3(cPos, rotateVec(rot, FORKLIFT_CHASSIS_CENTER));
    const lv = chassis.linvel();
    const av = chassis.angvel();
    const actualLift = measureConstrainedLift(cPos, fPos, rot);
    const fwd = rotateVec(rot, { x: 0, y: 0, z: 1 });
    return {
      id,
      kind: "forklift",
      driverId: fl.driverId,
      position: vehiclePos,
      rotation: rot,
      linearVelocity: { x: lv.x, y: lv.y, z: lv.z },
      angularVelocity: { x: av.x, y: av.y, z: av.z },
      forkLift: actualLift,
      targetLift: fl.targetLift,
      steeringAngle: fl.steeringAngle,
      wheelRoll: fl.wheelRoll,
      forwardSpeed: dot3(lv, fwd),
      yaw: yawFromQuat(rot),
      upDot: fl.lastUpDot,
      tireSlipSpeed: fl.lastTireSlipSpeed,
    };
  }

  consumeForkliftGroundImpact(id) {
    const fl = this.forklifts.get(id);
    if (!fl) return 0;
    const imp = fl.lastGroundImpactImpulse || 0;
    fl.lastGroundImpactImpulse = 0;
    return imp;
  }

  getCratePose(id) {
    const crate = this.crates.get(id);
    if (!crate) return null;
    const body = this.world.getRigidBody(crate.bodyHandle);
    if (!body) return null;
    const pos = body.translation();
    const rot = quatNormalize(body.rotation());
    const lv = body.linvel();
    const av = body.angvel();
    return {
      id,
      kind: "crate",
      style: crate.style,
      position: { x: pos.x, y: pos.y, z: pos.z },
      rotation: rot,
      linearVelocity: { x: lv.x, y: lv.y, z: lv.z },
      angularVelocity: { x: av.x, y: av.y, z: av.z },
      supportedByForkliftId: crate.supportedByForkliftId,
      sleeping:
        dot3(lv, lv) < 0.0004 && dot3(av, av) < 0.0004,
    };
  }

  // Returns `Map<entityId, BodyState>` for all forklifts & crates.
  captureBodyStates() {
    const out = new Map();
    for (const id of this.#sortedForkliftIds()) {
      const pose = this.getForkliftPose(id);
      if (pose) out.set(id, pose);
    }
    for (const id of this.#sortedCrateIds()) {
      const pose = this.getCratePose(id);
      if (pose) out.set(id, pose);
    }
    return out;
  }

  // Applies authoritative server states directly to live Rapier rigid bodies
  // (used during Lightyear `prepare_rollback` and `snap_to_confirmed_during_rollback`).
  applyConfirmedStates(confirmedMap) {
    for (const [id, state] of confirmedMap) {
      if (this.forklifts.has(id)) {
        const fl = this.forklifts.get(id);
        const chassis = this.world.getRigidBody(fl.chassisHandle);
        const fork = this.world.getRigidBody(fl.forkHandle);
        const joint = this.world.getImpulseJoint(fl.jointHandle);
        if (!chassis || !fork) continue;
        const rot = quatNormalize(state.rotation);
        const chassisPos = add3(
          state.position,
          rotateVec(rot, FORKLIFT_CHASSIS_CENTER),
        );
        const lift = clamp(
          Number.isFinite(state.forkLift) ? state.forkLift : fl.targetLift,
          0,
          FORKLIFT_MAXIMUM_LIFT,
        );
        const forkPos = add3(
          state.position,
          rotateVec(rot, {
            x: 0,
            y: FORKLIFT_TINE_CENTER_Y + lift,
            z: FORKLIFT_TINE_CENTER_Z,
          }),
        );
        chassis.setTranslation(chassisPos, true);
        chassis.setRotation(rot, true);
        fork.setTranslation(forkPos, true);
        fork.setRotation(rot, true);
        const angVel = state.angularVelocity || chassis.angvel();
        if (state.linearVelocity) {
          chassis.setLinvel(state.linearVelocity, true);
          // Match rigid-body tangential velocity between chassis COM and fork
          // COM (`v_com + omega x (forkCom - chassisCom)`) so rollbacks while
          // turning never strip the fork's swing velocity and jerk the chassis
          // or carried crate!
          const forkLinvel = add3(
            state.linearVelocity,
            cross3(angVel, sub3(fork.worldCom(), chassis.worldCom())),
          );
          fork.setLinvel(forkLinvel, true);
          const fwd = rotateVec(rot, { x: 0, y: 0, z: 1 });
          fl.previousForwardSpeed = dot3(state.linearVelocity, fwd);
        }
        if (state.angularVelocity) {
          chassis.setAngvel(state.angularVelocity, true);
          fork.setAngvel(state.angularVelocity, true);
        }
        fl.targetLift = Number.isFinite(state.targetLift) ? state.targetLift : lift;
        if (Number.isFinite(state.steeringAngle)) {
          fl.steeringAngle = state.steeringAngle;
        }
        if (Number.isFinite(state.wheelRoll)) {
          fl.wheelRoll = state.wheelRoll;
        }
        if (joint) {
          joint.configureMotorPosition(
            fl.targetLift,
            FORKLIFT_HYDRAULIC_STIFFNESS,
            FORKLIFT_HYDRAULIC_DAMPING,
          );
        }
        fl.prevForkPos = { ...forkPos };
        fl.prevActualLift = lift;
        fl.lastUpDot = rotateVec(rot, { x: 0, y: 1, z: 0 }).y;
      } else if (this.crates.has(id)) {
        const crate = this.crates.get(id);
        const body = this.world.getRigidBody(crate.bodyHandle);
        if (!body) continue;
        const rot = quatNormalize(state.rotation);
        body.setTranslation(state.position, true);
        body.setRotation(rot, true);
        if (state.linearVelocity) body.setLinvel(state.linearVelocity, true);
        if (state.angularVelocity) body.setAngvel(state.angularVelocity, true);
        if (quatAxes(rot)[1].y >= CARGO_UPRIGHT_DOT_THRESHOLD) {
          crate.tippedIdleSeconds = 0;
        }
        if ("supportedByForkliftId" in state) {
          const prevCarrier = crate.supportedByForkliftId;
          const nextCarrier = state.supportedByForkliftId || null;
          crate.supportedByForkliftId = nextCarrier;
          if (nextCarrier) {
            crate.forkSupportUntil = this.elapsedSeconds + FORK_SUPPORT_MEMORY_SECONDS;
            crate.tippedIdleSeconds = 0;
            if (prevCarrier !== nextCarrier) {
              const fl = this.forklifts.get(nextCarrier);
              const fork = fl ? this.world.getRigidBody(fl.forkHandle) : null;
              if (fork) {
                const fAxes = quatAxes(quatNormalize(fork.rotation()));
                crate.forkSupportLateralOffset = dot3(
                  sub3(state.position, fork.translation()),
                  fAxes[0],
                );
              }
            }
            if (crate.tineBypassForkliftId) {
              crate.tineBypassForkliftId = null;
              crate.tineBypassMinForkY = null;
              this.#setCrateUpperTineCollision(crate, true);
            }
          }
        }
      }
    }
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  // Deterministic snapshot for Lightyear rollback!
  // When a full 3D harbor terrain trimesh (~50k tris, ~6.8 MB BVH) is mounted,
  // snapshot only dynamic rigid bodies, joints, collider groups, and metadata
  // (~2 KB, ~0.02 ms) instead of serializing/rebuilding the immutable static
  // terrain BVH 60 times per second!
  takeSnapshot() {
    if (this.hasTerrainTrimesh) {
      const forklifts = [];
      for (const fl of this.forklifts.values()) {
        const chassis = this.world.getRigidBody(fl.chassisHandle);
        const fork = this.world.getRigidBody(fl.forkHandle);
        forklifts.push({
          ...fl,
          wheelHitDistances: { ...fl.wheelHitDistances },
          prevForkPos: { ...fl.prevForkPos },
          spawnPosition: fl.spawnPosition ? { ...fl.spawnPosition } : null,
          spawnRotation: fl.spawnRotation ? { ...fl.spawnRotation } : null,
          chassisState: chassis
            ? {
                pos: { ...chassis.translation() },
                rot: { ...chassis.rotation() },
                lv: { ...chassis.linvel() },
                av: { ...chassis.angvel() },
              }
            : null,
          forkState: fork
            ? {
                pos: { ...fork.translation() },
                rot: { ...fork.rotation() },
                lv: { ...fork.linvel() },
                av: { ...fork.angvel() },
              }
            : null,
        });
      }
      const crates = [];
      for (const c of this.crates.values()) {
        const body = this.world.getRigidBody(c.bodyHandle);
        crates.push({
          ...c,
          dimensions: { ...c.dimensions },
          bodyState: body
            ? {
                pos: { ...body.translation() },
                rot: { ...body.rotation() },
                lv: { ...body.linvel() },
                av: { ...body.angvel() },
              }
            : null,
        });
      }
      return {
        mode: "dynamic",
        tick: this.tick,
        elapsedSeconds: this.elapsedSeconds,
        forklifts,
        crates,
      };
    }

    const rapier = this.world.takeSnapshot();
    const forklifts = [];
    for (const fl of this.forklifts.values()) {
      forklifts.push({
        ...fl,
        wheelHitDistances: { ...fl.wheelHitDistances },
        prevForkPos: { ...fl.prevForkPos },
        spawnPosition: fl.spawnPosition ? { ...fl.spawnPosition } : null,
        spawnRotation: fl.spawnRotation ? { ...fl.spawnRotation } : null,
      });
    }
    const crates = [];
    for (const c of this.crates.values()) {
      crates.push({
        ...c,
        dimensions: { ...c.dimensions },
      });
    }
    return {
      mode: "rapier",
      rapier,
      tick: this.tick,
      elapsedSeconds: this.elapsedSeconds,
      staticGroundHandles: [...this.staticGroundHandles],
      forklifts,
      crates,
    };
  }

  restoreSnapshot(snapshot) {
    if (!snapshot) return false;
    if (snapshot.mode === "dynamic") {
      if (
        snapshot.forklifts.length !== this.forklifts.size ||
        snapshot.crates.length !== this.crates.size
      ) {
        return false;
      }
      for (const snapFl of snapshot.forklifts) {
        if (!this.forklifts.has(snapFl.id)) return false;
      }
      for (const snapCr of snapshot.crates) {
        if (!this.crates.has(snapCr.id)) return false;
      }

      this.tick = snapshot.tick;
      this.elapsedSeconds = snapshot.elapsedSeconds;

      for (const snapFl of snapshot.forklifts) {
        const fl = this.forklifts.get(snapFl.id);
        const { chassisState, forkState, ...meta } = snapFl;
        Object.assign(fl, {
          ...meta,
          wheelHitDistances: { ...meta.wheelHitDistances },
          prevForkPos: { ...meta.prevForkPos },
          spawnPosition: meta.spawnPosition ? { ...meta.spawnPosition } : fl.spawnPosition,
          spawnRotation: meta.spawnRotation ? { ...meta.spawnRotation } : fl.spawnRotation,
        });
        const chassis = this.world.getRigidBody(fl.chassisHandle);
        const fork = this.world.getRigidBody(fl.forkHandle);
        const joint = this.world.getImpulseJoint(fl.jointHandle);
        if (chassis && chassisState) {
          chassis.setTranslation(chassisState.pos, true);
          chassis.setRotation(chassisState.rot, true);
          chassis.setLinvel(chassisState.lv, true);
          chassis.setAngvel(chassisState.av, true);
          chassis.resetForces(true);
          chassis.resetTorques(true);
        }
        if (fork && forkState) {
          fork.setTranslation(forkState.pos, true);
          fork.setRotation(forkState.rot, true);
          fork.setLinvel(forkState.lv, true);
          fork.setAngvel(forkState.av, true);
          fork.resetForces(true);
          fork.resetTorques(true);
        }
        const chassisCol = this.world.getCollider(fl.chassisColliderHandle);
        if (chassisCol) chassisCol.setFriction(fl.surfaceFriction);
        const collisionLift = Math.max(fl.prevActualLift, fl.targetLift);
        const tineGroups = packCollisionGroups(
          COLLISION.forkliftTine,
          forkTineCollideMask(collisionLift),
        );
        const leftTine = this.world.getCollider(fl.leftTineHandle);
        const rightTine = this.world.getCollider(fl.rightTineHandle);
        if (leftTine) leftTine.setCollisionGroups(tineGroups);
        if (rightTine) rightTine.setCollisionGroups(tineGroups);
        if (joint) {
          joint.configureMotorPosition(
            fl.targetLift,
            FORKLIFT_HYDRAULIC_STIFFNESS,
            FORKLIFT_HYDRAULIC_DAMPING,
          );
        }
      }

      for (const snapCr of snapshot.crates) {
        const cr = this.crates.get(snapCr.id);
        const { bodyState, ...meta } = snapCr;
        Object.assign(cr, {
          ...meta,
          dimensions: { ...meta.dimensions },
        });
        const body = this.world.getRigidBody(cr.bodyHandle);
        if (body && bodyState) {
          body.setTranslation(bodyState.pos, true);
          body.setRotation(bodyState.rot, true);
          body.setLinvel(bodyState.lv, true);
          body.setAngvel(bodyState.av, true);
          body.resetForces(true);
          body.resetTorques(true);
        }
        this.#setCrateUpperTineCollision(cr, !cr.tineBypassForkliftId);
      }

      this.world.propagateModifiedBodyPositionsToColliders();
      return true;
    }

    if (!snapshot.rapier) return false;
    const restored = RAPIER.World.restoreSnapshot(snapshot.rapier);
    restored.timestep = this.fixedDt;
    this.world.free();
    this.world = restored;
    this.tick = snapshot.tick;
    this.elapsedSeconds = snapshot.elapsedSeconds;
    this.staticGroundHandles = new Set(snapshot.staticGroundHandles);

    this.forklifts.clear();
    for (const fl of snapshot.forklifts) {
      this.forklifts.set(fl.id, {
        ...fl,
        wheelHitDistances: { ...fl.wheelHitDistances },
        prevForkPos: { ...fl.prevForkPos },
        spawnPosition: fl.spawnPosition ? { ...fl.spawnPosition } : null,
        spawnRotation: fl.spawnRotation ? { ...fl.spawnRotation } : null,
      });
    }
    this.crates.clear();
    for (const c of snapshot.crates) {
      this.crates.set(c.id, {
        ...c,
        dimensions: { ...c.dimensions },
      });
    }
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.world.free();
    this.forklifts.clear();
    this.crates.clear();
    this.staticGroundHandles.clear();
  }
}
