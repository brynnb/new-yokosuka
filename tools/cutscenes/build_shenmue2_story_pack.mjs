#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseAuthCamera } from "../../src/AuthCamera.js";
import { parseAuthMovement } from "../../src/AuthMovement.js";
import { parseAuthSequence } from "../../src/AuthSequence.js";
import { parseAuthStrings } from "../../src/AuthStrings.js";
import { parseAuthTrack } from "../../src/AuthTrack.js";
import {
  parseShenmue2AuthContainer,
  parseShenmue2Pks,
} from "../../src/Shenmue2AuthContainer.js";
import {
  detectMotionBankFormat,
  resolveShenmue2CutsceneMotionId,
} from "../../src/Shenmue2CutsceneMotionAdapter.js";
import { Shenmue2MotLoader } from "../../src/Shenmue2MotLoader.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DEFAULT_OUTPUT_ROOT = path.join(REPO_ROOT, "play/assets/shenmue2");
const SCHEMA = "new-yokosuka-shenmue2-story-pack-v1";
const GENERATED_BY = "tools/cutscenes/build_shenmue2_story_pack.mjs";
const TICK_RATE = 30;

const PERSONAL_PATH_PATTERNS = Object.freeze([
  /\/home\/[a-z0-9._-]+/i,
  /\/mnt\/[a-z0-9._-]+/i,
  /\/run\/user\//i,
  /\/Users\/[a-z0-9._-]+/i,
  /[A-Za-z]:\\Users\\/i,
]);

export const PROFILES = Object.freeze({
  "opening-arrival": Object.freeze({
    id: "opening-arrival",
    title: "Opening & Worker's Pier Arrival",
    areas: Object.freeze(["OP02", "0004", "AR01"]),
    sources: Object.freeze([
      { area: "OP02", relPath: "SCENE/01/OP02/MPK00.PKS", kind: "pks", motionMembers: ["0001A.MOTN"] },
      { area: "OP02", relPath: "SCENE/01/OP02/MAPINFO.BIN", kind: "mapinfo", motionBankIds: ["0001A"] },
      { area: "0004", relPath: "SCENE/01/0004/MPK00.PKS", kind: "pks", motionMembers: ["0004A.MOTN"] },
      { area: "0004", relPath: "SCENE/01/0004/MAPINFO.BIN", kind: "mapinfo", motionBankIds: ["0004A"] },
      { area: "AR01", relPath: "SCENE/01/AR01/0005A.MOT", kind: "mot", motionBankId: "0005A" },
      { area: "AR01", relPath: "SCENE/01/AR01/MAPINFO.BIN", kind: "mapinfo", motionBankIds: ["0005A"] },
      { area: "AR01", relPath: "SCENE/01/AR01/MPK00.PKS", kind: "pks" },
      { area: "AR01", relPath: "SCENE/01/AR01/SLEP.PKS", kind: "pks", motionMembers: ["0006A.MOTN"], motionBankIds: ["0006A"] },
    ]),
  }),
  "bag-theft": Object.freeze({
    id: "bag-theft",
    title: "Worker's Pier Bag Theft",
    areas: Object.freeze(["AR02"]),
    sources: Object.freeze([
      { area: "AR02", relPath: "SCENE/01/AR02/ROBBAG.PKS", kind: "pks" },
      { area: "AR02", relPath: "SCENE/01/AR02/0007A.PKS", kind: "pks", motionMembers: ["0007A.MOTN"], motionBankIds: ["0007A"] },
      { area: "AR02", relPath: "SCENE/01/AR02/0009A.PKS", kind: "pks", motionMembers: ["0009A.MOTN"], motionBankIds: ["0009A"] },
    ]),
  }),
  "wong-chase": Object.freeze({
    id: "wong-chase",
    title: "Wong Chase & Confrontation",
    areas: Object.freeze(["AR02", "CWON"]),
    sources: Object.freeze([
      { area: "AR02", relPath: "SCENE/01/AR02/WONCHSE1.PKS", kind: "pks", motionMembers: ["0012A.MOTN"], motionBankIds: ["0012A"] },
      { area: "AR02", relPath: "SCENE/01/AR02/WONCHSE2.PKS", kind: "pks", motionMembers: ["0013A.MOTN"], motionBankIds: ["0013A"] },
      { area: "AR02", relPath: "SCENE/01/AR02/0013A.PKS", kind: "pks", motionMembers: ["0013A.MOTN"], motionBankIds: ["0013A"] },
      { area: "AR02", relPath: "SCENE/01/AR02/0014A.PKS", kind: "pks", motionMembers: ["0014A.MOTN"], motionBankIds: ["0014A"] },
      { area: "CWON", relPath: "SCENE/01/CWON/MAPINFO.BIN", kind: "mapinfo" },
      { area: "CWON", relPath: "SCENE/01/CWON/MPK00.PKS", kind: "pks", motionMembers: ["0011E.MOTN"], motionBankIds: ["0011E"] },
      { area: "CWON", relPath: "SCENE/01/CWON/CWONTRY2.PKS", kind: "pks", motionBankIds: ["0011E"] },
      { area: "CWON", relPath: "SCENE/01/CWON/CWONHAND.PKS", kind: "pks" },
    ]),
  }),
  "guest-house": Object.freeze({
    id: "guest-house",
    title: "Come Over Guest House",
    areas: Object.freeze(["WS00", "WSY0"]),
    sources: Object.freeze([
      { area: "WS00", relPath: "SCENE/01/WS00/0015A1.PKS", kind: "pks", motionMembers: ["0015A1.MOTN"], motionBankIds: ["0015A1"] },
      { area: "WSY0", relPath: "SCENE/01/WSY0/0015A2.PKS", kind: "pks", motionMembers: ["0015A2.MOTN"], motionBankIds: ["0015A2"] },
    ]),
  }),
  "yan-tin": Object.freeze({
    id: "yan-tin",
    title: "Yan Tin Apartments (Guixiang)",
    areas: Object.freeze(["WKA0"]),
    sources: Object.freeze([
      { area: "WKA0", relPath: "SCENE/01/WKA0/0023A.PKS", kind: "pks", motionMembers: ["0023A.MOTN"], motionBankIds: ["0023A"] },
    ]),
  }),
  "man-mo-temple": Object.freeze({
    id: "man-mo-temple",
    title: "Man Mo Temple (Xiuying & Hanhui)",
    areas: Object.freeze(["WB01"]),
    sources: Object.freeze([
      { area: "WB01", relPath: "SCENE/01/WB01/0025A.PKS", kind: "pks", motionMembers: ["0025A.MOTN"], motionBankIds: ["0025A"] },
    ]),
  }),
  "da-yuan": Object.freeze({
    id: "da-yuan",
    title: "Da Yuan Apartments (Xiuying)",
    disc: 1,
    areas: Object.freeze(["WTA0"]),
    sources: Object.freeze([
      {
        area: "WTA0",
        relPath: "SCENE/01/WTA0/0033A.PKS",
        kind: "pks",
        motionMembers: ["0033A.MOTN", "0192E.MOTN"],
        motionBankIds: ["0033A", "0192E"],
      },
    ]),
  }),
  "wude-jianmin": Object.freeze({
    id: "wude-jianmin",
    title: "Lotus Park Wude (Jianmin)",
    disc: 1,
    areas: Object.freeze(["WK00"]),
    sources: Object.freeze([
      {
        area: "WK00",
        relPath: "SCENE/01/WK00/KNMNAUTH.PKS",
        kind: "pks",
        motionMembers: ["0026A.MOTN", "0050E.MOTN"],
        motionBankIds: ["0026A", "0050E"],
      },
    ]),
  }),
  "wude-zhangyu": Object.freeze({
    id: "wude-zhangyu",
    title: "Lucky Charm Quarter Barber Wude (Zhangyu)",
    disc: 1,
    areas: Object.freeze(["WN00"]),
    sources: Object.freeze([
      {
        area: "WN00",
        relPath: "SCENE/01/WN00/KAMI.PKS",
        kind: "pks",
        motionMembers: ["0027A.MOTN", "0027E.MOTN"],
        motionBankIds: ["0027A", "0027E"],
      },
    ]),
  }),
  "wude-zhoushan": Object.freeze({
    id: "wude-zhoushan",
    title: "Stone-Splitting Wude (Zhoushan)",
    disc: 1,
    areas: Object.freeze(["WESM"]),
    sources: Object.freeze([
      {
        area: "WESM",
        relPath: "SCENE/01/WESM/ISIWARI.PKS",
        kind: "pks",
        motionMembers: ["0028A.MOTN", "0028E.MOTN"],
        motionBankIds: ["0028A", "0028E"],
      },
    ]),
  }),
  "wude-guixiang": Object.freeze({
    id: "wude-guixiang",
    title: "Defending Guixiang Wude",
    disc: 1,
    areas: Object.freeze(["WK00"]),
    sources: Object.freeze([
      {
        area: "WK00",
        relPath: "SCENE/01/WK00/JIAGEYA.PKS",
        kind: "pks",
        motionMembers: ["0030A.MOTN", "ZAKO.MOTN"],
        motionBankIds: ["0030A", "ZAKO"],
      },
    ]),
  }),
  "man-mo-chores": Object.freeze({
    id: "man-mo-chores",
    title: "Man Mo Temple Chores & Wude Gi",
    disc: 1,
    areas: Object.freeze(["WB01"]),
    sources: Object.freeze([
      {
        area: "WB01",
        relPath: "SCENE/01/WB01/SUS2.PKS",
        kind: "pks",
        sceneTags: ["AUT0", "AUT1", "AUT2", "AUT6", "AUT7", "HELP"],
        motionMembers: ["0031E.MOTN"],
        motionBankIds: ["0031E"],
      },
      {
        area: "WB01",
        relPath: "SCENE/01/WB01/SUS3.PKS",
        kind: "pks",
        sceneTags: ["GI__"],
        motionMembers: ["0031A.MOTN"],
        motionBankIds: ["0031A"],
      },
    ]),
  }),
  "da-yuan-ending": Object.freeze({
    id: "da-yuan-ending",
    title: "Da Yuan Apartments Disc 1 Finale (Fangmei)",
    disc: 1,
    areas: Object.freeze(["WTA0"]),
    sources: Object.freeze([
      {
        area: "WTA0",
        relPath: "SCENE/01/WTA0/0034A.PKS",
        kind: "pks",
        motionMembers: ["0034A.MOTN"],
        motionBankIds: ["0034A"],
      },
    ]),
  }),
  "chawan-sign": Object.freeze({
    id: "chawan-sign",
    title: "Chawan Sign (Wise Men's Quarter)",
    disc: 1,
    areas: Object.freeze(["WT00"]),
    sources: Object.freeze([
      {
        area: "WT00",
        relPath: "SCENE/01/WT00/0039.PKS",
        kind: "pks",
        motionMembers: ["0039A.MOTN"],
        motionBankIds: ["0039A"],
      },
    ]),
  }),
  "airing-books": Object.freeze({
    id: "airing-books",
    title: "Man Mo Temple Airing Out Books",
    disc: 2,
    areas: Object.freeze(["WBBK"]),
    sources: Object.freeze([
      {
        area: "WBBK",
        relPath: "SCENE/02/WBBK/0035.PKS",
        kind: "pks",
        motionMembers: ["0035A.MOTN"],
        motionBankIds: ["0035A"],
      },
    ]),
  }),
  "man-mo-bistro": Object.freeze({
    id: "man-mo-bistro",
    title: "Man Mo Bistro (Yuanda Zhu's Contact)",
    disc: 2,
    areas: Object.freeze(["TOFB"]),
    sources: Object.freeze([
      {
        area: "TOFB",
        relPath: "SCENE/02/TOFB/0047.PKS",
        kind: "pks",
        motionMembers: ["0047A.MOTN"],
        motionBankIds: ["0047A"],
      },
      {
        area: "TOFB",
        relPath: "SCENE/02/TOFB/0048.PKS",
        kind: "pks",
        motionMembers: ["0048A.MOTN"],
        motionBankIds: ["0048A"],
      },
    ]),
  }),
  "beverly-hills-wharf": Object.freeze({
    id: "beverly-hills-wharf",
    title: "Beverly Hills Wharf (Wong, Joy & Cool Z)",
    disc: 2,
    areas: Object.freeze(["AB00"]),
    sources: Object.freeze([
      {
        area: "AB00",
        relPath: "SCENE/02/AB00/0056A.PKS",
        kind: "pks",
        motionMembers: ["0056A.MOTN"],
        motionBankIds: ["0056A"],
      },
    ]),
  }),
  "ren-of-the-heavens": Object.freeze({
    id: "ren-of-the-heavens",
    title: "Ren of the Heavens (Kowloon Departure)",
    disc: 2,
    areas: Object.freeze(["AK00"]),
    sources: Object.freeze([
      {
        area: "AK00",
        relPath: "SCENE/02/AK00/0080A.PKS",
        kind: "pks",
        motionMembers: ["0080A.MOTN"],
        motionBankIds: ["0080A"],
      },
    ]),
  }),
  "kowloon-arrival": Object.freeze({
    id: "kowloon-arrival",
    title: "Arriving in Kowloon (Thousand White Quarter)",
    disc: 3,
    areas: Object.freeze(["Q100"]),
    sources: Object.freeze([
      {
        area: "Q100",
        relPath: "SCENE/03/Q100/MAPINFO.BIN",
        kind: "mapinfo",
      },
    ]),
  }),
  "kowloon-rens-hideout": Object.freeze({
    id: "kowloon-rens-hideout",
    title: "Ren's Hideout in Kowloon",
    disc: 3,
    areas: Object.freeze(["QRR0"]),
    sources: Object.freeze([
      {
        area: "QRR0",
        relPath: "SCENE/03/QRR0/0201A2.PKS",
        kind: "pks",
        motionMembers: ["0201A.MOTN"],
        motionBankIds: ["0201A"],
      },
      {
        area: "QRR0",
        relPath: "SCENE/03/QRR0/0225.PKS",
        kind: "pks",
        motionMembers: ["0225A.MOTN"],
        motionBankIds: ["0225A"],
      },
    ]),
  }),
  "kowloon-yuans-room": Object.freeze({
    id: "kowloon-yuans-room",
    title: "Yuan's Room in Kowloon",
    disc: 3,
    areas: Object.freeze(["QEDJ"]),
    sources: Object.freeze([
      {
        area: "QEDJ",
        relPath: "SCENE/03/QEDJ/9KAN.PKS",
        kind: "pks",
        motionMembers: ["0237A.MOTN", "0237E.MOTN"],
        motionBankIds: ["0237A", "0237E"],
      },
    ]),
  }),
  "kowloon-yuanda-zhu": Object.freeze({
    id: "kowloon-yuanda-zhu",
    title: "Meeting Yuanda Zhu at Ghost Hall",
    disc: 3,
    areas: Object.freeze(["QDKJ"]),
    sources: Object.freeze([
      {
        area: "QDKJ",
        relPath: "SCENE/03/QDKJ/QDSA.PKS",
        kind: "pks",
        motionMembers: ["0247A.MOTN", "0248A.MOTN"],
        motionBankIds: ["0247A", "0248A"],
      },
    ]),
  }),
  "kowloon-yellow-head-rooftop": Object.freeze({
    id: "kowloon-yellow-head-rooftop",
    title: "Yellow Head Building Rooftop Climax (Dou Niu & Lan Di)",
    disc: 3,
    areas: Object.freeze(["QFRR"]),
    sources: Object.freeze([
      {
        area: "QFRR",
        relPath: "SCENE/03/QFRR/STEPAUTH.PKS",
        kind: "pks",
        motionMembers: ["0274A.MOTN"],
        motionBankIds: ["0274A"],
      },
      {
        area: "QFRR",
        relPath: "SCENE/03/QFRR/TGLB.PKS",
        kind: "pks",
        motionMembers: ["0100E.MOTN", "0275A.MOTN", "0275E.MOTN", "TOG_YUA.MOTN"],
        motionBankIds: ["0100E", "0275A", "0275E", "TOG_YUA"],
      },
    ]),
  }),
  "guilin-langhuishan": Object.freeze({
    id: "guilin-langhuishan",
    title: "Arriving in Guilin (Langhuishan)",
    disc: 4,
    areas: Object.freeze(["KRH1"]),
    sources: Object.freeze([
      {
        area: "KRH1",
        relPath: "SCENE/04/KRH1/MPK00.PKS",
        kind: "pks",
        motionMembers: ["0502A.MOTN", "0503E.MOTN"],
        motionBankIds: ["0502A", "0503E"],
      },
      {
        area: "KRH1",
        relPath: "SCENE/04/KRH1/MAPINFO.BIN",
        kind: "mapinfo",
        motionBankIds: ["0502A"],
      },
    ]),
  }),
  "guilin-path-to-bailu": Object.freeze({
    id: "guilin-path-to-bailu",
    title: "Path to Bailu Village (Guilin Woods with Shenhua)",
    disc: 4,
    areas: Object.freeze(["KWW1"]),
    sources: Object.freeze([
      {
        area: "KWW1",
        relPath: "SCENE/04/KWW1/MPK00.PKS",
        kind: "pks",
        motionMembers: ["0539A.MOTN", "0547A.MOTN"],
        motionBankIds: ["0539A", "0547A"],
      },
    ]),
  }),
  "guilin-shenhuas-house": Object.freeze({
    id: "guilin-shenhuas-house",
    title: "Shenhua's House in Bailu Village Finale",
    disc: 4,
    areas: Object.freeze(["KSH1"]),
    sources: Object.freeze([
      {
        area: "KSH1",
        relPath: "SCENE/04/KSH1/MPK00.PKS",
        kind: "pks",
        motionMembers: [
          "0510A.MOTN",
          "0511E.MOTN",
          "0512A.MOTN",
          "0521A.MOTN",
          "0521E.MOTN",
          "0528E.MOTN",
          "0537A.MOTN",
          "0543A.MOTN",
          "0545E.MOTN",
          "NPC_ANI2.MOTN",
        ],
        motionBankIds: [
          "0510A",
          "0511E",
          "0512A",
          "0521A",
          "0521E",
          "0528E",
          "0537A",
          "0543A",
          "0545E",
          "NPC_ANI2",
        ],
      },
    ]),
  }),
});

export const PROFILE_NAMES = Object.freeze(Object.keys(PROFILES));

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function roundSeconds(value) {
  return Math.round(value * 1000) / 1000;
}

function isPrintableTag(tag) {
  return /^[\x20-\x7e]{4}$/.test(tag);
}

function sanitizeFilenameSegment(value) {
  return String(value || "")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function assertNoPersonalPaths(serialized, label) {
  for (const pattern of PERSONAL_PATH_PATTERNS) {
    if (pattern.test(serialized)) {
      throw new Error(`Refusing to write personal filesystem path in ${label}.`);
    }
  }
}

function normalizeDiscRoot(discRoot, disc = 1) {
  const sceneSubdir = `SCENE/0${disc}`;
  const envOverride = process.env[`SHENMUE2_DISC${disc}_EXTRACTED_ROOT`];
  const candidates = [];
  if (discRoot) {
    candidates.push(discRoot);
    candidates.push(path.join(discRoot, "data"));
    candidates.push(path.join(discRoot, `shenmue2-disc${disc}-extracted/data`));
    const sibling = discRoot.replace(/shenmue2-disc[1-4]-extracted/i, `shenmue2-disc${disc}-extracted`);
    if (sibling !== discRoot) {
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
    `Missing Disc ${disc} data root containing ${sceneSubdir}. Pass --disc-root <path-to-disc-data> or set SHENMUE2_DISC${disc}_EXTRACTED_ROOT.`,
  );
}

function extractMapinfoTracks(buffer) {
  const records = [];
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
    try {
      parseAuthTrack(trckSlice);
    } catch {
      offset += 4;
      continue;
    }
    const label = offset >= 8
      ? buffer.subarray(offset - 8, offset - 4).toString("ascii")
      : null;
    const tag = label && isPrintableTag(label) ? label : `TRCK_${offset.toString(16)}`;
    records.push({
      tag,
      offset,
      trck: trckSlice,
    });
    offset += trckSize;
  }
  return records;
}

function summarizeCommandCounts(sequence) {
  const counts = {};
  for (const frame of sequence.frames) {
    for (const command of frame.commands) {
      counts[command.name] = (counts[command.name] || 0) + 1;
    }
  }
  return counts;
}

function buildSceneDescriptor({
  profileId,
  slot,
  area,
  sourceManifestPath,
  sourceStem,
  archiveMember,
  recordTag,
  trckOffset,
  trckBytes,
  candidateMotionBanks,
  assetPrefix,
}) {
  const track = parseAuthTrack(trckBytes);
  const sequence = parseAuthSequence(trckBytes);
  const camera = parseAuthCamera(trckBytes);
  const movement = parseAuthMovement(trckBytes);
  const strings = parseAuthStrings(trckBytes);
  const commandCounts = summarizeCommandCounts(sequence);

  const cameraIds = [];
  const cameraIndices = new Set();
  const voices = [];
  for (const frame of sequence.frames) {
    for (const command of frame.commands) {
      if (command.type === 1) {
        cameraIds.push(command.cameraId);
        cameraIndices.add(command.cameraIndex);
      } else if (command.type === 5) {
        voices.push({
          frame: command.frame,
          atSeconds: roundSeconds(command.frame / TICK_RATE),
          actorTag: command.actorTag,
          stringIndex: command.stringIndex,
          reference: strings.strings[command.stringIndex] ?? null,
          lipIndex: command.lipIndex,
          flags: command.flags,
          durationSeconds: roundSeconds(command.durationSeconds),
        });
      }
    }
  }

  const sounds = sequence.sounds.map((command) => {
    const entry = {
      frame: command.frame,
      atSeconds: roundSeconds(command.frame / TICK_RATE),
      actorTag: command.actorTag ?? null,
      commandHex: command.commandHex,
      stringIndex: command.stringIndex,
      reference: strings.strings[command.stringIndex] ?? null,
      stop: command.stop,
    };
    if (command.volume !== undefined) entry.volume = command.volume;
    if (command.durationSeconds !== undefined) {
      entry.durationSeconds = roundSeconds(command.durationSeconds);
    }
    return entry;
  });

  const resolvedBankIds = new Set();
  const motions = sequence.motions.map((event) => {
    let matchedBank = null;
    let resolved = null;
    let matchedSequence = null;
    for (const bank of candidateMotionBanks) {
      const candidate = resolveShenmue2CutsceneMotionId(event.motionId, bank.parsed);
      if (candidate) {
        matchedBank = bank;
        resolved = candidate;
        matchedSequence = bank.parsed.sequences.find(
          (seq) => seq.index === candidate.sequenceIndex,
        ) || null;
        break;
      }
    }
    if (matchedBank) resolvedBankIds.add(matchedBank.id);
    return {
      actorTag: event.actorTag,
      frame: event.frame,
      atSeconds: roundSeconds(event.frame / TICK_RATE),
      motionId: event.motionId,
      motionIdHex: `0x${event.motionId.toString(16)}`,
      motionBank: event.motionBank,
      motionBankHex: `0x${event.motionBank.toString(16)}`,
      motionBankId: matchedBank?.id ?? null,
      sequenceIndex: resolved?.sequenceIndex ?? event.sequenceIndex,
      motionName: matchedSequence?.name ?? null,
      motionKind: matchedSequence?.kind ?? null,
      startFrame: event.startFrame,
      endFrame: event.endFrame,
      flags: event.flags,
      ...(event.playbackRate !== undefined ? { playbackRate: event.playbackRate } : {}),
      resolved: Boolean(matchedSequence?.valid),
    };
  });

  const stagedFilename = [
    sanitizeFilenameSegment(area.toLowerCase()),
    sanitizeFilenameSegment(sourceStem.toLowerCase()),
    sanitizeFilenameSegment(recordTag),
  ].filter(Boolean).join("_") + ".AUTH";
  const assetPath = `${assetPrefix}/${stagedFilename}`;
  const trckHash = sha256(trckBytes);
  const uniqueVoiceRefs = [...new Set(voices.map((v) => v.reference).filter(Boolean))];
  const uniqueSoundRefs = [...new Set(sounds.map((s) => s.reference).filter(Boolean))];
  const primaryMotionBankId = [...resolvedBankIds][0] ?? candidateMotionBanks[0]?.id ?? null;

  const descriptor = {
    slot,
    binding: { kind: "map-embedded-slot" },
    activityId: `${profileId}/${area}/${sourceStem}/${recordTag}`,
    id: `${area.toLowerCase()}:${sourceStem.toLowerCase()}:${recordTag}`,
    area,
    recordTag,
    sourcePath: sourceManifestPath,
    ...(archiveMember ? { archiveMember } : {}),
    ...(trckOffset !== null ? { trckOffsetHex: `0x${trckOffset.toString(16)}` } : {}),
    stagedFile: stagedFilename,
    assetPath,
    byteLength: trckBytes.length,
    sha256: trckHash,
    trckSha256: trckHash,
    motionBankId: primaryMotionBankId,
    motionBankIds: [...resolvedBankIds],
    durationFrames: sequence.durationFrames,
    durationSeconds: roundSeconds(sequence.durationFrames / TICK_RATE),
    tickRate: TICK_RATE,
    frameCount: sequence.frames.length,
    commandCounts,
    actors: [...sequence.actors],
    chunks: track.chunks.map((chunk) => ({ tag: chunk.tag, bytes: chunk.byteLength })),
    aseq: {
      version: sequence.version,
      endian: sequence.endian,
      qstFilename: sequence.qstFilename ?? null,
      durationFrames: sequence.durationFrames,
      durationSeconds: roundSeconds(sequence.durationFrames / TICK_RATE),
      frameCount: sequence.frames.length,
      timelineComplete: sequence.timelineComplete,
      commandCounts,
      cameraIds: [...new Set(cameraIds)],
      cameraIndices: [...cameraIndices].sort((a, b) => a - b),
      actorCount: sequence.actors.length,
      motionCount: motions.length,
      resolvedMotionCount: motions.filter((m) => m.resolved).length,
    },
    cameras: camera.cameras.map((cam) => ({
      index: cam.index,
      flagsHex: `0x${cam.flags.toString(16)}`,
      durationSeconds: roundSeconds(cam.duration),
    })),
    movement: {
      present: movement.actors.length > 0,
      actorCount: movement.actors.length,
      durationSeconds: roundSeconds(movement.duration),
      actors: movement.actors.map((actor) => ({
        index: actor.index,
        tag: sequence.actors[actor.index] ?? null,
        durationSeconds: roundSeconds(actor.duration),
      })),
    },
    strings: {
      count: strings.strings.length,
      voiceReferenceCount: uniqueVoiceRefs.length,
      soundReferenceCount: uniqueSoundRefs.length,
      voiceReferences: uniqueVoiceRefs,
      soundReferences: uniqueSoundRefs,
    },
    motions,
    voices,
    sounds,
  };

  return {
    descriptor,
    stagedFile: {
      filename: stagedFilename,
      assetPath,
      kind: "auth",
      bytes: Buffer.from(trckBytes),
      sha256: trckHash,
    },
  };
}

export function buildShenmue2StoryPack(profileName, discRootInput) {
  const profile = PROFILES[profileName];
  if (!profile) {
    throw new Error(
      `Unknown Shenmue II story profile ${JSON.stringify(profileName)}. Expected one of: ${PROFILE_NAMES.join(", ")}.`,
    );
  }
  const disc = profile.disc ?? 1;
  const discRoot = normalizeDiscRoot(discRootInput, disc);
  const assetPrefix = `play/assets/shenmue2/${profile.id}`;

  const sourceFiles = [];
  const motionBanksById = new Map();
  const stagedFiles = new Map();
  const scenes = [];

  const registerStagedFile = ({ filename, assetPath, kind, bytes, hash }) => {
    const existing = stagedFiles.get(assetPath);
    if (existing) {
      if (existing.sha256 !== hash || existing.bytes.length !== bytes.length) {
        throw new Error(`Conflicting staged output for ${assetPath}.`);
      }
      return;
    }
    stagedFiles.set(assetPath, {
      filename,
      assetPath,
      kind,
      bytes: Buffer.from(bytes),
      byteLength: bytes.length,
      sha256: hash,
    });
  };

  const registerMotionBank = ({ id, area, sourceManifestPath, archiveMember, filename, bytes }) => {
    const hash = sha256(bytes);
    const existing = motionBanksById.get(id);
    if (existing) {
      if (existing.record.sha256 !== hash) {
        throw new Error(`Conflicting motion bank ${id} in profile ${profile.id}.`);
      }
      return existing;
    }
    const format = detectMotionBankFormat(bytes);
    if (!format.isShenmue2) {
      throw new Error(`Motion bank ${filename} in ${sourceManifestPath} is not a Shenmue2MOT bank.`);
    }
    const parsed = Shenmue2MotLoader.parse(bytes);
    const lowerBound = parsed.header.motionIdLowerBound;
    const upperBound = parsed.header.motionIdUpperBound;
    const bankNumber = lowerBound >>> 8;
    const assetPath = `${assetPrefix}/${filename}`;
    registerStagedFile({
      filename,
      assetPath,
      kind: "motion",
      bytes,
      hash,
    });
    const record = {
      id,
      bank: bankNumber,
      bankHex: `0x${bankNumber.toString(16)}`,
      format: format.format,
      area,
      sourcePath: sourceManifestPath,
      archiveMember: archiveMember ?? null,
      path: assetPath,
      byteLength: bytes.length,
      sha256: hash,
      motionIdLowerBound: lowerBound,
      motionIdLowerBoundHex: `0x${lowerBound.toString(16)}`,
      motionIdUpperBound: upperBound,
      motionIdUpperBoundHex: `0x${upperBound.toString(16)}`,
      sequenceCount: parsed.sequences.length,
      validSequenceCount: parsed.sequences.filter((seq) => seq.valid).length,
      tmnmSequenceCount: parsed.sequences.filter((seq) => seq.isTmnm).length,
    };
    const entry = { id, record, parsed };
    motionBanksById.set(id, entry);
    return entry;
  };

  for (const spec of profile.sources) {
    const absPath = path.join(discRoot, spec.relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing Shenmue II Disc ${disc} source file: ${spec.relPath}`);
    }
    const bytes = fs.readFileSync(absPath);
    const sourceManifestPath = `disc${disc}/data/${spec.relPath}`;
    const sourceStem = path.basename(spec.relPath, path.extname(spec.relPath));
    const sourceEntry = {
      area: spec.area,
      path: sourceManifestPath,
      kind: spec.kind,
      bytes: bytes.length,
      sha256: sha256(bytes),
    };

    if (spec.kind === "mot") {
      const filename = path.basename(spec.relPath);
      const bankId = spec.motionBankId || path.basename(filename, path.extname(filename));
      const bank = registerMotionBank({
        id: bankId,
        area: spec.area,
        sourceManifestPath,
        archiveMember: null,
        filename,
        bytes,
      });
      sourceEntry.motionBankId = bank.id;
      sourceEntry.sequenceCount = bank.record.sequenceCount;
    } else if (spec.kind === "pks") {
      const pks = parseShenmue2Pks(bytes);
      const extensionCounts = {};
      for (const entry of pks.entries) {
        const key = entry.extension || "(none)";
        extensionCounts[key] = (extensionCounts[key] || 0) + 1;
      }
      sourceEntry.compressed = pks.compressed;
      sourceEntry.memberCount = pks.entries.length;
      sourceEntry.extensionCounts = extensionCounts;
      sourceEntry.keyMembers = pks.entries
        .filter((e) => ["AUTH", "MOTN", "MOT", "CHRM", "FLDD"].includes(e.extension))
        .map((e) => ({
          name: e.filename,
          extension: e.extension,
          bytes: e.byteLength,
          sha256: sha256(e.data),
        }));

      for (const memberName of spec.motionMembers || []) {
        const member = pks.entry(memberName, { required: true });
        const bankId = path.basename(member.filename, path.extname(member.filename));
        registerMotionBank({
          id: bankId,
          area: spec.area,
          sourceManifestPath,
          archiveMember: member.filename,
          filename: member.filename,
          bytes: member.data,
        });
      }

      const authEntry = pks.entry("AUTHOR.AUTH");
      let extractedCount = 0;
      if (authEntry) {
        const auth = parseShenmue2AuthContainer(authEntry.data);
        const allowedTags = Array.isArray(spec.sceneTags) ? new Set(spec.sceneTags) : null;
        const candidateBanks = (spec.motionBankIds || [])
          .map((id) => motionBanksById.get(id))
          .filter(Boolean);
        for (const sceneRecord of auth.scenes) {
          if (allowedTags && !allowedTags.has(sceneRecord.tag)) continue;
          const built = buildSceneDescriptor({
            profileId: profile.id,
            slot: scenes.length,
            area: spec.area,
            sourceManifestPath,
            sourceStem,
            archiveMember: `AUTHOR.AUTH::${sceneRecord.tag}`,
            recordTag: sceneRecord.tag,
            trckOffset: sceneRecord.offset,
            trckBytes: sceneRecord.trck,
            candidateMotionBanks: candidateBanks,
            assetPrefix,
          });
          registerStagedFile({
            filename: built.stagedFile.filename,
            assetPath: built.stagedFile.assetPath,
            kind: built.stagedFile.kind,
            bytes: built.stagedFile.bytes,
            hash: built.stagedFile.sha256,
          });
          scenes.push(built.descriptor);
          extractedCount += 1;
        }
      }
      sourceEntry.embeddedSceneCount = extractedCount;
    } else if (spec.kind === "mapinfo") {
      sourceEntry.magic = bytes.subarray(0, 4).toString("ascii");
      const tracks = extractMapinfoTracks(bytes);
      const candidateBanks = (spec.motionBankIds || [])
        .map((id) => motionBanksById.get(id))
        .filter(Boolean);
      for (const record of tracks) {
        const built = buildSceneDescriptor({
          profileId: profile.id,
          slot: scenes.length,
          area: spec.area,
          sourceManifestPath,
          sourceStem,
          archiveMember: null,
          recordTag: record.tag,
          trckOffset: record.offset,
          trckBytes: record.trck,
          candidateMotionBanks: candidateBanks,
          assetPrefix,
        });
        registerStagedFile({
          filename: built.stagedFile.filename,
          assetPath: built.stagedFile.assetPath,
          kind: built.stagedFile.kind,
          bytes: built.stagedFile.bytes,
          hash: built.stagedFile.sha256,
        });
        scenes.push(built.descriptor);
      }
      sourceEntry.embeddedSceneCount = tracks.length;
    }

    sourceFiles.push(sourceEntry);
  }

  const actorTags = [...new Set(scenes.flatMap((scene) => scene.actors))];
  const motionBanks = [...motionBanksById.values()].map((entry) => entry.record);
  const outputs = [...stagedFiles.values()]
    .sort((a, b) => a.assetPath.localeCompare(b.assetPath))
    .map(({ assetPath, kind, byteLength, sha256: hash }) => ({
      path: assetPath,
      kind,
      byteLength,
      sha256: hash,
    }));

  const totalDurationFrames = scenes.reduce((sum, s) => sum + s.durationFrames, 0);
  const totalDurationSeconds = roundSeconds(totalDurationFrames / TICK_RATE);
  const totalCameras = scenes.reduce((sum, s) => sum + s.cameras.length, 0);
  const totalMotions = scenes.reduce((sum, s) => sum + s.motions.length, 0);
  const resolvedMotions = scenes.reduce(
    (sum, s) => sum + s.motions.filter((m) => m.resolved).length,
    0,
  );
  const totalVoiceCues = scenes.reduce((sum, s) => sum + s.voices.length, 0);
  const totalSoundCues = scenes.reduce((sum, s) => sum + s.sounds.length, 0);

  const manifest = {
    schema: SCHEMA,
    game: "s2",
    disc: `shenmue2-disc${disc}`,
    profile: profile.id,
    title: profile.title,
    generatedBy: GENERATED_BY,
    areas: [...profile.areas],
    summary: {
      sourceFileCount: sourceFiles.length,
      sceneCount: scenes.length,
      motionBankCount: motionBanks.length,
      actorTagCount: actorTags.length,
      totalDurationFrames,
      totalDurationSeconds,
      totalCameras,
      totalMotions,
      resolvedMotions,
      totalVoiceCues,
      totalSoundCues,
      aseqVersions: [...new Set(scenes.map((s) => s.aseq.version))].sort((a, b) => a - b),
      allTimelinesComplete: scenes.every((s) => s.aseq.timelineComplete),
      allAmovActorsValid: scenes.every(
        (s) => s.movement.actorCount === s.actors.length,
      ),
      allMotionsResolved: resolvedMotions === totalMotions,
    },
    source: {
      disc,
      format: `shenmue2-disc${disc}-extracted`,
      files: sourceFiles,
    },
    sceneObjects: {},
    packageActors: {},
    actorTags,
    motionBanks,
    outputs,
    scenes,
  };

  const serializedManifest = `${JSON.stringify(manifest, null, 2)}\n`;
  assertNoPersonalPaths(serializedManifest, `${profile.id}/manifest.json`);

  return {
    profile: profile.id,
    manifest,
    serializedManifest,
    stagedFiles: [...stagedFiles.values()],
  };
}

export function stageShenmue2StoryPack(
  profileName,
  { discRoot, outputRoot = DEFAULT_OUTPUT_ROOT, checkOnly = false } = {},
) {
  const built = buildShenmue2StoryPack(profileName, discRoot);
  const profileDir = path.join(outputRoot, built.profile);
  const manifestPath = path.join(profileDir, "manifest.json");

  if (checkOnly) {
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`Missing staged manifest: ${path.relative(REPO_ROOT, manifestPath)}`);
    }
    const existingManifest = fs.readFileSync(manifestPath, "utf8");
    if (existingManifest !== built.serializedManifest) {
      throw new Error(`Staged manifest is out of date: ${path.relative(REPO_ROOT, manifestPath)}`);
    }
    for (const file of built.stagedFiles) {
      const targetPath = path.join(profileDir, file.filename);
      if (!fs.existsSync(targetPath)) {
        throw new Error(`Missing staged asset: ${path.relative(REPO_ROOT, targetPath)}`);
      }
      const existingBytes = fs.readFileSync(targetPath);
      if (sha256(existingBytes) !== file.sha256 || existingBytes.length !== file.byteLength) {
        throw new Error(`Staged asset hash mismatch: ${path.relative(REPO_ROOT, targetPath)}`);
      }
    }
    return { ...built, manifestPath, profileDir };
  }

  fs.mkdirSync(profileDir, { recursive: true });
  for (const file of built.stagedFiles) {
    fs.writeFileSync(path.join(profileDir, file.filename), file.bytes);
  }
  fs.writeFileSync(manifestPath, built.serializedManifest);
  return { ...built, manifestPath, profileDir };
}

function parseCliArgs(argv) {
  let discRoot = process.env.SHENMUE2_DISC1_EXTRACTED_ROOT || null;
  let outputRoot = DEFAULT_OUTPUT_ROOT;
  let profile = "all";
  let checkOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--disc-root" && argv[i + 1]) {
      discRoot = argv[++i];
    } else if (arg === "--profile" && argv[i + 1]) {
      profile = argv[++i];
    } else if (arg === "--output-root" && argv[i + 1]) {
      outputRoot = path.resolve(argv[++i]);
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        `Usage: node tools/cutscenes/build_shenmue2_story_pack.mjs --disc-root <disc1-data-dir> [--profile <${PROFILE_NAMES.join("|")}|all>] [--output-root <dir>] [--check]`,
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  const selectedProfiles = profile === "all" ? [...PROFILE_NAMES] : [profile];
  for (const name of selectedProfiles) {
    if (!PROFILES[name]) {
      throw new Error(
        `Unknown profile ${JSON.stringify(name)}. Expected one of: ${PROFILE_NAMES.join(", ")}, all.`,
      );
    }
  }

  return { discRoot, outputRoot, selectedProfiles, checkOnly };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { discRoot, outputRoot, selectedProfiles, checkOnly } = parseCliArgs(
    process.argv.slice(2),
  );
  for (const profileName of selectedProfiles) {
    const result = stageShenmue2StoryPack(profileName, {
      discRoot,
      outputRoot,
      checkOnly,
    });
    const s = result.manifest.summary;
    const action = checkOnly ? "Verified" : "Staged";
    console.log(
      `${action} ${profileName}: ${s.sceneCount} scenes, ${s.motionBankCount} motion banks, ${s.actorTagCount} actors, ${s.resolvedMotions}/${s.totalMotions} motions resolved, ${s.totalVoiceCues} voice cues, ${s.totalSoundCues} sound cues -> ${path.relative(REPO_ROOT, result.manifestPath)}`,
    );
  }
}
