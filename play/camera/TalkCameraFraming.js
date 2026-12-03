// Procedural Shenmue-style conversation camera framing in Babylon world space.
//
// Provenance note: This module is an authored procedural conversation-camera
// presentation adaptation (establishing two-shots, speaker-keyed 3/4 medium
// close-ups, over-the-shoulder cuts, and room-collision pullback), not decoded
// SH-4 camera bytecode. It never overrides native AUTH, ECAM, or authored
// cameraTrack/cameraCuts/cameraPool sequences.

const MIN_CLEAR_DISTANCE = 0.72;
const WALL_PULLBACK_MARGIN = 0.22;
const WHISKER_RIGHT_OFFSET = 0.16;
const WHISKER_UP_OFFSET = 0.14;
const HEAD_OCCLUSION_RADIUS = 0.21;
// Subtle downward target bias keeps the speaker's eyes comfortably in the upper
// third of the frame above the bottom subtitle overlay.
const SUBTITLE_TARGET_Y_BIAS = -0.055;

function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function length(v) {
  return Math.hypot(v[0], v[1], v[2]);
}

function normalize(v, fallback = [0, 0, -1]) {
  const len = length(v);
  return len > 1e-5 ? [v[0] / len, v[1] / len, v[2] / len] : [...fallback];
}

function normalizeXZ(v, fallback = [0, 0, -1]) {
  const len = Math.hypot(v[0], v[2]);
  return len > 1e-5 ? [v[0] / len, 0, v[2] / len] : [...fallback];
}

function rotateY(dir, radians) {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return [
    dir[0] * c + dir[2] * s,
    dir[1],
    -dir[0] * s + dir[2] * c,
  ];
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hashString(input) {
  let hash = 2166136261;
  const text = String(input || "");
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function nativePoseToBrowserFrame(pose) {
  if (!pose) return null;
  const values = [
    pose.positionX, pose.positionY, pose.positionZ,
    pose.targetX, pose.targetY, pose.targetZ,
  ];
  if (!values.every(Number.isFinite)) return null;
  return {
    position: [-pose.positionX, pose.positionY, pose.positionZ],
    target: [-pose.targetX, pose.targetY, pose.targetZ],
    roll: Number.isFinite(pose.roll) ? pose.roll : 0,
    perspective: Number.isFinite(pose.perspective) && pose.perspective > 0
      ? pose.perspective
      : 50,
  };
}

export function browserFrameToNativePose(frame) {
  if (!frame?.position || !frame?.target) return null;
  return {
    positionX: -frame.position[0],
    positionY: frame.position[1],
    positionZ: frame.position[2],
    targetX: -frame.target[0],
    targetY: frame.target[1],
    targetZ: frame.target[2],
    roll: Number.isFinite(frame.roll) ? frame.roll : 0,
    perspective: Number.isFinite(frame.perspective) && frame.perspective > 0
      ? frame.perspective
      : 44,
  };
}

// Guard rail for authored staged scenes: only static-camera multi-actor
// conversations opt into the procedural Talk Camera Director. Native camera
// tracks, ECAM cuts, camera pools, solo object/phone inspections, timed QTEs,
// and moving choreography scenes are strictly preserved as authored.
export function isStagedSceneTalkCameraEligible(scene, visibleActors = null) {
  if (!scene || scene.talkCamera === false) return false;
  if (
    scene.cameraTrack
    || scene.cameraCuts
    || scene.cameraPool
    || scene.continueCamera
    || scene.useGameplayCamera
    || scene.waitForMotions
    || scene.waitForChallenge
    || scene.continuesPrevious
    || scene.objectTransforms
    || scene.telephoneReceiver
    || scene.durationSeconds != null
    || scene.sceneObjectTracks
    || scene.attachedObjects
  ) {
    return false;
  }
  if (!Array.isArray(scene.actors) || scene.actors.length < 2) return false;
  if (
    scene.actors.some(actor => (
      actor.movement
      || actor.movementFromPlayer
      || actor.motion?.loop === false
    ))
  ) {
    return false;
  }
  const visibleCount = Array.isArray(visibleActors)
    ? visibleActors.length
    : scene.actors.filter(actor => actor.presented !== false).length;
  return visibleCount >= 2;
}

function groupEyeCentroid(actors) {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const actor of actors) {
    x += actor.eyeWorld[0];
    y += actor.eyeWorld[1];
    z += actor.eyeWorld[2];
  }
  const inv = 1 / Math.max(1, actors.length);
  return [x * inv, y * inv, z * inv];
}

function groupHorizontalSpan(actors, center) {
  let maxDist = 0;
  for (const actor of actors) {
    const dist = Math.hypot(
      actor.eyeWorld[0] - center[0],
      actor.eyeWorld[2] - center[2],
    );
    if (dist > maxDist) maxDist = dist;
  }
  return maxDist * 2;
}

function resolveFrontHint(actors, center, baseFrame) {
  if (baseFrame?.position) {
    const fromBase = sub(baseFrame.position, center);
    if (Math.hypot(fromBase[0], fromBase[2]) > 0.25) {
      return normalizeXZ(fromBase);
    }
  }
  let fx = 0;
  let fz = 0;
  for (const actor of actors) {
    fx += actor.bodyForwardWorld[0];
    fz += actor.bodyForwardWorld[2];
  }
  if (Math.hypot(fx, fz) > 0.25) {
    return normalizeXZ([fx, 0, fz]);
  }
  // Face-to-face pair with cancelling forward vectors: use a consistent
  // perpendicular side of the pair axis (180-degree rule).
  if (actors.length >= 2) {
    const axis = normalizeXZ(sub(actors[1].eyeWorld, actors[0].eyeWorld), [1, 0, 0]);
    return normalizeXZ([-axis[2], 0, axis[0]], [0, 0, -1]);
  }
  return actors[0]?.bodyForwardWorld || [0, 0, -1];
}

function choosePrimaryPartner(speaker, actors, previousSpeakerCode) {
  const others = actors.filter(actor => actor.tag !== speaker.tag);
  if (others.length === 0) return null;
  if (previousSpeakerCode && previousSpeakerCode !== speaker.tag) {
    const prev = others.find(actor => actor.tag === previousSpeakerCode);
    if (prev) return prev;
  }
  let best = others[0];
  let bestDist = Infinity;
  for (const candidate of others) {
    const dist = length(sub(candidate.eyeWorld, speaker.eyeWorld));
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

// Compute the consistent 180-degree-rule side vector perpendicular to a pair axis
// so cuts between speaker A and speaker B stay on the same side of the line.
function consistentPairSide(speaker, partner, frontHint) {
  const axis = normalizeXZ(sub(partner.eyeWorld, speaker.eyeWorld), [1, 0, 0]);
  // Right-hand perpendicular in XZ: (+axis.z, 0, -axis.x)
  const rightPerp = normalizeXZ([axis[2], 0, -axis[0]], [0, 0, 1]);
  return dot(rightPerp, frontHint) >= 0 ? rightPerp : scale(rightPerp, -1);
}

// Check if any non-speaker visible actor's head blocks the line of sight from
// cameraPos to target.
function hasForegroundHeadObstruction(cameraPos, target, speakerTag, actors) {
  const seg = sub(target, cameraPos);
  const segLen = length(seg);
  if (segLen < 1e-4) return false;
  const dir = scale(seg, 1 / segLen);
  for (const actor of actors) {
    if (actor.tag === speakerTag) continue;
    const rel = sub(actor.eyeWorld, cameraPos);
    const proj = dot(rel, dir);
    if (proj <= 0.08 || proj >= segLen - 0.18) continue;
    const closest = add(cameraPos, scale(dir, proj));
    const perpDist = length(sub(actor.eyeWorld, closest));
    if (perpDist < HEAD_OCCLUSION_RADIUS) {
      return true;
    }
  }
  return false;
}

function evaluateCandidate(candidate, speakerTag, actors, pickRay) {
  const target = candidate.target;
  let position = [...candidate.position];
  const delta = sub(position, target);
  const desiredDist = length(delta);
  if (desiredDist < 0.35) {
    return { ...candidate, score: -1000, occluded: true };
  }
  const outDir = scale(delta, 1 / desiredDist);
  let score = candidate.baseScore;
  let pulledBack = false;

  if (typeof pickRay === "function") {
    const centerHit = pickRay(target, outDir, desiredDist);
    if (Number.isFinite(centerHit) && centerHit < desiredDist) {
      const safeDist = centerHit - WALL_PULLBACK_MARGIN;
      if (safeDist < MIN_CLEAR_DISTANCE) {
        return { ...candidate, position, score: -500, occluded: true };
      }
      position = add(target, scale(outDir, safeDist));
      const reduction = (desiredDist - safeDist) / desiredDist;
      score -= 18 + reduction * 28;
      pulledBack = true;
    }

    // 4 lens-corner whisker rays catch nearby walls, booth backs, and doorframes.
    const viewDir = scale(outDir, -1);
    const right = normalize(cross([0, 1, 0], viewDir), [1, 0, 0]);
    const up = normalize(cross(viewDir, right), [0, 1, 0]);
    const currentDist = length(sub(position, target));
    let whiskerHits = 0;
    for (const [rx, uy] of [
      [-WHISKER_RIGHT_OFFSET, 0],
      [WHISKER_RIGHT_OFFSET, 0],
      [0, WHISKER_UP_OFFSET],
      [0, -WHISKER_UP_OFFSET],
    ]) {
      const whiskerEnd = add(
        add(position, scale(right, rx)),
        scale(up, uy),
      );
      const wVec = sub(whiskerEnd, target);
      const wDist = length(wVec);
      if (wDist < 0.2) continue;
      const wHit = pickRay(target, scale(wVec, 1 / wDist), wDist);
      if (Number.isFinite(wHit) && wHit < wDist - 0.04) {
        whiskerHits += 1;
        const safeW = wHit - WALL_PULLBACK_MARGIN * 0.75;
        if (safeW < currentDist && safeW >= MIN_CLEAR_DISTANCE && !pulledBack) {
          position = add(target, scale(outDir, safeW));
          pulledBack = true;
        }
      }
    }
    score -= whiskerHits * 10;
  }

  if (speakerTag && hasForegroundHeadObstruction(position, target, speakerTag, actors)) {
    score -= 45;
  }

  return {
    ...candidate,
    position,
    score,
    occluded: score < -100,
    pulledBack,
  };
}

function buildTwoShotCandidate({
  actors,
  center,
  frontHint,
  angleOffsetRad = 0,
  distanceScale = 1,
  fov = 48,
  baseScore = 90,
  kind = "two-shot",
}) {
  const span = groupHorizontalSpan(actors, center);
  const dir = normalizeXZ(rotateY(frontHint, angleOffsetRad), frontHint);
  const dist = clamp((1.55 + span * 0.92) * distanceScale, 1.55, 3.2);
  const target = [center[0], center[1] + SUBTITLE_TARGET_Y_BIAS, center[2]];
  const position = [
    target[0] + dir[0] * dist,
    target[1] + 0.14,
    target[2] + dir[2] * dist,
  ];
  return { kind, position, target, perspective: fov, roll: 0, baseScore };
}

function buildMediumCloseUpCandidate({
  speaker,
  frontDir,
  angleOffsetRad,
  distance = 1.32,
  heightOffset = 0.05,
  fov = 42,
  baseScore = 100,
  kind = "mcu",
}) {
  const dir = normalizeXZ(rotateY(frontDir, angleOffsetRad), frontDir);
  const target = [
    speaker.eyeWorld[0],
    speaker.eyeWorld[1] + SUBTITLE_TARGET_Y_BIAS,
    speaker.eyeWorld[2],
  ];
  const position = [
    target[0] + dir[0] * distance,
    target[1] + heightOffset,
    target[2] + dir[2] * distance,
  ];
  return { kind, position, target, perspective: fov, roll: 0, baseScore };
}

function buildOverShoulderCandidate({
  speaker,
  partner,
  sideDir,
  shoulderLateral = 0.48,
  behindPartner = 0.52,
  fov = 42,
  baseScore = 105,
  kind = "ots",
}) {
  const fromSpeakerToPartner = sub(partner.eyeWorld, speaker.eyeWorld);
  const pairDist = Math.hypot(fromSpeakerToPartner[0], fromSpeakerToPartner[2]);
  if (pairDist < 0.75) return null;
  const toPartnerXZ = normalizeXZ(fromSpeakerToPartner);
  const target = [
    speaker.eyeWorld[0],
    speaker.eyeWorld[1] + SUBTITLE_TARGET_Y_BIAS,
    speaker.eyeWorld[2],
  ];
  const posXZ = add(
    add(partner.eyeWorld, scale(toPartnerXZ, behindPartner)),
    scale(sideDir, shoulderLateral),
  );
  // Blend camera height smoothly between speaker and partner eyes so
  // standing-to-seated conversations angle naturally downward/upward.
  const camY = lerp(partner.eyeWorld[1], speaker.eyeWorld[1], 0.62) + 0.04;
  return {
    kind,
    position: [posXZ[0], camY, posXZ[2]],
    target,
    perspective: fov,
    roll: 0,
    baseScore,
  };
}

export function planTalkCameraShot({
  sceneKey = "talk",
  mode = "staged",
  lineIndex = 0,
  speakerCode = "",
  previousSpeakerCode = null,
  actors = [],
  baseFrame = null,
  pickRay = null,
} = {}) {
  const visibleActors = (actors || []).filter(actor => actor && actor.visible !== false);
  if (visibleActors.length === 0) {
    return baseFrame ? { ...baseFrame, kind: "base-fallback", score: 0 } : null;
  }

  const speakerTag = String(speakerCode || "").toUpperCase();
  const prevTag = previousSpeakerCode ? String(previousSpeakerCode).toUpperCase() : null;
  const speaker = visibleActors.find(actor => actor.tag === speakerTag) || null;
  const center = groupEyeCentroid(visibleActors);
  const frontHint = resolveFrontHint(visibleActors, center, baseFrame);
  const seed = hashString(`${sceneKey}:${lineIndex}:${speakerTag}`);
  const candidates = [];

  // Case 1: Speaker is hidden/offscreen (e.g. AKIR speaking from camera side
  // in s1.dbyo.yong-wu, or PHON/DOOR). Frame visible participants at live eye level.
  if (!speaker) {
    const slightYaw = lineIndex === 0 ? 0 : ((seed % 3) - 1) * 0.16;
    candidates.push(buildTwoShotCandidate({
      actors: visibleActors,
      center,
      frontHint,
      angleOffsetRad: slightYaw,
      distanceScale: 1.0,
      fov: 50,
      baseScore: 100,
      kind: "establishing-two-shot",
    }));
    candidates.push(buildTwoShotCandidate({
      actors: visibleActors,
      center,
      frontHint,
      angleOffsetRad: 0.28,
      distanceScale: 0.92,
      fov: 52,
      baseScore: 86,
      kind: "two-shot-alt-right",
    }));
    candidates.push(buildTwoShotCandidate({
      actors: visibleActors,
      center,
      frontHint,
      angleOffsetRad: -0.28,
      distanceScale: 0.92,
      fov: 52,
      baseScore: 86,
      kind: "two-shot-alt-left",
    }));
  } else {
    const partner = choosePrimaryPartner(speaker, visibleActors, prevTag);
    const speakerFront = normalizeXZ(
      // Blend body forward heavily with slight head-turn hint so the camera
      // always looks into the speaker's face even when seated angled on a booth.
      add(scale(speaker.bodyForwardWorld, 0.72), scale(speaker.headForwardWorld, 0.28)),
      speaker.bodyForwardWorld,
    );
    const sameSideConsecutive = prevTag === speaker.tag;
    const isSideBySide = Boolean(
      partner && dot(speaker.bodyForwardWorld, partner.bodyForwardWorld) > 0.35,
    );
    const openEstablishingLine = (
      lineIndex === 0
      && mode === "staged"
      && visibleActors.length >= 2
      && Boolean(baseFrame)
    );

    if (openEstablishingLine) {
      candidates.push(buildTwoShotCandidate({
        actors: visibleActors,
        center,
        frontHint,
        angleOffsetRad: 0,
        distanceScale: 1.0,
        fov: 50,
        baseScore: 106,
        kind: "establishing-two-shot",
      }));
    }

    if (partner && !isSideBySide) {
      // Classic Shenmue face-to-face over-the-shoulder shot preserving 180-degree rule.
      const sideDir = consistentPairSide(speaker, partner, frontHint);
      const otsPrimary = buildOverShoulderCandidate({
        speaker,
        partner,
        sideDir,
        shoulderLateral: sameSideConsecutive ? 0.42 : 0.50,
        behindPartner: sameSideConsecutive ? 0.36 : 0.52,
        fov: sameSideConsecutive ? 38 : 42,
        baseScore: sameSideConsecutive ? 96 : 104,
        kind: "ots-speaker",
      });
      if (otsPrimary) candidates.push(otsPrimary);

      const mcuBias = dot(rotateY(speakerFront, 0.44), sideDir) >= 0 ? 1 : -1;
      candidates.push(buildMediumCloseUpCandidate({
        speaker,
        frontDir: speakerFront,
        angleOffsetRad: mcuBias * (sameSideConsecutive ? 0.22 : 0.42),
        distance: sameSideConsecutive ? 1.12 : 1.32,
        heightOffset: 0.04,
        fov: sameSideConsecutive ? 39 : 42,
        baseScore: sameSideConsecutive ? 102 : 95,
        kind: "mcu-speaker-primary",
      }));
      candidates.push(buildMediumCloseUpCandidate({
        speaker,
        frontDir: speakerFront,
        angleOffsetRad: -mcuBias * 0.42,
        distance: 1.28,
        heightOffset: 0.04,
        fov: 42,
        baseScore: 88,
        kind: "mcu-speaker-opposite",
      }));
    } else {
      // Side-by-side seated/standing speakers (e.g., Yong & Wu on Bar Yokosuka booth):
      // Frame a crisp 3/4 medium close-up angled slightly from the partner's side
      // toward the speaker's face, keeping the camera on the open room hemisphere.
      let towardPartnerSign = 1;
      if (partner) {
        const toPartner = normalizeXZ(sub(partner.eyeWorld, speaker.eyeWorld), [1, 0, 0]);
        const leftRot = rotateY(speakerFront, 0.45);
        const rightRot = rotateY(speakerFront, -0.45);
        towardPartnerSign = dot(leftRot, toPartner) >= dot(rightRot, toPartner) ? 1 : -1;
      } else {
        towardPartnerSign = (seed & 1) === 0 ? 1 : -1;
      }

      // Ensure primary front direction faces into the open room hemisphere when
      // baseFrame tells us where the open room is (prevents staring from behind a booth).
      const frontAngleBase = dot(speakerFront, frontHint) >= 0.15
        ? speakerFront
        : normalizeXZ(add(scale(speakerFront, 0.55), scale(frontHint, 0.45)), frontHint);

      // Bias the camera slightly outward past the active speaker's side
      // (-towardPartnerSign) so cutting between side-by-side speakers (e.g.
      // Yong and Wu on a booth) moves the camera decisively (~1.5m) across the
      // conversation rather than converging to one spot between them, while
      // keeping the listening partner visible in depth behind the speaker.
      const primaryAngle = sameSideConsecutive
        ? towardPartnerSign * 0.18
        : -towardPartnerSign * 0.28;
      const primaryDist = sameSideConsecutive ? 1.16 : 1.34;
      const primaryFov = sameSideConsecutive ? 39 : 42;

      candidates.push(buildMediumCloseUpCandidate({
        speaker,
        frontDir: frontAngleBase,
        angleOffsetRad: primaryAngle,
        distance: primaryDist,
        heightOffset: 0.06,
        fov: primaryFov,
        baseScore: 104,
        kind: "mcu-speaker-primary",
      }));
      candidates.push(buildMediumCloseUpCandidate({
        speaker,
        frontDir: frontAngleBase,
        angleOffsetRad: towardPartnerSign * 0.34,
        distance: 1.32,
        heightOffset: 0.06,
        fov: 42,
        baseScore: 94,
        kind: "mcu-speaker-opposite",
      }));
      candidates.push(buildMediumCloseUpCandidate({
        speaker,
        frontDir: frontAngleBase,
        angleOffsetRad: -0.06 * towardPartnerSign,
        distance: 1.08,
        heightOffset: 0.04,
        fov: 40,
        baseScore: 90,
        kind: "cu-speaker-front",
      }));
    }

    // Universal safe two-shot fallback in tight rooms.
    candidates.push(buildTwoShotCandidate({
      actors: visibleActors,
      center,
      frontHint,
      angleOffsetRad: 0,
      distanceScale: 0.96,
      fov: 50,
      baseScore: 80,
      kind: "two-shot-fallback",
    }));
  }

  if (baseFrame) {
    candidates.push({
      kind: "base-camera",
      position: [...baseFrame.position],
      target: [...baseFrame.target],
      perspective: baseFrame.perspective,
      roll: baseFrame.roll,
      baseScore: 60,
    });
  }

  let best = null;
  const evaluatedCandidates = [];
  for (const candidate of candidates) {
    const evaluated = evaluateCandidate(candidate, speaker?.tag || null, visibleActors, pickRay);
    evaluatedCandidates.push({
      kind: evaluated.kind,
      score: Math.round(evaluated.score * 10) / 10,
      occluded: evaluated.occluded,
      pulledBack: evaluated.pulledBack,
      position: evaluated.position.map(v => Math.round(v * 100) / 100),
      target: evaluated.target.map(v => Math.round(v * 100) / 100),
    });
    if (!best || evaluated.score > best.score) {
      best = evaluated;
    }
  }
  if (best) best.diagnostics = evaluatedCandidates;
  return best;
}
