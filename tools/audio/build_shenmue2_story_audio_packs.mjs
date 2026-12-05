#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { parseAuthSequence } from "../../src/AuthSequence.js";
import { parseAuthStrings } from "../../src/AuthStrings.js";
import { parseShenmue2Pks } from "../../src/Shenmue2AuthContainer.js";
import { NativeAseqAudioCatalog } from "../../play/events/NativeAseqAudioCatalog.js";
import { parseDTPK, translateDTPKRate } from "../lib/dtpk.mjs";
import { resolveShenmue2VoiceStream } from "../lib/Shenmue2VoiceSrf.mjs";
import { parseVoiceReference } from "./extract_shenmue2_opening_dialogue.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const GENERATED_BY = "tools/audio/build_shenmue2_story_audio_packs.mjs";
const OPENING_DIALOGUE_EVIDENCE = "tools/evidence/shenmue2-opening-dialogue.json";

const DEFAULT_DISC1_ROOT =
  process.env.SHENMUE2_DISC1_EXTRACTED_ROOT
  || "/mnt/data6tb/Projects/New Yokosuka/shenmue2-disc-data/shenmue2-disc1-extracted/data";
const DEFAULT_XBOX_ROOT =
  process.env.SHENMUE2_XBOX_EXTRACTED_ROOT
  || "/mnt/data6tb/Projects/New Yokosuka/shenmue2-disc-data/shenmue2-xbox-extracted/Shenmue II";
const FFMPEG_BIN = process.env.FFMPEG_BIN || "/usr/bin/ffmpeg";
const PYTHON_BIN = process.env.DTPK_PYTHON || "python3";
const DTPK_DUMP =
  process.env.DTPK_DUMP
  || path.join(REPO_ROOT, ".disc-work/pool-audio/dtpkdump/DTPKDump.py");

export const SHENMUE2_STORY_PACKS = Object.freeze([
  "opening-arrival",
  "bag-theft",
  "wong-chase",
  "guest-house",
  "yan-tin",
  "man-mo-temple",
  "da-yuan",
  "wude-jianmin",
  "wude-zhangyu",
  "wude-zhoushan",
  "wude-guixiang",
  "man-mo-chores",
  "da-yuan-ending",
  "chawan-sign",
  "airing-books",
  "man-mo-bistro",
  "beverly-hills-wharf",
  "ren-of-the-heavens",
  "kowloon-arrival",
  "kowloon-rens-hideout",
  "kowloon-yuans-room",
  "kowloon-yuanda-zhu",
  "kowloon-yellow-head-rooftop",
  "guilin-langhuishan",
  "guilin-path-to-bailu",
  "guilin-shenhuas-house",
]);

function resolveDiscRoot(discRootInput, disc = 1) {
  const sceneSubdir = `SCENE/0${disc}`;
  const envOverride = process.env[`SHENMUE2_DISC${disc}_EXTRACTED_ROOT`];
  const candidates = [];
  if (discRootInput) {
    candidates.push(discRootInput);
    candidates.push(path.join(discRootInput, "data"));
    candidates.push(path.join(discRootInput, `shenmue2-disc${disc}-extracted/data`));
    const sibling = discRootInput.replace(/shenmue2-disc[1-4]-extracted/i, `shenmue2-disc${disc}-extracted`);
    if (sibling !== discRootInput) {
      candidates.push(sibling);
      candidates.push(path.join(sibling, "data"));
    }
  }
  if (envOverride) {
    candidates.push(envOverride);
    candidates.push(path.join(envOverride, "data"));
  }
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(path.join(candidate, sceneSubdir))) {
      return candidate;
    }
  }
  throw new Error(
    `Missing Disc ${disc} data root containing ${sceneSubdir}. Set SHENMUE2_DISC${disc}_EXTRACTED_ROOT or pass disc1Root.`,
  );
}

const MPEG2_L2_BITRATES = Object.freeze([
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
]);
const MPEG2_SAMPLE_RATES = Object.freeze([22050, 24000, 16000, 0]);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function commandHex(word) {
  return [0, 8, 16, 24]
    .map(shift => ((word >>> shift) & 0xff).toString(16).padStart(2, "0"))
    .join("");
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(
      `${path.basename(command)} failed (${result.status}): ${result.stderr || result.stdout}`,
    );
  }
  return result;
}

function wavInfo(bytes, label) {
  if (
    bytes.length < 44
    || bytes.subarray(0, 4).toString("ascii") !== "RIFF"
    || bytes.subarray(8, 12).toString("ascii") !== "WAVE"
  ) {
    throw new Error(`${label} is not a valid WAV file`);
  }
  return {
    byteLength: bytes.length,
    sha256: sha256(bytes),
  };
}

/** Convert a CRI AHX stream (variable-length MPEG-2 Layer II frames) into standard padded MP2. */
function ahxToStandardMp2(ahxBytes, label) {
  const buf = Buffer.isBuffer(ahxBytes) ? ahxBytes : Buffer.from(ahxBytes);
  if (buf.length < 20 || buf.readUInt16BE(0) !== 0x8000) {
    throw new Error(`${label} is not a valid CRI AHX stream`);
  }
  const copyrightOffset = buf.readUInt16BE(2);
  const start = copyrightOffset + 4;
  if (start + 4 > buf.length) {
    throw new Error(`${label} AHX payload offset exceeds buffer length`);
  }
  const hdr = buf.subarray(start, start + 4);
  if (hdr[0] !== 0xff || (hdr[1] & 0xfe) !== 0xf4) {
    throw new Error(
      `${label} AHX payload does not start with MPEG-2 Layer II sync (got ${hdr.toString("hex")})`,
    );
  }
  const brIdx = (hdr[2] >>> 4) & 0x0f;
  const srIdx = (hdr[2] >>> 2) & 0x03;
  const pad = (hdr[2] >>> 1) & 0x01;
  const bitrateKbps = MPEG2_L2_BITRATES[brIdx];
  const sampleRate = MPEG2_SAMPLE_RATES[srIdx];
  if (!bitrateKbps || !sampleRate) {
    throw new Error(`${label} unsupported AHX MPEG-2 Layer II header ${hdr.toString("hex")}`);
  }
  const frameSize = Math.floor((144 * bitrateKbps * 1000) / sampleRate) + pad;
  const frames = [];
  let pos = start;
  while (pos < buf.length) {
    let next = buf.indexOf(hdr, pos + 4);
    if (next < 0) next = buf.length;
    const chunk = buf.subarray(pos, next);
    const padded = Buffer.alloc(frameSize);
    chunk.subarray(0, Math.min(chunk.length, frameSize)).copy(padded);
    frames.push(padded);
    pos = next;
  }
  return Buffer.concat(frames);
}

function decodeVoiceToWav(memberBytes, audioHeader, outputPath, tempDir, label) {
  const safeName = label.replace(/[^A-Za-z0-9_.-]/g, "_");
  let inputPath;
  if (audioHeader?.format === "AHX") {
    const mp2 = ahxToStandardMp2(memberBytes, label);
    inputPath = path.join(tempDir, `${safeName}.mp2`);
    fs.writeFileSync(inputPath, mp2);
  } else {
    inputPath = path.join(tempDir, `${safeName}.adx`);
    fs.writeFileSync(inputPath, memberBytes);
  }
  runCommand(FFMPEG_BIN, [
    "-hide_banner",
    "-loglevel", "error",
    "-y",
    "-i", inputPath,
    "-fflags", "+bitexact",
    "-map_metadata", "-1",
    "-c:a", "pcm_s16le",
    outputPath,
  ]);
  return fs.readFileSync(outputPath);
}

function repairedDtpkWav(input, filename, sampleRate) {
  if (
    input.subarray(0, 4).toString("ascii") !== "RIFF"
    || input.subarray(12, 16).toString("ascii") !== "WAVE"
    || input.subarray(44, 48).toString("ascii") !== "data"
  ) {
    throw new Error(`${filename} does not have DTPKDump's known WAV layout`);
  }
  const output = Buffer.concat([
    input.subarray(0, 8),
    input.subarray(12, 24),
    input.subarray(28, 52),
    input.subarray(56),
  ]);
  if (output.length !== 44 + output.readUInt32LE(40)) {
    throw new Error(`${filename} WAV payload is inconsistent`);
  }
  const blockAlign = (output.readUInt16LE(22) * output.readUInt16LE(34)) / 8;
  output.writeUInt32LE(output.length - 8, 4);
  output.writeUInt16LE(blockAlign, 32);
  output.writeUInt32LE(sampleRate, 24);
  output.writeUInt32LE(sampleRate * blockAlign, 28);
  return output;
}

function resampleWav(wavBytes, targetRate, tempDir, label) {
  const safeName = label.replace(/[^A-Za-z0-9_.-]/g, "_");
  const inPath = path.join(tempDir, `${safeName}_in.wav`);
  const outPath = path.join(tempDir, `${safeName}_rs.wav`);
  fs.writeFileSync(inPath, wavBytes);
  runCommand(FFMPEG_BIN, [
    "-hide_banner",
    "-loglevel", "error",
    "-y",
    "-i", inPath,
    "-ar", String(targetRate),
    "-ac", "1",
    "-fflags", "+bitexact",
    "-map_metadata", "-1",
    "-c:a", "pcm_s16le",
    outPath,
  ]);
  return fs.readFileSync(outPath);
}

function concatenatePcmWav(segments, label, tempDir) {
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new TypeError(`${label} has no PCM segments`);
  }
  const targetRate = segments[0].readUInt32LE(24);
  const targetChannels = segments[0].readUInt16LE(22);
  const normalized = segments.map((seg, index) => {
    const rate = seg.readUInt32LE(24);
    const ch = seg.readUInt16LE(22);
    if (rate === targetRate && ch === targetChannels) return seg;
    return resampleWav(seg, targetRate, tempDir, `${label}_seg${index}`);
  });
  const format = normalized[0].subarray(20, 36);
  for (const segment of normalized) {
    if (
      segment.length !== 44 + segment.readUInt32LE(40)
      || !segment.subarray(20, 36).equals(format)
    ) {
      throw new Error(`${label} PCM segment format mismatch after normalization`);
    }
  }
  const payload = Buffer.concat(normalized.map(segment => segment.subarray(44)));
  const output = Buffer.concat([Buffer.from(normalized[0].subarray(0, 44)), payload]);
  output.writeUInt32LE(output.length - 8, 4);
  output.writeUInt32LE(payload.length, 40);
  return output;
}

function indexSgtsBanks(discRoot, disc = 1) {
  const soundDir = path.join(discRoot, `SCENE/0${disc}/SOUND`);
  const candidates = fs.existsSync(soundDir)
    ? fs.readdirSync(soundDir)
        .filter(name => name.toUpperCase().endsWith(".SND"))
        .sort()
        .map(name => ({
          upperName: name.toUpperCase(),
          manifestPath: `disc${disc}/data/SCENE/0${disc}/SOUND/${name}`,
          fullPath: path.join(soundDir, name),
        }))
    : [];

  const systemPrimary = path.join(discRoot, `MISC/SYSTEM${disc}.SND`);
  const systemFallback = path.join(discRoot, "MISC/SYSTEM1.SND");
  if (fs.existsSync(systemPrimary)) {
    candidates.push({
      upperName: `SYSTEM${disc}.SND`,
      manifestPath: `disc${disc}/data/MISC/SYSTEM${disc}.SND`,
      fullPath: systemPrimary,
    });
  } else if (fs.existsSync(systemFallback)) {
    candidates.push({
      upperName: "SYSTEM1.SND",
      manifestPath: `disc${disc}/data/MISC/SYSTEM1.SND`,
      fullPath: systemFallback,
    });
  }

  const banksByName = new Map();
  const hitsByCommandHex = new Map();

  for (const candidate of candidates) {
    const raw = fs.readFileSync(candidate.fullPath);
    if (raw.subarray(0, 4).toString("ascii") !== "SGTS") continue;
    const tableOffset = raw.readUInt8(0x0c);
    const entrySize = raw.readUInt8(0x0d);
    const entryCount = raw.readUInt16LE(0x0e);
    const dtpkOffset = raw.indexOf(Buffer.from("DTPK", "ascii"));
    if (dtpkOffset < 0) continue;
    const dtpkSize = raw.readUInt32LE(dtpkOffset + 8);
    if (dtpkOffset + dtpkSize > raw.length) continue;

    const dtpkBytes = raw.subarray(dtpkOffset, dtpkOffset + dtpkSize);
    let parsedDtpk;
    try {
      parsedDtpk = parseDTPK(dtpkBytes);
    } catch {
      continue;
    }

    const tracksByCmd = new Map();
    for (const group of parsedDtpk.groups) {
      for (const track of group.tracks) {
        tracksByCmd.set(track.commandHex, track);
      }
    }

    const bankRecord = {
      disc,
      upperName: candidate.upperName,
      manifestPath: candidate.manifestPath,
      fullPath: candidate.fullPath,
      sha256: sha256(raw),
      dtpkOffset,
      dtpkSize,
      dtpkBytes,
      parsedDtpk,
      entriesByS2Hex: new Map(),
    };
    banksByName.set(candidate.upperName, bankRecord);

    for (let i = 0; i < entryCount; i += 1) {
      const offset = tableOffset + i * entrySize;
      if (offset + 8 > dtpkOffset) break;
      const s2Hex = raw.subarray(offset, offset + 4).toString("hex");
      const dtpkDesc = raw.readUInt16BE(offset + 4).toString(16).padStart(4, "0");
      const dtpkTrack = raw.readUInt8(offset + 6).toString(16).padStart(2, "0");
      const dtpkCmdHex = `${dtpkDesc}${dtpkTrack}00`;
      const track = tracksByCmd.get(dtpkCmdHex);
      if (!track?.playable || track.entries.length === 0) continue;
      const hit = { bank: bankRecord, dtpkCmdHex, track };
      if (!bankRecord.entriesByS2Hex.has(s2Hex)) {
        bankRecord.entriesByS2Hex.set(s2Hex, hit);
      }
      if (!hitsByCommandHex.has(s2Hex)) hitsByCommandHex.set(s2Hex, []);
      hitsByCommandHex.get(s2Hex).push(hit);
    }
  }

  return { banksByName, hitsByCommandHex };
}

function collectPackSndpBankNames(packManifest, discRoot) {
  const ordered = [];
  const seen = new Set();
  for (const sf of packManifest.source?.files || []) {
    if (sf.kind !== "pks") continue;
    const rel = sf.path.replace(/^disc\d+\/data\//i, "");
    const full = path.join(discRoot, rel);
    if (!fs.existsSync(full)) continue;
    let pks;
    try {
      pks = parseShenmue2Pks(fs.readFileSync(full));
    } catch {
      continue;
    }
    for (const entry of pks.entries) {
      if (!entry.filename.toUpperCase().endsWith(".SNDP")) continue;
      const ascii = Buffer.from(entry.data).toString("ascii");
      for (const match of ascii.matchAll(/[A-Za-z0-9_]+\.snd/gi)) {
        const upper = match[0].toUpperCase();
        if (!seen.has(upper)) {
          seen.add(upper);
          ordered.push(upper);
        }
      }
    }
  }
  return ordered;
}

function selectBankHitForCommand(s2Hex, preferredBanks, eventPrefixes, sgtsIndex, disc = 1, fallbackSgtsIndexes = []) {
  // 1. Scene-specific SNDP banks (non-SYSTEM first)
  for (const name of preferredBanks) {
    if (/^SYSTEM\d+\.SND$/i.test(name)) continue;
    const hit = sgtsIndex.banksByName.get(name)?.entriesByS2Hex.get(s2Hex);
    if (hit) return hit;
  }
  // 2. SYSTEM{disc}.SND / SYSTEM1.SND
  const sysHit = sgtsIndex.banksByName.get(`SYSTEM${disc}.SND`)?.entriesByS2Hex.get(s2Hex)
    || sgtsIndex.banksByName.get("SYSTEM1.SND")?.entriesByS2Hex.get(s2Hex);
  if (sysHit) return sysHit;
  // 3. Other SGTS banks matching event prefixes used in this pack
  const allHits = sgtsIndex.hitsByCommandHex.get(s2Hex) || [];
  for (const prefix of eventPrefixes) {
    const match = allHits.find(h => h.bank.upperName.startsWith(prefix));
    if (match) return match;
  }
  // 4. Any SGTS bank on this disc (deterministic alphabetical order)
  if (allHits[0]) return allHits[0];
  // 5. Fallback to other available discs' SGTS banks if needed
  for (const fb of fallbackSgtsIndexes) {
    if (!fb || fb.index === sgtsIndex) continue;
    const hit = selectBankHitForCommand(s2Hex, preferredBanks, eventPrefixes, fb.index, fb.disc, []);
    if (hit) return hit;
  }
  return null;
}

function createStreamLoader(dir) {
  const files = fs.readdirSync(dir);
  const cache = new Map();
  return function loadStream(streamId) {
    const upper = streamId.toUpperCase();
    if (cache.has(upper)) return cache.get(upper);
    const afsName = files.find(name => name.toUpperCase() === `${upper}.AFS`);
    const idxName = files.find(name => name.toUpperCase() === `${upper}.IDX`);
    if (!afsName || !idxName) {
      cache.set(upper, null);
      return null;
    }
    const afsFull = path.join(dir, afsName);
    const idxFull = path.join(dir, idxName);
    const afsBytes = fs.readFileSync(afsFull);
    const idxBytes = fs.readFileSync(idxFull);
    const resolved = resolveShenmue2VoiceStream({
      afsBytes,
      idxBytes,
      label: afsName,
    });
    const record = {
      streamId: upper,
      afsName,
      idxName,
      afsSha256: sha256(afsBytes),
      idxSha256: sha256(idxBytes),
      resolved,
    };
    cache.set(upper, record);
    return record;
  };
}

function createDtpkSampleDecoder(tempRoot) {
  const shimDir = path.join(tempRoot, "py-shim");
  fs.mkdirSync(shimDir, { recursive: true });
  // Python 3.13+ removed stdlib aifc; DTPKDump only uses it for -aifcconv.
  fs.writeFileSync(path.join(shimDir, "aifc.py"), "");
  const env = {
    ...process.env,
    PYTHONPATH: process.env.PYTHONPATH
      ? `${shimDir}${path.delimiter}${process.env.PYTHONPATH}`
      : shimDir,
  };
  const decodedByBank = new Map();

  return function getDecodedBankDir(bank) {
    const bankKey = `${bank.disc ?? 1}:${bank.upperName}`;
    if (decodedByBank.has(bankKey)) return decodedByBank.get(bankKey);
    const dir = path.join(tempRoot, "dtpk", `d${bank.disc ?? 1}_${bank.upperName.replace(/[^A-Za-z0-9_.-]/g, "_")}`);
    fs.mkdirSync(dir, { recursive: true });
    const staged = path.join(dir, `${path.basename(bank.upperName, ".SND")}.DTPK`);
    fs.writeFileSync(staged, bank.dtpkBytes);
    runCommand(PYTHON_BIN, [DTPK_DUMP, "-wavconv", staged], { cwd: dir, env });
    const wavFiles = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(".wav"));
    const record = { dir, wavFiles };
    decodedByBank.set(bankKey, record);
    return record;
  };
}

export function buildShenmue2StoryAudioPacks({
  packs = SHENMUE2_STORY_PACKS,
  disc1Root = DEFAULT_DISC1_ROOT,
  xboxRoot = DEFAULT_XBOX_ROOT,
} = {}) {
  const evidencePath = path.join(REPO_ROOT, OPENING_DIALOGUE_EVIDENCE);
  const openingDialogue = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
  const evidenceByVoiceId = new Map(
    (openingDialogue.voices || []).map(v => [v.voiceId.toUpperCase(), v]),
  );

  const discRootCache = new Map();
  const getDiscRoot = (disc = 1) => {
    if (!discRootCache.has(disc)) {
      discRootCache.set(disc, resolveDiscRoot(disc1Root, disc));
    }
    return discRootCache.get(disc);
  };

  const xboxStreamLoaders = new Map();
  const getXboxStreamLoader = (disc = 1) => {
    if (!xboxStreamLoaders.has(disc)) {
      const dir = path.join(xboxRoot, `scene/0${disc}/stream`);
      xboxStreamLoaders.set(disc, fs.existsSync(dir) ? createStreamLoader(dir) : () => null);
    }
    return xboxStreamLoaders.get(disc);
  };

  const dcStreamLoaders = new Map();
  const getDcStreamLoader = (disc = 1) => {
    if (!dcStreamLoaders.has(disc)) {
      const dir = path.join(getDiscRoot(disc), `SCENE/0${disc}/STREAM`);
      dcStreamLoaders.set(disc, fs.existsSync(dir) ? createStreamLoader(dir) : () => null);
    }
    return dcStreamLoaders.get(disc);
  };

  const sgtsIndexCache = new Map();
  const getSgtsIndex = (disc = 1) => {
    if (!sgtsIndexCache.has(disc)) {
      sgtsIndexCache.set(disc, indexSgtsBanks(getDiscRoot(disc), disc));
    }
    return sgtsIndexCache.get(disc);
  };

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "new-yokosuka-s2-audio-"));
  const getDecodedBankDir = createDtpkSampleDecoder(tempRoot);
  const results = [];

  try {
    for (const pack of packs) {
      const authManifestRel = `play/assets/shenmue2/${pack}/manifest.json`;
      const authManifest = JSON.parse(
        fs.readFileSync(path.join(REPO_ROOT, authManifestRel), "utf8"),
      );
      const disc = authManifest.source?.disc ?? 1;
      const discRoot = getDiscRoot(disc);
      const discSearchOrder = [...new Set([disc, 1, 2, 3, 4])].filter((d) => {
        try {
          getDiscRoot(d);
          return true;
        } catch {
          return false;
        }
      });
      const sgtsIndex = getSgtsIndex(disc);
      const fallbackSgtsIndexes = discSearchOrder
        .filter(d => d !== disc)
        .map(d => ({ disc: d, index: getSgtsIndex(d) }));

      const outputAssetPrefix = `public/audio/world/shenmue2-${pack}`;
      const outputDir = path.join(REPO_ROOT, outputAssetPrefix);
      const voiceDir = path.join(outputDir, "voice");
      const sfxDir = path.join(outputDir, "sfx");
      fs.mkdirSync(voiceDir, { recursive: true });
      fs.mkdirSync(sfxDir, { recursive: true });

      const voicesBySourcePath = new Map();
      const soundsByKey = new Map();
      const eventPrefixes = new Set();
      const sceneCommandsForVerify = [];

      for (const scene of authManifest.scenes || []) {
        const authBytes = fs.readFileSync(path.join(REPO_ROOT, scene.assetPath));
        const sequence = parseAuthSequence(authBytes);
        const strings = parseAuthStrings(authBytes).strings;
        const qstPrefix = scene.aseq?.qstFilename?.slice(0, 4)?.toUpperCase();
        if (qstPrefix && /^[0-9A-Z]{4}$/.test(qstPrefix)) eventPrefixes.add(qstPrefix);

        for (const frame of sequence.frames) {
          for (const command of frame.commands) {
            if (command.name !== "voice" && command.name !== "sound") continue;
            const sourcePath = strings[command.stringIndex];
            if (typeof sourcePath !== "string" || !sourcePath.trim()) {
              throw new Error(`Missing audio string in ${scene.activityId} frame ${frame.frame}`);
            }
            if (command.name === "voice") {
              sceneCommandsForVerify.push({ command, sourcePath, sceneId: scene.activityId });
              const parsedRef = parseVoiceReference(sourcePath);
              if (parsedRef?.streamId) eventPrefixes.add(parsedRef.streamId);
              if (!voicesBySourcePath.has(sourcePath)) {
                voicesBySourcePath.set(sourcePath, {
                  sourcePath,
                  parsedRef,
                  actorTag: command.actorTag || null,
                });
              }
            } else {
              const hex = commandHex(command.commandWord);
              if (hex === "ffffffff") continue;
              sceneCommandsForVerify.push({ command, sourcePath, sceneId: scene.activityId });
              const key = `${hex}:${sourcePath}`;
              if (!soundsByKey.has(key)) {
                soundsByKey.set(key, { commandHex: hex, sourcePath });
              }
            }
          }
        }
      }

      const usedStreams = new Map();
      const voiceEntries = [];
      let voicesDecoded = 0;
      let voicesWithSubtitles = 0;
      let voicesWithLipSync = 0;

      for (const [sourcePath, usage] of [...voicesBySourcePath.entries()].sort((a, b) =>
        a[0].localeCompare(b[0]),
      )) {
        const ref = usage.parsedRef;
        if (!ref) {
          throw new Error(`Unable to parse Shenmue II voice reference: ${sourcePath}`);
        }
        let xboxStreamDisc = disc;
        let xboxStream = null;
        let xboxEntry = null;
        for (const d of discSearchOrder) {
          const candidateStream = getXboxStreamLoader(d)(ref.streamId);
          const candidateEntry = candidateStream?.resolved.entriesBySuffix.get(ref.suffix) || null;
          if (candidateEntry) {
            xboxStream = candidateStream;
            xboxEntry = candidateEntry;
            xboxStreamDisc = d;
            break;
          }
        }
        let dcStreamDisc = disc;
        let dcStream = null;
        let dcEntry = null;
        for (const d of discSearchOrder) {
          const candidateStream = getDcStreamLoader(d)(ref.streamId);
          const candidateEntry = candidateStream?.resolved.entriesBySuffix.get(ref.suffix) || null;
          if (candidateEntry) {
            dcStream = candidateStream;
            dcEntry = candidateEntry;
            dcStreamDisc = d;
            break;
          }
        }
        const evidenceEntry = evidenceByVoiceId.get(ref.voiceId) || null;

        const audioEntry = xboxEntry || dcEntry;
        const audioStream = xboxEntry ? xboxStream : dcStream;
        const audioOrigin = xboxEntry ? "xbox" : "dreamcast";
        const audioStreamDisc = xboxEntry ? xboxStreamDisc : dcStreamDisc;

        if (!audioEntry || !audioStream) {
          voiceEntries.push({
            voiceId: ref.voiceId,
            sourcePath,
            nativeMember: `${ref.voiceId}.ahx`,
            speakerId: usage.actorTag,
            sourceText: null,
            displayText: null,
            lipSync: null,
            unavailable: true,
            unavailableReason: `Voice ${ref.voiceId} absent from Xbox and Dreamcast stream ${ref.streamId}.AFS`,
            evidence: OPENING_DIALOGUE_EVIDENCE,
          });
          continue;
        }

        const streamManifestPath = audioOrigin === "xbox"
          ? `xbox/Shenmue II/scene/0${audioStreamDisc}/stream/${audioStream.afsName}`
          : `disc${audioStreamDisc}/data/SCENE/0${audioStreamDisc}/STREAM/${audioStream.afsName}`;
        usedStreams.set(streamManifestPath, {
          origin: audioOrigin,
          streamId: ref.streamId,
          path: streamManifestPath,
          sha256: audioStream.afsSha256,
        });

        // Prefer Xbox English subtitle text; fall back to Dreamcast English SRF / evidence when Xbox omits STDL.
        const sourceText =
          (xboxEntry?.sourceText && xboxEntry.sourceText.trim() ? xboxEntry.sourceText : null)
          ?? (dcEntry?.sourceText && dcEntry.sourceText.trim() ? dcEntry.sourceText : null)
          ?? (evidenceEntry?.xbox?.sourceText || evidenceEntry?.dreamcast?.sourceText || null);
        const displayText =
          (xboxEntry?.displayText && xboxEntry.displayText.trim() ? xboxEntry.displayText : null)
          ?? (dcEntry?.displayText && dcEntry.displayText.trim() ? dcEntry.displayText : null)
          ?? (evidenceEntry?.xbox?.displayText || evidenceEntry?.dreamcast?.displayText || null);

        const lipSync =
          (xboxEntry?.lipSync?.cues?.length ? xboxEntry.lipSync : null)
          ?? (dcEntry?.lipSync?.cues?.length ? dcEntry.lipSync : null)
          ?? xboxEntry?.lipSync
          ?? dcEntry?.lipSync
          ?? null;

        const speakerId =
          xboxEntry?.speakerId
          ?? dcEntry?.speakerId
          ?? evidenceEntry?.xbox?.speakerId
          ?? evidenceEntry?.dreamcast?.speakerId
          ?? usage.actorTag
          ?? null;

        const wavFilename = `${ref.voiceId}.wav`;
        const wavFullPath = path.join(voiceDir, wavFilename);
        const wavBytes = decodeVoiceToWav(
          audioEntry.memberBytes,
          audioEntry.audio,
          wavFullPath,
          tempRoot,
          `${pack}_${ref.voiceId}`,
        );

        voicesDecoded += 1;
        if (displayText && displayText.trim().length > 0) voicesWithSubtitles += 1;
        if (lipSync?.cues?.length > 0) voicesWithLipSync += 1;

        voiceEntries.push({
          voiceId: ref.voiceId,
          sourcePath,
          nativeArchive: streamManifestPath,
          nativeMember: audioEntry.afsMemberName,
          nativeIndex: audioEntry.afsMemberIndex,
          nativeByteLength: audioEntry.afsByteLength,
          nativeSha256: sha256(audioEntry.memberBytes),
          speakerId,
          sourceText,
          displayText,
          lipSync,
          asset: `${outputAssetPrefix}/voice/${wavFilename}`,
          ...wavInfo(wavBytes, wavFilename),
        });
      }

      const preferredBanks = collectPackSndpBankNames(authManifest, discRoot);
      const usedSoundBanks = new Map();
      const decodedSfxByCommandHex = new Map();
      const soundEntries = [];
      let soundsDecoded = 0;
      let soundsUnavailable = 0;

      for (const usage of [...soundsByKey.values()].sort(
        (a, b) => a.commandHex.localeCompare(b.commandHex) || a.sourcePath.localeCompare(b.sourcePath),
      )) {
        const hit = selectBankHitForCommand(
          usage.commandHex,
          preferredBanks,
          eventPrefixes,
          sgtsIndex,
          disc,
          fallbackSgtsIndexes,
        );
        if (!hit) {
          soundsUnavailable += 1;
          soundEntries.push({
            commandHex: usage.commandHex,
            sourcePath: usage.sourcePath,
            unavailable: true,
            unavailableReason:
              `Shenmue II sound command ${usage.commandHex} (${usage.sourcePath}) was not found in any Disc ${disc} SCENE/0${disc}/SOUND/*.SND or MISC/SYSTEM${disc}.SND SGTS bank.`,
            evidence: authManifestRel,
          });
          continue;
        }

        usedSoundBanks.set(hit.bank.manifestPath, {
          disc: hit.bank.disc,
          path: hit.bank.manifestPath,
          sha256: hit.bank.sha256,
        });

        let decoded = decodedSfxByCommandHex.get(usage.commandHex);
        if (!decoded) {
          const { dir: bankDir, wavFiles } = getDecodedBankDir(hit.bank);
          const segments = hit.track.entries.map((entry, segIdx) => {
            if (entry.sampleId === null || entry.sampleId === undefined) {
              throw new Error(
                `Unresolved playback ${entry.playbackId} for ${usage.commandHex} in ${hit.bank.upperName}`,
              );
            }
            const marker = `_Sample_${entry.sampleId.toString(16).padStart(2, "0")}_`;
            const wavName = wavFiles.find(name =>
              name.toLowerCase().includes(marker.toLowerCase()),
            );
            if (!wavName) {
              throw new Error(
                `Decoded sample ${marker} missing in ${hit.bank.upperName} for ${usage.commandHex}`,
              );
            }
            const sampleRate = entry.sampleRate ?? translateDTPKRate(entry.dtpkRate) ?? 16000;
            const wavBytes = repairedDtpkWav(
              fs.readFileSync(path.join(bankDir, wavName)),
              wavName,
              sampleRate,
            );
            return {
              playbackId: entry.playbackId,
              sampleId: entry.sampleId,
              sampleRate,
              bytes: wavBytes,
              segIdx,
            };
          });

          const outputFilename = `${usage.commandHex}.wav`;
          const outputBytes = segments.length === 1
            ? segments[0].bytes
            : concatenatePcmWav(
                segments.map(s => s.bytes),
                `${pack}_${usage.commandHex}`,
                tempRoot,
              );
          fs.writeFileSync(path.join(sfxDir, outputFilename), outputBytes);

          decoded = {
            sourceBank: hit.bank.manifestPath,
            dtpkCommandHex: hit.dtpkCmdHex,
            playbackId: segments[0].playbackId,
            sampleId: segments[0].sampleId,
            sampleRate: segments[0].sampleRate,
            asset: `${outputAssetPrefix}/sfx/${outputFilename}`,
            ...wavInfo(outputBytes, outputFilename),
            ...(segments.length > 1
              ? {
                  nativeSegments: segments.map(seg => ({
                    playbackId: seg.playbackId,
                    sampleId: seg.sampleId,
                    sampleRate: seg.sampleRate,
                    byteLength: seg.bytes.length,
                    sha256: sha256(seg.bytes),
                  })),
                }
              : {}),
          };
          decodedSfxByCommandHex.set(usage.commandHex, decoded);
        }

        soundsDecoded += 1;
        soundEntries.push({
          commandHex: usage.commandHex,
          sourcePath: usage.sourcePath,
          ...decoded,
        });
      }

      const streamList = [...usedStreams.values()].sort((a, b) => a.path.localeCompare(b.path));
      const soundBankList = [...usedSoundBanks.values()].sort((a, b) =>
        a.path.localeCompare(b.path),
      );

      const manifest = {
        schema: "new-yokosuka-aseq-audio-pack-v2",
        generatedBy: GENERATED_BY,
        sources: {
          stream: streamList[0] || null,
          ...(streamList.length > 1 ? { additionalStreams: streamList.slice(1) } : {}),
          soundBank: soundBankList[0] || null,
          ...(soundBankList.length > 1 ? { additionalSoundBanks: soundBankList.slice(1) } : {}),
          authManifest: authManifestRel,
          resourceBindingEvidence: OPENING_DIALOGUE_EVIDENCE,
        },
        voices: voiceEntries,
        sounds: soundEntries,
      };

      const manifestRel = `${outputAssetPrefix}/manifest.json`;
      fs.writeFileSync(
        path.join(REPO_ROOT, manifestRel),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );

      // Verify 100% NativeAseqAudioCatalog resolution across all scenes in this pack
      const catalog = new NativeAseqAudioCatalog(manifest);
      let verifiedVoiceCmds = 0;
      let verifiedSoundCmds = 0;
      for (const { command, sourcePath } of sceneCommandsForVerify) {
        const resolved = catalog.resolve(command, sourcePath);
        if (command.name === "voice") verifiedVoiceCmds += 1;
        else verifiedSoundCmds += 1;
        if (!resolved.silent && !resolved.assetUrl) {
          throw new Error(`Resolved non-silent ${command.name} missing assetUrl: ${sourcePath}`);
        }
      }

      results.push({
        pack,
        manifestPath: manifestRel,
        sceneCount: authManifest.scenes.length,
        voicesTotal: voiceEntries.length,
        voicesDecoded,
        voicesWithSubtitles,
        voicesWithLipSync,
        soundsTotal: soundEntries.length,
        soundsDecoded,
        soundsUnavailable,
        verifiedVoiceCmds,
        verifiedSoundCmds,
      });
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const results = buildShenmue2StoryAudioPacks();
  console.log(JSON.stringify(results, null, 2));
}
