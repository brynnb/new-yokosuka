import { NATIVE_HAND_BONE_COUNT } from "./NativeHandRig.js";

const DEGREES_TO_ANGLE_UNITS = 0x10000 / 360;
const RADIANS_TO_DEGREES = 180 / Math.PI;
const CHANNEL_COUNT = 3;
const CHANNEL_DESCRIPTOR_BYTES = 8;
const KEYFRAME_BYTES = 16;

function toBytes(input, label) {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError(`${label} must be binary data`);
}

function readAsciiCString(bytes, start, maxLength) {
  let end = start;
  const limit = Math.min(bytes.length, start + maxLength);
  while (end < limit && bytes[end] !== 0) end += 1;
  let result = "";
  for (let i = start; i < end; i += 1) {
    const code = bytes[i];
    if (code >= 0x20 && code <= 0x7e) result += String.fromCharCode(code);
  }
  return result;
}

function sampleHermiteKeyframes(keyframes, frame) {
  if (!keyframes || keyframes.length === 0) return null;
  if (keyframes.length === 1 || frame <= keyframes[0].frame) {
    return keyframes[0].value;
  }
  const last = keyframes[keyframes.length - 1];
  if (frame >= last.frame) return last.value;

  let low = 0;
  let high = keyframes.length - 1;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (keyframes[mid].frame <= frame) low = mid;
    else high = mid;
  }
  const prev = keyframes[low];
  const next = keyframes[low + 1];
  const span = next.frame - prev.frame;
  if (span <= 0) return next.value;
  const t = (frame - prev.frame) / span;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * prev.value
    + (t3 - 2 * t2 + t) * prev.outgoingTangent * span
    + (-2 * t3 + 3 * t2) * next.value
    + (t3 - t2) * next.incomingTangent * span
  );
}

/**
 * Parses a Shenmue HNDM (`HMOT_*.BIN`) archive containing keyframed 71-bone
 * hand animation clips indexed by inclusive `[minId, maxId]` motion selectors.
 */
export function parseNativeHandMotionArchive(input) {
  const bytes = toBytes(input, "native HNDM archive");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 8) {
    throw new Error("native HNDM archive is truncated");
  }
  const maxId = view.getUint16(0, true);
  const minId = view.getUint16(2, true);
  if (maxId < minId) {
    throw new Error(`native HNDM id range [${minId}, ${maxId}] is invalid`);
  }
  const clipCount = maxId - minId + 1;
  const headerEnd = 4 + clipCount * 4;
  if (headerEnd > view.byteLength) {
    throw new Error("native HNDM offset table is truncated");
  }

  const clipsById = new Map();
  const clips = [];
  for (let i = 0; i < clipCount; i += 1) {
    const id = minId + i;
    const baseOffset = view.getUint32(4 + i * 4, true);
    if (baseOffset === 0) continue;
    if (baseOffset + 40 > view.byteLength) {
      throw new Error(`native HNDM clip ${id} header is truncated`);
    }
    const name = readAsciiCString(bytes, baseOffset, 32);
    const durationFrames = view.getUint32(baseOffset + 32, true);
    const nodeCount = view.getUint32(baseOffset + 36, true);
    if (nodeCount !== NATIVE_HAND_BONE_COUNT) {
      throw new Error(
        `native HNDM clip ${id} (${name}) has ${nodeCount} nodes (expected ${NATIVE_HAND_BONE_COUNT})`,
      );
    }
    const tableStart = baseOffset + 40;
    const tableBytes = nodeCount * CHANNEL_COUNT * CHANNEL_DESCRIPTOR_BYTES;
    if (tableStart + tableBytes > view.byteLength) {
      throw new Error(`native HNDM clip ${id} (${name}) channel table is truncated`);
    }

    const channels = [];
    for (let nodeIndex = 0; nodeIndex < nodeCount; nodeIndex += 1) {
      for (let axis = 0; axis < CHANNEL_COUNT; axis += 1) {
        const descOffset = tableStart + (nodeIndex * CHANNEL_COUNT + axis) * CHANNEL_DESCRIPTOR_BYTES;
        const keyCount = view.getUint32(descOffset, true);
        const dataOffset = view.getUint32(descOffset + 4, true);
        if (keyCount === 0) continue;
        const keyStart = tableStart + dataOffset;
        if (keyStart + keyCount * KEYFRAME_BYTES > view.byteLength) {
          throw new Error(
            `native HNDM clip ${id} (${name}) node ${nodeIndex} axis ${axis} keyframes are truncated`,
          );
        }
        const keyframes = new Array(keyCount);
        for (let k = 0; k < keyCount; k += 1) {
          const ko = keyStart + k * KEYFRAME_BYTES;
          keyframes[k] = Object.freeze({
            frame: view.getUint32(ko, true),
            incomingTangent: view.getFloat32(ko + 4, true),
            outgoingTangent: view.getFloat32(ko + 8, true),
            value: view.getFloat32(ko + 12, true),
          });
        }
        channels.push(Object.freeze({
          nodeIndex,
          axis,
          keyframes: Object.freeze(keyframes),
        }));
      }
    }

    const clip = Object.freeze({
      id,
      name,
      durationFrames,
      nodeCount,
      channels: Object.freeze(channels),
    });
    clipsById.set(id, clip);
    clips.push(clip);
  }

  return Object.freeze({
    minId,
    maxId,
    clipCount,
    clips: Object.freeze(clips),
    clipsById,
  });
}

/**
 * Evaluates a parsed HNDM clip at `frame` into a 71x3 Int32Array of native
 * fixed-turn deltas relative to `rig.records[nodeIndex].baseValues`, suitable
 * for direct consumption by `buildNativeHandPalette` / `deformNativeHandVertices`.
 */
export function sampleNativeHandMotionPose(clip, rig, frame, target = null) {
  if (!clip || !Array.isArray(clip.channels)) {
    throw new TypeError("a parsed native HNDM clip is required");
  }
  if (rig?.boneCount !== NATIVE_HAND_BONE_COUNT || !Array.isArray(rig.records)) {
    throw new TypeError("a parsed native HAND rig is required");
  }
  const pose = target || new Int32Array(NATIVE_HAND_BONE_COUNT * 3);
  pose.fill(0);
  const clampedFrame = Math.max(
    0,
    Math.min(Math.max(0, (clip.durationFrames || 1) - 1), frame),
  );
  for (const channel of clip.channels) {
    const record = rig.records[channel.nodeIndex];
    if (!record) continue;
    const degrees = sampleHermiteKeyframes(channel.keyframes, clampedFrame);
    if (degrees === null) continue;
    const baseDegrees = record.boneId === 0
      ? 0
      : record.baseValues[channel.axis] * RADIANS_TO_DEGREES;
    const deltaUnits = Math.round((degrees - baseDegrees) * DEGREES_TO_ANGLE_UNITS);
    pose[record.boneId * 3 + channel.axis] = deltaUnits | 0;
  }
  return pose;
}
