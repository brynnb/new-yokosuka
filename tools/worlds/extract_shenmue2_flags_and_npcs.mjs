#!/usr/bin/env node
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FLAG_MAGIC = "_OHA";
const FLAG_AREA_ENTRY_BYTE_LENGTH = 12;
const NPCAREA_EXPECTED_VERSION = 7;
const NPCAREA_HEADER_BYTES = 4;
const NPCAREA_RECORD_BYTE_LENGTH = 28;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const defaultSourceRoot = path.resolve(
  process.env.SHENMUE2_DISC1_EXTRACTED_ROOT
    || path.join(repoRoot, ".disc-work/shenmue2-disc1-extracted"),
);
const defaultOutputPath = path.join(
  repoRoot,
  "tools/evidence/shenmue2-disc1-flags-npcs.json",
);

function hex(offset, width = 4) {
  return `0x${(offset >>> 0).toString(16).padStart(width, "0")}`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readNullTerminatedAscii(bytes, offset) {
  if (offset <= 0 || offset >= bytes.length) return null;
  let end = offset;
  while (end < bytes.length && bytes[end] !== 0) {
    end += 1;
  }
  return bytes.subarray(offset, end).toString("ascii");
}

function readNullTerminatedStringPointerArray(bytes, arrayOffset) {
  if (arrayOffset <= 0 || arrayOffset >= bytes.length) return [];
  const items = [];
  for (let offset = arrayOffset; offset + 4 <= bytes.length; offset += 4) {
    const ptr = bytes.readUInt32LE(offset);
    if (ptr === 0) break;
    const value = readNullTerminatedAscii(bytes, ptr);
    if (value !== null) items.push(value);
  }
  return items;
}

function splitAreaCodes(raw) {
  if (!raw) return [];
  const codes = [];
  for (let i = 0; i + 4 <= raw.length; i += 4) {
    codes.push(raw.slice(i, i + 4));
  }
  return codes;
}

export function parseShenmue2FlagTable(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length < 0x20) {
    throw new Error("FLAG1.BIN is truncated");
  }
  const magic = bytes.subarray(0, 4).toString("ascii");
  if (magic !== FLAG_MAGIC) {
    throw new Error(`Unexpected FLAG1.BIN magic: ${magic}`);
  }

  const headerWords = [];
  for (let i = 0; i < 8; i += 1) {
    headerWords.push(bytes.readUInt32LE(i * 4));
  }
  const areaIndexWordOffset = headerWords[6];
  const areaIndexOffset = areaIndexWordOffset * 4;
  if (areaIndexOffset <= 0 || areaIndexOffset >= bytes.length) {
    throw new Error(`Invalid FLAG1.BIN area index offset ${hex(areaIndexOffset)}`);
  }

  const areas = [];
  for (
    let offset = areaIndexOffset;
    offset + FLAG_AREA_ENTRY_BYTE_LENGTH <= bytes.length;
    offset += FLAG_AREA_ENTRY_BYTE_LENGTH
  ) {
    const rawWord = bytes.readUInt32LE(offset);
    const flagStart = bytes.readUInt32LE(offset + 4);
    const flagEnd = bytes.readUInt32LE(offset + 8);
    if (rawWord === 0 && flagStart === 0 && flagEnd === 0) {
      break;
    }
    const areaCode = bytes.subarray(offset, offset + 4).toString("ascii");
    areas.push({
      index: areas.length,
      fileOffset: hex(offset, 5),
      areaCode,
      flagStart,
      flagEnd,
      flagCount: flagEnd >= flagStart ? flagEnd - flagStart + 1 : 0,
    });
  }

  return {
    format: "shenmue2-flag1-v1",
    sha256: sha256(bytes),
    byteLength: bytes.length,
    header: {
      magic,
      versionOrCount: headerWords[1],
      sectionWordOffsets: {
        word2: headerWords[2],
        word3: headerWords[3],
        word4: headerWords[4],
        areaIndexWordOffset,
      },
      areaIndexOffset: hex(areaIndexOffset, 5),
    },
    areaCount: areas.length,
    areas,
  };
}

export function parseShenmue2NpcAreaTable(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length < NPCAREA_HEADER_BYTES + NPCAREA_RECORD_BYTE_LENGTH) {
    throw new Error("NPCAREA.BIN is truncated");
  }
  const version = bytes.readUInt32LE(0);
  if (version !== NPCAREA_EXPECTED_VERSION) {
    throw new Error(`Unexpected NPCAREA.BIN version: ${version}`);
  }

  const firstAreaPtr = bytes.readUInt32LE(NPCAREA_HEADER_BYTES);
  const tableEnd = firstAreaPtr > NPCAREA_HEADER_BYTES && firstAreaPtr <= bytes.length
    ? firstAreaPtr
    : bytes.length;

  const records = [];
  for (
    let offset = NPCAREA_HEADER_BYTES;
    offset + NPCAREA_RECORD_BYTE_LENGTH <= tableEnd;
    offset += NPCAREA_RECORD_BYTE_LENGTH
  ) {
    const areaCodesPtr = bytes.readUInt32LE(offset);
    if (areaCodesPtr === 0) break;
    const npcPackPtr = bytes.readUInt32LE(offset + 4);
    const motionPacksPtr = bytes.readUInt32LE(offset + 8);
    const flags = bytes.readUInt32LE(offset + 12);
    const materialPacksPtr = bytes.readUInt32LE(offset + 16);
    const versionLabelPtr = bytes.readUInt32LE(offset + 20);
    const extraFlags = bytes.readUInt32LE(offset + 24);

    const areaCodesRaw = readNullTerminatedAscii(bytes, areaCodesPtr);
    const npcPack = readNullTerminatedAscii(bytes, npcPackPtr);
    const motionPacks = readNullTerminatedStringPointerArray(bytes, motionPacksPtr);
    const materialPacks = readNullTerminatedStringPointerArray(bytes, materialPacksPtr);
    const versionLabel = readNullTerminatedAscii(bytes, versionLabelPtr)?.trim() ?? null;

    records.push({
      index: records.length,
      fileOffset: hex(offset),
      areaCodesRaw,
      areaCodes: splitAreaCodes(areaCodesRaw),
      npcPack,
      motionPacks,
      materialPacks,
      versionLabel,
      flags: hex(flags, 8),
      extraFlags: hex(extraFlags, 8),
    });
  }

  return {
    format: "shenmue2-npcarea-v1",
    sha256: sha256(bytes),
    byteLength: bytes.length,
    version,
    recordStride: NPCAREA_RECORD_BYTE_LENGTH,
    recordCount: records.length,
    records,
  };
}

export function buildShenmue2FlagsAndNpcsEvidence(flagBytes, npcAreaBytes) {
  const flags = parseShenmue2FlagTable(flagBytes);
  const npcAreas = parseShenmue2NpcAreaTable(npcAreaBytes);
  const gameplayNpcRecords = npcAreas.records.filter(
    (record) => record.areaCodesRaw !== "MAP0",
  );
  return {
    format: "new-yokosuka-shenmue2-flags-npcs-v1",
    sources: {
      flag1: {
        path: "data/MISC/FLAG1.BIN",
        sha256: flags.sha256,
        byteLength: flags.byteLength,
      },
      npcArea: {
        path: "data/MISC/NPCAREA.BIN",
        sha256: npcAreas.sha256,
        byteLength: npcAreas.byteLength,
      },
    },
    summary: {
      flagMagic: flags.header.magic,
      flagAreaIndexOffset: flags.header.areaIndexOffset,
      flagAreaCount: flags.areaCount,
      npcAreaVersion: npcAreas.version,
      npcAreaRecordCount: npcAreas.recordCount,
      npcAreaGameplayRecordCount: gameplayNpcRecords.length,
    },
    flagTable: {
      header: flags.header,
      areas: flags.areas,
    },
    npcAreaTable: {
      version: npcAreas.version,
      recordStride: npcAreas.recordStride,
      records: npcAreas.records,
    },
  };
}

function resolveMiscPath(sourceDir, filename) {
  const direct = path.join(sourceDir, "MISC", filename);
  if (existsSync(direct)) return direct;
  const nested = path.join(sourceDir, "data/MISC", filename);
  if (existsSync(nested)) return nested;
  throw new Error(`Shenmue II ${filename} not found under configured source directory`);
}

function main() {
  const sourceDir = process.argv[2] ? path.resolve(process.argv[2]) : defaultSourceRoot;
  const outputPath = process.argv[3] ? path.resolve(process.argv[3]) : defaultOutputPath;
  const flagPath = resolveMiscPath(sourceDir, "FLAG1.BIN");
  const npcAreaPath = resolveMiscPath(sourceDir, "NPCAREA.BIN");
  const evidence = buildShenmue2FlagsAndNpcsEvidence(
    readFileSync(flagPath),
    readFileSync(npcAreaPath),
  );
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(
    `Wrote Shenmue II Disc 1 flags/NPC evidence (${evidence.summary.flagAreaCount} FLAG1 areas, `
    + `${evidence.summary.npcAreaRecordCount} NPCAREA records) to ${outputPath}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
