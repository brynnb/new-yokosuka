#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { parseMt7 } from "../../src/Mt7Parser.js";
import { parseShenmue2Pks } from "../../src/Shenmue2AuthContainer.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DEFAULT_OUTPUT_ROOT = path.join(REPO_ROOT, "play/assets/shenmue2");
const SCHEMA = "new-yokosuka-shenmue2-props-and-hands-index-v1";
const GENERATED_BY = "tools/cutscenes/extract_shenmue2_story_props_and_hands.mjs";

const PERSONAL_PATH_PATTERNS = Object.freeze([
  /\/home\/[a-z0-9._-]+/i,
  /\/mnt\/[a-z0-9._-]+/i,
  /\/run\/user\//i,
  /\/Users\/[a-z0-9._-]+/i,
  /[A-Za-z]:\\Users\\/i,
]);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function ascii(bytes) {
  return Buffer.from(bytes).toString("ascii");
}

function cleanAscii(bytes) {
  return ascii(bytes).replace(/\0+$/g, "").trim();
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

/**
 * Parses a Dreamcast PAKF archive into a Map of lowercase 16-hex textureId ->
 * { header: Buffer(12), payload: Buffer(pvrLength) } matching Mt7Loader's
 * indexMt7TexturePack binary layout (8B textureId + 4B uint32LE length + PVRT).
 */
function parsePakfTextures(rawBytes, sourceLabel) {
  const entryBytes = (rawBytes.length >= 2 && rawBytes[0] === 0x1f && rawBytes[1] === 0x8b)
    ? gunzipSync(rawBytes)
    : rawBytes;
  if (entryBytes.length < 16 || ascii(entryBytes.subarray(0, 4)) !== "PAKF") {
    throw new Error(`${sourceLabel} is not a PAKF texture archive.`);
  }
  const packageSize = Math.min(entryBytes.readUInt32LE(4), entryBytes.length);
  const byId = new Map();
  const ordered = [];
  for (let cursor = 16; cursor + 8 <= packageSize;) {
    const marker = ascii(entryBytes.subarray(cursor, cursor + 4));
    const blockSize = entryBytes.readUInt32LE(cursor + 4);
    const end = cursor + blockSize;
    if (blockSize < 8 || end > packageSize) break;
    if (marker === "TEXN") {
      const pvrOffset = entryBytes.indexOf(Buffer.from("PVRT"), cursor + 16);
      if (pvrOffset >= cursor + 16 && pvrOffset + 8 <= end) {
        const pvrLength = entryBytes.readUInt32LE(pvrOffset + 4) + 8;
        if (pvrOffset + pvrLength <= end) {
          const idHex = Buffer.from(entryBytes.subarray(cursor + 8, cursor + 16))
            .toString("hex")
            .toLowerCase();
          const header = Buffer.alloc(12);
          entryBytes.copy(header, 0, cursor + 8, cursor + 16);
          header.writeUInt32LE(pvrLength, 8);
          const payload = entryBytes.subarray(pvrOffset, pvrOffset + pvrLength);
          const record = { idHex, header, payload };
          if (!byId.has(idHex)) byId.set(idHex, record);
          ordered.push(record);
        }
      }
    }
    cursor = end;
  }
  return { byId, ordered };
}

function buildFilteredTexturePack(mt7Bytes, pakfTextures, label) {
  const parsed = parseMt7(mt7Bytes);
  const embeddedIds = new Set(parsed.embeddedTextures.map(t => t.textureIdHex.toLowerCase()));
  const neededIds = [...new Set(
    parsed.textures
      .map(t => t.textureIdHex.toLowerCase())
      .filter(id => !embeddedIds.has(id)),
  )];
  if (neededIds.length === 0) {
    return { buffer: null, textureCount: 0, missingTextureIds: [] };
  }
  const parts = [];
  const missingTextureIds = [];
  let matchedCount = 0;
  for (const id of neededIds) {
    const record = pakfTextures?.byId.get(id);
    if (!record) {
      missingTextureIds.push(id);
      continue;
    }
    parts.push(record.header, record.payload);
    matchedCount += 1;
  }
  if (parts.length === 0) {
    throw new Error(`${label} requires ${neededIds.length} external texture(s) but none matched PAKF.`);
  }
  return {
    buffer: Buffer.concat(parts),
    textureCount: matchedCount,
    missingTextureIds,
  };
}

function inspectMt7Stats(mt7Bytes) {
  const model = parseMt7(mt7Bytes);
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  let vertexCount = 0;
  for (const node of model.nodes) {
    if (!node.mesh) continue;
    for (const group of node.mesh.materialGroups) {
      for (const batch of group.batches) {
        for (const v of batch.vertices) {
          vertexCount += 1;
          for (let i = 0; i < 3; i += 1) {
            const coord = v.position[i] + node.position[i];
            if (coord < min[i]) min[i] = coord;
            if (coord > max[i]) max[i] = coord;
          }
        }
      }
    }
  }
  const hasGeometry = vertexCount > 0;
  const round3 = v => Math.round(v * 1000) / 1000;
  return {
    signature: model.signature,
    nodeCount: model.nodes.length,
    vertexCount,
    textureCount: model.textures.length,
    embeddedTextureCount: model.embeddedTextures.length,
    boundingBox: hasGeometry
      ? {
          min: min.map(round3),
          max: max.map(round3),
          size: max.map((v, i) => round3(v - min[i])),
        }
      : null,
  };
}

function loadHumansArchive(discRoot, disc = 1) {
  const idxPath = path.join(discRoot, `SCENE/0${disc}/NPC/HUMANS.IDX`);
  const afsPath = path.join(discRoot, `SCENE/0${disc}/NPC/HUMANS.AFS`);
  const idxBytes = fs.readFileSync(idxPath);
  const afsBytes = fs.readFileSync(afsPath);
  const count = idxBytes.readUInt32LE(0);
  if (4 + count * 8 !== idxBytes.length) {
    throw new Error(`Unexpected Shenmue II Disc ${disc} HUMANS.IDX layout.`);
  }
  const codes = Array.from({ length: count }, (_, i) => (
    idxBytes.subarray(4 + i * 4, 8 + i * 4).toString("ascii")
  ));
  if (!ascii(afsBytes.subarray(0, 4)).startsWith("AFS")) {
    throw new Error(`Disc ${disc} HUMANS.AFS is not an AFS archive.`);
  }
  const afsCount = afsBytes.readUInt32LE(4);
  if (afsCount !== count * 2) {
    throw new Error(`Disc ${disc} HUMANS.AFS entry count ${afsCount} does not match 2 * IDX count ${count}.`);
  }
  const getEntry = (entryIndex) => {
    const offset = afsBytes.readUInt32LE(8 + entryIndex * 8);
    const length = afsBytes.readUInt32LE(12 + entryIndex * 8);
    return afsBytes.subarray(offset, offset + length);
  };
  return {
    disc,
    hasActor(actorTag) {
      return codes.includes(actorTag.toUpperCase());
    },
    extractActor(actorTag) {
      const normalized = actorTag.toUpperCase();
      const row = codes.indexOf(normalized);
      if (row === -1) {
        throw new Error(`Actor tag ${normalized} not found in Disc ${disc} HUMANS.IDX.`);
      }
      const pakfBytes = getEntry(row * 2);
      const paksBytes = getEntry(row * 2 + 1);
      const base = 16;
      if (ascii(paksBytes.subarray(base, base + 4)) !== "IPAC") {
        throw new Error(`HUMANS entry for ${normalized} has no IPAC container.`);
      }
      const table = base + paksBytes.readUInt32LE(base + 4);
      const memberCount = paksBytes.readUInt32LE(base + 8);
      let chrm = null;
      for (let i = 0; i < memberCount; i += 1) {
        const rec = table + i * 20;
        const ext = cleanAscii(paksBytes.subarray(rec + 8, rec + 12));
        if (ext === "CHRM") {
          const filename = cleanAscii(paksBytes.subarray(rec, rec + 8));
          const off = base + paksBytes.readUInt32LE(rec + 12);
          const len = paksBytes.readUInt32LE(rec + 16);
          chrm = {
            modelCode: filename,
            bytes: Buffer.from(paksBytes.subarray(off, off + len)),
          };
          break;
        }
      }
      if (!chrm) {
        throw new Error(`HUMANS entry for ${normalized} has no CHRM member.`);
      }
      const pakf = parsePakfTextures(pakfBytes, `Disc ${disc} HUMANS.AFS[${row * 2}] (${normalized})`);
      const texPack = buildFilteredTexturePack(chrm.bytes, pakf, `Disc ${disc} HUMANS ${normalized}`);
      return {
        disc,
        actorTag: normalized,
        humansRow: row,
        modelCode: chrm.modelCode,
        modelBytes: chrm.bytes,
        textureBytes: texPack.buffer,
        textureCount: texPack.textureCount,
        missingTextureIds: texPack.missingTextureIds,
        stats: inspectMt7Stats(chrm.bytes),
      };
    },
  };
}

/**
 * Curated extraction specification for all 4 Shenmue II Disc 1 story packs.
 * Every prop-to-tag mapping records its exact Disc 1 archive source and
 * verification evidence (AMOV position/trajectory, EV3/MAPINFO references,
 * shared actor tag across scenes, and MT7 bounding box).
 */
export const PACK_EXTRACTION_SPECS = Object.freeze({
  "opening-arrival": Object.freeze({
    sceneObjects: Object.freeze({
      A001: {
        model: "AR01500G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "AR01500G.CHRM",
        confidence: "high",
        evidence: "Static koto stand (1.70x0.15x0.55m) at (135.17,100.70,310.34) beside SDN_ in AR01 AU01/AU04/AU05.",
      },
      A002: {
        model: "CHRW1T1G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "CHRW1T1G.CHRM",
        confidence: "high",
        evidence: "Static wooden stool (0.33x0.45x0.33m) at (135.65,100.23,311.65) directly behind SDN_.",
      },
      A003: {
        model: "CHRW1T1G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "CHRW1T1G.CHRM",
        confidence: "high",
        evidence: "Static wooden stool (0.33x0.45x0.33m) at (136.16,100.22,312.47) directly at SZY_.",
      },
      A004: {
        model: "AR01502G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "AR01502G.CHRM",
        confidence: "medium",
        evidence: "Static pier performer prop (0.47x0.91x0.49m) at (136.71,100.23,311.60) in AR01 AU01/AU04/AU05.",
      },
      A005: {
        model: "KOTO502G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "KOTO502G.CHRM",
        confidence: "high",
        evidence: "Koto instrument (1.60x0.05x0.46m) at (135.89,100.39,310.96) directly in front of SDN_ during KMNM_SDN_0005A_KOTO_A_0.",
      },
      A006: {
        model: "KOKW1C1G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "KOKW1C1G.CHRM",
        confidence: "medium",
        evidence: "Static wooden case/stool (0.36x0.35x0.74m) at (134.64,100.23,310.55) beside SDN_ in AR01 AU01/AU04/AU05.",
      },
      A008: {
        model: "AR01503G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "AR01503G.CHRM",
        confidence: "high",
        evidence: "Flat ground mat (4.00x0.00x3.00m) at ground level (134.95,100.22,312.91) beneath SDN_/SZY_.",
      },
      A009: {
        model: "LMAL200G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "LMAL200G.CHRM",
        confidence: "exact",
        evidence: "Master Chen's letter (0.29x0.05x0.21m); Ryo plays RYOM_RYO_0005A_TEGAMI_B_0 while looking at a009 (EYES RYO_a009), and a009 reappears with LMAL200G in AR02/0014A.PKS.",
      },
      A010: {
        model: "CAMK0OPG",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "CAMK0OPG.CHRM",
        confidence: "exact",
        evidence: "Camera prop (0.30x0.27x0.17m); sole prop tag in AR01 AU03 where SHK_ plays TORU_SYASIN and EYES targets SHK_a010.",
      },
      A102: {
        model: "KOKY500G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "KOKY500G.CHRM",
        confidence: "exact",
        evidence: "Erhu/kokyu body (0.21x0.70x0.09m) at (136.27,100.80,312.22) held by SZY_ during KMNM_SZY_0005A_KOKYU_A_0.",
      },
      A103: {
        model: "KOKY501G",
        sourcePks: "SCENE/01/AR01/MPK00.PKS",
        member: "KOKY501G.CHRM",
        confidence: "exact",
        evidence: "Erhu/kokyu bow (0.01x0.60x0.01m) animated across SZY_ (EYES SZY_a103) in AR01 AU04/AU05.",
      },
      A298: {
        model: "TIMX2U1G",
        sourcePks: "SCENE/01/AR01/SLEP.PKS",
        member: "TIMX2U1G.CHRM",
        confidence: "high",
        evidence: "Timex watch/alarm prop (0.42x0.16x0.16m) from AR01/SLEP.PKS; sole prop tag in WUP0/WUP1/WUP2 beside waking Ryo.",
      },
    }),
    extraProps: Object.freeze([
      { model: "RYBG2M2G", sourcePks: "SCENE/01/AR01/SLEP.PKS", member: "RYBG2M2G.CHRM", note: "Ryo's duffel bag packaged in AR01/SLEP.PKS" },
      { model: "ADVRSKYG", sourcePks: "SCENE/01/OP02/MPK00.PKS", member: "ADVRSKYG.CHRM", note: "OP02 sky dome prop" },
      { model: "LITR001G", sourcePks: "SCENE/01/OP02/MPK00.PKS", member: "LITR001G.CHRM", note: "OP02 light ray prop (candidate for ab24/ab25/ab26)" },
      { model: "B05K207G", sourcePks: "SCENE/01/0004/MPK00.PKS", member: "B05K207G.CHRM", note: "0004 ferry/ship model (candidate for a892)" },
      { model: "ARPL201G", sourcePks: "SCENE/01/0004/MPK00.PKS", member: "ARPL201G.CHRM", note: "0004 airplane model (candidate for a259)" },
      { model: "HATO2LCP", sourcePks: "SCENE/01/0004/MPK00.PKS", member: "HATO2LCP.CHRM", note: "0004 pigeon/gull model (candidate for a814-a822)" },
      { model: "FORK2NNG", sourcePks: "SCENE/01/0004/MPK00.PKS", member: "FORK2NNG.CHRM", note: "0004 forklift prop" },
      { model: "A000WJKG", sourcePks: "SCENE/01/0004/MPK00.PKS", member: "A000WJKG.CHRM", note: "0004 harbor boat/junk prop (candidate for aa87-aa92)" },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "SDN_", label: "Koto Player (SDN)" },
      { actorTag: "KEI_", label: "Pier Passerby (KEI)" },
      { actorTag: "GET_", label: "Pier Dockworker (GET)" },
      { actorTag: "KIZ_", label: "Pier Bystander (KIZ)" },
      { actorTag: "GYE_", label: "Pier Guide (GYE)" },
      { actorTag: "SZY_", label: "Erhu Player (SZY)" },
      { actorTag: "CHW_", label: "Pier Merchant (CHW)" },
      { actorTag: "VCN_", label: "Pier Visitor (VCN)" },
      { actorTag: "RE1_", label: "Pier Peddler (RE1)" },
      { actorTag: "KYG_", label: "Pier Tourist (KYG)" },
      { actorTag: "SYM_", label: "Pier Companion (SYM)" },
      { actorTag: "SHK_", label: "Pier Photographer (SHK)" },
      { actorTag: "RFK_", label: "Pier Child (RFK)" },
      { actorTag: "FT1_", label: "Ferry Passenger 1 (FT1)" },
      { actorTag: "FT2_", label: "Ferry Passenger 2 (FT2)" },
      { actorTag: "FT3_", label: "Ferry Passenger 3 (FT3)" },
      { actorTag: "FT4_", label: "Ferry Passenger 4 (FT4)" },
      { actorTag: "FT5_", label: "Ferry Passenger 5 (FT5)" },
      { actorTag: "FT6_", label: "Ferry Passenger 6 (FT6)" },
      { actorTag: "FT7_", label: "Ferry Passenger 7 (FT7)" },
      { actorTag: "FT8_", label: "Ferry Passenger 8 (FT8)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "SIN_", handCode: "SIN", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SIN" },
      { actorTag: "SDN_", handCode: "SDN", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SDN" },
      { actorTag: "SZY_", handCode: "SZY", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SZY" },
      { actorTag: "CHW_", handCode: "CHW", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/CHW" },
      { actorTag: "VCN_", handCode: "VCN", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/VCN" },
      { actorTag: "RE1_", handCode: "RE1", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RE1" },
      { actorTag: "SHK_", handCode: "SHK", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SHK" },
    ]),
  }),

  "bag-theft": Object.freeze({
    sceneObjects: Object.freeze({
      AA79: {
        model: "BLAC2M3G",
        sourcePks: "SCENE/01/AR02/0007A.PKS",
        member: "BLAC2M3G.CHRM",
        confidence: "exact",
        evidence: "Joy's motorcycle (23 nodes, 4789 verts); AMOV trajectory in 007A/007B matches JOP_ identically from (249.03,100.23,336.85) to (246.16,100.26,331.56).",
      },
      A014: {
        model: "RADK0W1G",
        sourcePks: "SCENE/01/AR02/0009A.PKS",
        member: "RADK0W1G.CHRM",
        confidence: "exact",
        evidence: "Cool Z's boombox (0.70x0.27x0.15m); proven by AR02/WONCHSE1.PKS and AR02/0013A.PKS where RADK0W1G is the sole prop and a014 is the sole prop tag.",
      },
      A015: {
        model: "RYBG2M1G",
        sourcePks: "SCENE/01/AR02/0009A.PKS",
        member: "RYBG2M1G.CHRM",
        confidence: "exact",
        evidence: "Ryo's duffel bag (on-shoulder variant, 0.51x0.60x0.62m); starts on Ryo's shoulder at (264.45,101.34,457.94) in 0009A/AU01 and hands off to a016 when stolen.",
      },
      A016: {
        model: "RYBG2M2G",
        sourcePks: "SCENE/01/AR02/0009A.PKS",
        member: "RYBG2M2G.CHRM",
        confidence: "exact",
        evidence: "Ryo's duffel bag (carried/held variant, 0.52x0.56x0.44m); enters Wong's hands in 0009A/AU01 and reappears with tag a016 + RYBG2M2G in AR02/0014A.PKS.",
      },
      A017: {
        model: "PLBK0W1G",
        sourcePks: "SCENE/01/AR02/0009A.PKS",
        member: "PLBK0W1G.CHRM",
        confidence: "high",
        evidence: "Static plastic crate (0.60x0.60x0.60m) at (265.12,100.01,466.83) in 0009A/AU01 alley cluster.",
      },
      A018: {
        model: "PLBK0W1G",
        sourcePks: "SCENE/01/AR02/0009A.PKS",
        member: "PLBK0W1G.CHRM",
        confidence: "high",
        evidence: "Static plastic crate (0.60x0.60x0.60m) at (265.12,100.01,467.30) adjacent to a017 in 0009A/AU01.",
      },
      A019: {
        model: "GMBK0W1G",
        sourcePks: "SCENE/01/AR02/0009A.PKS",
        member: "GMBK0W1G.CHRM",
        confidence: "high",
        evidence: "Static trash box (0.49x0.54x0.46m) at (265.08,100.01,467.82) beside a017/a018 in 0009A/AU01.",
      },
    }),
    extraProps: Object.freeze([
      { model: "BIKEHKGG", sourcePks: "SCENE/01/AR02/0007A.PKS", member: "BIKEHKGG.CHRM", note: "Joy's motorcycle secondary/shadow/glass mesh packaged alongside BLAC2M3G in 0007A.PKS" },
    ]),
    secondaryActors: Object.freeze([]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "JOP_", handCode: "JOP", source: "pks", sourcePks: "SCENE/01/AR02/0007A.PKS", leftMember: "JOP_TL.CHRM", rightMember: "JOP_TR.CHRM" },
      { actorTag: "WON_", handCode: "WON", source: "pks", sourcePks: "SCENE/01/AR02/CWONHAND.PKS", leftMember: "WON_TL.CHRM", rightMember: "WON_TR.CHRM" },
      { actorTag: "LLY_", handCode: "LLY", source: "pks", sourcePks: "SCENE/01/AR02/CWONHAND.PKS", leftMember: "LLY_TL.CHRM", rightMember: "LLY_TR.CHRM" },
      { actorTag: "SAM_", handCode: "SAM", source: "pks", sourcePks: "SCENE/01/AR02/CWONHAND.PKS", leftMember: "SAM_TL.CHRM", rightMember: "SAM_TR.CHRM" },
      { actorTag: "CLJ_", handCode: "CLJ", source: "pks", sourcePks: "SCENE/01/CWON/CWONHAND.PKS", leftMember: "CLJ_TL.CHRM", rightMember: "CLJ_TR.CHRM" },
    ]),
  }),

  "wong-chase": Object.freeze({
    sceneObjects: Object.freeze({
      A014: {
        model: "RADK0W1G",
        sourcePks: "SCENE/01/AR02/WONCHSE1.PKS",
        member: "RADK0W1G.CHRM",
        confidence: "exact",
        evidence: "Cool Z's boombox (0.70x0.27x0.15m); sole prop in AR02/WONCHSE1.PKS, WONCHSE2.PKS, and 0013A.PKS matching sole prop tag a014.",
      },
      A016: {
        model: "RYBG2M2G",
        sourcePks: "SCENE/01/AR02/0014A.PKS",
        member: "RYBG2M2G.CHRM",
        confidence: "exact",
        evidence: "Ryo's duffel bag (0.52x0.56x0.44m); carried by Wong at start of 0014A (261.88,101.07,352.77) and matches tag a016 from 0009A.",
      },
      A009: {
        model: "LMAL200G",
        sourcePks: "SCENE/01/AR02/0014A.PKS",
        member: "LMAL200G.CHRM",
        confidence: "exact",
        evidence: "Master Chen's letter (0.29x0.05x0.21m); shared tag a009 with AR01 AU01 and present in AR02/0014A.PKS.",
      },
      AA37: {
        model: "WMEM200G",
        sourcePks: "SCENE/01/AR02/0014A.PKS",
        member: "WMEM200G.CHRM",
        confidence: "high",
        evidence: "Ryo's memo/notebook (0.14x0.10x0.01m) from AR02/0014A.PKS; appears in final beat alongside ab15 during RYOM_RYO_0014A_MAP_A_0.",
      },
      AB15: {
        model: "PENR200G",
        sourcePks: "SCENE/01/AR02/0014A.PKS",
        member: "PENR200G.CHRM",
        confidence: "high",
        evidence: "Pen (0.01x0.01x0.16m) from AR02/0014A.PKS; paired with aa37 (WMEM200G) in final beat of 0014A.",
      },
      A317: {
        model: "ICEK0W1G",
        sourcePks: "SCENE/01/CWON/CWONTRY2.PKS",
        member: "ICEK0W1G.CHRM",
        confidence: "exact",
        evidence: "Popsicle/ice cream bar (0.04x0.04x0.15m); sole prop in CWON/CWONTRY2.PKS for RAU1/RAU2 tags a317/a318/a319.",
      },
      A318: {
        model: "ICEK0W1G",
        sourcePks: "SCENE/01/CWON/CWONTRY2.PKS",
        member: "ICEK0W1G.CHRM",
        confidence: "exact",
        evidence: "Popsicle/ice cream bar instance 2 in CWON/CWONTRY2.PKS RAU1/RAU2.",
      },
      A319: {
        model: "ICEK0W1G",
        sourcePks: "SCENE/01/CWON/CWONTRY2.PKS",
        member: "ICEK0W1G.CHRM",
        confidence: "exact",
        evidence: "Popsicle/ice cream bar instance 3 in CWON/CWONTRY2.PKS RAU1/RAU2.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "GET_", label: "Dockworker (GET)" },
      { actorTag: "CHS_", label: "Street Kid (CHS)" },
      { actorTag: "HLN_", label: "Street Kid (HLN)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "WON_", handCode: "WON", source: "pks", sourcePks: "SCENE/01/AR02/CWONHAND.PKS", leftMember: "WON_TL.CHRM", rightMember: "WON_TR.CHRM" },
      { actorTag: "LLY_", handCode: "LLY", source: "pks", sourcePks: "SCENE/01/AR02/CWONHAND.PKS", leftMember: "LLY_TL.CHRM", rightMember: "LLY_TR.CHRM" },
      { actorTag: "SAM_", handCode: "SAM", source: "pks", sourcePks: "SCENE/01/AR02/CWONHAND.PKS", leftMember: "SAM_TL.CHRM", rightMember: "SAM_TR.CHRM" },
      { actorTag: "CLJ_", handCode: "CLJ", source: "pks", sourcePks: "SCENE/01/CWON/CWONHAND.PKS", leftMember: "CLJ_TL.CHRM", rightMember: "CLJ_TR.CHRM" },
      { actorTag: "HLN_", handCode: "HLN", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/HLN" },
    ]),
  }),

  "guest-house": Object.freeze({
    sceneObjects: Object.freeze({
      AA79: {
        model: "BLAC2M3G",
        sourcePks: "SCENE/01/WS00/0015A1.PKS",
        member: "BLAC2M3G.CHRM",
        confidence: "exact",
        evidence: "Joy's motorcycle (23 nodes, 4789 verts); AMOV trajectory in WS00/0015A1 JOY1/JOY2 matches JOP_ identically.",
      },
      A030: {
        model: "WSY0ISNG",
        sourcePks: "SCENE/01/WSY0/0015A2.PKS",
        member: "WSY0ISNG.CHRM",
        confidence: "high",
        evidence: "Come Over Guest House guestbook/sign-in register (0.39x0.05x0.28m); animated at counter height (63.45,99.27,119.57 -> 63.32,98.76,119.00) in front of clerk TNZ_.",
      },
      A033: {
        model: "WSY0APRG",
        sourcePks: "SCENE/01/WSY0/0015A2.PKS",
        member: "WSY0APRG.CHRM",
        confidence: "exact",
        evidence: "Overhead ceiling fixture/fan (1.81x0.31x1.81m); static at Y=100.62 (2.44m above floor Y=98.18).",
      },
      A035: {
        model: "WSY0IISG",
        sourcePks: "SCENE/01/WSY0/0015A2.PKS",
        member: "WSY0IISG.CHRM",
        confidence: "exact",
        evidence: "Clerk's chair (0.45x0.89x0.54m); static at (63.03,98.65,119.66) directly behind clerk TNZ_ (63.13,98.18,119.73).",
      },
      AB31: {
        model: "WSY0IRDG",
        sourcePks: "SCENE/01/WSY0/0015A2.PKS",
        member: "WSY0IRDG.CHRM",
        confidence: "high",
        evidence: "Countertop radio (0.30x0.23x0.15m); static at counter height (63.70,99.20,120.40).",
      },
      A826: {
        model: "WSY0IKYI",
        sourcePks: "SCENE/01/WSY0/0015A2.PKS",
        member: "WSY0IKYI.CHRM",
        confidence: "exact",
        evidence: "Come Over Guest House room key (0.04x0.08x0.00m); moves from behind clerk (63.45,99.53,118.23) to Ryo during RYOM_RYO_0015A_KAGIMIRU_A_0.",
      },
    }),
    extraProps: Object.freeze([
      { model: "BIKEHKGG", sourcePks: "SCENE/01/WS00/0015A1.PKS", member: "BIKEHKGG.CHRM", note: "Joy's motorcycle secondary/shadow/glass mesh packaged alongside BLAC2M3G in WS00/0015A1.PKS" },
    ]),
    secondaryActors: Object.freeze([]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "JOP_", handCode: "JOP", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/JOP" },
      { actorTag: "TNZ_", handCode: "TNZ", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/TNZ" },
    ]),
  }),

  "yan-tin": Object.freeze({
    sceneObjects: Object.freeze({
      A037: {
        model: "DORR011G",
        sourcePks: "SCENE/01/WKA0/0023A.PKS",
        member: "DORR011G.CHRM",
        confidence: "exact",
        evidence: "Yan Tin Apartments door (0.90x2.10x0.20m) at (59.39,103.38,309.58) rotY=135 beside KEK_; sole door prop in WKA0/0023A.PKS.",
      },
      A009: {
        model: "LMAL200G",
        sourcePks: "SCENE/01/WKA0/0023A.PKS",
        member: "LMAL200G.CHRM",
        confidence: "exact",
        evidence: "Master Chen's letter (0.29x0.05x0.21m); shared tag a009 with AR01 and AR02/0014A.PKS and packaged in WKA0/0023A.PKS.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "KEK_", label: "Guixiang (KEK)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "KEK_", handCode: "KEK", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/KEK" },
    ]),
  }),

  "man-mo-temple": Object.freeze({
    sceneObjects: Object.freeze({
      A195: {
        model: "MALT200I",
        sourcePks: "SCENE/01/WB01/0025A.PKS",
        member: "MALT200I.CHRM",
        confidence: "exact",
        evidence: "Master Chen's letter item (0.09x0.17x0.01m); animated in Ryo's hands at (337.91,126.53,249.93)->(337.80,127.98,250.29) with paper SFX in WB01/0025A.PKS.",
      },
      A654: {
        model: "WB001M1G",
        sourcePks: "SCENE/01/WB01/0025A.PKS",
        member: "WB001M1G.CHRM",
        confidence: "exact",
        evidence: "Man Mo Temple double door leaf 1 (1.15x3.45x0.11m) at (337.80,126.98,260.74); swings from rotY=180 to 104.91 during RYOM_RYO_0025A_DOOR_A_0.",
      },
      A656: {
        model: "WB001M1G",
        sourcePks: "SCENE/01/WB01/0025A.PKS",
        member: "WB001M1G.CHRM",
        confidence: "exact",
        evidence: "Man Mo Temple double door leaf 2 (1.15x3.45x0.11m) at (335.61,126.98,260.74) paired 2.19m beside a654 at identical Y/Z.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "KNK_", label: "Hanhui (KNK)" },
      { actorTag: "SYP_", label: "Xiuying / Master Tao Lishao (SYP)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "KNK_", handCode: "KNK", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/KNK" },
      { actorTag: "SYP_", handCode: "SYP", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SYP" },
    ]),
  }),

  "da-yuan": Object.freeze({
    sceneObjects: Object.freeze({
      A044: {
        model: "WTA0TFNG",
        sourcePks: "SCENE/01/WTA0/0033A.PKS",
        member: "WTA0TFNG.CHRM",
        confidence: "exact",
        evidence: "Overhead ceiling fan (2.24x0.40x2.23m, 5 nodes); static at (232.20,114.73,227.45), 2.92m above apartment floor Y=111.81.",
      },
      A045: {
        model: "WTA0TMOG",
        sourcePks: "SCENE/01/WTA0/0033A.PKS",
        member: "WTA0TMOG.CHRM",
        confidence: "exact",
        evidence: "Folded blanket/moufu (0.34x0.14x0.21m); animated from futon area (234.29,112.33,228.61) to Ryo's sofa (229.67,112.33,227.22) in WTA0/0033A.PKS.",
      },
      A046: {
        model: "WTA0TMAG",
        sourcePks: "SCENE/01/WTA0/0033A.PKS",
        member: "WTA0TMAG.CHRM",
        confidence: "exact",
        evidence: "Pillow/makura (0.48x0.14x0.17m) at sofa height (229.32,112.35,227.69)->(229.79,112.35,228.38); proven by WTA0/SLEP.PKS where WTA0TMAG.CHRM is the sole bedding prop matching tag a046.",
      },
      A047: {
        model: "WTA0TDRG",
        sourcePks: "SCENE/01/WTA0/0033A.PKS",
        member: "WTA0TDRG.CHRM",
        confidence: "exact",
        evidence: "Da Yuan Apartments door (0.90x2.10x0.21m) at floor level (231.15,111.81,224.30); swings rotY=253.43->180 beside RYO_/SYE_ with glasscl.aiff.",
      },
      A353: {
        model: "FUTN2S1G",
        sourcePks: "SCENE/01/WTA0/0033A.PKS",
        member: "FUTN2S1G.CHRM",
        confidence: "exact",
        evidence: "Futon (1.31x0.37x1.79m) on floor at (234.70,111.81,229.48) directly beneath sleeping SYX_ at (234.71,111.84,229.94).",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "SYE_", label: "Xiuying (SYE)" },
      { actorTag: "SYX_", label: "Xiuying Sleeping (SYX)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "SYE_", handCode: "SYE", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SYE" },
    ]),
  }),

  "wude-jianmin": Object.freeze({
    disc: 1,
    sceneObjects: Object.freeze({}),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "KEM_", label: "Jianmin (KEM)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "KEM_", handCode: "KEM", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/KEM" },
    ]),
  }),

  "wude-zhangyu": Object.freeze({
    disc: 1,
    sceneObjects: Object.freeze({
      A323: {
        model: "TABR001G",
        sourcePks: "SCENE/01/WN00/KAMI.PKS",
        member: "TABR001G.CHRM",
        confidence: "high",
        evidence: "Barber station/table prop (1.70x1.65x1.51m) packaged in WN00/KAMI.PKS for AT01/AT02 tag a323.",
      },
    }),
    extraProps: Object.freeze([
      { model: "WNT01NMG", sourcePks: "SCENE/01/WN00/KAMI.PKS", member: "WNT01NMG.CHRM", note: "Zhangyu barber shop sign/curtain prop in WN00/KAMI.PKS" },
      { model: "WTT01K1G", sourcePks: "SCENE/01/WN00/KAMI.PKS", member: "WTT01K1G.CHRM", note: "Zhangyu barber shop bench/stand prop in WN00/KAMI.PKS" },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "CHY_", label: "Zhangyu (CHY)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "CHY_", handCode: "CHY", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/CHY" },
    ]),
  }),

  "wude-zhoushan": Object.freeze({
    disc: 1,
    sceneObjects: Object.freeze({
      A040: {
        model: "STOA0CLD",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "STOA0CLD.CHRM",
        confidence: "exact",
        evidence: "Stone block (0.32x0.09x0.26m, 804 verts) at (138.73,102.92,115.36) in WESM/ISIWARI.PKS.",
      },
      A041: {
        model: "HKDW1T1G",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "HKDW1T1G.CHRM",
        confidence: "high",
        evidence: "Wooden stand/spacer prop (0.08x0.01x0.16m) in WESM/ISIWARI.PKS OPEN/OPN2.",
      },
      AA18: {
        model: "WS00ALEG",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "WS00ALEG.CHRM",
        confidence: "exact",
        evidence: "Letter/scroll (0.30x0.03x0.21m) in WESM/ISIWARI.PKS LETR scene.",
      },
      A097: {
        model: "WSSFMISG",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "WSSFMISG.CHRM",
        confidence: "high",
        evidence: "Split stone fragment 1 (0.09x0.04x0.18m) in WESM/ISIWARI.PKS SCES.",
      },
      A098: {
        model: "WSSFMISG",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "WSSFMISG.CHRM",
        confidence: "high",
        evidence: "Split stone fragment 2 in WESM/ISIWARI.PKS SCES.",
      },
      A099: {
        model: "WSSFMISG",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "WSSFMISG.CHRM",
        confidence: "high",
        evidence: "Split stone fragment 3 in WESM/ISIWARI.PKS SCES.",
      },
      A133: {
        model: "WSSFMIJG",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "WSSFMIJG.CHRM",
        confidence: "high",
        evidence: "Split stone piece 1 (0.09x0.04x0.18m) in WESM/ISIWARI.PKS SCES.",
      },
      A134: {
        model: "WSSFMIJG",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "WSSFMIJG.CHRM",
        confidence: "high",
        evidence: "Split stone piece 2 in WESM/ISIWARI.PKS SCES.",
      },
      A135: {
        model: "WSSFMIJG",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "WSSFMIJG.CHRM",
        confidence: "high",
        evidence: "Split stone piece 3 in WESM/ISIWARI.PKS SCES.",
      },
      A136: {
        model: "WSSFMIJG",
        sourcePks: "SCENE/01/WESM/ISIWARI.PKS",
        member: "WSSFMIJG.CHRM",
        confidence: "high",
        evidence: "Split stone piece 4 in WESM/ISIWARI.PKS SCES.",
      },
    }),
    extraProps: Object.freeze([
      { model: "WSSFMKHG", sourcePks: "SCENE/01/WESM/ISIWARI.PKS", member: "WSSFMKHG.CHRM", note: "Stone chip particle prop in WESM/ISIWARI.PKS" },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "SOS_", label: "Zhoushan (SOS)" },
      { actorTag: "M01_", label: "Spectator (M01)" },
      { actorTag: "SHI_", label: "Spectator (SHI)" },
      { actorTag: "Y01_", label: "Spectator (Y01)" },
      { actorTag: "Y02_", label: "Spectator (Y02)" },
      { actorTag: "Y05_", label: "Spectator (Y05)" },
      { actorTag: "TAO_", label: "Spectator (TAO)" },
      { actorTag: "SYO_", label: "Spectator (SYO)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "SOS_", handCode: "SOS", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SOS" },
      { actorTag: "SYO_", handCode: "SYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SYO" },
    ]),
  }),

  "wude-guixiang": Object.freeze({
    disc: 1,
    sceneObjects: Object.freeze({
      A128: {
        model: "KAKZ7S4G",
        sourcePks: "SCENE/01/WK00/JIAGEYA.PKS",
        member: "KAKZ7S4G.CHRM",
        confidence: "exact",
        evidence: "Wooden stick/pipe (0.90x0.05x0.05m); sole CHRM prop in WK00/JIAGEYA.PKS matching sole prop tag a128 in WIN_.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "KEK_", label: "Guixiang (KEK)" },
      { actorTag: "RNT_", label: "Thug (RNT)" },
      { actorTag: "IKO_", label: "Thug (IKO)" },
      { actorTag: "III_", label: "Thug (III)" },
      { actorTag: "RIK_", label: "Thug (RIK)" },
      { actorTag: "KHO_", label: "Thug (KHO)" },
      { actorTag: "VUN_", label: "Thug (VUN)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "KEK_", handCode: "KEK", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/KEK" },
    ]),
  }),

  "man-mo-chores": Object.freeze({
    disc: 1,
    sceneObjects: Object.freeze({
      A148: {
        model: "WB012ZOT",
        sourcePks: "SCENE/01/WB01/SUS2.PKS",
        member: "WB012ZOT.CHRM",
        confidence: "exact",
        evidence: "Temple sweeping/dusting cloth prop (0.20x0.22x0.04m) for sole prop tag a148 in WB01/SUS2.PKS.",
      },
    }),
    extraProps: Object.freeze([
      { model: "BSUS201P", sourcePks: "SCENE/01/WB01/SUS2.PKS", member: "BSUS201P.CHRM", note: "Temple floor leaf/dust overlay in WB01/SUS2.PKS" },
      { model: "BTKU2NRG", sourcePks: "SCENE/01/WB01/SUS2.PKS", member: "BTKU2NRG.CHRM", note: "Temple sweeping area marker in WB01/SUS2.PKS" },
      { model: "BTKU2NTG", sourcePks: "SCENE/01/WB01/SUS2.PKS", member: "BTKU2NTG.CHRM", note: "Temple sweeping area marker 2 in WB01/SUS2.PKS" },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "SIZ_", label: "Temple Attendant (SIZ)" },
      { actorTag: "KNK_", label: "Hanhui (KNK)" },
      { actorTag: "SYE_", label: "Xiuying (SYE)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "SIZ_", handCode: "SIZ", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SIZ" },
      { actorTag: "KNK_", handCode: "KNK", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/KNK" },
      { actorTag: "SYE_", handCode: "SYE", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SYE" },
    ]),
  }),

  "da-yuan-ending": Object.freeze({
    disc: 1,
    sceneObjects: Object.freeze({
      A044: {
        model: "WTA0TFNG",
        sourcePks: "SCENE/01/WTA0/0034A.PKS",
        member: "WTA0TFNG.CHRM",
        confidence: "exact",
        evidence: "Overhead ceiling fan at (232.20,114.63,227.45) matching da-yuan tag a044.",
      },
      A046: {
        model: "WTA0TMAG",
        sourcePks: "SCENE/01/WTA0/0034A.PKS",
        member: "WTA0TMAG.CHRM",
        confidence: "exact",
        evidence: "Pillow at (229.60,112.32,228.36) matching da-yuan tag a046.",
      },
      A047: {
        model: "WTA0TDRG",
        sourcePks: "SCENE/01/WTA0/0034A.PKS",
        member: "WTA0TDRG.CHRM",
        confidence: "exact",
        evidence: "Da Yuan Apartments door at (231.15,111.81,224.30) matching da-yuan tag a047.",
      },
      A050: {
        model: "WTA01KGG",
        sourcePks: "SCENE/01/WTA0/0034A.PKS",
        member: "WTA01KGG.CHRM",
        confidence: "high",
        evidence: "Apartment wall fixture/mirror at (230.61,112.85,223.89) in WTA0/0034A.PKS.",
      },
      A051: {
        model: "WTA0TISG",
        sourcePks: "SCENE/01/WTA0/0034A.PKS",
        member: "WTA0TISG.CHRM",
        confidence: "exact",
        evidence: "Apartment chair at floor level (229.48,111.82,229.50) in WTA0/0034A.PKS.",
      },
      A052: {
        model: "DENR002G",
        sourcePks: "SCENE/01/WTA0/0034A.PKS",
        member: "DENR002G.CHRM",
        confidence: "exact",
        evidence: "Telephone handset at (230.11,112.72,230.18) paired above a053 in WTA0/0034A.PKS.",
      },
      A053: {
        model: "DENR001G",
        sourcePks: "SCENE/01/WTA0/0034A.PKS",
        member: "DENR001G.CHRM",
        confidence: "exact",
        evidence: "Telephone base at (230.11,112.52,230.11) paired beneath a052 in WTA0/0034A.PKS.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "KUN_", label: "Fangmei (KUN)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "KUN_", handCode: "KUN", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/KUN" },
    ]),
  }),

  "chawan-sign": Object.freeze({
    disc: 1,
    sceneObjects: Object.freeze({
      A030: {
        model: "WSY0ISNG",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "WSY0ISNG.CHRM",
        confidence: "exact",
        evidence: "Guest house register at (63.49,99.19,119.81) in WT00/0039.PKS ATH1.",
      },
      A033: {
        model: "WSY0APRG",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "WSY0APRG.CHRM",
        confidence: "exact",
        evidence: "Guest house ceiling fixture at (63.46,100.62,121.75) in WT00/0039.PKS ATH1.",
      },
      A034: {
        model: "WSY0ASNG",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "WSY0ASNG.CHRM",
        confidence: "high",
        evidence: "Guest house counter sign at (61.67,99.39,119.99) in WT00/0039.PKS ATH1.",
      },
      A035: {
        model: "WSY0IISG",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "WSY0IISG.CHRM",
        confidence: "exact",
        evidence: "Guest house clerk chair at (63.10,98.66,119.72) in WT00/0039.PKS ATH1.",
      },
      A044: {
        model: "WTA0TFNG",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "WTA0TFNG.CHRM",
        confidence: "exact",
        evidence: "Da Yuan ceiling fan at (232.20,114.74,227.45) in WT00/0039.PKS ATH5.",
      },
      A046: {
        model: "WTA0TMAG",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "WTA0TMAG.CHRM",
        confidence: "exact",
        evidence: "Da Yuan pillow at (229.59,112.38,228.37) in WT00/0039.PKS ATH5.",
      },
      A052: {
        model: "DENR002G",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "DENR002G.CHRM",
        confidence: "exact",
        evidence: "Telephone handset at (63.04,99.25,120.60) in WT00/0039.PKS ATH1.",
      },
      A053: {
        model: "DENR001G",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "DENR001G.CHRM",
        confidence: "exact",
        evidence: "Telephone base at (63.04,99.06,120.52) in WT00/0039.PKS ATH1.",
      },
      A128: {
        model: "KAKZ7S4G",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "KAKZ7S4G.CHRM",
        confidence: "exact",
        evidence: "Wooden stick/pipe in WT00/0039.PKS ATH2/ATH3 matching wude-guixiang tag a128.",
      },
      A474: {
        model: "BKOI200I",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "BKOI200I.CHRM",
        confidence: "high",
        evidence: "Book/sign item (0.16x0.23x0.03m) in WT00/0039.PKS ATH0/ATH6/ATH8.",
      },
      AA83: {
        model: "BSKM2HOI",
        sourcePks: "SCENE/01/WT00/0039.PKS",
        member: "BSKM2HOI.CHRM",
        confidence: "high",
        evidence: "Book/document item (0.16x0.23x0.01m) in WT00/0039.PKS ATH7.",
      },
    }),
    extraProps: Object.freeze([
      { model: "TOSM29JI", sourcePks: "SCENE/01/WT00/0039.PKS", member: "TOSM29JI.CHRM", note: "Additional book/sign prop in WT00/0039.PKS" },
      { model: "WTA0TDRG", sourcePks: "SCENE/01/WT00/0039.PKS", member: "WTA0TDRG.CHRM", note: "Da Yuan door prop packaged in WT00/0039.PKS" },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "TKM_", label: "Shopkeeper (TKM)" },
      { actorTag: "TNZ_", label: "Guest House Clerk (TNZ)" },
      { actorTag: "ANC_", label: "Street Contact (ANC)" },
      { actorTag: "GEN_", label: "Street Contact (GEN)" },
      { actorTag: "SBO_", label: "Street Contact (SBO)" },
      { actorTag: "CHR_", label: "Street Contact (CHR)" },
      { actorTag: "SYE_", label: "Xiuying (SYE)" },
      { actorTag: "KUN_", label: "Fangmei (KUN)" },
      { actorTag: "KIC_", label: "Shopkeeper (KIC)" },
      { actorTag: "CLY_", label: "Shopkeeper (CLY)" },
      { actorTag: "HUR_", label: "Shopkeeper (HUR)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/RYO" },
      { actorTag: "TNZ_", handCode: "TNZ", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/TNZ" },
      { actorTag: "SYE_", handCode: "SYE", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/SYE" },
      { actorTag: "KUN_", handCode: "KUN", source: "global", globalPrefix: "SCENE/01/MODEL/HAND/KUN" },
    ]),
  }),

  "airing-books": Object.freeze({
    disc: 2,
    sceneObjects: Object.freeze({
      A058: {
        model: "POTK200G",
        sourcePks: "SCENE/02/WBBK/0035.PKS",
        member: "POTK200G.CHRM",
        confidence: "exact",
        evidence: "Teapot (0.15x0.26x0.27m) at (332.15,127.70,234.57) in WBBK/0035.PKS AU03.",
      },
      AB04: {
        model: "WSC0ACHG",
        sourcePks: "SCENE/02/WBBK/0035.PKS",
        member: "WSC0ACHG.CHRM",
        confidence: "exact",
        evidence: "Teacup (0.06x0.02x0.06m) at (331.66,127.56,234.51) beside teapot a058 in WBBK/0035.PKS AU03.",
      },
      A403: {
        model: "A3BR241G",
        sourcePks: "SCENE/02/WBBK/0035.PKS",
        member: "A3BR241G.CHRM",
        confidence: "high",
        evidence: "Airing book 1 (0.04x0.40x0.30m) at (352.07,127.47,228.13) in WBBK/0035.PKS AU04.",
      },
      A404: {
        model: "A4BL221G",
        sourcePks: "SCENE/02/WBBK/0035.PKS",
        member: "A4BL221G.CHRM",
        confidence: "high",
        evidence: "Airing book 2 (0.02x0.30x0.20m) at (352.89,127.47,228.13) in WBBK/0035.PKS AU04.",
      },
      A405: {
        model: "A4BR221G",
        sourcePks: "SCENE/02/WBBK/0035.PKS",
        member: "A4BR221G.CHRM",
        confidence: "high",
        evidence: "Airing book 3 (0.02x0.30x0.20m) at (352.02,127.47,228.13) in WBBK/0035.PKS AU04.",
      },
      A406: {
        model: "B4RD221G",
        sourcePks: "SCENE/02/WBBK/0035.PKS",
        member: "B4RD221G.CHRM",
        confidence: "high",
        evidence: "Airing book 4 (0.02x0.35x0.25m) at (351.19,127.47,228.13) in WBBK/0035.PKS AU04.",
      },
    }),
    extraProps: Object.freeze([
      { model: "A5GR241G", sourcePks: "SCENE/02/WBBK/0035.PKS", member: "A5GR241G.CHRM", note: "Additional temple book prop in WBBK/0035.PKS" },
      { model: "B5RD281G", sourcePks: "SCENE/02/WBBK/0035.PKS", member: "B5RD281G.CHRM", note: "Additional temple book prop 2 in WBBK/0035.PKS" },
      { model: "WB002T1G", sourcePks: "SCENE/02/WBBK/0035.PKS", member: "WB002T1G.CHRM", note: "Temple book airing table (3.00x0.45x1.51m) in WBBK/0035.PKS" },
      { model: "WB007H1T", sourcePks: "SCENE/02/WBBK/0035.PKS", member: "WB007H1T.CHRM", note: "Temple book chest/shelf prop in WBBK/0035.PKS" },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "SYE_", label: "Xiuying (SYE)" },
      { actorTag: "KNK_", label: "Hanhui (KNK)" },
      { actorTag: "KUN_", label: "Fangmei (KUN)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/RYO" },
      { actorTag: "SYE_", handCode: "SYE", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/SYE" },
      { actorTag: "KNK_", handCode: "KNK", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/KNK" },
      { actorTag: "KUN_", handCode: "KUN", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/KUN" },
    ]),
  }),

  "man-mo-bistro": Object.freeze({
    disc: 2,
    sceneObjects: Object.freeze({
      A020: {
        model: "CHRW1T1G",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "CHRW1T1G.CHRM",
        confidence: "exact",
        evidence: "Bistro wooden stool 1 (0.33x0.45x0.33m) at floor level (217.85,104.50,213.13) in TOFB/0047.PKS.",
      },
      A021: {
        model: "CHRW1T1G",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "CHRW1T1G.CHRM",
        confidence: "exact",
        evidence: "Bistro wooden stool 2 at floor level (218.49,104.50,212.56) in TOFB/0047.PKS.",
      },
      A022: {
        model: "CHRW1T1G",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "CHRW1T1G.CHRM",
        confidence: "exact",
        evidence: "Bistro wooden stool 3 at floor level (219.01,104.50,212.17) in TOFB/0047.PKS.",
      },
      A437: {
        model: "CHRW1T1G",
        sourcePks: "SCENE/02/TOFB/0048.PKS",
        member: "CHRW1T1G.CHRM",
        confidence: "exact",
        evidence: "Bistro wooden stool 4 at floor level (218.49,104.50,212.56) in TOFB/0048.PKS ATH2.",
      },
      A418: {
        model: "ENTW1T1G",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "ENTW1T1G.CHRM",
        confidence: "high",
        evidence: "Round bistro table (1.20x1.05x1.20m) at (217.06,104.50,210.82) in TOFB/0047.PKS.",
      },
      A137: {
        model: "ENTW1T2G",
        sourcePks: "SCENE/02/TOFB/0048.PKS",
        member: "ENTW1T2G.CHRM",
        confidence: "high",
        evidence: "Round bistro table 2 (1.20x0.75x1.20m) in TOFB/0048.PKS ATH2.",
      },
      A138: {
        model: "ENTW1T2G",
        sourcePks: "SCENE/02/TOFB/0048.PKS",
        member: "ENTW1T2G.CHRM",
        confidence: "high",
        evidence: "Round bistro table 3 in TOFB/0048.PKS ATH2.",
      },
      A139: {
        model: "ENTW1T3G",
        sourcePks: "SCENE/02/TOFB/0048.PKS",
        member: "ENTW1T3G.CHRM",
        confidence: "high",
        evidence: "Round bistro table 4 in TOFB/0048.PKS ATH2.",
      },
      A141: {
        model: "ENTW1T3G",
        sourcePks: "SCENE/02/TOFB/0048.PKS",
        member: "ENTW1T3G.CHRM",
        confidence: "high",
        evidence: "Round bistro table 5 in TOFB/0048.PKS ATH2.",
      },
      A412: {
        model: "ROUS200G",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "ROUS200G.CHRM",
        confidence: "exact",
        evidence: "Tabletop candle/lamp (0.09x0.15x0.19m) at tabletop height (218.18,105.25,212.44) in TOFB/0047.PKS & 0048.PKS.",
      },
      A420: {
        model: "WNS41DRG",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "WNS41DRG.CHRM",
        confidence: "exact",
        evidence: "Bistro door leaf 1 (0.90x2.10x0.21m) at (215.34,104.50,209.93) in TOFB/0047.PKS & 0048.PKS.",
      },
      A421: {
        model: "WNS41DRG",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "WNS41DRG.CHRM",
        confidence: "exact",
        evidence: "Bistro door leaf 2 at (214.07,104.50,211.20) in TOFB/0047.PKS & 0048.PKS.",
      },
      A047: {
        model: "WTA0TDRG",
        sourcePks: "SCENE/02/TOFB/0048.PKS",
        member: "WTA0TDRG.CHRM",
        confidence: "exact",
        evidence: "Interior door (0.90x2.10x0.21m) at (214.07,104.50,211.20) in TOFB/0048.PKS ATH2.",
      },
      AA42: {
        model: "WNWR1G1G",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "WNWR1G1G.CHRM",
        confidence: "high",
        evidence: "Bistro window glass 1 (1.53x1.06x0.05m) in TOFB/0047.PKS ATH0.",
      },
      AA43: {
        model: "WNWR1G2G",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "WNWR1G2G.CHRM",
        confidence: "high",
        evidence: "Bistro window glass 2 (1.53x1.06x0.00m) in TOFB/0047.PKS ATH0.",
      },
      AA73: {
        model: "LETT1L1G",
        sourcePks: "SCENE/02/TOFB/0048.PKS",
        member: "LETT1L1G.CHRM",
        confidence: "exact",
        evidence: "Yuanda Zhu's letter (0.25x0.03x0.21m) in TOFB/0048.PKS ATH2.",
      },
      A073: {
        model: "PIPS7S4G",
        sourcePks: "SCENE/02/TOFB/0048.PKS",
        member: "PIPS7S4G.CHRM",
        confidence: "exact",
        evidence: "Pipe/weapon prop (0.05x0.90x0.05m); sole prop tag in TOFB/0048.PKS ATH3/ATH4/ATH5.",
      },
      AA96: {
        model: "AR002BID",
        sourcePks: "SCENE/02/TOFB/0047.PKS",
        member: "AR002BID.CHRM",
        confidence: "high",
        evidence: "Bottle prop (0.07x0.29x0.06m) in TOFB/0047.PKS / 0048.PKS.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "CHO_", label: "Zhang Shuqin (CHO)" },
      { actorTag: "SBO_", label: "Yellow Head Thug (SBO)" },
      { actorTag: "MRC_", label: "Yellow Head Thug (MRC)" },
      { actorTag: "SCX_", label: "Yellow Head Thug (SCX)" },
      { actorTag: "CHR_", label: "Yellow Head Thug (CHR)" },
      { actorTag: "SKH_", label: "Yellow Head Thug (SKH)" },
      { actorTag: "SBK_", label: "Yellow Head Thug (SBK)" },
      { actorTag: "RKN_", label: "Yellow Head Thug (RKN)" },
      { actorTag: "GEN_", label: "Yellow Head Thug (GEN)" },
      { actorTag: "ESY_", label: "Yellow Head Thug (ESY)" },
      { actorTag: "YOH_", label: "Yellow Head Thug (YOH)" },
      { actorTag: "YUA_", label: "Yuan (YUA)" },
      { actorTag: "SEE_", label: "Yellow Head Thug (SEE)" },
      { actorTag: "III_", label: "Yellow Head Thug (III)" },
      { actorTag: "SYE_", label: "Xiuying (SYE)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/RYO" },
      { actorTag: "CHO_", handCode: "CHO", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/CHO" },
      { actorTag: "YUA_", handCode: "YUA", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/YUA" },
      { actorTag: "SYE_", handCode: "SYE", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/SYE" },
    ]),
  }),

  "beverly-hills-wharf": Object.freeze({
    disc: 2,
    sceneObjects: Object.freeze({
      A358: {
        model: "RADK2HIG",
        sourcePks: "SCENE/02/AB00/0056A.PKS",
        member: "RADK2HIG.CHRM",
        confidence: "exact",
        evidence: "Cool Z's boombox (0.70x0.27x0.15m) at (286.44,96.74,592.53) in AB00/0056A.PKS 056A/056B/056C.",
      },
      A118: {
        model: "ABR0XHDG",
        sourcePks: "SCENE/02/AB00/0056A.PKS",
        member: "ABR0XHDG.CHRM",
        confidence: "exact",
        evidence: "Small handheld item (0.09x0.01x0.08m) at (287.41,95.00,592.93) in AB00/0056A.PKS 056B/056C.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "SAM_", label: "Sam (SAM)" },
      { actorTag: "LLY_", label: "Larry (LLY)" },
      { actorTag: "CLJ_", label: "Cool Z (CLJ)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/RYO" },
      { actorTag: "SAM_", handCode: "SAM", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/SAM" },
      { actorTag: "LLY_", handCode: "LLY", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/LLY" },
      { actorTag: "CLJ_", handCode: "CLJ", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/CLJ" },
    ]),
  }),

  "ren-of-the-heavens": Object.freeze({
    disc: 2,
    sceneObjects: Object.freeze({
      AA48: {
        model: "CWDW101G",
        sourcePks: "SCENE/02/AK00/0080A.PKS",
        member: "CWDW101G.CHRM",
        confidence: "exact",
        evidence: "Door prop (0.90x2.10x0.21m); sole CHRM prop in AK00/0080A.PKS matching sole prop tag aa48.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "REN_", label: "Wuying Ren (REN)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/RYO" },
      { actorTag: "REN_", handCode: "REN", source: "global", globalPrefix: "SCENE/02/MODEL/HAND/REN" },
    ]),
  }),

  "kowloon-arrival": Object.freeze({
    disc: 3,
    sceneObjects: Object.freeze({}),
    extraProps: Object.freeze([
      {
        model: "MAPUMQ1G",
        sourcePks: "SCENE/03/Q100/MPK00.PKS",
        member: "MAPUMQ1G.CHRM",
        confidence: "high",
        evidence: "Thousand White Quarter map kiosk prop (0.48x1.73x0.60m) in Q100/MPK00.PKS.",
      },
    ]),
    secondaryActors: Object.freeze([]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/RYO" },
    ]),
  }),

  "kowloon-rens-hideout": Object.freeze({
    disc: 3,
    sceneObjects: Object.freeze({
      A014: {
        model: "RADK0W1G",
        sourcePks: "SCENE/03/QRR0/0201A2.PKS",
        member: "RADK0W1G.CHRM",
        confidence: "high",
        evidence: "Boombox prop (0.70x0.27x0.15m) in QRR0/0201A2.PKS REN2.",
      },
      A207: {
        model: "QRR0TCHG",
        sourcePks: "SCENE/03/QRR0/0201A2.PKS",
        member: "QRR0TCHG.CHRM",
        confidence: "high",
        evidence: "Hideout chair prop (0.38x0.90x0.45m) in QRR0/0201A2.PKS and 0225.PKS.",
      },
      A270: {
        model: "QRR0TTEG",
        sourcePks: "SCENE/03/QRR0/0201A2.PKS",
        member: "QRR0TTEG.CHRM",
        confidence: "high",
        evidence: "Hideout table prop (1.51x1.20x1.51m) in QRR0/0201A2.PKS and 0225.PKS.",
      },
      A326: {
        model: "QRR0DR1G",
        sourcePks: "SCENE/03/QRR0/0201A2.PKS",
        member: "QRR0DR1G.CHRM",
        confidence: "high",
        evidence: "Hideout door prop (0.90x2.10x0.21m) in QRR0/0201A2.PKS and 0225.PKS.",
      },
      A300: {
        model: "QRR0XLIG",
        sourcePks: "SCENE/03/QRR0/0225.PKS",
        member: "QRR0XLIG.CHRM",
        confidence: "high",
        evidence: "Hideout light/fixture prop (1.12x1.04x0.51m) in QRR0/0225.PKS.",
      },
    }),
    extraProps: Object.freeze([
      {
        model: "QRC0ZGBG",
        sourcePks: "SCENE/03/QRR0/0225.PKS",
        member: "QRC0ZGBG.CHRM",
        confidence: "high",
        evidence: "Hideout box prop (0.30x0.35x0.30m) in QRR0/0225.PKS.",
      },
      {
        model: "QRR0201G",
        sourcePks: "SCENE/03/QRR0/0225.PKS",
        member: "QRR0201G.CHRM",
        confidence: "high",
        evidence: "Hideout tabletop item (0.31x0.06x0.27m) in QRR0/0225.PKS.",
      },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "REN_", label: "Wuying Ren (REN)" },
      { actorTag: "CLJ_", label: "Cool Z (CLJ)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/RYO" },
      { actorTag: "REN_", handCode: "REN", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/REN" },
      { actorTag: "CLJ_", handCode: "CLJ", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/CLJ" },
    ]),
  }),

  "kowloon-yuans-room": Object.freeze({
    disc: 3,
    sceneObjects: Object.freeze({
      A336: {
        model: "TANA0DRD",
        sourcePks: "SCENE/03/QEDJ/9KAN.PKS",
        member: "TANA0DRD.CHRM",
        confidence: "high",
        evidence: "Cabinet/shelf door prop (1.50x2.13x0.68m) for sole prop tag a336 in QEDJ/9KAN.PKS A020/A030.",
      },
    }),
    extraProps: Object.freeze([
      {
        model: "HBOX200G",
        sourcePks: "SCENE/03/QEDJ/9KAN.PKS",
        member: "HBOX200G.CHRM",
        confidence: "high",
        evidence: "Small box prop (0.12x0.05x0.08m) in QEDJ/9KAN.PKS.",
      },
      {
        model: "QCHN2Q2T",
        sourcePks: "SCENE/03/QEDJ/9KAN.PKS",
        member: "QCHN2Q2T.CHRM",
        confidence: "high",
        evidence: "Chain/item prop (0.10x0.16x0.22m) in QEDJ/9KAN.PKS.",
      },
      {
        model: "QEDJHCRG",
        sourcePks: "SCENE/03/QEDJ/9KAN.PKS",
        member: "QEDJHCRG.CHRM",
        confidence: "high",
        evidence: "Curtain/partition prop (1.50x2.50x0.10m) in QEDJ/9KAN.PKS.",
      },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "REN_", label: "Wuying Ren (REN)" },
      { actorTag: "CHO_", label: "Zhang Shuqin (CHO)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/RYO" },
      { actorTag: "REN_", handCode: "REN", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/REN" },
      { actorTag: "CHO_", handCode: "CHO", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/CHO" },
    ]),
  }),

  "kowloon-yuanda-zhu": Object.freeze({
    disc: 3,
    sceneObjects: Object.freeze({
      A321: {
        model: "QDKJXDRG",
        sourcePks: "SCENE/03/QDKJ/QDSA.PKS",
        member: "QDKJXDRG.CHRM",
        confidence: "high",
        evidence: "Ghost Hall room door (0.90x2.10x0.21m) in QDKJ/QDSA.PKS KOH0.",
      },
      A454: {
        model: "QDKJTMDG",
        sourcePks: "SCENE/03/QDKJ/QDSA.PKS",
        member: "QDKJTMDG.CHRM",
        confidence: "high",
        evidence: "Ghost Hall panel/window prop (0.90x1.20x0.04m) in QDKJ/QDSA.PKS INE0.",
      },
      A806: {
        model: "QDKJ701G",
        sourcePks: "SCENE/03/QDKJ/QDSA.PKS",
        member: "QDKJ701G.CHRM",
        confidence: "high",
        evidence: "Small handheld prop (0.07x0.30x0.25m) in QDKJ/QDSA.PKS INE0.",
      },
      A834: {
        model: "QDKJAN3G",
        sourcePks: "SCENE/03/QDKJ/QDSA.PKS",
        member: "QDKJAN3G.CHRM",
        confidence: "high",
        evidence: "Scroll/document prop (0.08x0.01x0.21m) in QDKJ/QDSA.PKS SGT0.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "REN_", label: "Wuying Ren (REN)" },
      { actorTag: "SGT_", label: "Yuanda Zhu (SGT)" },
      { actorTag: "YUA_", label: "Yuan (YUA)" },
      { actorTag: "TGY_", label: "Dou Niu (TGY)" },
      { actorTag: "MRC_", label: "Yellow Head Thug (MRC)" },
      { actorTag: "SCX_", label: "Yellow Head Thug (SCX)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/RYO" },
      { actorTag: "REN_", handCode: "REN", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/REN" },
      { actorTag: "SGT_", handCode: "SGT", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/SGT" },
      { actorTag: "YUA_", handCode: "YUA", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/YUA" },
      { actorTag: "TGY_", handCode: "TGY", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/TGY" },
    ]),
  }),

  "kowloon-yellow-head-rooftop": Object.freeze({
    disc: 3,
    sceneObjects: Object.freeze({
      A334: {
        model: "HELI200P",
        sourcePks: "SCENE/03/QFRR/STEPAUTH.PKS",
        member: "HELI200P.CHRM",
        confidence: "exact",
        evidence: "Lan Di's helicopter (11.40x4.09x14.57m) in QFRR/STEPAUTH.PKS AUTH and TGLB.PKS AU_7.",
      },
      A372: {
        model: "HELI2PRT",
        sourcePks: "SCENE/03/QFRR/STEPAUTH.PKS",
        member: "HELI2PRT.CHRM",
        confidence: "exact",
        evidence: "Helicopter rotor/door assembly (0.85x2.17x1.99m) in QFRR/STEPAUTH.PKS AUTH and TGLB.PKS AU_7.",
      },
      AA72: {
        model: "HSIG200T",
        sourcePks: "SCENE/03/QFRR/STEPAUTH.PKS",
        member: "HSIG200T.CHRM",
        confidence: "exact",
        evidence: "Helicopter rope ladder (1.11x4.04x0.75m) in QFRR/STEPAUTH.PKS AUTH and TGLB.PKS AU_7.",
      },
      A532: {
        model: "KISU200G",
        sourcePks: "SCENE/03/QFRR/STEPAUTH.PKS",
        member: "KISU200G.CHRM",
        confidence: "exact",
        evidence: "Rooftop chair/restraint prop (0.62x0.91x1.04m) in QFRR/STEPAUTH.PKS AUTH and TGLB.PKS AU_1/AU_2/AU_7.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "JOP_", label: "Joy (JOP)" },
      { actorTag: "REN_", label: "Wuying Ren (REN)" },
      { actorTag: "SGT_", label: "Yuanda Zhu (SGT)" },
      { actorTag: "TGY_", label: "Dou Niu (TGY)" },
      { actorTag: "SRY_", label: "Lan Di (SRY)" },
      { actorTag: "WON_", label: "Wong (WON)" },
      { actorTag: "SYE_", label: "Xiuying (SYE)" },
      { actorTag: "ESY_", label: "Yellow Head Guard (ESY)" },
      { actorTag: "KF5_", label: "Yellow Head Guard (KF5)" },
      { actorTag: "BF8_", label: "Yellow Head Guard (BF8)" },
      { actorTag: "BF1_", label: "Yellow Head Guard (BF1)" },
      { actorTag: "BF9_", label: "Yellow Head Guard (BF9)" },
      { actorTag: "BF7_", label: "Yellow Head Guard (BF7)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/RYO" },
      { actorTag: "JOP_", handCode: "JOP", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/JOP" },
      { actorTag: "REN_", handCode: "REN", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/REN" },
      { actorTag: "SGT_", handCode: "SGT", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/SGT" },
      { actorTag: "TGY_", handCode: "TGY", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/TGY" },
      { actorTag: "SRY_", handCode: "SRY", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/SRY" },
      { actorTag: "WON_", handCode: "WON", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/WON" },
      { actorTag: "SYE_", handCode: "SYE", source: "global", globalPrefix: "SCENE/03/MODEL/HAND/SYE" },
    ]),
  }),

  "guilin-langhuishan": Object.freeze({
    disc: 4,
    sceneObjects: Object.freeze({
      A143: {
        model: "SHIP902G",
        sourcePks: "SCENE/04/KRH1/MPK00.PKS",
        member: "SHIP902G.CHRM",
        confidence: "exact",
        evidence: "Guilin river ferry (17.71x7.83x28.00m) in KRH1/MAPINFO.BIN SCEX.",
      },
      A205: {
        model: "KRH13ITG",
        sourcePks: "SCENE/04/KRH1/MPK00.PKS",
        member: "KRH13ITG.CHRM",
        confidence: "high",
        evidence: "Pier gangplank (0.60x0.08x1.65m) in KRH1/MAPINFO.BIN SCEX.",
      },
      A443: {
        model: "KABS503G",
        sourcePks: "SCENE/04/KRH1/MPK00.PKS",
        member: "KABS503G.CHRM",
        confidence: "high",
        evidence: "Traveler luggage prop (0.75x0.65x0.25m) in KRH1/MAPINFO.BIN SCEX.",
      },
      A444: {
        model: "KABS506G",
        sourcePks: "SCENE/04/KRH1/MPK00.PKS",
        member: "KABS506G.CHRM",
        confidence: "high",
        evidence: "Traveler luggage prop (0.75x0.65x0.25m) in KRH1/MAPINFO.BIN SCEX.",
      },
      A445: {
        model: "KABS509G",
        sourcePks: "SCENE/04/KRH1/MPK00.PKS",
        member: "KABS509G.CHRM",
        confidence: "high",
        evidence: "Traveler luggage prop (0.75x0.65x0.25m) in KRH1/MAPINFO.BIN SCEX.",
      },
      A219: {
        model: "WRC0AKGG",
        sourcePks: "SCENE/04/KRH1/MPK00.PKS",
        member: "WRC0AKGG.CHRM",
        confidence: "high",
        evidence: "Pier cargo basket prop (0.72x0.68x0.72m) in KRH1/MAPINFO.BIN SCEX.",
      },
    }),
    extraProps: Object.freeze([]),
    secondaryActors: Object.freeze([
      { actorTag: "CH1_", label: "Guilin Passenger (CH1)" },
      { actorTag: "HAK_", label: "Guilin Boatman (HAK)" },
      { actorTag: "CH5_", label: "Guilin Passenger (CH5)" },
      { actorTag: "CH6_", label: "Guilin Passenger (CH6)" },
      { actorTag: "SYO_", label: "Guilin Local (SYO)" },
      { actorTag: "UGN_", label: "Guilin Local (UGN)" },
      { actorTag: "AA1_", label: "Guilin Local (AA1)" },
      { actorTag: "KNT_", label: "Guilin Local (KNT)" },
      { actorTag: "LYO_", label: "Guilin Local (LYO)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/RYO" },
      { actorTag: "SYO_", handCode: "SYO", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/SYO" },
    ]),
  }),

  "guilin-path-to-bailu": Object.freeze({
    disc: 4,
    sceneObjects: Object.freeze({
      AA00: {
        model: "MON02L4P",
        sourcePks: "SCENE/04/KWW1/MPK00.PKS",
        member: "MON02L4P.CHRM",
        confidence: "high",
        evidence: "Guilin woods butterfly prop (0.10x0.07x0.06m) in KWW1/MPK00.PKS AT00.",
      },
      AA02: {
        model: "MONY2L4P",
        sourcePks: "SCENE/04/KWW1/MPK00.PKS",
        member: "MONY2L4P.CHRM",
        confidence: "high",
        evidence: "Guilin woods yellow butterfly prop (0.10x0.07x0.06m) in KWW1/MPK00.PKS AT00.",
      },
      A996: {
        model: "TYOA2L4P",
        sourcePks: "SCENE/04/KWW1/MPK00.PKS",
        member: "TYOA2L4P.CHRM",
        confidence: "high",
        evidence: "Guilin woods swallowtail butterfly prop (0.15x0.10x0.09m) in KWW1/MPK00.PKS AT00.",
      },
      A998: {
        model: "TYOB2L4P",
        sourcePks: "SCENE/04/KWW1/MPK00.PKS",
        member: "TYOB2L4P.CHRM",
        confidence: "high",
        evidence: "Guilin woods butterfly prop (0.18x0.12x0.11m) in KWW1/MPK00.PKS AT00.",
      },
    }),
    extraProps: Object.freeze([
      {
        model: "TYOC2L4P",
        sourcePks: "SCENE/04/KWW1/MPK00.PKS",
        member: "TYOC2L4P.CHRM",
        confidence: "high",
        evidence: "Guilin woods butterfly prop (0.22x0.15x0.13m) in KWW1/MPK00.PKS.",
      },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "SIN_", label: "Shenhua Ling (SIN)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/RYO" },
      { actorTag: "SIN_", handCode: "SIN", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/SIN" },
    ]),
  }),

  "guilin-shenhuas-house": Object.freeze({
    disc: 4,
    sceneObjects: Object.freeze({
      A349: {
        model: "KSH1OD0G",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "KSH1OD0G.CHRM",
        confidence: "high",
        evidence: "Shenhua's house door prop (0.90x2.10x0.21m) in KSH1/MPK00.PKS A102/A282.",
      },
      A246: {
        model: "KSH1OKIG",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "KSH1OKIG.CHRM",
        confidence: "high",
        evidence: "Shenhua Tree / courtyard prop (2.97x1.56x3.39m) in KSH1/MPK00.PKS A102.",
      },
      AB09: {
        model: "PNX02H6G",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "PNX02H6G.CHRM",
        confidence: "high",
        evidence: "Phoenix Mirror prop (0.15x0.02x0.15m) in KSH1/MPK00.PKS A103/A105/A106.",
      },
      A726: {
        model: "KSH1OS0G",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "KSH1OS0G.CHRM",
        confidence: "high",
        evidence: "Shenhua's house tabletop item (0.14x0.03x0.20m) in KSH1/MPK00.PKS A103/A105/A106/A370/A371.",
      },
      A728: {
        model: "KSH1OH1G",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "KSH1OH1G.CHRM",
        confidence: "high",
        evidence: "Shenhua's house handheld prop (0.30x0.02x0.02m) in KSH1/MPK00.PKS A103/A105/A106/A370/A371.",
      },
      A345: {
        model: "USAG200T",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "USAG200T.CHRM",
        confidence: "high",
        evidence: "Rabbit/forest prop (0.19x0.29x0.46m) in KSH1/MPK00.PKS A104.",
      },
      A016: {
        model: "KAGOH01G",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "KAGOH01G.CHRM",
        confidence: "high",
        evidence: "Woven basket prop (0.45x0.22x0.23m) in KSH1/MPK00.PKS A431.",
      },
    }),
    extraProps: Object.freeze([
      {
        model: "PHNX2PKG",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "PHNX2PKG.CHRM",
        confidence: "high",
        evidence: "Phoenix Mirror emblem prop (0.15x0.00x0.15m) in KSH1/MPK00.PKS.",
      },
      {
        model: "KSH1H00G",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "KSH1H00G.CHRM",
        confidence: "high",
        evidence: "Shenhua's house wooden tray/box (0.41x0.08x0.35m) in KSH1/MPK00.PKS.",
      },
      {
        model: "WSC0AC2G",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "WSC0AC2G.CHRM",
        confidence: "high",
        evidence: "Teacup prop (0.08x0.08x0.08m) in KSH1/MPK00.PKS.",
      },
      {
        model: "WSC0AP5G",
        sourcePks: "SCENE/04/KSH1/MPK00.PKS",
        member: "WSC0AP5G.CHRM",
        confidence: "high",
        evidence: "Teapot prop (0.25x0.19x0.14m) in KSH1/MPK00.PKS.",
      },
    ]),
    secondaryActors: Object.freeze([
      { actorTag: "SIN_", label: "Shenhua Ling (SIN)" },
      { actorTag: "SNP_", label: "Yuan / Shenhua's Father (SNP)" },
      { actorTag: "SNM_", label: "Shenhua's Mother (SNM)" },
      { actorTag: "SN5_", label: "Young Shenhua (SN5)" },
      { actorTag: "LRY_", label: "Young Ryo / Flashback (LRY)" },
      { actorTag: "IWA_", label: "Iwao Hazuki (IWA)" },
    ]),
    hands: Object.freeze([
      { actorTag: "RYO_", handCode: "RYO", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/RYO" },
      { actorTag: "SIN_", handCode: "SIN", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/SIN" },
      { actorTag: "SNP_", handCode: "SNP", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/SNP" },
      { actorTag: "SNM_", handCode: "SNM", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/SNM" },
      { actorTag: "SN5_", handCode: "SN5", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/SN5" },
      { actorTag: "LRY_", handCode: "LRY", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/LRY" },
      { actorTag: "IWA_", handCode: "IWA", source: "global", globalPrefix: "SCENE/04/MODEL/HAND/IWA" },
    ]),
  }),
});

export function extractShenmue2StoryPropsAndHands({
  discRoot: discRootInput,
  outputRoot = DEFAULT_OUTPUT_ROOT,
  checkOnly = false,
} = {}) {
  const discRootCache = new Map();
  const getDiscRoot = (disc = 1) => {
    if (!discRootCache.has(disc)) {
      discRootCache.set(disc, normalizeDiscRoot(discRootInput, disc));
    }
    return discRootCache.get(disc);
  };

  const humansCache = new Map();
  const getHumans = (disc = 1) => {
    if (!humansCache.has(disc)) {
      humansCache.set(disc, loadHumansArchive(getDiscRoot(disc), disc));
    }
    return humansCache.get(disc);
  };

  const extractActorWithFallback = (disc, actorTag) => {
    const primary = getHumans(disc);
    if (primary.hasActor(actorTag)) return primary.extractActor(actorTag);
    if (disc !== 1) {
      const fallback = getHumans(1);
      if (fallback.hasActor(actorTag)) return fallback.extractActor(actorTag);
    }
    return primary.extractActor(actorTag);
  };

  const pksCache = new Map();
  const pkfCache = new Map();

  const loadPks = (disc, relPath) => {
    const key = `${disc}:${relPath}`;
    if (!pksCache.has(key)) {
      const absPath = path.join(getDiscRoot(disc), relPath);
      if (!fs.existsSync(absPath)) throw new Error(`Missing Disc ${disc} PKS: ${relPath}`);
      pksCache.set(key, parseShenmue2Pks(fs.readFileSync(absPath)));
    }
    return pksCache.get(key);
  };

  const loadPkf = (disc, pksRelPath) => {
    const pkfRelPath = pksRelPath.replace(/\.PKS$/i, ".PKF");
    const key = `${disc}:${pkfRelPath}`;
    if (!pkfCache.has(key)) {
      const absPath = path.join(getDiscRoot(disc), pkfRelPath);
      if (!fs.existsSync(absPath)) throw new Error(`Missing Disc ${disc} PKF: ${pkfRelPath}`);
      pkfCache.set(key, parsePakfTextures(fs.readFileSync(absPath), pkfRelPath));
    }
    return pkfCache.get(key);
  };

  const stagedWrites = new Map();
  const registerWrite = (relAssetPath, bytes) => {
    const buf = Buffer.from(bytes);
    const hash = sha256(buf);
    const existing = stagedWrites.get(relAssetPath);
    if (existing) {
      if (existing.sha256 !== hash || existing.bytes.length !== buf.length) {
        throw new Error(`Conflicting staged asset bytes for ${relAssetPath}`);
      }
      return existing;
    }
    const entry = { assetPath: relAssetPath, bytes: buf, byteLength: buf.length, sha256: hash };
    stagedWrites.set(relAssetPath, entry);
    return entry;
  };

  const packs = {};
  let totalProps = 0;
  let totalSceneObjects = 0;
  let totalSecondaryActors = 0;
  let totalHandPairs = 0;

  for (const [packId, spec] of Object.entries(PACK_EXTRACTION_SPECS)) {
    const disc = spec.disc ?? 1;
    const packPrefix = `play/assets/shenmue2/${packId}`;
    const propsDir = `${packPrefix}/props`;
    const handsDir = `${packPrefix}/hands`;
    const actorsDir = `${packPrefix}/actors`;

    const stagedPropModels = new Map();
    const ensureStagedProp = (modelName, sourcePks, memberName) => {
      if (stagedPropModels.has(modelName)) return stagedPropModels.get(modelName);
      const pks = loadPks(disc, sourcePks);
      const pkf = loadPkf(disc, sourcePks);
      const member = pks.entry(memberName, { required: true });
      const modelBytes = Buffer.from(member.data);
      const stats = inspectMt7Stats(modelBytes);
      const texPack = buildFilteredTexturePack(modelBytes, pkf, `${sourcePks}::${memberName}`);

      const browserFilename = `${modelName}.MT7`;
      const assetPath = `${propsDir}/${browserFilename}`;
      const modelWrite = registerWrite(assetPath, modelBytes);

      let textureAssetPath = null;
      let textureWrite = null;
      if (texPack.buffer) {
        textureAssetPath = `${propsDir}/${modelName}_textures.bin`;
        textureWrite = registerWrite(textureAssetPath, texPack.buffer);
      }

      const record = {
        model: modelName,
        browserFilename,
        assetPath,
        ...(textureAssetPath ? { textureAssetPath } : {}),
        assetFormat: "MT7",
        byteLength: modelWrite.byteLength,
        sha256: modelWrite.sha256,
        ...(textureWrite ? {
          textureByteLength: textureWrite.byteLength,
          textureSha256: textureWrite.sha256,
          textureCount: texPack.textureCount,
        } : { textureCount: 0 }),
        missingTextureIds: texPack.missingTextureIds,
        sourceArchive: `disc${disc}/data/${sourcePks}`,
        sourceMember: memberName,
        ...stats,
      };
      stagedPropModels.set(modelName, record);
      totalProps += 1;
      return record;
    };

    const sceneObjects = {};
    for (const [actorTag, objSpec] of Object.entries(spec.sceneObjects)) {
      const staged = ensureStagedProp(objSpec.model, objSpec.sourcePks, objSpec.member);
      sceneObjects[actorTag] = {
        model: staged.model,
        browserFilename: staged.browserFilename,
        assetPath: staged.assetPath,
        ...(staged.textureAssetPath ? { textureAssetPath: staged.textureAssetPath } : {}),
        assetFormat: "MT7",
        confidence: objSpec.confidence,
        evidence: objSpec.evidence,
        sourceArchive: staged.sourceArchive,
        sourceMember: staged.sourceMember,
        signature: staged.signature,
        nodeCount: staged.nodeCount,
        vertexCount: staged.vertexCount,
        boundingBox: staged.boundingBox,
        byteLength: staged.byteLength,
        sha256: staged.sha256,
        ...(staged.textureSha256 ? { textureSha256: staged.textureSha256 } : {}),
      };
      totalSceneObjects += 1;
    }

    const extraProps = (spec.extraProps || []).map((extra) => {
      const staged = ensureStagedProp(extra.model, extra.sourcePks, extra.member);
      return {
        model: staged.model,
        browserFilename: staged.browserFilename,
        assetPath: staged.assetPath,
        ...(staged.textureAssetPath ? { textureAssetPath: staged.textureAssetPath } : {}),
        assetFormat: "MT7",
        note: extra.note,
        sourceArchive: staged.sourceArchive,
        sourceMember: staged.sourceMember,
        signature: staged.signature,
        nodeCount: staged.nodeCount,
        vertexCount: staged.vertexCount,
        boundingBox: staged.boundingBox,
        byteLength: staged.byteLength,
        sha256: staged.sha256,
      };
    });

    const packageActors = {};
    for (const actorSpec of spec.secondaryActors || []) {
      const extracted = extractActorWithFallback(disc, actorSpec.actorTag);
      const browserFilename = `${extracted.modelCode}.MT7`;
      const assetPath = `${actorsDir}/${browserFilename}`;
      const modelWrite = registerWrite(assetPath, extracted.modelBytes);
      let textureAssetPath = null;
      let textureWrite = null;
      if (extracted.textureBytes) {
        textureAssetPath = `${actorsDir}/${extracted.modelCode}_textures.bin`;
        textureWrite = registerWrite(textureAssetPath, extracted.textureBytes);
      }
      packageActors[extracted.actorTag] = {
        label: actorSpec.label,
        modelCode: extracted.modelCode,
        assetPath,
        ...(textureAssetPath ? { textureAssetPath } : {}),
        browserFilename,
        assetFormat: "MT7",
        characterScale: 1,
        sourceArchive: `disc${extracted.disc}/data/SCENE/0${extracted.disc}/NPC/HUMANS.AFS`,
        humansRow: extracted.humansRow,
        signature: extracted.stats.signature,
        nodeCount: extracted.stats.nodeCount,
        vertexCount: extracted.stats.vertexCount,
        byteLength: modelWrite.byteLength,
        sha256: modelWrite.sha256,
        ...(textureWrite ? {
          textureByteLength: textureWrite.byteLength,
          textureSha256: textureWrite.sha256,
        } : {}),
      };
      totalSecondaryActors += 1;
    }

    const handAssets = {};
    for (const handSpec of spec.hands || []) {
      let leftBytes;
      let rightBytes;
      let pakf = null;
      let sourcePath;
      if (handSpec.source === "global") {
        const primaryPrefix = handSpec.globalPrefix || `SCENE/0${disc}/MODEL/HAND/${handSpec.handCode}`;
        const primaryLeft = path.join(getDiscRoot(disc), `${primaryPrefix}_TL.MT7`);
        const primaryRight = path.join(getDiscRoot(disc), `${primaryPrefix}_TR.MT7`);
        if (fs.existsSync(primaryLeft) && fs.existsSync(primaryRight)) {
          leftBytes = fs.readFileSync(primaryLeft);
          rightBytes = fs.readFileSync(primaryRight);
          sourcePath = `disc${disc}/data/${primaryPrefix}_T[LR].MT7`;
        } else if (disc !== 1) {
          const fallbackPrefix = `SCENE/01/MODEL/HAND/${handSpec.handCode}`;
          leftBytes = fs.readFileSync(path.join(getDiscRoot(1), `${fallbackPrefix}_TL.MT7`));
          rightBytes = fs.readFileSync(path.join(getDiscRoot(1), `${fallbackPrefix}_TR.MT7`));
          sourcePath = `disc1/data/${fallbackPrefix}_T[LR].MT7`;
        } else {
          throw new Error(`Missing Disc ${disc} hand models: ${primaryPrefix}_T[LR].MT7`);
        }
      } else {
        const pks = loadPks(disc, handSpec.sourcePks);
        pakf = loadPkf(disc, handSpec.sourcePks);
        leftBytes = Buffer.from(pks.entry(handSpec.leftMember, { required: true }).data);
        rightBytes = Buffer.from(pks.entry(handSpec.rightMember, { required: true }).data);
        sourcePath = `disc${disc}/data/${handSpec.sourcePks}`;
      }

      const leftStats = inspectMt7Stats(leftBytes);
      const rightStats = inspectMt7Stats(rightBytes);
      const leftFile = `${handSpec.handCode}_TL.MT7`;
      const rightFile = `${handSpec.handCode}_TR.MT7`;
      const leftAssetPath = `${handsDir}/${leftFile}`;
      const rightAssetPath = `${handsDir}/${rightFile}`;
      const leftWrite = registerWrite(leftAssetPath, leftBytes);
      const rightWrite = registerWrite(rightAssetPath, rightBytes);

      let textureAssetPath = null;
      let textureWrite = null;
      if (pakf) {
        const leftTex = buildFilteredTexturePack(leftBytes, pakf, `${handSpec.handCode}_TL`);
        const rightTex = buildFilteredTexturePack(rightBytes, pakf, `${handSpec.handCode}_TR`);
        // Combine unique texture IDs across both hands into one pack
        const seen = new Set();
        const combined = [];
        for (const buf of [leftTex.buffer, rightTex.buffer].filter(Boolean)) {
          let cursor = 0;
          while (cursor + 12 <= buf.length) {
            const idHex = buf.subarray(cursor, cursor + 8).toString("hex");
            const len = buf.readUInt32LE(cursor + 8);
            const end = cursor + 12 + len;
            if (!seen.has(idHex)) {
              seen.add(idHex);
              combined.push(buf.subarray(cursor, end));
            }
            cursor = end;
          }
        }
        if (combined.length > 0) {
          textureAssetPath = `${handsDir}/${handSpec.handCode}_hands_textures.bin`;
          textureWrite = registerWrite(textureAssetPath, Buffer.concat(combined));
        }
      }

      handAssets[handSpec.actorTag] = {
        handCode: handSpec.handCode,
        assetFormat: "MT7",
        signature: leftStats.signature,
        sourcePath,
        embeddedTextures: leftStats.embeddedTextureCount > 0 && rightStats.embeddedTextureCount > 0,
        ...(textureAssetPath ? {
          textureAssetPath,
          textureByteLength: textureWrite.byteLength,
          textureSha256: textureWrite.sha256,
        } : {}),
        left: {
          browserFilename: leftFile,
          assetPath: leftAssetPath,
          byteLength: leftWrite.byteLength,
          sha256: leftWrite.sha256,
          nodeCount: leftStats.nodeCount,
          vertexCount: leftStats.vertexCount,
        },
        right: {
          browserFilename: rightFile,
          assetPath: rightAssetPath,
          byteLength: rightWrite.byteLength,
          sha256: rightWrite.sha256,
          nodeCount: rightStats.nodeCount,
          vertexCount: rightStats.vertexCount,
        },
      };
      totalHandPairs += 1;
    }

    packs[packId] = {
      sceneObjects,
      extraProps,
      packageActors,
      handAssets,
    };
  }

  const indexManifest = {
    schema: SCHEMA,
    game: "s2",
    disc: "shenmue2-disc1",
    generatedBy: GENERATED_BY,
    summary: {
      packCount: Object.keys(packs).length,
      sceneObjectMappings: totalSceneObjects,
      uniqueStagedProps: totalProps,
      secondaryPackageActors: totalSecondaryActors,
      detailedHandPairs: totalHandPairs,
      stagedFileCount: stagedWrites.size,
    },
    packs,
  };

  const serializedIndex = `${JSON.stringify(indexManifest, null, 2)}\n`;
  assertNoPersonalPaths(serializedIndex, "props-and-hands-index.json");

  const indexPath = path.join(outputRoot, "props-and-hands-index.json");

  if (checkOnly) {
    if (!fs.existsSync(indexPath) || fs.readFileSync(indexPath, "utf8") !== serializedIndex) {
      throw new Error(`Staged index is missing or out of date: ${path.relative(REPO_ROOT, indexPath)}`);
    }
    for (const [assetPath, entry] of stagedWrites) {
      const target = path.join(REPO_ROOT, assetPath);
      if (!fs.existsSync(target)) {
        throw new Error(`Missing staged asset: ${assetPath}`);
      }
      const existing = fs.readFileSync(target);
      if (existing.length !== entry.byteLength || sha256(existing) !== entry.sha256) {
        throw new Error(`Hash mismatch for staged asset: ${assetPath}`);
      }
    }
    return { indexManifest, indexPath, stagedCount: stagedWrites.size };
  }

  for (const [assetPath, entry] of stagedWrites) {
    const target = path.join(REPO_ROOT, assetPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.bytes);
  }
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, serializedIndex);

  return { indexManifest, indexPath, stagedCount: stagedWrites.size };
}

function parseCliArgs(argv) {
  let discRoot = process.env.SHENMUE2_DISC1_EXTRACTED_ROOT || null;
  let outputRoot = DEFAULT_OUTPUT_ROOT;
  let checkOnly = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--disc-root" && argv[i + 1]) {
      discRoot = argv[++i];
    } else if (arg === "--output-root" && argv[i + 1]) {
      outputRoot = path.resolve(argv[++i]);
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/cutscenes/extract_shenmue2_story_props_and_hands.mjs --disc-root <disc1-data-dir> [--output-root <dir>] [--check]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { discRoot, outputRoot, checkOnly };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { discRoot, outputRoot, checkOnly } = parseCliArgs(process.argv.slice(2));
  const result = extractShenmue2StoryPropsAndHands({ discRoot, outputRoot, checkOnly });
  const s = result.indexManifest.summary;
  console.log(
    `${checkOnly ? "Verified" : "Staged"} Shenmue II story props, secondary actors & hands: `
    + `${s.sceneObjectMappings} sceneObjects (${s.uniqueStagedProps} unique props), `
    + `${s.secondaryPackageActors} secondary packageActors, ${s.detailedHandPairs} hand pairs `
    + `(${s.stagedFileCount} files) -> ${path.relative(REPO_ROOT, result.indexPath)}`,
  );
}
