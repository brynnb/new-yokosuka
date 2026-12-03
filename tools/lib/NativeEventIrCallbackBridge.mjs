import { execFileSync } from "node:child_process";
import path from "node:path";
import { createHash } from "node:crypto";
import { extractNativeAseqCallbackPresentation } from "./NativeAseqCallbackPresentation.mjs";
import { extractNativeAseqCallbackObjectPresentation } from "./NativeAseqCallbackObjectPresentation.mjs";
import {
  isNativeAseqTerminalCall,
  nativeAseqCallbackFrame,
  nativeAseqGoverningActivityFrame,
} from "./NativeAseqScriptOwnership.mjs";

const DEFAULT_IR_PATH = path.resolve(
  import.meta.dirname,
  "../../.disc-work/dialogue/native-event-ir.json",
);
const mapCache = new Map();

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function normalizeFunctionId(value) {
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return `0x${value.toString(16)}`;
  }
  const text = String(value || "").trim().toLowerCase();
  return text.startsWith("0x") ? text : `0x${Number(text).toString(16)}`;
}

function loadNativeEventIrMap(irPath, disc, areaCode) {
  const resolved = path.resolve(irPath);
  const key = `${resolved}:${disc}:${areaCode}`;
  if (mapCache.has(key)) return mapCache.get(key);
  // native-event-ir.json exceeds Node's 512 MiB V8 string limit, so slice out
  // just the requested (disc, area) map entry via Python.
  const raw = execFileSync(
    process.env.PYTHON || "python3",
    [
      "-c",
      `import json, sys
data = json.load(open(sys.argv[1], "r", encoding="utf-8"))
disc, area = int(sys.argv[2]), sys.argv[3].upper()
match = next((m for m in data.get("maps", []) if m.get("disc") == disc and str(m.get("area", "")).upper() == area), None)
sys.stdout.write(json.dumps(match))`,
      resolved,
      String(disc),
      areaCode,
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const parsed = JSON.parse(raw);
  mapCache.set(key, parsed);
  return parsed;
}

/**
 * Load a decoded room-script callback function and its sibling map functions
 * directly from `.disc-work/dialogue/native-event-ir.json` instead of requiring
 * a separate per-scene `*-callback-ir.json` extract.
 */
export function loadNativeEventIrCallback({
  irPath = DEFAULT_IR_PATH,
  disc,
  area,
  functionId,
  mapinfoBytes = null,
} = {}) {
  const areaCode = String(area || "").toUpperCase();
  const map = loadNativeEventIrMap(irPath, disc, areaCode);
  if (!map) {
    throw new Error(`native-event-ir has no map entry for disc ${disc} area ${areaCode}`);
  }
  if (mapinfoBytes && map.mapinfoSha256 && sha256Hex(mapinfoBytes) !== map.mapinfoSha256) {
    throw new Error(`MAPINFO.BIN SHA-256 mismatch for disc ${disc} area ${areaCode}`);
  }
  const normalizedId = normalizeFunctionId(functionId);
  const functions = map.functions || [];
  const nativeFunction = functions.find(fn => normalizeFunctionId(fn.id) === normalizedId);
  if (!nativeFunction) {
    throw new Error(
      `native-event-ir disc ${disc} area ${areaCode} has no function ${normalizedId}`,
    );
  }
  return Object.freeze({
    map,
    nativeFunction,
    supportingFunctions: functions.filter(fn => fn !== nativeFunction),
    functions,
  });
}

function float32FromWord(word) {
  const buf = Buffer.allocUnsafe(4);
  buf.writeUInt32LE(word >>> 0, 0);
  return buf.readFloatLE(0);
}

function tryResolveCallbackFrame(bytes, callbackFunction, nativeFunction, action, functions) {
  const callOffset = Number.parseInt(action.callFileOffset, 16);
  try {
    return nativeAseqGoverningActivityFrame(bytes, callbackFunction, callOffset);
  } catch {
    try {
      return nativeAseqCallbackFrame(bytes, callbackFunction, nativeFunction, action, functions);
    } catch {
      return null;
    }
  }
}

function constantInt(arg) {
  return arg?.kind === "constant" && Number.isInteger(arg.value) ? arg.value : null;
}

function constantByte(arg) {
  const value = constantInt(arg);
  return value !== null && value >= 0 && value <= 0xff ? value : null;
}

export function extractNativeAseqCallbackFaceParameterCues({
  bytes,
  callbackFunction,
  nativeFunction,
  functions = [],
  activitySlot = 0,
  durationFrames,
} = {}) {
  const cues = [];
  for (const block of nativeFunction?.blocks || []) {
    for (const action of block.actions || []) {
      if (action.semanticId !== "resolved-object-face-record-parameter-write") continue;
      if (isNativeAseqTerminalCall(nativeFunction, action.callFileOffset)) continue;
      const actorTag = action.arguments?.[0]?.ascii;
      const poseGroup = constantInt(action.arguments?.[2]);
      const rawDuration = constantInt(action.arguments?.[3]);
      if (!actorTag || poseGroup === null || poseGroup < 0 || rawDuration === null) continue;
      const signedDuration = (rawDuration << 16) >> 16;
      const durationNativeTicks = Math.max(1, signedDuration);
      const frame = tryResolveCallbackFrame(bytes, callbackFunction, nativeFunction, action, functions);
      if (frame === null || frame < 0 || (Number.isInteger(durationFrames) && frame >= durationFrames)) continue;
      cues.push(Object.freeze({
        activitySlot,
        frame,
        actorTag,
        poseGroup,
        durationNativeTicks,
        callFileOffset: action.callFileOffset,
      }));
    }
  }
  cues.sort((a, b) => a.frame - b.frame);
  return Object.freeze(cues);
}

export function extractNativeAseqCallbackSoundCommandCues({
  bytes,
  callbackFunction,
  nativeFunction,
  functions = [],
  activitySlot = 0,
  durationFrames,
} = {}) {
  const cues = [];
  for (const block of nativeFunction?.blocks || []) {
    for (const action of block.actions || []) {
      if (action.semanticId !== "sound-command-dispatch") continue;
      if (isNativeAseqTerminalCall(nativeFunction, action.callFileOffset)) continue;
      const commandWord = constantInt(action.arguments?.[0]);
      const bank = constantInt(action.arguments?.[1]);
      if (commandWord === null || commandWord <= 0) continue;
      const frame = tryResolveCallbackFrame(bytes, callbackFunction, nativeFunction, action, functions);
      if (frame === null || frame < 0 || (Number.isInteger(durationFrames) && frame >= durationFrames)) continue;
      cues.push(Object.freeze({
        activitySlot,
        frame,
        commandWord,
        ...(bank !== null ? { bank } : {}),
        callFileOffset: action.callFileOffset,
      }));
    }
  }
  cues.sort((a, b) => a.frame - b.frame);
  return Object.freeze(cues);
}

export function extractNativeAseqCallbackScreenFadeCues({
  bytes,
  callbackFunction,
  nativeFunction,
  functions = [],
  activitySlot = 0,
  durationFrames,
} = {}) {
  const cues = [];
  for (const block of nativeFunction?.blocks || []) {
    for (const action of block.actions || []) {
      if (action.semanticId !== "scene-eight-channel-transition-write") continue;
      if (isNativeAseqTerminalCall(nativeFunction, action.callFileOffset)) continue;
      const args = action.arguments || [];
      if (args.length < 9) continue;
      const durationNativeTicks = constantInt(args[0]);
      const start = [args[1], args[2], args[3], args[4]].map(constantByte);
      const end = [args[5], args[6], args[7], args[8]].map(constantByte);
      if (
        durationNativeTicks === null
        || durationNativeTicks < 0
        || start.some(v => v === null)
        || end.some(v => v === null)
      ) continue;
      const frame = tryResolveCallbackFrame(bytes, callbackFunction, nativeFunction, action, functions);
      if (frame === null || frame < 0 || (Number.isInteger(durationFrames) && frame >= durationFrames)) continue;
      cues.push(Object.freeze({
        activitySlot,
        frame,
        durationNativeTicks,
        endpoints: Object.freeze([Object.freeze(start), Object.freeze(end)]),
        callFileOffset: action.callFileOffset,
      }));
    }
  }
  cues.sort((a, b) => a.frame - b.frame);
  return Object.freeze(cues);
}

export function extractNativeAseqCallbackMapLayerCues({
  bytes,
  callbackFunction,
  nativeFunction,
  functions = [],
  activitySlot = 0,
  durationFrames,
} = {}) {
  const cues = [];
  for (const block of nativeFunction?.blocks || []) {
    for (const action of block.actions || []) {
      if (action.semanticId !== "numbered-map-layer-state") continue;
      if (isNativeAseqTerminalCall(nativeFunction, action.callFileOffset)) continue;
      const layer = constantInt(action.arguments?.[0]);
      const value = constantInt(action.arguments?.[1]);
      if (layer === null || value === null || layer < 0) continue;
      const frame = tryResolveCallbackFrame(bytes, callbackFunction, nativeFunction, action, functions);
      if (frame === null || frame < 0 || (Number.isInteger(durationFrames) && frame >= durationFrames)) continue;
      cues.push(Object.freeze({
        activitySlot,
        frame,
        layer,
        value,
        callFileOffset: action.callFileOffset,
      }));
    }
  }
  cues.sort((a, b) => a.frame - b.frame);
  return Object.freeze(cues);
}

export function extractNativeAseqCallbackHandMotionCues({
  bytes,
  callbackFunction,
  nativeFunction,
  functions = [],
  activitySlot = 0,
  durationFrames,
} = {}) {
  const cues = [];
  for (const block of nativeFunction?.blocks || []) {
    for (const action of block.actions || []) {
      if (action.semanticId !== "resolved-object-hndl-hndr-motion-request") continue;
      if (isNativeAseqTerminalCall(nativeFunction, action.callFileOffset)) continue;
      const actorTag = action.arguments?.[0]?.ascii;
      const sideCode = constantInt(action.arguments?.[1]);
      const motionSelector = constantInt(action.arguments?.[2]);
      if (!actorTag || (sideCode !== 0 && sideCode !== 1) || motionSelector === null) continue;
      const frame = tryResolveCallbackFrame(bytes, callbackFunction, nativeFunction, action, functions);
      if (frame === null || frame < 0 || (Number.isInteger(durationFrames) && frame >= durationFrames)) continue;
      const startFrame = constantInt(action.arguments?.[3]) ?? 0;
      const endFrame = constantInt(action.arguments?.[4]) ?? 0;
      const speedWord = constantInt(action.arguments?.[7]);
      const speed = speedWord !== null ? (float32FromWord(speedWord) || 1) : 1;
      cues.push(Object.freeze({
        activitySlot,
        frame,
        actorTag,
        side: sideCode === 0 ? "left" : "right",
        motionSelector,
        startFrame,
        endFrame,
        speed,
        callFileOffset: action.callFileOffset,
      }));
    }
  }
  cues.sort((a, b) => a.frame - b.frame);
  return Object.freeze(cues);
}

export function extractNativeAseqCallbackNodeMotionCues({
  bytes,
  callbackFunction,
  nativeFunction,
  functions = [],
  activitySlot = 0,
  durationFrames,
  objectTag = null,
} = {}) {
  const byTagFrame = new Map();
  for (const block of nativeFunction?.blocks || []) {
    for (const action of block.actions || []) {
      if (action.semanticId !== "resolved-object-tmnm-parameter-write") continue;
      const tag = action.arguments?.[0]?.ascii;
      if (!tag || (objectTag && tag !== objectTag)) continue;
      const frame = tryResolveCallbackFrame(bytes, callbackFunction, nativeFunction, action, functions);
      if (frame === null || frame < 0 || (Number.isInteger(durationFrames) && frame >= durationFrames)) continue;
      const key = `${tag}:${frame}`;
      const entry = byTagFrame.get(key) || {
        activitySlot,
        frame,
        objectTag: tag,
        resourceId: 0,
        startFrame: 0,
        endFrame: 32767,
        speed: 1,
        hold: false,
        callFileOffsets: [],
      };
      const resourceId = constantInt(action.arguments?.[1]) ?? 0;
      if (resourceId >= 4096) entry.resourceId = resourceId;
      const start = float32FromWord(constantInt(action.arguments?.[2]) ?? 0);
      const end = float32FromWord(constantInt(action.arguments?.[3]) ?? 0);
      const cur = float32FromWord(constantInt(action.arguments?.[4]) ?? 0);
      const speed = float32FromWord(constantInt(action.arguments?.[5]) ?? 0);
      const mode = constantInt(action.arguments?.[6]) ?? 0xffffffff;
      if (start >= 0) entry.startFrame = start;
      if (end >= 0 && end < 32767) entry.endFrame = end;
      if (cur >= 0) entry.startFrame = cur;
      if (speed >= 0 && speed < 32767) entry.speed = speed;
      if (mode === 4) entry.hold = true;
      else if (mode === 0) entry.hold = false;
      entry.callFileOffsets.push(action.callFileOffset);
      byTagFrame.set(key, entry);
    }
  }
  return Object.freeze(
    [...byTagFrame.values()]
      .filter(c => c.resourceId >= 4096)
      .sort((a, b) => a.frame - b.frame)
      .map(c => Object.freeze({ ...c, callFileOffsets: Object.freeze(c.callFileOffsets) })),
  );
}

/**
 * Unified callback presentation extractor that pulls hands (0x005e/0x0081/0x00eb/0x00e7),
 * facial expressions (0x0113), face controllers/blinks (0x0094), eye gaze (0x0099),
 * head look-points (0x002c), screen fades (0x002e), map layers (0x0098),
 * articulated node motion (0x00ec), and attached/animated objects (0x00e6/0x001b/0x00c9).
 *
 * When `strictGaze` is false (default), unsupported 0x0099 gaze calls are omitted
 * individually while keeping all valid gaze cues and other channels in the callback.
 */
export function extractUnifiedNativeAseqCallbackCues({
  bytes,
  callbackFunction,
  nativeFunction,
  functions = [],
  activitySlot,
  durationFrames,
  actors = null,
  objectTags = null,
  strictGaze = false,
  strictLookPoint = false,
} = {}) {
  const input = {
    bytes,
    callbackFunction,
    nativeFunction,
    functions,
    activitySlot,
    // Callbacks commonly reset FACE to neutral at frame === durationFrames;
    // allow that boundary during extraction and filter < durationFrames below.
    durationFrames: durationFrames + 1,
    allowUnsupportedGaze: !strictGaze,
  };
  const presentation = extractNativeAseqCallbackPresentation(input);
  const gazeOmittedReason = presentation.omittedGazeReasons?.length
    ? presentation.omittedGazeReasons.join("; ")
    : null;

  const actorSet = Array.isArray(actors) ? new Set(actors) : null;
  const keepActor = cue => !actorSet || actorSet.has(cue.actorTag);
  const keepFrame = cue => cue.frame === undefined || cue.frame < durationFrames;

  const faceRecordParamCues = extractNativeAseqCallbackFaceParameterCues({
    bytes, callbackFunction, nativeFunction, functions, activitySlot, durationFrames,
  }).filter(c => keepActor(c) && keepFrame(c));
  const soundCommandCues = extractNativeAseqCallbackSoundCommandCues({
    bytes, callbackFunction, nativeFunction, functions, activitySlot, durationFrames,
  });
  const handMotionCues = extractNativeAseqCallbackHandMotionCues({
    bytes, callbackFunction, nativeFunction, functions, activitySlot, durationFrames,
  }).filter(c => keepActor(c) && keepFrame(c));
  const screenFadeCues = extractNativeAseqCallbackScreenFadeCues({
    bytes, callbackFunction, nativeFunction, functions, activitySlot, durationFrames,
  });
  const mapLayerCues = extractNativeAseqCallbackMapLayerCues({
    bytes, callbackFunction, nativeFunction, functions, activitySlot, durationFrames,
  });
  const nodeMotionCues = extractNativeAseqCallbackNodeMotionCues({
    bytes, callbackFunction, nativeFunction, functions, activitySlot, durationFrames,
  });

  const result = {
    nativeHandPoseTables: presentation.nativeHandPoseTables,
    nativeHandPoseCues: presentation.nativeHandPoseCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeBodyHandPoseCues: presentation.nativeBodyHandPoseCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeHandComponentCues: presentation.nativeHandComponentCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeHandComponentLimitations: presentation.nativeHandComponentLimitations,
    nativeHandCleanupHelpers: presentation.nativeHandCleanupHelpers || [],
    nativeDetailedHandDefaults: presentation.nativeDetailedHandDefaults.filter(keepActor),
    nativeFaceClipCues: presentation.nativeFaceClipCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeFaceControllerCues: presentation.nativeFaceControllerCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeFaceGazeCues: presentation.nativeFaceGazeCues.filter(c => keepActor(c) && keepFrame(c)),
    ...(faceRecordParamCues.length ? { nativeFaceRecordParamCues: faceRecordParamCues } : {}),
    ...(soundCommandCues.length ? { nativeSoundCommandCues: soundCommandCues } : {}),
    ...(handMotionCues.length ? { nativeHandMotionCues: handMotionCues } : {}),
    ...(screenFadeCues.length ? { nativeScreenFadeCues: screenFadeCues } : {}),
    ...(mapLayerCues.length ? { nativeMapLayerCues: mapLayerCues } : {}),
    ...(nodeMotionCues.length ? { nativeNodeMotionCues: nodeMotionCues } : {}),
    ...(gazeOmittedReason ? { gazeOmittedReason } : {}),
  };

  if (Array.isArray(objectTags) && objectTags.length > 0) {
    const objects = extractNativeAseqCallbackObjectPresentation({
      ...input,
      objectTags,
    });
    result.attachedObjectCues = objects.attachedObjectCues;
    result.nodeTransformCues = objects.nodeTransformCues;
    const lkpt = (objects.nativeActorLookPointCues || []).filter(c => keepActor(c) && keepFrame(c));
    if (lkpt.length) result.nativeActorLookPointCues = lkpt;
  } else {
    // Also extract LKPT (0x002c) even when no prop objectTags are requested.
    try {
      const objects = extractNativeAseqCallbackObjectPresentation({
        ...input,
        objectTags: [],
      });
      const lkpt = (objects.nativeActorLookPointCues || []).filter(c => keepActor(c) && keepFrame(c));
      if (lkpt.length) result.nativeActorLookPointCues = lkpt;
    } catch (error) {
      if (strictLookPoint) throw error;
    }
  }

  return Object.freeze(result);
}
