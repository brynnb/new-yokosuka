#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";

import { parseAuthSequence } from "../../src/AuthSequence.js";
import { parseAuthStrings } from "../../src/AuthStrings.js";
import { parseShenmue2Pks } from "../../src/Shenmue2AuthContainer.js";
import { resolveShenmue2VoiceStream } from "../lib/Shenmue2VoiceSrf.mjs";
import { NATIVE_LIP_SYNC_FORMAT } from "../../src/NativeLipSync.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DEFAULT_DISC1_ROOT =
  process.env.SHENMUE2_DISC1_EXTRACTED_ROOT
  || "/mnt/data6tb/Projects/New Yokosuka/shenmue2-disc-data/shenmue2-disc1-extracted/data";
const DEFAULT_XBOX_ROOT =
  process.env.SHENMUE2_XBOX_EXTRACTED_ROOT
  || "/mnt/data6tb/Projects/New Yokosuka/shenmue2-disc-data/shenmue2-xbox-extracted/Shenmue II";
const DEFAULT_OUTPUT = path.join(
  REPO_ROOT,
  "tools/evidence/shenmue2-opening-dialogue.json",
);

export const OPENING_DIALOGUE_AREAS = Object.freeze([
  "OP02",
  "AR01",
  "AR02",
  "WS00",
  "WSY0",
  "WKA0",
  "WB01",
  "WTA0",
]);

const SCANNABLE_EXTENSIONS = new Set([".PKS", ".BIN", ".EV1", ".EV2", ".EV3"]);
const TICK_RATE = 30;

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function roundSeconds(value) {
  return Math.round(value * 1000) / 1000;
}

function isPrintableTag(tag) {
  return /^[\x20-\x7e]{4}$/.test(tag);
}

export function parseVoiceReference(reference) {
  if (typeof reference !== "string") return null;
  const normalized = reference.replaceAll("\\", "/").trim();
  const base = path.posix.basename(normalized, path.posix.extname(normalized)).toUpperCase();
  const match = normalized.match(/VOICE\/([^/]+)\/([^/.]+)/i);
  const streamId = match ? match[1].toUpperCase() : (base.length >= 4 ? base.slice(0, 4) : null);
  const voiceId = match ? match[2].toUpperCase() : base;
  if (!streamId || !voiceId) return null;
  const suffix = voiceId.startsWith(streamId)
    ? voiceId.slice(streamId.length)
    : voiceId;
  return Object.freeze({ streamId, voiceId, suffix });
}

function resolveDisc1Root(inputPath) {
  const resolved = path.resolve(inputPath);
  const candidate = fs.existsSync(path.join(resolved, "SCENE"))
    ? resolved
    : path.join(resolved, "data");
  if (!fs.existsSync(path.join(candidate, "SCENE/01/STREAM"))) {
    throw new Error(`Disc 1 data root does not contain SCENE/01/STREAM: ${inputPath}`);
  }
  return candidate;
}

function resolveXboxRoot(inputPath) {
  const resolved = path.resolve(inputPath);
  const candidate = fs.existsSync(path.join(resolved, "scene/01/stream"))
    ? resolved
    : path.join(resolved, "Shenmue II");
  if (!fs.existsSync(path.join(candidate, "scene/01/stream"))) {
    throw new Error(`Xbox data root does not contain scene/01/stream: ${inputPath}`);
  }
  return candidate;
}

function scanBufferForVoiceTracks(buffer, { area, sourcePath, archiveMember = null }) {
  const scenes = [];
  const marker = Buffer.from("TRCK", "ascii");
  let offset = 0;

  while ((offset = buffer.indexOf(marker, offset)) !== -1) {
    if (offset + 8 > buffer.length) break;
    const trckSize = buffer.readUInt32LE(offset + 4);
    if (trckSize < 16 || offset + trckSize > buffer.length) {
      offset += 4;
      continue;
    }

    const trckSlice = buffer.subarray(offset, offset + trckSize);
    let astr;
    let aseq;
    try {
      astr = parseAuthStrings(trckSlice);
      aseq = parseAuthSequence(trckSlice);
    } catch {
      offset += 4;
      continue;
    }

    const voices = [];
    for (const frame of aseq.frames) {
      for (const command of frame.commands) {
        if (command.name !== "voice") continue;
        const reference = astr.strings[command.stringIndex] ?? null;
        const parsedRef = parseVoiceReference(reference);
        voices.push({
          frame: frame.frame,
          atSeconds: roundSeconds(frame.frame / TICK_RATE),
          actorTag: command.actorTag || null,
          stringIndex: command.stringIndex,
          reference,
          streamId: parsedRef?.streamId ?? null,
          voiceId: parsedRef?.voiceId ?? null,
          suffix: parsedRef?.suffix ?? null,
          lipIndex: command.lipIndex ?? null,
          flags: command.flags ?? null,
          aseqDurationSeconds: typeof command.durationSeconds === "number"
            ? roundSeconds(command.durationSeconds)
            : null,
        });
      }
    }

    if (voices.length > 0) {
      const rawTag = offset >= 8
        ? buffer.subarray(offset - 8, offset - 4).toString("ascii")
        : null;
      const sceneTag = rawTag && isPrintableTag(rawTag) ? rawTag : null;
      scenes.push({
        area,
        sourcePath,
        archiveMember,
        sceneTag,
        durationFrames: aseq.durationFrames,
        durationSeconds: roundSeconds(aseq.durationFrames / TICK_RATE),
        voiceCount: voices.length,
        voices,
      });
    }

    offset += trckSize;
  }

  return scenes;
}

function scanAreaArchives(disc1Root, area) {
  const areaDir = path.join(disc1Root, "SCENE/01", area);
  if (!fs.existsSync(areaDir)) {
    throw new Error(`Missing Disc 1 area directory SCENE/01/${area}`);
  }
  const files = fs.readdirSync(areaDir).sort();
  const scenes = [];

  for (const filename of files) {
    const ext = path.extname(filename).toUpperCase();
    if (!SCANNABLE_EXTENSIONS.has(ext)) continue;
    const fullPath = path.join(areaDir, filename);
    if (!fs.statSync(fullPath).isFile()) continue;

    const sourcePath = `SCENE/01/${area}/${filename}`;
    const raw = fs.readFileSync(fullPath);

    if (ext === ".PKS") {
      try {
        const pks = parseShenmue2Pks(raw);
        for (const entry of pks.entries) {
          scenes.push(
            ...scanBufferForVoiceTracks(Buffer.from(entry.data), {
              area,
              sourcePath,
              archiveMember: entry.filename,
            }),
          );
        }
      } catch {
        const uncompressed = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b
          ? gunzipSync(raw)
          : raw;
        scenes.push(
          ...scanBufferForVoiceTracks(uncompressed, {
            area,
            sourcePath,
            archiveMember: null,
          }),
        );
      }
    } else {
      scenes.push(
        ...scanBufferForVoiceTracks(raw, {
          area,
          sourcePath,
          archiveMember: null,
        }),
      );
    }
  }

  return scenes;
}

function findStreamPair(directory, streamId) {
  const entries = fs.readdirSync(directory);
  const upperId = streamId.toUpperCase();
  const afsName = entries.find(name => name.toUpperCase() === `${upperId}.AFS`) || null;
  const idxName = entries.find(name => name.toUpperCase() === `${upperId}.IDX`) || null;
  if (!afsName || !idxName) return null;
  return { afsName, idxName };
}

function serializeStreamEntry(entry) {
  if (!entry) return { resolved: false };
  return {
    resolved: true,
    afsMemberIndex: entry.afsMemberIndex,
    afsMemberName: entry.afsMemberName,
    afsByteLength: entry.afsByteLength,
    afsSha256: sha256(entry.memberBytes),
    srfRecordIndex: entry.srfRecordIndex,
    srfByteOffset: entry.srfByteOffset,
    speakerId: entry.speakerId,
    sourceText: entry.sourceText,
    displayText: entry.displayText,
    ...(entry.extendedSourceText !== null
      ? {
          extendedSourceText: entry.extendedSourceText,
          extendedDisplayText: entry.extendedDisplayText,
        }
      : {}),
    audio: entry.audio,
    lipSync: entry.lipSync,
  };
}

export function extractShenmue2OpeningDialogue({
  disc1Root,
  xboxRoot,
  areas = OPENING_DIALOGUE_AREAS,
}) {
  const normalizedDisc1 = resolveDisc1Root(disc1Root);
  const normalizedXbox = resolveXboxRoot(xboxRoot);
  const dcStreamDir = path.join(normalizedDisc1, "SCENE/01/STREAM");
  const xboxStreamDir = path.join(normalizedXbox, "scene/01/stream");

  const scenes = [];
  for (const area of areas) {
    scenes.push(...scanAreaArchives(normalizedDisc1, area));
  }

  const streamIds = new Set();
  const voiceUsage = new Map();

  for (const scene of scenes) {
    for (const cue of scene.voices) {
      if (!cue.streamId || !cue.voiceId || !cue.suffix) continue;
      streamIds.add(cue.streamId);
      let usage = voiceUsage.get(cue.voiceId);
      if (!usage) {
        usage = {
          voiceId: cue.voiceId,
          streamId: cue.streamId,
          suffix: cue.suffix,
          references: new Set(),
          actorTags: new Set(),
          usedInScenes: [],
        };
        voiceUsage.set(cue.voiceId, usage);
      }
      if (cue.reference) usage.references.add(cue.reference);
      if (cue.actorTag) usage.actorTags.add(cue.actorTag);
      usage.usedInScenes.push({
        area: scene.area,
        sourcePath: scene.sourcePath,
        archiveMember: scene.archiveMember,
        sceneTag: scene.sceneTag,
        frame: cue.frame,
      });
    }
  }

  const dcResolvedStreams = new Map();
  const xboxResolvedStreams = new Map();
  const streams = [];

  for (const streamId of [...streamIds].sort()) {
    const dcPair = findStreamPair(dcStreamDir, streamId);
    let dcSummary = { available: false };
    if (dcPair) {
      const afsBytes = fs.readFileSync(path.join(dcStreamDir, dcPair.afsName));
      const idxBytes = fs.readFileSync(path.join(dcStreamDir, dcPair.idxName));
      const parsed = resolveShenmue2VoiceStream({
        afsBytes,
        idxBytes,
        label: `DC:${streamId}`,
      });
      dcResolvedStreams.set(streamId, parsed);
      dcSummary = {
        available: true,
        afsPath: `SCENE/01/STREAM/${dcPair.afsName}`,
        afsSha256: sha256(afsBytes),
        idxPath: `SCENE/01/STREAM/${dcPair.idxName}`,
        idxSha256: sha256(idxBytes),
        srfMemberName: parsed.srfMemberName,
        entryCount: parsed.entries.length,
        srfRecordCount: parsed.srfRecordCount,
      };
    }

    const xboxPair = findStreamPair(xboxStreamDir, streamId);
    let xboxSummary = { available: false };
    if (xboxPair) {
      const afsBytes = fs.readFileSync(path.join(xboxStreamDir, xboxPair.afsName));
      const idxBytes = fs.readFileSync(path.join(xboxStreamDir, xboxPair.idxName));
      const parsed = resolveShenmue2VoiceStream({
        afsBytes,
        idxBytes,
        label: `XBOX:${streamId}`,
      });
      xboxResolvedStreams.set(streamId, parsed);
      xboxSummary = {
        available: true,
        afsPath: `scene/01/stream/${xboxPair.afsName}`,
        afsSha256: sha256(afsBytes),
        idxPath: `scene/01/stream/${xboxPair.idxName}`,
        idxSha256: sha256(idxBytes),
        srfMemberName: parsed.srfMemberName,
        entryCount: parsed.entries.length,
        srfRecordCount: parsed.srfRecordCount,
        extendedTextCount: parsed.entries.filter(entry => entry.extendedDisplayText !== null).length,
      };
    }

    streams.push({
      streamId,
      dreamcast: dcSummary,
      xbox: xboxSummary,
    });
  }

  const voices = [];
  let dreamcastResolvedCount = 0;
  let dreamcastUnresolvedCount = 0;
  let xboxResolvedCount = 0;
  let xboxExtendedTextCount = 0;
  let subtitleParityCount = 0;

  for (const voiceId of [...voiceUsage.keys()].sort()) {
    const usage = voiceUsage.get(voiceId);
    const dcEntry = dcResolvedStreams.get(usage.streamId)?.entriesBySuffix.get(usage.suffix) || null;
    const xboxEntry = xboxResolvedStreams.get(usage.streamId)?.entriesBySuffix.get(usage.suffix) || null;

    if (dcEntry) dreamcastResolvedCount += 1;
    else dreamcastUnresolvedCount += 1;

    if (xboxEntry) {
      xboxResolvedCount += 1;
      if (xboxEntry.extendedDisplayText !== null) xboxExtendedTextCount += 1;
    }

    const subtitleMatchesDreamcast = Boolean(
      dcEntry
      && xboxEntry
      && dcEntry.displayText !== null
      && dcEntry.displayText === xboxEntry.displayText,
    );
    if (subtitleMatchesDreamcast) subtitleParityCount += 1;

    voices.push({
      voiceId: usage.voiceId,
      streamId: usage.streamId,
      suffix: usage.suffix,
      references: [...usage.references].sort(),
      actorTags: [...usage.actorTags].sort(),
      usedInScenes: usage.usedInScenes,
      dreamcast: serializeStreamEntry(dcEntry),
      xbox: {
        ...serializeStreamEntry(xboxEntry),
        subtitleMatchesDreamcast,
      },
    });
  }

  const totalCueInvocations = scenes.reduce((sum, scene) => sum + scene.voiceCount, 0);
  const archivesWithVoices = new Set(scenes.map(scene => scene.sourcePath));

  return {
    schema: "new-yokosuka-shenmue2-opening-dialogue-v1",
    generatedBy: "tools/audio/extract_shenmue2_opening_dialogue.mjs",
    lipSyncFormat: NATIVE_LIP_SYNC_FORMAT,
    areas: [...areas],
    summary: {
      areaCount: areas.length,
      archiveCountWithVoices: archivesWithVoices.size,
      sceneCount: scenes.length,
      streamCount: streams.length,
      totalCueInvocations,
      uniqueVoiceCount: voices.length,
      dreamcastResolvedCount,
      dreamcastUnresolvedCount,
      xboxResolvedCount,
      xboxExtendedTextCount,
      subtitleParityCount,
    },
    streams,
    scenes,
    voices,
  };
}

function parseCliArgs(argv) {
  let disc1Root = DEFAULT_DISC1_ROOT;
  let xboxRoot = DEFAULT_XBOX_ROOT;
  let outputPath = DEFAULT_OUTPUT;
  let checkOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--disc1-root" && argv[i + 1]) {
      disc1Root = argv[++i];
    } else if (arg === "--xbox-root" && argv[i + 1]) {
      xboxRoot = argv[++i];
    } else if (arg === "--output" && argv[i + 1]) {
      outputPath = path.resolve(argv[++i]);
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/audio/extract_shenmue2_opening_dialogue.mjs [--disc1-root <dir>] [--xbox-root <dir>] [--output <json>] [--check]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { disc1Root, xboxRoot, outputPath, checkOnly };
}

function assertPortableJson(serialized) {
  if (/\/home\/|\/mnt\//i.test(serialized)) {
    throw new Error("Generated evidence JSON must not contain local /home/ or /mnt/ paths.");
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { disc1Root, xboxRoot, outputPath, checkOnly } = parseCliArgs(process.argv.slice(2));
  const evidence = extractShenmue2OpeningDialogue({ disc1Root, xboxRoot });
  const serialized = `${JSON.stringify(evidence, null, 2)}\n`;
  assertPortableJson(serialized);

  if (checkOnly) {
    const existing = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf8") : null;
    if (existing !== serialized) {
      throw new Error(`Evidence file is out of date: ${outputPath}`);
    }
    console.log("OK: opening dialogue evidence matches regenerated output.");
  } else {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, serialized, "utf8");
    console.log(
      `Wrote ${path.relative(REPO_ROOT, outputPath)} (${evidence.summary.sceneCount} scenes, ${evidence.summary.uniqueVoiceCount} unique voices across ${evidence.summary.streamCount} streams; DC resolved ${evidence.summary.dreamcastResolvedCount}/${evidence.summary.uniqueVoiceCount}, Xbox resolved ${evidence.summary.xboxResolvedCount}/${evidence.summary.uniqueVoiceCount}).`,
    );
  }
}
