import { MotnLoader } from "./MotnLoader.js";
import nativeMirroring from "./data/native-motion-mirroring.json" with { type: "json" };
import {
    advanceRyoShoulderRoll,
    applyRyoShoulderRoll,
    evaluateHumanoidRuntimeControls,
    evaluateRyoRuntimeControls,
    rowEulerRaw,
    RYO_RUNTIME_RIG,
    ryoShoulderRollTargets,
} from "./ShenmueRuntimeRig.js";

const ROTATION_CHANNELS = Object.freeze(["rx", "ry", "rz"]);
const TRANSLATION_CHANNELS = Object.freeze(["tx", "ty", "tz"]);

export const RYO_GAMEPLAY_WALK_SEQUENCE_NAMES = Object.freeze([
    "A_WALK_L_02",
    "AKI_AKI_WALK_SP1_LP",
    "AKI_AKI_WALK_SP2_LP",
]);
export const RYO_GAMEPLAY_WALK_TICKS_PER_CYCLE = 28;
export const RYO_GAMEPLAY_FOOT_FLOOR_Y = 0.117;
// The exposed stationary loops close within 0.0061 m and have low net/path
// ratios; the shortest directional locomotion clip travels 0.58 m.
export const RYO_ACTOR_TRAVEL_MIN_DISPLACEMENT = 0.01;
export const RYO_ACTOR_TRAVEL_MIN_DIRECTIONALITY = 0.5;

const RYO_GAMEPLAY_WALK_SEQUENCE_SET = new Set(
    RYO_GAMEPLAY_WALK_SEQUENCE_NAMES,
);

// 0x0C093D34 applies one of these target-control profiles after sampling a
// source MOTN curve. The table lives at 0x0C2940CC in Shenmue's RAM.
const ROTATION_PROFILES = nativeMirroring.rotationProfiles;
const MIRROR_CONTROL_ROUTES = nativeMirroring.controls.map((_, i) => i);
for (const [index, control] of nativeMirroring.controls.entries()) {
    if (control.swapWith) {
        [MIRROR_CONTROL_ROUTES[index], MIRROR_CONTROL_ROUTES[control.swapWith]] =
            [MIRROR_CONTROL_ROUTES[control.swapWith], MIRROR_CONTROL_ROUTES[index]];
    }
}

// The active-walk control records prove these source-to-target curve-pointer
// routes. Paired limb tracks are swapped, then the sampler's target profile
// mirrors them. The source phase is one half-cycle ahead of the effective
// target pose: all dynamic routed controls independently converge on half of
// the 36-frame interpolation span.
const GAMEPLAY_WALK_ROTATION_ROUTES = Object.freeze(new Map([
    [0, Object.freeze({ source: 0, profile: 0 })],
    [1, Object.freeze({ source: 1, profile: 1 })],
    [5, Object.freeze({ source: 12, profile: 3 })],
    [9, Object.freeze({ source: 16, profile: 0 })],
    [12, Object.freeze({ source: 5, profile: 3 })],
    [16, Object.freeze({ source: 9, profile: 0 })],
    [18, Object.freeze({ source: 18, profile: 1 })],
    [21, Object.freeze({ source: 21, profile: 2 })],
    [25, Object.freeze({ source: 31, profile: 3 })],
    [26, Object.freeze({ source: 32, profile: 3 })],
    [30, Object.freeze({ source: 36, profile: 3 })],
    [31, Object.freeze({ source: 25, profile: 3 })],
    [32, Object.freeze({ source: 26, profile: 3 })],
    [36, Object.freeze({ source: 30, profile: 3 })],
]));

// 0x0C093BA8 samples the translation descriptor at control+0x1c. The active
// gameplay walk swaps the paired IK targets just like the rotation routing.
// Its 0x0C2947A8 mode flag also takes the sampler's X-only subtraction path;
// Y and Z use the ordinary additive path.
const GAMEPLAY_WALK_TRANSLATION_ROUTES = Object.freeze(new Map([
    [0, 0],
    [8, 15],
    [15, 8],
    [20, 20],
    [23, 23],
    [29, 35],
    [35, 29],
]));

function signedInt16(value) {
    const wrapped = ((value % 65536) + 65536) % 65536;
    return wrapped >= 32768 ? wrapped - 65536 : wrapped;
}

function rawRotation(turns) {
    // 0x0C093D1E multiplies sampled turns by 65536 and uses SH-4 FTRC,
    // which truncates toward zero before the control record stores int16.
    const scaled = turns * 65536;
    const integer = scaled < 0 ? Math.ceil(scaled) : Math.floor(scaled);
    return signedInt16(integer);
}

function isGameplayWalk(sequence) {
    return RYO_GAMEPLAY_WALK_SEQUENCE_SET.has(sequence?.name);
}

function rotationProfileValue(value, profileIndex, axis) {
    const profile = ROTATION_PROFILES[profileIndex];
    return value * profile.scale[axis] - profile.offset[axis];
}

// Shenmue's Rx*Ry*Rz Euler order (0x0C091868) has a gimbal-lock singularity at
// ry = +-90 deg (+-0.25 turns), where the pelvis control (bone 1) normally
// lives. When the original 1999 mocap-to-MOTN compressor decimated ry to sparse
// keyframes while rx and rz spun rapidly together in the gimbal-lock gauge
// direction (rx + s*rz), cubic Hermite overshoot on ry (e.g. dipping to 82 deg
// in AKI_GOMENKUDASAI_0116) leaks that gauge spin into a large physical hip
// wiggle. Detect confirmed gimbal-lock gauge spins per sequence and smoothly
// pull ry back toward the nearest odd quarter-turn across the spin cluster.
const GIMBAL_LOCK_WEIGHTS_CACHE = new WeakMap();
const GIMBAL_LOCK_PLATEAU_FRAMES = 10;
const GIMBAL_LOCK_TAPER_RADIUS = 18;

function nearestGimbalLockRy(ry) {
    return Math.round(ry * 2 - 0.5) * 0.5 + 0.25;
}

function rotationMatrixDelta(left, right) {
    let delta = 0;
    for (const index of [0, 1, 2, 4, 5, 6, 8, 9, 10]) {
        const diff = Math.abs(right[index] - left[index]);
        if (diff > delta) delta = diff;
    }
    return delta;
}

function gimbalLockRyWeightsForSequence(sequence) {
    if (!sequence || typeof sequence !== "object") return null;
    if (GIMBAL_LOCK_WEIGHTS_CACHE.has(sequence)) {
        return GIMBAL_LOCK_WEIGHTS_CACHE.get(sequence);
    }
    const curves = sequence?.valueData?.curves;
    const duration = Math.max(0, Math.min(sequence?.durationFrames || 0, 100000));
    if (!Array.isArray(curves) || duration < 2) {
        GIMBAL_LOCK_WEIGHTS_CACHE.set(sequence, null);
        return null;
    }

    const byBone = new Map();
    for (const curve of curves) {
        if (curve.channel !== "rx" && curve.channel !== "ry" && curve.channel !== "rz") {
            continue;
        }
        let triplet = byBone.get(curve.boneId);
        if (!triplet) {
            triplet = {};
            byBone.set(curve.boneId, triplet);
        }
        triplet[curve.channel] = curve;
    }

    let weightsByBone = null;
    for (const [boneId, triplet] of byBone) {
        const { rx: rxCurve, ry: ryCurve, rz: rzCurve } = triplet;
        if (!rxCurve || !ryCurve || !rzCurve) continue;

        const rySamples = ryCurve.samples || [];
        const nearGimbalKey = rySamples.some(
            (sample) => Math.abs(Math.cos((sample.value || 0) * Math.PI * 2)) < 0.35,
        );
        if (!nearGimbalKey) continue;

        const rxSamples = rxCurve.samples || [];
        let hasFastRxSpan = false;
        for (let i = 1; i < rxSamples.length; i++) {
            const span = Math.max(1, rxSamples[i].frame - rxSamples[i - 1].frame);
            const rateDeg = Math.abs((rxSamples[i].value || 0) - (rxSamples[i - 1].value || 0)) * 360 / span;
            if (rateDeg > 8) {
                hasFastRxSpan = true;
                break;
            }
        }
        if (!hasFastRxSpan) continue;

        const rawWeights = new Float32Array(duration);
        let hasLeak = false;
        let prevRx = MotnLoader.sampleCurveRaw(rxCurve, 0);
        let prevRy = MotnLoader.sampleCurveRaw(ryCurve, 0);
        let prevRz = MotnLoader.sampleCurveRaw(rzCurve, 0);

        for (let f = 1; f < duration; f++) {
            const rx = MotnLoader.sampleCurveRaw(rxCurve, f);
            const ry = MotnLoader.sampleCurveRaw(ryCurve, f);
            const rz = MotnLoader.sampleCurveRaw(rzCurve, f);
            const ryRad = ry * Math.PI * 2;
            const cosRy = Math.abs(Math.cos(ryRad));
            const dryDeg = Math.abs(ry - prevRy) * 360;
            if (cosRy < 0.25 && dryDeg < 5) {
                const sign = Math.sin(ryRad) >= 0 ? 1 : -1;
                const drxDeg = (rx - prevRx) * 360;
                const drzDeg = (rz - prevRz) * 360;
                const gaugeStepDeg = Math.abs(drxDeg + sign * drzDeg) * 0.5;
                const twistStepDeg = Math.abs(drxDeg - sign * drzDeg);
                if (gaugeStepDeg > 12 && gaugeStepDeg > twistStepDeg * 2.5) {
                    const actualDelta = rotationMatrixDelta(
                        rowEulerRaw([prevRx * 65536, prevRy * 65536, prevRz * 65536]),
                        rowEulerRaw([rx * 65536, ry * 65536, rz * 65536]),
                    );
                    const gimbalDelta = rotationMatrixDelta(
                        rowEulerRaw([prevRx * 65536, nearestGimbalLockRy(prevRy) * 65536, prevRz * 65536]),
                        rowEulerRaw([rx * 65536, nearestGimbalLockRy(ry) * 65536, rz * 65536]),
                    );
                    if (actualDelta > 0.06 && gimbalDelta < actualDelta * 0.5) {
                        const strength = Math.min(1, (gaugeStepDeg - 12) / 18);
                        if (strength > rawWeights[f - 1]) rawWeights[f - 1] = strength;
                        if (strength > rawWeights[f]) rawWeights[f] = strength;
                        hasLeak = true;
                    }
                }
            }
            prevRx = rx;
            prevRy = ry;
            prevRz = rz;
        }

        if (!hasLeak) continue;

        const smoothed = new Float32Array(duration);
        const taperSpan = GIMBAL_LOCK_TAPER_RADIUS - GIMBAL_LOCK_PLATEAU_FRAMES + 1;
        for (let f = 0; f < duration; f++) {
            const rw = rawWeights[f];
            if (rw <= 0) continue;
            const start = Math.max(0, f - GIMBAL_LOCK_TAPER_RADIUS);
            const end = Math.min(duration - 1, f + GIMBAL_LOCK_TAPER_RADIUS);
            for (let j = start; j <= end; j++) {
                const dist = Math.abs(j - f);
                let envelope;
                if (dist <= GIMBAL_LOCK_PLATEAU_FRAMES) {
                    envelope = 1;
                } else {
                    const u = 1 - (dist - GIMBAL_LOCK_PLATEAU_FRAMES) / taperSpan;
                    envelope = u * u * (3 - 2 * u);
                }
                const value = rw * envelope;
                if (value > smoothed[j]) smoothed[j] = value;
            }
        }
        if (!weightsByBone) weightsByBone = new Map();
        weightsByBone.set(boneId, smoothed);
    }

    GIMBAL_LOCK_WEIGHTS_CACHE.set(sequence, weightsByBone);
    return weightsByBone;
}

function stabilizeGimbalLockRy(sequence, boneId, frame, ry) {
    const weights = gimbalLockRyWeightsForSequence(sequence)?.get(boneId);
    if (!weights) return ry;
    const last = weights.length - 1;
    const clamped = Math.max(0, Math.min(last, frame));
    const low = Math.floor(clamped);
    const high = Math.min(last, Math.ceil(clamped));
    const frac = clamped - low;
    const weight = weights[low] + (weights[high] - weights[low]) * frac;
    if (weight <= 0) return ry;
    return ry + (nearestGimbalLockRy(ry) - ry) * weight;
}

export function ryoMotnGameplayTiming(sequence) {
    const sourceFrames = Math.max(1, sequence?.durationFrames || 1);
    // MOTN's duration is a stored sample count. Gameplay walk curves have
    // samples 0..N-1, so their interpolated clock spans N-1 frame intervals.
    const sourceFrameSpan = isGameplayWalk(sequence)
        ? Math.max(1, sourceFrames - 1)
        : sourceFrames;
    const gameTicksPerCycle = isGameplayWalk(sequence)
        ? RYO_GAMEPLAY_WALK_TICKS_PER_CYCLE
        : sourceFrames;
    return {
        sourceFrames,
        sourceFrameSpan,
        gameTicksPerCycle,
        sourceFramesPerGameTick: sourceFrameSpan / gameTicksPerCycle,
    };
}

export function ryoMotnFrameForGameTick(sequence, gameTick, phase = 0) {
    const timing = ryoMotnGameplayTiming(sequence);
    const unwrapped = phase + gameTick * timing.sourceFramesPerGameTick;
    const wrapped = unwrapped % timing.sourceFrameSpan;
    return wrapped < 0 ? wrapped + timing.sourceFrameSpan : wrapped;
}

function rootHorizontalPosition(sequence, frame) {
    const curves = sequence?.valueData?.curves || [];
    return ["tx", "tz"].map((channel) => {
        const curve = curves.find(
            (candidate) => candidate.boneId === 0
                && candidate.channel === channel,
        );
        return curve ? MotnLoader.sampleCurveRaw(curve, frame) : 0;
    });
}

export function analyzeRyoMotnRootMotion(sequence, options = {}) {
    const lastFrame = Math.max(0, (sequence?.durationFrames || 1) - 1);
    const positions = Array.from(
        { length: lastFrame + 1 },
        (_, frame) => rootHorizontalPosition(sequence, frame),
    );
    const start = positions[0];
    const end = positions.at(-1);
    const cycleDisplacement = Math.hypot(
        end[0] - start[0],
        end[1] - start[1],
    );
    let sampledPathLength = 0;
    for (let frame = 1; frame < positions.length; frame++) {
        sampledPathLength += Math.hypot(
            positions[frame][0] - positions[frame - 1][0],
            positions[frame][1] - positions[frame - 1][1],
        );
    }
    const directionality = sampledPathLength > 1e-12
        ? cycleDisplacement / sampledPathLength
        : 0;
    const minimumDisplacement = options.minimumDisplacement
        ?? RYO_ACTOR_TRAVEL_MIN_DISPLACEMENT;
    const minimumDirectionality = options.minimumDirectionality
        ?? RYO_ACTOR_TRAVEL_MIN_DIRECTIONALITY;
    const kind = cycleDisplacement >= minimumDisplacement
        && directionality >= minimumDirectionality
        ? "travel"
        : "pose";
    return {
        kind,
        start: [start[0], 0, start[1]],
        end: [end[0], 0, end[1]],
        cycleDisplacement,
        sampledPathLength,
        directionality,
        minimumDisplacement,
        minimumDirectionality,
    };
}

export function splitHumanoidActorTranslation(matrices, options = {}) {
    if (!Array.isArray(matrices) || matrices.length === 0) {
        throw new Error("Expected humanoid runtime matrices.");
    }
    const root = matrices[0];
    if (!Array.isArray(root) || root.length !== 16) {
        throw new Error("Ryo runtime root matrix must contain 16 elements.");
    }

    // Traveling MOTN root X/Z is actor trajectory, while every runtime
    // control matrix already contains the same world-space offset. Callers can
    // provide the cycle's linear actorTranslation to remove only average
    // travel and retain authored forward/back and lateral variation. A
    // stationary loop's horizontal root motion is instead authored body sway:
    // its absolute foot IK targets remain planted while the torso moves.
    // Removing that sway makes the feet slide in the in-place preview.
    //
    // Root Y and all rotations always remain pose data. Removing the full
    // root matrix would also incorrectly stand up sequences such as
    // SLEEP_BED_LP.
    const extractHorizontal = options.extractHorizontal ?? true;
    const actorTranslation = options.actorTranslation
        ? [...options.actorTranslation]
        : extractHorizontal
            ? [root[12], 0, root[14]]
            : [0, 0, 0];
    const poseMatrices = matrices.map((matrix) => {
        const pose = [...matrix];
        pose[12] -= actorTranslation[0];
        pose[14] -= actorTranslation[2];
        return pose;
    });
    return {
        actorTranslation,
        poseMatrices,
    };
}

export function splitRyoActorTranslation(matrices, options = {}) {
    if (!Array.isArray(matrices) || matrices.length !== RYO_RUNTIME_RIG.length) {
        throw new Error(`Expected ${RYO_RUNTIME_RIG.length} Ryo runtime matrices.`);
    }
    return splitHumanoidActorTranslation(matrices, options);
}

// Turn locomotion is rotated by the player controller. Remove the authored
// world heading from every solved matrix (including foot IK targets), but
// retain torso sway and height. Otherwise a 90-degree clip turns twice.
export function removeHumanoidPoseHeading(matrices) {
    const root = matrices[0];
    const yaw = Math.atan2(root[8], root[10]);
    const cosine = Math.cos(yaw);
    const sine = Math.sin(yaw);
    return matrices.map(matrix => {
        const result = [...matrix];
        for (const offset of [0, 4, 8, 12]) {
            result[offset] = cosine * matrix[offset] - sine * matrix[offset + 2];
            result[offset + 2] = sine * matrix[offset] + cosine * matrix[offset + 2];
        }
        return result;
    });
}

export function createHumanoidMotnControls(
    sequence,
    frame,
    runtimeRig = RYO_RUNTIME_RIG,
    options = {},
) {
    const baseControls = options.baseControls || null;
    const mirror = options.mirror === true;
    if (mirror && runtimeRig !== RYO_RUNTIME_RIG) {
        throw new Error("Native mirror routes require the matching Ryo controller family");
    }
    const controls = runtimeRig.map((rig, index) => {
        const base = baseControls?.[index];
        return {
            index: rig.index,
            type: rig.type,
            solverClass: rig.solverClass,
            solverSubtype: rig.solverSubtype,
            position: [
                ...(base?.position || rig.defaultPosition),
            ],
            rotationRaw: [
                ...(base?.rotationRaw || rig.defaultRotationRaw),
            ],
            translationCurveAddress:
                base?.translationCurveAddress || 0,
            rotationCurveAddress: base?.rotationCurveAddress || 0,
            blendWeight: base?.blendWeight || 0,
        };
    });

    // Ryo's legacy hand-recovered rig omits the fixed pelvis endpoint's
    // class-3/subtype-1 neutral orientation. The executable-derived NPC
    // families already contain their authored value here. In particular,
    // cat/dog families use a near-half-turn value, so replacing it with
    // Ryo's quarter-turn folds the animal's two body branches together.
    if (
        !baseControls
        && runtimeRig === RYO_RUNTIME_RIG
        && controls[2]
    ) {
        controls[2].rotationRaw = [0, 0, -16384];
    }

    const targetIndexByType = new Map(
        runtimeRig.map((control, index) => [control.type, index]),
    );
    const sourceNodes = options.sourceControllerFamily?.nodes || null;
    const targetIndexForSourceIndex = (sourceIndex) => {
        if (!sourceNodes) return sourceIndex;
        const sourceType = sourceNodes[sourceIndex]?.type;
        return targetIndexByType.get(sourceType);
    };

    const curves = sequence?.valueData?.curves || [];
    for (const curve of curves) {
        // 0x0c107e7c walks the source family's descriptors, looks each
        // descriptor up in the target controller by its authored type byte,
        // then binds that source curve to the matching target record. Equal
        // control counts do not imply equal array indices.
        const boundIndex = targetIndexForSourceIndex(curve.boneId);
        const targetIndex = mirror ? MIRROR_CONTROL_ROUTES[boundIndex] : boundIndex;
        const control = controls[targetIndex];
        if (!control) continue;
        const value = MotnLoader.sampleCurveRaw(curve, frame);
        const translationAxis = TRANSLATION_CHANNELS.indexOf(curve.channel);
        if (translationAxis >= 0) {
            control.position[translationAxis] = mirror && translationAxis === 0 ? -value : value;
            control.translationCurveAddress = 1;
            continue;
        }

        const rotationAxis = ROTATION_CHANNELS.indexOf(curve.channel);
        if (rotationAxis >= 0) {
            const sampledValue = rotationAxis === 1 && options.stabilizeGimbalLock !== false
                ? stabilizeGimbalLockRy(sequence, curve.boneId, frame, value)
                : value;
            const profile = mirror ? nativeMirroring.controls[targetIndex].rotationProfile : 4;
            control.rotationRaw[rotationAxis] = rawRotation(profile === 4
                ? sampledValue
                : rotationProfileValue(sampledValue, profile, rotationAxis));
            control.rotationCurveAddress = 1;
        }
    }

    if (options.gameplayWalk !== false && isGameplayWalk(sequence)) {
        const curvesByControlAndChannel = new Map(curves.map((curve) => (
            [`${curve.boneId}:${curve.channel}`, curve]
        )));
        const { sourceFrameSpan } = ryoMotnGameplayTiming(sequence);
        const routedFrame = (
            (frame + sourceFrameSpan / 2) % sourceFrameSpan
            + sourceFrameSpan
        ) % sourceFrameSpan;
        for (const [targetIndex, sourceIndex] of GAMEPLAY_WALK_TRANSLATION_ROUTES) {
            const control = controls[targetIndex];
            for (let axis = 0; axis < TRANSLATION_CHANNELS.length; axis++) {
                const curve = curvesByControlAndChannel.get(
                    `${sourceIndex}:${TRANSLATION_CHANNELS[axis]}`,
                );
                if (!curve) continue;
                const value = MotnLoader.sampleCurveRaw(curve, routedFrame);
                control.position[axis] = axis === 0 ? -value : value;
                control.translationCurveAddress = 1;
            }
            // The gameplay locomotion controller prevents either leg IK
            // target from dropping through Ryo's foot-contact plane. Both
            // targets plateau at the exact float 0.117 in the RAM capture.
            if (targetIndex === 8 || targetIndex === 15) {
                control.position[1] = Math.max(
                    control.position[1],
                    RYO_GAMEPLAY_FOOT_FLOOR_Y,
                );
            }
        }
        for (const [targetIndex, route] of GAMEPLAY_WALK_ROTATION_ROUTES) {
            const control = controls[targetIndex];
            for (let axis = 0; axis < ROTATION_CHANNELS.length; axis++) {
                const curve = curvesByControlAndChannel.get(
                    `${route.source}:${ROTATION_CHANNELS[axis]}`,
                );
                if (!curve) continue;
                const value = MotnLoader.sampleCurveRaw(curve, routedFrame);
                control.rotationRaw[axis] = rawRotation(
                    rotationProfileValue(value, route.profile, axis),
                );
                control.rotationCurveAddress = 1;
            }
        }
    }
    return controls;
}

export function createRyoMotnControls(sequence, frame, options = {}) {
    return createHumanoidMotnControls(sequence, frame, RYO_RUNTIME_RIG, options);
}

export function evaluateHumanoidMotnFrame(
    sequence,
    frame,
    runtimeRig,
    options = {},
) {
    const controls = createHumanoidMotnControls(
        sequence,
        frame,
        runtimeRig,
        options,
    );
    const matrices = evaluateHumanoidRuntimeControls(controls, {
        runtimeRig,
        rootBasis: options.rootBasis,
        rootMatrix: options.rootMatrix,
    });
    return {
        frame,
        controls,
        genericMatrices: matrices,
        matrices,
    };
}

export function evaluateRyoMotnFrame(sequence, frame, options = {}) {
    const controls = createRyoMotnControls(sequence, frame, options);
    const genericMatrices = evaluateRyoRuntimeControls(controls, {
        rootBasis: options.rootBasis,
        rootMatrix: options.rootMatrix,
    });
    const shoulderRollDesiredRaw = ryoShoulderRollTargets(genericMatrices);
    const previousShoulderRollRaw = options.shoulderRollRaw || [0, 0];
    const shoulderRollRaw = options.advanceShoulderRoll === false
        ? [...previousShoulderRollRaw]
        : advanceRyoShoulderRoll(
            previousShoulderRollRaw,
            shoulderRollDesiredRaw,
            options.shoulderRollWeight ?? 0.5,
            options.shoulderRollResponse ?? 0.02,
        );
    const matrices = applyRyoShoulderRoll(
        genericMatrices,
        shoulderRollRaw,
    );
    return {
        frame,
        controls,
        genericMatrices,
        matrices,
        shoulderRollDesiredRaw,
        shoulderRollRaw,
    };
}
