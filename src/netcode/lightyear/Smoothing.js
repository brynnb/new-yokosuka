// Faithful 1:1 JavaScript port of Lightyear's FrameInterpolation, Avian 3D
// cubic Hermite rigid-body interpolation, rollback tolerances, and
// VisualCorrection (CorrectionEase + CorrectionPolicy).
// Reference: lightyear_frame_interpolation/src/lib.rs,
//            lightyear_avian/src/types_3d.rs,
//            lightyear_prediction/src/correction.rs

export const AVIAN_3D_ROLLBACK_TOLERANCES = Object.freeze({
  position: 0.01,
  rotation: 0.01,
  linearVelocity: 0.15,
  angularVelocity: 0.15,
  forkLift: 0.01,
});

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// ============================================================================
// Pure 3D Vector & Quaternion Math (zero Babylon dependency for Node + Browser)
// ============================================================================

export function vec3Clone(v) {
  return { x: v.x, y: v.y, z: v.z };
}

export function vec3Add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vec3Sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vec3Scale(v, s) {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function vec3Dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function vec3Len(v) {
  return Math.hypot(v.x, v.y, v.z);
}

export function vec3Lerp(a, b, t) {
  const u = 1 - t;
  return {
    x: a.x * u + b.x * t,
    y: a.y * u + b.y * t,
    z: a.z * u + b.z * t,
  };
}

export function quatIdentity() {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function quatClone(q) {
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}

export function quatNormalize(q) {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len <= 1e-12) return quatIdentity();
  const inv = 1 / len;
  return { x: q.x * inv, y: q.y * inv, z: q.z * inv, w: q.w * inv };
}

export function quatConjugate(q) {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function quatMultiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function quatDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
}

export function quatAngleBetween(a, b) {
  const dot = clamp(Math.abs(quatDot(quatNormalize(a), quatNormalize(b))), 0, 1);
  return 2 * Math.acos(dot);
}

export function quatSlerp(a, b, t) {
  const qa = quatNormalize(a);
  let qb = quatNormalize(b);
  let dot = quatDot(qa, qb);
  if (dot < 0) {
    dot = -dot;
    qb = { x: -qb.x, y: -qb.y, z: -qb.z, w: -qb.w };
  }
  if (dot > 0.99995) {
    return quatNormalize({
      x: qa.x + (qb.x - qa.x) * t,
      y: qa.y + (qb.y - qa.y) * t,
      z: qa.z + (qb.z - qa.z) * t,
      w: qa.w + (qb.w - qa.w) * t,
    });
  }
  const theta0 = Math.acos(clamp(dot, -1, 1));
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.sin((1 - t) * theta0) / sinTheta0;
  const s1 = Math.sin(t * theta0) / sinTheta0;
  return quatNormalize({
    x: qa.x * s0 + qb.x * s1,
    y: qa.y * s0 + qb.y * s1,
    z: qa.z * s0 + qb.z * s1,
    w: qa.w * s0 + qb.w * s1,
  });
}

// Converts a rotation vector (axis * angle) to a unit quaternion: exp(0.5 * rotVec).
export function quatFromScaledAxis(rotVec) {
  const angle = Math.hypot(rotVec.x, rotVec.y, rotVec.z);
  if (angle < 1e-8) {
    return quatNormalize({
      x: rotVec.x * 0.5,
      y: rotVec.y * 0.5,
      z: rotVec.z * 0.5,
      w: 1,
    });
  }
  const half = angle * 0.5;
  const s = Math.sin(half) / angle;
  return {
    x: rotVec.x * s,
    y: rotVec.y * s,
    z: rotVec.z * s,
    w: Math.cos(half),
  };
}

// Logarithm of a unit quaternion as a rotation vector (axis * angle in [0, pi]).
export function quatToScaledAxis(q) {
  let n = quatNormalize(q);
  if (n.w < 0) {
    n = { x: -n.x, y: -n.y, z: -n.z, w: -n.w };
  }
  const sinHalf = Math.hypot(n.x, n.y, n.z);
  if (sinHalf < 1e-8) {
    return { x: n.x * 2, y: n.y * 2, z: n.z * 2 };
  }
  const angle = 2 * Math.atan2(sinHalf, n.w);
  const scale = angle / sinHalf;
  return { x: n.x * scale, y: n.y * scale, z: n.z * scale };
}

// ============================================================================
// Avian 3D Cubic Hermite Interpolation (exact port of lightyear_avian/types_3d)
// ============================================================================

export function hermiteVec3(p0, p1, tangent0, tangent1, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = 3 * t2 - 2 * t3;
  const h11 = t3 - t2;
  return {
    x: p0.x * h00 + p1.x * h01 + tangent0.x * h10 + tangent1.x * h11,
    y: p0.y * h00 + p1.y * h01 + tangent0.y * h10 + tangent1.y * h11,
    z: p0.z * h00 + p1.z * h01 + tangent0.z * h10 + tangent1.z * h11,
  };
}

// Cubic Hermite quaternion interpolation using Lie-algebra tangent space,
// matching `bevy_transform_interpolation::hermite::hermite_quat` (including
// full-revolution unwrapping when angular velocity exceeds pi over dt).
export function hermiteQuat(q0, q1, omega0Dt, omega1Dt, t, shortestPath = true) {
  const n0 = quatNormalize(q0);
  const n1 = quatNormalize(q1);

  // Relative rotation in world frame: qDelta * n0 = n1 => qDelta = n1 * n0^-1
  const qDelta = quatMultiply(n1, quatConjugate(n0));
  let rotDelta = quatToScaledAxis(qDelta);

  // Unwrap revolutions to align with average angular displacement (matches
  // `hermite_unwraps_full_revolution` test in Lightyear Avian 3D).
  const avgOmegaDt = vec3Scale(vec3Add(omega0Dt, omega1Dt), 0.5);
  const avgAngle = vec3Len(avgOmegaDt);
  if (avgAngle > Math.PI * 0.5) {
    const axis = vec3Scale(avgOmegaDt, 1 / avgAngle);
    const deltaAlongAxis =
      rotDelta.x * axis.x + rotDelta.y * axis.y + rotDelta.z * axis.z;
    const turns = Math.round((avgAngle - deltaAlongAxis) / (Math.PI * 2));
    if (turns !== 0) {
      rotDelta = vec3Add(rotDelta, vec3Scale(axis, turns * Math.PI * 2));
    }
  } else if (!shortestPath && quatDot(n0, n1) < 0) {
    const angle = vec3Len(rotDelta);
    if (angle > 1e-8) {
      rotDelta = vec3Scale(rotDelta, (angle - Math.PI * 2) / angle);
    }
  }

  const zero = { x: 0, y: 0, z: 0 };
  const interpRotVec = hermiteVec3(zero, rotDelta, omega0Dt, omega1Dt, t);
  const stepQ = quatFromScaledAxis(interpRotVec);
  return quatNormalize(quatMultiply(stepQ, n0));
}

export function cloneBodyState(state) {
  if (!state) return null;
  const out = {
    position: vec3Clone(state.position),
    rotation: quatClone(state.rotation),
    linearVelocity: vec3Clone(state.linearVelocity),
    angularVelocity: vec3Clone(state.angularVelocity),
  };
  if (Number.isFinite(state.forkLift)) {
    out.forkLift = state.forkLift;
  }
  if (Number.isFinite(state.targetLift)) {
    out.targetLift = state.targetLift;
  }
  if (Number.isFinite(state.steeringAngle)) {
    out.steeringAngle = state.steeringAngle;
  }
  if (Number.isFinite(state.wheelRoll)) {
    out.wheelRoll = state.wheelRoll;
  }
  if ("supportedByForkliftId" in state) {
    out.supportedByForkliftId = state.supportedByForkliftId || null;
  }
  return out;
}

// 1:1 port of `lightyear_avian3d::types::position_rotation::hermite`.
export function hermiteRigidBodyState(start, end, overstep, sampleDeltaSecs) {
  const t = clamp(Number(overstep) || 0, 0, 1);
  let position;
  let rotation;
  if (Number.isFinite(sampleDeltaSecs) && sampleDeltaSecs > 0) {
    position = hermiteVec3(
      start.position,
      end.position,
      vec3Scale(start.linearVelocity, sampleDeltaSecs),
      vec3Scale(end.linearVelocity, sampleDeltaSecs),
      t,
    );
    rotation = hermiteQuat(
      start.rotation,
      end.rotation,
      vec3Scale(start.angularVelocity, sampleDeltaSecs),
      vec3Scale(end.angularVelocity, sampleDeltaSecs),
      t,
      true,
    );
  } else {
    position = vec3Lerp(start.position, end.position, t);
    rotation = quatSlerp(start.rotation, end.rotation, t);
  }

  const out = {
    position,
    rotation,
    linearVelocity: vec3Lerp(start.linearVelocity, end.linearVelocity, t),
    angularVelocity: vec3Lerp(start.angularVelocity, end.angularVelocity, t),
  };
  if (Number.isFinite(start.forkLift) && Number.isFinite(end.forkLift)) {
    out.forkLift = start.forkLift + (end.forkLift - start.forkLift) * t;
  } else if (Number.isFinite(end.forkLift)) {
    out.forkLift = end.forkLift;
  }
  if (Number.isFinite(start.steeringAngle) && Number.isFinite(end.steeringAngle)) {
    out.steeringAngle =
      start.steeringAngle + (end.steeringAngle - start.steeringAngle) * t;
  }
  if (Number.isFinite(start.wheelRoll) && Number.isFinite(end.wheelRoll)) {
    out.wheelRoll = start.wheelRoll + (end.wheelRoll - start.wheelRoll) * t;
  }
  return out;
}

// ============================================================================
// Rollback Threshold Comparison (Avian 3D tolerances)
// ============================================================================

export function shouldRollbackBodyState(
  predicted,
  confirmed,
  tolerances = AVIAN_3D_ROLLBACK_TOLERANCES,
) {
  if (!predicted || !confirmed) return Boolean(predicted !== confirmed);
  if (vec3Dist(predicted.position, confirmed.position) >= tolerances.position) {
    return true;
  }
  if (quatAngleBetween(predicted.rotation, confirmed.rotation) >= tolerances.rotation) {
    return true;
  }
  if (
    predicted.linearVelocity &&
    confirmed.linearVelocity &&
    vec3Dist(predicted.linearVelocity, confirmed.linearVelocity) >=
      tolerances.linearVelocity
  ) {
    return true;
  }
  if (
    predicted.angularVelocity &&
    confirmed.angularVelocity &&
    vec3Dist(predicted.angularVelocity, confirmed.angularVelocity) >=
      tolerances.angularVelocity
  ) {
    return true;
  }
  if (
    Number.isFinite(predicted.forkLift) &&
    Number.isFinite(confirmed.forkLift) &&
    Math.abs(predicted.forkLift - confirmed.forkLift) >=
      (tolerances.forkLift ?? 0.01)
  ) {
    return true;
  }
  return false;
}

// ============================================================================
// FrameInterpolationHistory
// ============================================================================

export class FrameInterpolationHistory {
  constructor(initialState = null) {
    this.previous = initialState ? cloneBodyState(initialState) : null;
    this.current = initialState ? cloneBodyState(initialState) : null;
  }

  // Runs at `FixedPostUpdate` (skipped during rollback!).
  recordFixedTick(state) {
    const cloned = cloneBodyState(state);
    this.previous = this.current ? cloneBodyState(this.current) : cloneBodyState(cloned);
    this.current = cloned;
  }

  // Runs at `RunFixedMainLoop::BeforeFixedMainLoop` to prevent visual
  // smoothing from leaking into fixed-tick physics simulation.
  restoreCanonical() {
    return this.current ? cloneBodyState(this.current) : null;
  }

  // Runs at `EndRollback`: manually repairs history from PredictionHistory[T-1]
  // and the newly replayed live state at T.
  repairPostRollback(previousTickState, currentTickState) {
    const curr = cloneBodyState(currentTickState);
    this.previous = previousTickState
      ? cloneBodyState(previousTickState)
      : cloneBodyState(curr);
    this.current = curr;
  }

  // Runs in `PostUpdate::Interpolate` (Step A).
  interpolate(overstep, sampleDeltaSecs) {
    if (!this.current) return null;
    if (!this.previous) return cloneBodyState(this.current);
    return hermiteRigidBodyState(
      this.previous,
      this.current,
      overstep,
      sampleDeltaSecs,
    );
  }
}

// ============================================================================
// CorrectionEase & CorrectionPolicy (exact port of lightyear_prediction)
// ============================================================================

export class CorrectionEase {
  constructor(kind, params = {}) {
    this.kind = kind;
    this.decayRatio = params.decayRatio ?? 0.5;
    this.decayPeriodSecs = params.decayPeriodSecs ?? 0.2;
  }

  static exponential(decayRatio = 0.5, decayPeriodSecs = 0.2) {
    return new CorrectionEase("exponential", { decayRatio, decayPeriodSecs });
  }

  static linear() {
    return new CorrectionEase("linear");
  }

  static smoothstep() {
    return new CorrectionEase("smoothstep");
  }

  static easeOutCubic() {
    return new CorrectionEase("easeOutCubic");
  }

  static easeInOutCubic() {
    return new CorrectionEase("easeInOutCubic");
  }

  static default() {
    return CorrectionEase.exponential(0.5, 0.2);
  }

  isUnbounded() {
    return this.kind === "exponential";
  }

  remaining(elapsedSecs, durationSecs) {
    if (this.kind === "exponential") {
      if (this.decayPeriodSecs <= 0) return 0;
      return Math.pow(this.decayRatio, Math.max(0, elapsedSecs) / this.decayPeriodSecs);
    }
    if (!Number.isFinite(durationSecs) || durationSecs <= 0) return 0;
    const p = clamp(elapsedSecs / durationSecs, 0, 1);
    switch (this.kind) {
      case "linear":
        return 1 - p;
      case "smoothstep":
        return 1 - p * p * (3 - 2 * p);
      case "easeOutCubic": {
        const q = 1 - p;
        return q * q * q;
      }
      case "easeInOutCubic": {
        if (p < 0.5) return 1 - 4 * p * p * p;
        const q = -2 * p + 2;
        return (q * q * q) / 2;
      }
      default:
        return 0;
    }
  }

  // Exact per-frame keep ratio: `remaining(elapsed + dt) / remaining(elapsed)`.
  // Exponential is memoryless: `decayRatio^(dt / decayPeriodSecs)`.
  keep(elapsedSecs, dtSecs, durationSecs) {
    const dt = Math.max(0, Number(dtSecs) || 0);
    if (this.kind === "exponential") {
      return this.remaining(dt, durationSecs);
    }
    const prev = this.remaining(elapsedSecs, durationSecs);
    const next = this.remaining(elapsedSecs + dt, durationSecs);
    if (prev > 0) {
      return clamp(next / prev, 0, 1);
    }
    return 0;
  }
}

export class CorrectionPolicy {
  constructor({
    ease = CorrectionEase.default(),
    durationSecs = 0.5,
  } = {}) {
    this.ease = ease;
    this.durationSecs = durationSecs;
  }

  static default() {
    return new CorrectionPolicy();
  }

  lerpRatio(elapsedSecs, dtSecs) {
    return this.ease.keep(elapsedSecs, dtSecs, this.durationSecs);
  }
}

// ============================================================================
// VisualCorrection Diff & Apply (Consistent Right-Multiply Quaternion Error)
// ============================================================================

// Measures `error = previousVisual - liveInterpolated`.
// For quaternions: `qRender = qLive * qErr` => `qErr = qLive^-1 * qPrev`.
export function computeBodyStateDiff(liveInterpolated, previousVisual) {
  const posError = vec3Sub(previousVisual.position, liveInterpolated.position);
  let qErr = quatNormalize(
    quatMultiply(quatConjugate(quatNormalize(liveInterpolated.rotation)), quatNormalize(previousVisual.rotation)),
  );
  // Canonical hemisphere so slerp(I, qErr, r) always takes shortest path.
  if (qErr.w < 0) {
    qErr = { x: -qErr.x, y: -qErr.y, z: -qErr.z, w: -qErr.w };
  }
  const diff = {
    position: posError,
    rotation: qErr,
  };
  if (
    Number.isFinite(previousVisual.forkLift) &&
    Number.isFinite(liveInterpolated.forkLift)
  ) {
    diff.forkLift = previousVisual.forkLift - liveInterpolated.forkLift;
  }
  return diff;
}

export function scaleBodyStateDiff(diff, keepRatio) {
  const r = clamp(Number(keepRatio) || 0, 0, 1);
  const out = {
    position: vec3Scale(diff.position, r),
    rotation: quatSlerp(quatIdentity(), diff.rotation, r),
  };
  if (Number.isFinite(diff.forkLift)) {
    out.forkLift = diff.forkLift * r;
  }
  return out;
}

export function applyBodyStateDiff(liveInterpolated, diff) {
  const out = cloneBodyState(liveInterpolated);
  out.position = vec3Add(out.position, diff.position);
  out.rotation = quatNormalize(quatMultiply(out.rotation, diff.rotation));
  if (Number.isFinite(out.forkLift) && Number.isFinite(diff.forkLift)) {
    out.forkLift += diff.forkLift;
  }
  return out;
}

export function isDiffSmall(diff, tolerances = AVIAN_3D_ROLLBACK_TOLERANCES) {
  if (vec3Len(diff.position) >= tolerances.position) return false;
  if (quatAngleBetween(quatIdentity(), diff.rotation) >= tolerances.rotation) {
    return false;
  }
  if (
    Number.isFinite(diff.forkLift) &&
    Math.abs(diff.forkLift) >= (tolerances.forkLift ?? 0.01)
  ) {
    return false;
  }
  return true;
}

// Coordinates Lightyear's exact PostUpdate visual pipeline for all predicted bodies:
//   Step A: FrameInterpolationHistory.interpolate(overstep, sampleDeltaSecs)
//   Step B: createVisualCorrections(liveInterpolated, previousVisual) -> VisualCorrection
//   Step C: updateVisualCorrections(liveInterpolated, dtSecs, nowSecs) -> final rendered pose
export class VisualSmoothingPipeline {
  constructor({
    policy = CorrectionPolicy.default(),
    tolerances = AVIAN_3D_ROLLBACK_TOLERANCES,
  } = {}) {
    this.policy = policy;
    this.tolerances = tolerances;
    this.histories = new Map();
    this.previousVisuals = new Map();
    this.corrections = new Map();
    this.lastRendered = new Map();
  }

  removeEntity(id) {
    this.histories.delete(id);
    this.previousVisuals.delete(id);
    this.corrections.delete(id);
    this.lastRendered.delete(id);
  }

  clear() {
    this.histories.clear();
    this.previousVisuals.clear();
    this.corrections.clear();
    this.lastRendered.clear();
  }

  // `FixedPostUpdate` (non-rollback only).
  recordFixedTick(id, bodyState) {
    let history = this.histories.get(id);
    if (!history) {
      history = new FrameInterpolationHistory(bodyState);
      this.histories.set(id, history);
    } else {
      history.recordFixedTick(bodyState);
    }
  }

  // `BeforeRollback`: save the exact visual pose at the current simulation
  // overstep BEFORE mutating live simulation state. Evaluating at the current
  // overstep (plus any active VisualCorrection error) ensures rollback errors
  // measure only the true rollback discontinuity, never normal forward motion
  // from the previous render frame.
  savePreviousVisual(id, fallbackState = null, { overstep = null, sampleDeltaSecs = 0 } = {}) {
    let visual = null;
    if (Number.isFinite(overstep)) {
      const history = this.histories.get(id);
      const live = history ? history.interpolate(overstep, sampleDeltaSecs) : null;
      if (live) {
        const activeCorrection = this.corrections.get(id);
        visual = activeCorrection ? applyBodyStateDiff(live, activeCorrection.error) : live;
      }
    }
    if (!visual) {
      visual = this.lastRendered.get(id) || fallbackState;
    }
    if (visual) {
      this.previousVisuals.set(id, cloneBodyState(visual));
    }
  }

  // `EndRollback`: immediately measure rollback visual error at the SAME
  // simulation tick + overstep (before new fixed ticks advance) so normal
  // per-frame driving motion is never misclassified as rollback error.
  commitRollbackCorrections({ overstep = 1, sampleDeltaSecs = 0, nowSecs = 0 } = {}) {
    for (const [id, prevVisual] of [...this.previousVisuals.entries()]) {
      this.previousVisuals.delete(id);
      const history = this.histories.get(id);
      const liveInterpolated = history
        ? history.interpolate(overstep, sampleDeltaSecs)
        : null;
      if (!liveInterpolated) continue;
      const error = computeBodyStateDiff(liveInterpolated, prevVisual);
      if (!isDiffSmall(error, this.tolerances)) {
        this.corrections.set(id, { error, startSecs: nowSecs });
      } else {
        this.corrections.delete(id);
      }
    }
  }

  // `EndRollback`: manually repair FrameInterpolationHistory for `id`.
  repairPostRollback(id, previousTickState, currentTickState) {
    let history = this.histories.get(id);
    if (!history) {
      history = new FrameInterpolationHistory(currentTickState);
      this.histories.set(id, history);
    }
    history.repairPostRollback(previousTickState, currentTickState);
  }

  // Runs Steps A -> B -> C in strict Lightyear PostUpdate order for `id`
  // and returns the final rendered pose.
  computeVisualPose(id, { overstep, sampleDeltaSecs, dtSecs, nowSecs, policyOverride = null }) {
    const history = this.histories.get(id);
    if (!history) return null;

    // Step A: FrameInterpolation::Interpolate
    const liveInterpolated = history.interpolate(overstep, sampleDeltaSecs);
    if (!liveInterpolated) return null;

    // Step B: create_visual_corrections (measured AFTER Step A!)
    const prevVisual = this.previousVisuals.get(id);
    if (prevVisual) {
      this.previousVisuals.delete(id);
      const error = computeBodyStateDiff(liveInterpolated, prevVisual);
      if (!isDiffSmall(error, this.tolerances)) {
        this.corrections.set(id, { error, startSecs: nowSecs });
      } else {
        this.corrections.delete(id);
      }
    }

    // Step C: update_visual_correction
    let rendered = liveInterpolated;
    const correction = this.corrections.get(id);
    if (correction) {
      if (isDiffSmall(correction.error, this.tolerances)) {
        this.corrections.delete(id);
      } else {
        const elapsedSecs = Math.max(0, nowSecs - correction.startSecs);
        const activePolicy = policyOverride || this.policy;
        const keepRatio = activePolicy.lerpRatio(elapsedSecs, dtSecs);
        const decayed = scaleBodyStateDiff(correction.error, keepRatio);
        rendered = applyBodyStateDiff(liveInterpolated, decayed);
        correction.error = decayed;
        if (isDiffSmall(decayed, this.tolerances)) {
          this.corrections.delete(id);
        }
      }
    }

    this.lastRendered.set(id, cloneBodyState(rendered));
    return rendered;
  }
}
