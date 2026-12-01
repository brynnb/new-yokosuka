#!/usr/bin/env node
// Enriches packaged ASEQ activity manifests with proven callback cues extracted
// from tools/evidence/*-callback-ir.json via NativeEventIrCallbackBridge.mjs:
//   - 0x0075 nativeFaceRecordParamCues
//   - 0x002e nativeScreenFadeCues
//   - 0x0098 nativeMapLayerCues
//   - 0x00e7 nativeHandMotionCues
//   - 0x00ec nativeNodeMotionCues
//
// Only merges newly discovered cues into manifests whose activities match the
// callback's (disc, area, primaryPointer/callback) and actor set, preserving
// all existing hand-authored or builder-emitted cues untouched.

import fs from "node:fs";
import path from "node:path";
import {
  extractNativeAseqCallbackFaceParameterCues,
  extractNativeAseqCallbackHandMotionCues,
  extractNativeAseqCallbackMapLayerCues,
  extractNativeAseqCallbackNodeMotionCues,
  extractNativeAseqCallbackScreenFadeCues,
} from "../lib/NativeEventIrCallbackBridge.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DRY_RUN = process.argv.includes("--dry-run");

const DISC_ROOTS = {
  1: path.join(REPO_ROOT, "extracted_files/data/SCENE/01"),
  2: path.join(REPO_ROOT, "extracted_disc2_v2/data/SCENE/02"),
  3: path.join(REPO_ROOT, "extracted_disc3_v2/data/SCENE/03"),
};

function walkManifests(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkManifests(full, out);
    else if (entry.name === "manifest.json") {
      const text = fs.readFileSync(full, "utf8");
      if (text.includes("new-yokosuka-aseq-activity-pack-v1")) {
        out.push({ path: full, data: JSON.parse(text) });
      }
    }
  }
  return out;
}

function manifestDiscAndArea(manifest) {
  const src = manifest.source || {};
  const disc = src.disc ?? null;
  let area = null;
  for (const candidate of [
    src.archivePath || "",
    ...(src.members || []).map(m => m.path || ""),
  ]) {
    const match = candidate.match(/SCENE\/0[123]\/([A-Z0-9_]{4})\//);
    if (match) {
      area = match[1];
      break;
    }
  }
  return { disc, area };
}

function mergeByCallOffset(existing = [], incoming = []) {
  if (!incoming.length) return existing;
  const seen = new Set(existing.map(c => c.callFileOffset || JSON.stringify(c)));
  const merged = [...existing];
  for (const cue of incoming) {
    const key = cue.callFileOffset || JSON.stringify(cue);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(cue);
  }
  merged.sort((a, b) => (a.frame ?? 0) - (b.frame ?? 0));
  return merged;
}

// 1. Load all callback-ir.json files and map each to its target manifest(s)
//    by scanning tools/cutscenes/build_*.mjs references and callFileOffset overlap.
const evidenceDir = path.join(REPO_ROOT, "tools/evidence");
const cbFiles = fs.readdirSync(evidenceDir).filter(f => f.endsWith("-callback-ir.json")).sort();
const callbacksByFile = new Map();
const callbacksByKey = new Map();
const mapBytesCache = new Map();

for (const filename of cbFiles) {
  const cb = JSON.parse(fs.readFileSync(path.join(evidenceDir, filename), "utf8"));
  const disc = cb.source?.disc;
  const area = cb.source?.area;
  const fnId = cb.function?.id?.toLowerCase();
  if (!disc || !area || !fnId) continue;
  const mapPath = path.join(DISC_ROOTS[disc] || "", area, "MAPINFO.BIN");
  if (!fs.existsSync(mapPath)) continue;
  if (!mapBytesCache.has(mapPath)) {
    mapBytesCache.set(mapPath, fs.readFileSync(mapPath));
  }
  const callOffsets = new Set();
  for (const block of cb.function?.blocks || []) {
    for (const action of block.actions || []) {
      if (action.callFileOffset) callOffsets.add(action.callFileOffset.toLowerCase());
    }
  }
  const record = {
    filename,
    disc,
    area,
    fnId,
    cb,
    bytes: mapBytesCache.get(mapPath),
    callOffsets,
  };
  callbacksByFile.set(filename, record);
  callbacksByKey.set(`${disc}:${area}:${fnId}`, record);
}

// 2. Scan manifests and enrich any activity whose callback matches by hex or callFileOffset overlap.
const manifests = walkManifests(path.join(REPO_ROOT, "play/assets"));
let updatedManifests = 0;
const addedCounts = {
  nativeFaceRecordParamCues: 0,
  nativeScreenFadeCues: 0,
  nativeMapLayerCues: 0,
  nativeHandMotionCues: 0,
};

for (const entry of manifests) {
  const { disc, area } = manifestDiscAndArea(entry.data);
  if (!disc || !area) continue;
  const nbHexes = new Set(
    (JSON.stringify(entry.data.nativeBinding || {}).match(/0x[0-9a-f]{3,6}/gi) || [])
      .map(s => s.toLowerCase()),
  );
  let dirty = false;

  for (const activity of entry.data.activities || []) {
    const candidateHexes = new Set(nbHexes);
    if (activity.primaryPointer) {
      const hex = typeof activity.primaryPointer === "number"
        ? `0x${activity.primaryPointer.toString(16)}`
        : String(activity.primaryPointer).toLowerCase();
      candidateHexes.add(hex);
    }
    let matched = null;
    for (const hex of candidateHexes) {
      const hit = callbacksByKey.get(`${disc}:${area}:${hex}`);
      if (hit) {
        matched = hit;
        break;
      }
    }
    if (!matched) {
      // Fall back to matching exact callFileOffsets already extracted into this activity.
      const existingOffsets = new Set(
        (JSON.stringify(activity).match(/"callFileOffset"\s*:\s*"(0x[0-9a-f]+)"/gi) || [])
          .map(s => s.match(/0x[0-9a-f]+/i)[0].toLowerCase()),
      );
      if (existingOffsets.size > 0) {
        let bestOverlap = 0;
        for (const candidate of callbacksByFile.values()) {
          if (candidate.disc !== disc || candidate.area !== area) continue;
          let overlap = 0;
          for (const off of existingOffsets) {
            if (candidate.callOffsets.has(off)) overlap++;
          }
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            matched = candidate;
          }
        }
      }
    }
    if (!matched) continue;

    const input = {
      bytes: matched.bytes,
      callbackFunction: Number.parseInt(matched.cb.function.id, 16),
      nativeFunction: matched.cb.function,
      functions: matched.cb.supportingFunctions || [],
      activitySlot: activity.slot ?? 0,
      durationFrames: activity.durationFrames,
    };
    const actorSet = new Set(activity.actors || []);

    const faceParams = extractNativeAseqCallbackFaceParameterCues(input)
      .filter(c => actorSet.has(c.actorTag));
    const fades = extractNativeAseqCallbackScreenFadeCues(input);
    const layers = extractNativeAseqCallbackMapLayerCues(input);
    const handMotions = extractNativeAseqCallbackHandMotionCues(input)
      .filter(c => actorSet.has(c.actorTag) && entry.data.handMotionArchives?.[c.actorTag]);

    for (const [field, incoming] of [
      ["nativeFaceRecordParamCues", faceParams],
      ["nativeScreenFadeCues", fades],
      ["nativeMapLayerCues", layers],
      ["nativeHandMotionCues", handMotions],
    ]) {
      if (!incoming.length) continue;
      const before = activity[field]?.length || 0;
      const merged = mergeByCallOffset(activity[field] || [], incoming);
      if (merged.length > before) {
        activity[field] = merged;
        addedCounts[field] += merged.length - before;
        dirty = true;
      }
    }
  }

  if (dirty) {
    updatedManifests++;
    if (!DRY_RUN) {
      fs.writeFileSync(entry.path, `${JSON.stringify(entry.data, null, 2)}\n`);
    }
    console.log(`${DRY_RUN ? "[dry-run] " : ""}Updated ${path.relative(REPO_ROOT, entry.path)}`);
  }
}

console.log("Summary:", { scannedManifests: manifests.length, callbackIrFiles: callbacksByKey.size, updatedManifests, addedCounts });
