import { execFileSync } from "node:child_process";
import path from "node:path";
import { createHash } from "node:crypto";
import { extractNativeAseqCallbackPresentation } from "./NativeAseqCallbackPresentation.mjs";
import { extractNativeAseqCallbackObjectPresentation } from "./NativeAseqCallbackObjectPresentation.mjs";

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

function filterUnsupportedGaze(nativeFunction) {
  return {
    ...nativeFunction,
    blocks: (nativeFunction.blocks || []).map(block => ({
      ...block,
      actions: (block.actions || []).filter(
        action => action.semanticId !== "resolved-object-face-record-request",
      ),
    })),
  };
}

/**
 * Unified callback presentation extractor that pulls hands (0x005e/0x0081/0x00eb),
 * facial expressions (0x0113), face controllers/blinks (0x0094), eye gaze (0x0099),
 * and optionally attached/animated objects (0x00e6/0x001b/0x00c9) in one pass.
 *
 * When `strictGaze` is false (default), an unsupported 0x0099 gaze pattern falls
 * back to extracting all other channels cleanly instead of discarding expressions
 * and hands.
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
  };
  let presentation;
  let gazeOmittedReason = null;
  try {
    presentation = extractNativeAseqCallbackPresentation(input);
  } catch (error) {
    if (strictGaze) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (!/gaze|ASEQ range|face-record-request/i.test(message)) throw error;
    gazeOmittedReason = message;
    presentation = extractNativeAseqCallbackPresentation({
      ...input,
      nativeFunction: filterUnsupportedGaze(nativeFunction),
    });
  }

  const actorSet = Array.isArray(actors) ? new Set(actors) : null;
  const keepActor = cue => !actorSet || actorSet.has(cue.actorTag);
  const keepFrame = cue => cue.frame === undefined || cue.frame < durationFrames;

  const result = {
    nativeHandPoseTables: presentation.nativeHandPoseTables,
    nativeHandPoseCues: presentation.nativeHandPoseCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeBodyHandPoseCues: presentation.nativeBodyHandPoseCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeHandComponentCues: presentation.nativeHandComponentCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeHandComponentLimitations: presentation.nativeHandComponentLimitations,
    nativeDetailedHandDefaults: presentation.nativeDetailedHandDefaults.filter(keepActor),
    nativeFaceClipCues: presentation.nativeFaceClipCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeFaceControllerCues: presentation.nativeFaceControllerCues.filter(c => keepActor(c) && keepFrame(c)),
    nativeFaceGazeCues: presentation.nativeFaceGazeCues.filter(c => keepActor(c) && keepFrame(c)),
    ...(gazeOmittedReason ? { gazeOmittedReason } : {}),
  };

  if (Array.isArray(objectTags) && objectTags.length > 0) {
    const objects = extractNativeAseqCallbackObjectPresentation({
      ...input,
      objectTags,
    });
    result.attachedObjectCues = objects.attachedObjectCues;
    result.nodeTransformCues = objects.nodeTransformCues;
  }

  return Object.freeze(result);
}
