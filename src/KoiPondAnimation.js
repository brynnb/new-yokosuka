// Visual approximation of Dreamcast Shenmue's Hazuki courtyard koi pond
// swimming behavior. Pond shoreline contour, center rock obstacle, and depth
// envelope come from the surveyed S3_JHD0_MAP* basin geometry; individual fish
// spawn poses and 13-node MT5 articulation come from the authored KOI0..KOI4
// placements and S1_JHD0_KOIR* models.

// Counter-clockwise outer boundary of pinch-free deep swim water (basin floor
// <= -0.45 m) in JHD0 browser coordinates (X, Z), surveyed from S3_JHD0_MAP*.MT5.
// The concave notch along (-5.55, 7.85) -> (-7.2, 7.95) -> (-7.35, 8.95) wraps
// smoothly around the center garden stone at (-6.5, 8.5) so large koi glide
// gracefully past the rock and viewing bank without entering the narrow pinch
// channel behind the stone.
export const JHD0_KOI_POND_SPEC = Object.freeze({
  id: "jhd0",
  boundaryPolygon: Object.freeze([
    Object.freeze([-9.1, 6.2]),
    Object.freeze([-7.9, 6.1]),
    Object.freeze([-6.9, 6.45]),
    Object.freeze([-5.7, 7.0]),
    Object.freeze([-5.15, 7.55]),
    Object.freeze([-5.4, 8.05]),
    Object.freeze([-6.05, 8.05]),
    Object.freeze([-7.3, 7.85]),
    Object.freeze([-7.55, 8.85]),
    Object.freeze([-7.25, 9.45]),
    Object.freeze([-8.2, 9.55]),
    Object.freeze([-9.25, 9.1]),
    Object.freeze([-9.75, 8.45]),
    Object.freeze([-9.8, 7.2]),
    Object.freeze([-9.5, 6.55]),
  ]),
  obstacles: Object.freeze([
    // Center garden stone rising out of the pond at (-6.5, 8.5), physical radius ~0.55 m.
    Object.freeze({ x: -6.5, z: 8.5, radius: 0.65 }),
  ]),
  center: Object.freeze([-8.1, 7.7]),
  // Water surface sits near Y = -0.05 and deep basin floor reaches Y = -0.93.
  minDepthY: -0.62,
  maxDepthY: -0.22,
  // Curated graceful waypoints spanning the full visible open basin (west bank,
  // deep south bay, north bank, and the eastern viewing bay right in front of
  // Ryo and the center rock).
  waypoints: Object.freeze([
    Object.freeze([-9.0, 7.2]),
    Object.freeze([-9.0, 8.5]),
    Object.freeze([-8.25, 9.0]),
    Object.freeze([-7.75, 8.55]),
    Object.freeze([-7.85, 7.45]),
    Object.freeze([-8.2, 6.65]),
    Object.freeze([-7.05, 6.95]),
    Object.freeze([-5.85, 7.45]),
    Object.freeze([-6.35, 7.3]),
    Object.freeze([-8.55, 7.9]),
  ]),
});

// Shared MT5 signed render node keys present on all four S1_JHD0_KOIR* models.
export const KOI_RENDER_NODE_KEYS = Object.freeze({
  bodyMid: 153,
  bodyRear: 154,
  tail: 155,
  dorsalFront: 163,
  dorsalRear: 164,
  pectoralRight: 173,
  pectoralLeft: 174,
  pelvicRight: 175,
  pelvicLeft: 176,
  anal: 177,
});

const TWO_PI = Math.PI * 2;
const MAX_STEP_SECONDS = 0.05;
const KOI_LOCAL_LENGTH = 0.4;

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

function wrapAngle(angle) {
  let wrapped = (angle + Math.PI) % TWO_PI;
  if (wrapped < 0) wrapped += TWO_PI;
  return wrapped - Math.PI;
}

function closestPointOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq <= 1e-12) return { x: ax, z: az, distSq: (px - ax) ** 2 + (pz - az) ** 2 };
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lengthSq, 0, 1);
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return { x: cx, z: cz, distSq: (px - cx) ** 2 + (pz - cz) ** 2 };
}

export function isPointInPolygon(x, z, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    const intersects = (
      (zi > z) !== (zj > z)
      && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi
    );
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Signed clearance (meters) from a point (x, z) to the nearest pond bank or
 * rock obstacle. Positive values are safely inside open water; negative values
 * are outside the polygon or inside an obstacle.
 */
export function pondSignedClearance(x, z, pond = JHD0_KOI_POND_SPEC) {
  const polygon = pond.boundaryPolygon;
  let nearestEdgeSq = Infinity;
  let nearestX = x;
  let nearestZ = z;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[j];
    const [bx, bz] = polygon[i];
    const hit = closestPointOnSegment(x, z, ax, az, bx, bz);
    if (hit.distSq < nearestEdgeSq) {
      nearestEdgeSq = hit.distSq;
      nearestX = hit.x;
      nearestZ = hit.z;
    }
  }
  const inside = isPointInPolygon(x, z, polygon);
  const edgeDist = Math.sqrt(nearestEdgeSq);
  let clearance = inside ? edgeDist : -edgeDist;
  let normalX = edgeDist > 1e-6 ? (x - nearestX) / edgeDist : 0;
  let normalZ = edgeDist > 1e-6 ? (z - nearestZ) / edgeDist : 0;
  if (!inside) {
    normalX = -normalX;
    normalZ = -normalZ;
  }

  for (const obstacle of pond.obstacles || []) {
    const dx = x - obstacle.x;
    const dz = z - obstacle.z;
    const dist = Math.hypot(dx, dz);
    const obstacleClearance = dist - obstacle.radius;
    if (obstacleClearance < clearance) {
      clearance = obstacleClearance;
      if (dist > 1e-6) {
        normalX = dx / dist;
        normalZ = dz / dist;
      } else {
        normalX = -1;
        normalZ = 0;
      }
    }
  }

  return { clearance, normalX, normalZ, inside };
}

/** Forward unit vector (XZ) corresponding to MT5 koi heading `yaw` (nose = -Z). */
export function koiForwardVector(yaw) {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

/** Heading `yaw` whose local -Z nose points along (dx, dz). */
export function koiYawForDirection(dx, dz) {
  return Math.atan2(-dx, -dz);
}

function deterministicSeed(tag, index) {
  let hash = (index + 1) * 2654435761;
  const text = String(tag || "");
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

function pickNextWaypoint(fish, pond) {
  const waypoints = pond.waypoints;
  if (!waypoints?.length) return 0;
  const count = waypoints.length;
  // Advance deterministically with per-fish stride so the 5 koi weave across
  // distinct loops around the rock and open basin rather than syncing up.
  const step = 1 + ((fish.visitCount + fish.waypointStride) % Math.max(1, count - 2));
  let candidate = (fish.waypointIndex + step) % count;
  const [cx, cz] = waypoints[candidate];
  if (Math.hypot(cx - fish.x, cz - fish.z) < 0.9) {
    candidate = (candidate + 2) % count;
  }
  fish.visitCount += 1;
  return candidate;
}

export function createKoiSwimSchool(initialKois, pond = JHD0_KOI_POND_SPEC) {
  const fishes = (initialKois || []).map((initial, index) => {
    const seed = deterministicSeed(initial.tag, index);
    const scale = Number.isFinite(initial.scale) && initial.scale > 0
      ? initial.scale
      : 2;
    const baseDepthY = clamp(
      Number.isFinite(initial.y) ? initial.y : -0.4,
      pond.minDepthY,
      pond.maxDepthY,
    );
    // Larger koi swim slightly slower and with deeper tail beats than small ones.
    const sizeFactor = clamp(2 / scale, 0.75, 1.3);
    const baseSpeed = (0.28 + seed * 0.1) * sizeFactor;
    const initialWaypoint = index % pond.waypoints.length;
    return {
      id: initial.tag || `KOI${index}`,
      index,
      scale,
      bodyLength: KOI_LOCAL_LENGTH * scale,
      x: Number(initial.x) || pond.center[0],
      y: baseDepthY,
      z: Number(initial.z) || pond.center[1],
      yaw: Number.isFinite(initial.yaw) ? initial.yaw : 0,
      pitch: 0,
      roll: 0,
      speed: baseSpeed,
      baseSpeed,
      yawRate: 0,
      swimPhase: seed * TWO_PI,
      depthPhase: (seed * 3.7 + index * 1.1) % TWO_PI,
      speedPhase: (seed * 5.3 + index * 0.8) % TWO_PI,
      baseDepthY,
      targetDepthY: baseDepthY,
      waypointIndex: initialWaypoint,
      waypointStride: 1 + (index % 3),
      visitCount: index,
      glideTimer: 2 + seed * 4,
      active: true,
    };
  });
  return { pond, fishes, elapsed: 0 };
}

function stepSingleKoi(fish, fishes, pond, dt) {
  if (!fish.active) return;

  // Gently vary cruise speed between active tail kicks and calm gliding.
  fish.speedPhase += dt * (0.45 + (fish.index % 3) * 0.11);
  const pulse = 0.78 + 0.34 * (0.5 + 0.5 * Math.sin(fish.speedPhase));
  const targetSpeed = fish.baseSpeed * pulse;
  fish.speed += (targetSpeed - fish.speed) * Math.min(1, dt * 1.8);

  // Target waypoint in the pond.
  const [wx, wz] = pond.waypoints[fish.waypointIndex] || pond.center;
  const toGoalX = wx - fish.x;
  const toGoalZ = wz - fish.z;
  const goalDist = Math.hypot(toGoalX, toGoalZ);
  fish.glideTimer -= dt;
  if (goalDist < 0.72 || fish.glideTimer <= 0) {
    fish.waypointIndex = pickNextWaypoint(fish, pond);
    fish.glideTimer = 7 + ((fish.visitCount * 2.3 + fish.index * 1.7) % 6);
    const depthSpan = pond.maxDepthY - pond.minDepthY;
    const depthSlot = ((fish.visitCount * 0.37 + fish.index * 0.21) % 1);
    fish.targetDepthY = clamp(
      pond.minDepthY + 0.04 + depthSlot * Math.max(0.08, depthSpan - 0.08),
      pond.minDepthY,
      pond.maxDepthY,
    );
  }

  let steerX = goalDist > 1e-4 ? toGoalX / goalDist : 0;
  let steerZ = goalDist > 1e-4 ? toGoalZ / goalDist : -1;

  // Soft boundary & center-rock avoidance evaluated both at the head and at a
  // forward lookahead point so turns arc smoothly around obstacles.
  const forward = koiForwardVector(fish.yaw);
  const headMargin = 0.26 + fish.bodyLength * 0.18;
  const lookahead = 0.55 + fish.bodyLength * 0.35;
  const probes = [
    { px: fish.x, pz: fish.z, margin: headMargin, weight: 3.4 },
    {
      px: fish.x + forward.x * lookahead,
      pz: fish.z + forward.z * lookahead,
      margin: headMargin + 0.14,
      weight: 2.2,
    },
    {
      px: fish.x + (forward.x * 0.85 - forward.z * 0.52) * (lookahead * 0.7),
      pz: fish.z + (forward.z * 0.85 + forward.x * 0.52) * (lookahead * 0.7),
      margin: headMargin,
      weight: 1.1,
    },
    {
      px: fish.x + (forward.x * 0.85 + forward.z * 0.52) * (lookahead * 0.7),
      pz: fish.z + (forward.z * 0.85 - forward.x * 0.52) * (lookahead * 0.7),
      margin: headMargin,
      weight: 1.1,
    },
  ];
  for (const probe of probes) {
    const info = pondSignedClearance(probe.px, probe.pz, pond);
    if (info.clearance < probe.margin) {
      const urgency = clamp(
        (probe.margin - info.clearance) / Math.max(0.2, probe.margin),
        0,
        2.5,
      );
      steerX += info.normalX * urgency * probe.weight;
      steerZ += info.normalZ * urgency * probe.weight;
    }
  }

  // Gentle 3D separation between nearby koi so they glide past/over each other.
  let verticalSeparation = 0;
  for (const other of fishes) {
    if (other === fish || !other.active) continue;
    const dx = fish.x - other.x;
    const dz = fish.z - other.z;
    const horizDist = Math.hypot(dx, dz);
    const dy = (fish.y - other.y) * 2.4;
    const dist = Math.hypot(dx, dz, dy);
    const minSep = 0.6 + (fish.bodyLength + other.bodyLength) * 0.24;
    if (dist > 1e-4 && dist < minSep) {
      const push = ((minSep - dist) / minSep) * 1.8;
      steerX += (dx / dist) * push;
      steerZ += (dz / dist) * push;
    }
    if (horizDist < 0.75 && Math.abs(fish.y - other.y) < 0.16) {
      const sign = fish.y === other.y ? (fish.index < other.index ? 1 : -1) : Math.sign(fish.y - other.y);
      verticalSeparation += sign * 0.08 * ((0.75 - horizDist) / 0.75);
    }
  }

  // Smooth heading turn rate (realistic koi turning radius).
  let desiredYawRate = 0;
  if (Math.hypot(steerX, steerZ) > 1e-4) {
    const desiredYaw = koiYawForDirection(steerX, steerZ);
    const yawError = wrapAngle(desiredYaw - fish.yaw);
    const maxTurnRate = 1.45;
    desiredYawRate = clamp(yawError * 2.2, -maxTurnRate, maxTurnRate);
  }
  fish.yawRate += (desiredYawRate - fish.yawRate) * Math.min(1, dt * 4.5);
  fish.yaw = wrapAngle(fish.yaw + fish.yawRate * dt);

  // Advance position along current heading.
  const nextForward = koiForwardVector(fish.yaw);
  fish.x += nextForward.x * fish.speed * dt;
  fish.z += nextForward.z * fish.speed * dt;

  // Hard geometric safeguard so the fish head stays cleanly inside the pond
  // and outside the center rock without teleporting if spawned near an edge.
  const minSafeClearance = 0.14;
  const after = pondSignedClearance(fish.x, fish.z, pond);
  if (after.clearance < minSafeClearance) {
    const pushOut = Math.min(minSafeClearance - after.clearance, fish.speed * dt * 1.25);
    fish.x += after.normalX * pushOut;
    fish.z += after.normalZ * pushOut;
    // Deflect heading tangentially inward if still pointing out of bounds.
    const inwardDot = nextForward.x * after.normalX + nextForward.z * after.normalZ;
    if (inwardDot < 0) {
      const tx = nextForward.x - after.normalX * inwardDot * 1.3;
      const tz = nextForward.z - after.normalZ * inwardDot * 1.3;
      if (Math.hypot(tx, tz) > 1e-4) {
        fish.yaw = koiYawForDirection(tx, tz);
      }
    }
  }

  // Gentle vertical undulation inside safe water depth envelope.
  fish.depthPhase += dt * (0.35 + (fish.index % 4) * 0.07);
  const desiredY = clamp(
    fish.targetDepthY + Math.sin(fish.depthPhase) * 0.045 + verticalSeparation,
    pond.minDepthY,
    pond.maxDepthY,
  );
  const prevY = fish.y;
  fish.y += (desiredY - fish.y) * Math.min(1, dt * 0.9);
  const vy = dt > 1e-6 ? (fish.y - prevY) / dt : 0;

  const targetPitch = clamp(Math.atan2(vy, Math.max(0.15, fish.speed)), -0.14, 0.14);
  fish.pitch += (targetPitch - fish.pitch) * Math.min(1, dt * 3.0);

  // Subtle bank into turns (roll > 0 leans +Y toward local -X, matching yawRate > 0).
  const targetRoll = clamp(fish.yawRate * 0.11, -0.16, 0.16);
  fish.roll += (targetRoll - fish.roll) * Math.min(1, dt * 3.5);

  // Tail beat frequency scales smoothly with swim speed and turn effort.
  const effort = fish.speed / Math.max(0.1, fish.baseSpeed);
  const turnBoost = Math.abs(fish.yawRate) * 1.25;
  fish.swimPhase = (fish.swimPhase + dt * (2.6 + effort * 3.8 + turnBoost)) % TWO_PI;
}

export function stepKoiSwimSchool(school, deltaSeconds) {
  if (!school || !Array.isArray(school.fishes) || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return;
  }
  let remaining = Math.min(deltaSeconds, 0.25);
  while (remaining > 1e-6) {
    const dt = Math.min(remaining, MAX_STEP_SECONDS);
    for (const fish of school.fishes) {
      stepSingleKoi(fish, school.fishes, school.pond, dt);
    }
    school.elapsed += dt;
    remaining -= dt;
  }
}

/**
 * Evaluates local relative [rx, ry, rz] Euler offsets (radians) for the
 * articulated 13-node S1_JHD0_KOIR* skeleton. Positive yawRate turns the -Z
 * nose toward local -X, so trailing +Z segments bend by negative Y rotation to
 * follow the turning arc cleanly.
 */
export function evaluateKoiRigPose(fish) {
  const phase = fish.swimPhase || 0;
  const speedRatio = clamp(
    (fish.speed || 0.3) / Math.max(0.1, fish.baseSpeed || 0.3),
    0.55,
    1.45,
  );
  const waveAmp = 0.72 + 0.35 * speedRatio;
  // Bend trailing spine segments INTO the turn arc.
  const turnBend = -clamp((fish.yawRate || 0) * 0.34, -0.34, 0.34);

  const midYaw = turnBend * 0.32 + Math.sin(phase) * 0.13 * waveAmp;
  const rearYaw = turnBend * 0.45 + Math.sin(phase - 1.05) * 0.23 * waveAmp;
  const tailYaw = turnBend * 0.42 + Math.sin(phase - 2.05) * 0.36 * waveAmp;

  const dorsalFrontRoll = Math.sin(phase - 0.6) * 0.10 * waveAmp;
  const dorsalRearRoll = Math.sin(phase - 1.4) * 0.16 * waveAmp;
  const pectoralStroke = Math.sin(phase * 0.65) * 0.18;
  const pectoralFlutter = Math.cos(phase * 0.65) * 0.08;
  const turnFlare = clamp((fish.yawRate || 0) * 0.16, -0.18, 0.18);

  return {
    headYawOffset: Math.sin(phase + 0.6) * 0.035 * waveAmp,
    nodes: {
      [KOI_RENDER_NODE_KEYS.bodyMid]: [0, midYaw, 0],
      [KOI_RENDER_NODE_KEYS.bodyRear]: [0, rearYaw, 0],
      [KOI_RENDER_NODE_KEYS.tail]: [0, tailYaw, 0],
      [KOI_RENDER_NODE_KEYS.dorsalFront]: [0, midYaw * 0.25, dorsalFrontRoll],
      [KOI_RENDER_NODE_KEYS.dorsalRear]: [0, rearYaw * 0.35, dorsalRearRoll],
      [KOI_RENDER_NODE_KEYS.pectoralLeft]: [0, pectoralStroke - turnFlare, pectoralFlutter],
      [KOI_RENDER_NODE_KEYS.pectoralRight]: [0, -pectoralStroke - turnFlare, -pectoralFlutter],
      [KOI_RENDER_NODE_KEYS.pelvicLeft]: [0, Math.sin(phase - 0.8) * 0.08, Math.sin(phase - 0.8) * 0.06],
      [KOI_RENDER_NODE_KEYS.pelvicRight]: [0, -Math.sin(phase - 0.8) * 0.08, -Math.sin(phase - 0.8) * 0.06],
      [KOI_RENDER_NODE_KEYS.anal]: [0, rearYaw * 0.2, Math.sin(phase - 1.6) * 0.12],
    },
  };
}
