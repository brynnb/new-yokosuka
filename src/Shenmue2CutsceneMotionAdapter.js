import { MotnLoader } from "./MotnLoader.js";
import { Shenmue2MotLoader } from "./Shenmue2MotLoader.js";
import { sampleTmnmSequence } from "./TmnmMotion.js";

export const SHENMUE2_CUTSCENE_MOTION_BANK_LOWER_BOUND = 0x7f00;
export const SHENMUE2_CUTSCENE_MOTION_ID_FIRST = 0x7f01;
export const SHENMUE2_CUTSCENE_MOTION_ID_MAX = 0x7fff;

const SHENMUE2_HEADER_SIZE = 0x20;
const SHENMUE1_HEADER_SIZE = 0x14;
const CUTSCENE_POSE_REFERENCE_CACHE = new WeakMap();

function toDataView(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) {
    return new DataView(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError("Motion bank input must be binary data.");
}

function readAsciiCString(view, offset, limit = 96) {
  if (offset < 0 || offset >= view.byteLength) return "";
  let value = "";
  for (
    let cursor = offset;
    cursor < view.byteLength && value.length < limit;
    cursor += 1
  ) {
    const byte = view.getUint8(cursor);
    if (byte === 0) break;
    if (byte < 0x20 || byte > 0x7e) return "";
    value += String.fromCharCode(byte);
  }
  return value;
}

function hasValidNameTable(view, nameTableOffset) {
  if (nameTableOffset <= 0 || nameTableOffset + 4 > view.byteLength) {
    return false;
  }
  const firstPointer = view.getUint32(nameTableOffset, true);
  if (
    firstPointer >= nameTableOffset
    && firstPointer < view.byteLength
    && readAsciiCString(view, firstPointer)
  ) {
    return true;
  }
  const relative = nameTableOffset + firstPointer;
  return (
    firstPointer > 0
    && relative < view.byteLength
    && readAsciiCString(view, relative).length > 0
  );
}

/**
 * Distinguishes Shenmue II compact .MOT/.MOTN banks (32-byte header with
 * sequenceTableOffset === 0x20 and motion ID bounds at +0x14/+0x18) from
 * Shenmue I block-based MOTN banks (20-byte header with
 * sequenceTableOffset === 0x14).
 */
export function detectMotionBankFormat(input) {
  const view = toDataView(input);
  if (view.byteLength < SHENMUE1_HEADER_SIZE) {
    return {
      format: "unknown",
      isShenmue2: false,
      isShenmue1: false,
      isCutsceneBank: false,
      sequenceTableOffset: 0,
      sequenceNameTableOffset: 0,
      sequenceDataOffset: 0,
      fileSize: view.byteLength,
      motionIdLowerBound: null,
      motionIdUpperBound: null,
    };
  }

  const sequenceTableOffset = view.getUint32(0, true);
  const sequenceNameTableOffset = view.getUint32(4, true);
  const sequenceDataOffset = view.getUint32(8, true);
  const fileSize = view.getUint32(16, true);
  const tablesOrdered = (
    sequenceTableOffset >= SHENMUE1_HEADER_SIZE
    && sequenceNameTableOffset > sequenceTableOffset
    && sequenceDataOffset > sequenceNameTableOffset
    && sequenceDataOffset <= view.byteLength
    && hasValidNameTable(view, sequenceNameTableOffset)
  );

  if (
    tablesOrdered
    && sequenceTableOffset === SHENMUE2_HEADER_SIZE
    && view.byteLength >= SHENMUE2_HEADER_SIZE
  ) {
    const motionIdLowerBound = view.getUint32(20, true) & 0xffff;
    const motionIdUpperBound = view.getUint32(24, true) & 0xffff;
    return {
      format: "Shenmue2MOT",
      isShenmue2: true,
      isShenmue1: false,
      isCutsceneBank: (motionIdLowerBound & 0xff00) === SHENMUE2_CUTSCENE_MOTION_BANK_LOWER_BOUND,
      sequenceTableOffset,
      sequenceNameTableOffset,
      sequenceDataOffset,
      fileSize,
      motionIdLowerBound,
      motionIdUpperBound,
    };
  }

  if (tablesOrdered && sequenceTableOffset === SHENMUE1_HEADER_SIZE) {
    return {
      format: "MOTN",
      isShenmue2: false,
      isShenmue1: true,
      isCutsceneBank: false,
      sequenceTableOffset,
      sequenceNameTableOffset,
      sequenceDataOffset,
      fileSize,
      motionIdLowerBound: null,
      motionIdUpperBound: null,
    };
  }

  return {
    format: "unknown",
    isShenmue2: false,
    isShenmue1: false,
    isCutsceneBank: false,
    sequenceTableOffset,
    sequenceNameTableOffset,
    sequenceDataOffset,
    fileSize,
    motionIdLowerBound: null,
    motionIdUpperBound: null,
  };
}

export function isShenmue2MotionBank(input) {
  return detectMotionBankFormat(input).isShenmue2;
}

export function isShenmue2CutsceneMotionId(motionId) {
  const normalized = Number(motionId) & 0xffff;
  return (
    Number.isInteger(Number(motionId))
    && normalized >= SHENMUE2_CUTSCENE_MOTION_ID_FIRST
    && normalized <= SHENMUE2_CUTSCENE_MOTION_ID_MAX
  );
}

/**
 * Resolves a Shenmue II bank-0x7f cutscene motion ID to its 0-based sequence
 * index using motionIdLowerBound (default 0x7f00, so 0x7f01 -> index 0).
 */
export function resolveShenmue2CutsceneMotionId(motionId, bankOrOptions = null) {
  if (!Number.isInteger(Number(motionId))) return null;
  const normalized = Number(motionId) & 0xffff;
  const header = bankOrOptions?.header || bankOrOptions || null;
  const motionIdLowerBound = Number.isInteger(header?.motionIdLowerBound)
    ? header.motionIdLowerBound & 0xffff
    : SHENMUE2_CUTSCENE_MOTION_BANK_LOWER_BOUND;
  const firstId = motionIdLowerBound + 1;
  if (normalized < firstId || normalized > 0xffff) return null;

  const sequenceIndex = normalized - firstId;
  const upperBound = Number.isInteger(header?.motionIdUpperBound)
    ? header.motionIdUpperBound & 0xffff
    : null;
  if (upperBound !== null && upperBound > motionIdLowerBound && normalized >= upperBound) {
    return null;
  }

  const sequenceCount = Number.isInteger(bankOrOptions?.sequences?.length)
    ? bankOrOptions.sequences.length
    : Number.isInteger(header?.sequenceCount)
      ? header.sequenceCount
      : null;
  if (sequenceCount !== null && sequenceIndex >= sequenceCount) {
    return null;
  }

  return {
    motionId: normalized,
    bank: "cutscene",
    motionIdLowerBound,
    sequenceIndex,
  };
}

export function shenmue2CutsceneMotionIdForIndex(
  sequenceIndex,
  motionIdLowerBound = SHENMUE2_CUTSCENE_MOTION_BANK_LOWER_BOUND,
) {
  if (
    !Number.isInteger(sequenceIndex)
    || sequenceIndex < 0
    || !Number.isInteger(motionIdLowerBound)
    || motionIdLowerBound < 0
  ) {
    return null;
  }
  const motionId = (motionIdLowerBound & 0xffff) + 1 + sequenceIndex;
  return motionId <= 0xffff ? motionId : null;
}

export function buildShenmue2CutsceneMotionMap(parsedBank) {
  const lowerBound = Number.isInteger(parsedBank?.header?.motionIdLowerBound)
    ? parsedBank.header.motionIdLowerBound & 0xffff
    : SHENMUE2_CUTSCENE_MOTION_BANK_LOWER_BOUND;
  const byMotionId = new Map();
  for (const sequence of parsedBank?.sequences || []) {
    const motionId = shenmue2CutsceneMotionIdForIndex(sequence.index, lowerBound);
    if (motionId !== null) {
      byMotionId.set(motionId, sequence);
    }
  }
  return byMotionId;
}

function clampFrame(sequence, frame) {
  const duration = Math.max(0, Number(sequence?.durationFrames) || 0);
  const numericFrame = Number.isFinite(frame) ? frame : 0;
  return Math.max(0, Math.min(duration, numericFrame));
}

/**
 * Evaluates a Shenmue II cutscene sequence at `frame`:
 * - Compact humanoid sequences return the exact MT7-solver pose shape
 *   (`absoluteRootPosition`, `absoluteRotations`, `rootPosition`, `rotations`)
 *   consumed by `Shenmue2ScheduledActorMotionRuntime`.
 * - TMNM non-humanoid sequences (e.g. opening hawk) delegate to
 *   `sampleTmnmSequence` and return per-node `{ sx, sy, sz, rx, ry, rz, tx, ty, tz }`.
 */
export function evaluateShenmue2CutscenePose(sequence, frame) {
  if (!sequence?.valid) return null;
  const sampledFrame = clampFrame(sequence, frame);
  if (sequence.isTmnm || sequence.kind === "tmnm") {
    if (!sequence.tmnmMotion || !sequence.tmnmSequence) return null;
    return {
      kind: "tmnm",
      frame: sampledFrame,
      durationFrames: sequence.durationFrames,
      playbackKind: sequence.playbackKind,
      nodeCount: sequence.nodeCount,
      nodes: sampleTmnmSequence(
        sequence.tmnmMotion,
        sequence.tmnmSequence,
        sampledFrame,
      ),
    };
  }

  const sampled = Shenmue2MotLoader.evaluateSequence(sequence, sampledFrame);
  let reference = CUTSCENE_POSE_REFERENCE_CACHE.get(sequence);
  if (!reference) {
    reference = Shenmue2MotLoader.evaluateSequence(sequence, 0);
    CUTSCENE_POSE_REFERENCE_CACHE.set(sequence, reference);
  }
  return {
    kind: "compact",
    frame: sampledFrame,
    durationFrames: sequence.durationFrames,
    absoluteRootPosition: sampled.rootPosition,
    absoluteRotations: sampled.rotations,
    rootPosition: {
      x: sampled.rootPosition.x - reference.rootPosition.x,
      y: sampled.rootPosition.y - reference.rootPosition.y,
      z: sampled.rootPosition.z - reference.rootPosition.z,
    },
    rotations: sampled.rotations.map((rotation, index) => ({
      rx: rotation.rx - reference.rotations[index].rx,
      ry: rotation.ry - reference.rotations[index].ry,
      rz: rotation.rz - reference.rotations[index].rz,
    })),
  };
}

/**
 * Evaluates curve derivatives for a Shenmue II compact cutscene sequence in
 * the exact shape expected by the Shenmue II MT7 layer-blend solver.
 */
export function evaluateShenmue2CutsceneVelocity(sequence, frame) {
  if (!sequence?.valid || sequence.isTmnm || sequence.kind === "tmnm") {
    return null;
  }
  const sampledFrame = clampFrame(sequence, frame);
  const sampled = Shenmue2MotLoader.evaluateSequenceDerivatives(
    sequence,
    sampledFrame,
  );
  return {
    kind: "compact",
    frame: sampledFrame,
    durationFrames: sequence.durationFrames,
    absoluteRootPosition: sampled.rootPosition,
    absoluteRotations: sampled.rotations,
    rootPosition: sampled.rootPosition,
    rotations: sampled.rotations,
  };
}

/**
 * Parses a cutscene motion bank with automatic S2 .MOTN/.MOT vs S1 MOTN
 * detection and wraps it with bank-0x7f ID lookup and pose evaluation helpers.
 */
export function createShenmue2CutsceneMotionBank(input, options = {}) {
  const detected = detectMotionBankFormat(input);
  if (detected.isShenmue2) {
    const parsed = Shenmue2MotLoader.parse(input, options);
    const byMotionId = buildShenmue2CutsceneMotionMap(parsed);
    const byName = new Map(
      parsed.sequences.map((sequence) => [sequence.name, sequence]),
    );
    const resolveSequence = (motionIdOrSequence) => {
      if (motionIdOrSequence && typeof motionIdOrSequence === "object") {
        return motionIdOrSequence;
      }
      if (typeof motionIdOrSequence === "string") {
        return byName.get(motionIdOrSequence) || null;
      }
      return byMotionId.get(Number(motionIdOrSequence) & 0xffff) || null;
    };
    return {
      format: parsed.format,
      isShenmue2: true,
      isShenmue1: false,
      isCutsceneBank: detected.isCutsceneBank,
      header: parsed.header,
      sequences: parsed.sequences,
      motionIdLowerBound: parsed.header.motionIdLowerBound,
      motionIdUpperBound: parsed.header.motionIdUpperBound,
      byMotionId,
      resolveMotionId(motionId) {
        const resolved = resolveShenmue2CutsceneMotionId(motionId, parsed);
        if (!resolved) return null;
        return {
          ...resolved,
          sequence: byMotionId.get(resolved.motionId) || null,
        };
      },
      getSequenceByMotionId(motionId) {
        return byMotionId.get(Number(motionId) & 0xffff) || null;
      },
      getSequenceByName(name) {
        return byName.get(name) || null;
      },
      evaluatePose(motionIdOrSequence, frame) {
        return evaluateShenmue2CutscenePose(
          resolveSequence(motionIdOrSequence),
          frame,
        );
      },
      evaluateVelocity(motionIdOrSequence, frame) {
        return evaluateShenmue2CutsceneVelocity(
          resolveSequence(motionIdOrSequence),
          frame,
        );
      },
    };
  }

  if (detected.isShenmue1) {
    const parsed = MotnLoader.parse(input, options);
    const byName = new Map(
      parsed.sequences.map((sequence) => [sequence.name, sequence]),
    );
    return {
      format: parsed.format,
      isShenmue2: false,
      isShenmue1: true,
      isCutsceneBank: false,
      header: parsed.header,
      sequences: parsed.sequences,
      motionIdLowerBound: null,
      motionIdUpperBound: null,
      byMotionId: new Map(),
      resolveMotionId() {
        return null;
      },
      getSequenceByMotionId() {
        return null;
      },
      getSequenceByName(name) {
        return byName.get(name) || null;
      },
      evaluatePose(sequenceOrName, frame) {
        const sequence = typeof sequenceOrName === "string"
          ? byName.get(sequenceOrName)
          : sequenceOrName;
        if (!sequence?.valid) return null;
        return {
          kind: "motn",
          frame: clampFrame(sequence, frame),
          durationFrames: sequence.durationFrames,
          bones: MotnLoader.evaluateSequence(sequence, frame),
        };
      },
      evaluateVelocity() {
        return null;
      },
    };
  }

  throw new Error("Unsupported motion bank format.");
}
