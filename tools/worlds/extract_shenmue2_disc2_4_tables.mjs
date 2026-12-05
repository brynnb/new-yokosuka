#!/usr/bin/env node
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseShenmue2AreaTable } from "../lib/shenmue2-area-table.mjs";
import { evaluateSh4AreaSwitch } from "./extract_shenmue2_doors.mjs";
import {
  parseShenmue2FlagTable,
  parseShenmue2NpcAreaTable,
} from "./extract_shenmue2_flags_and_npcs.mjs";

const DISCS = [1, 2, 3, 4];
const DOOR_RECORD_BYTE_LENGTH = 0x10;
const LOCK_CONDITION_BYTE_LENGTH = 0x08;
const MAX_SWITCH_SCAN_BYTES = 0x600;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const defaultDiscDataRoot = path.resolve(
  process.env.SHENMUE2_DISC_DATA_ROOT
    || path.join(repoRoot, ".disc-work"),
);
const defaultOutputPath = path.join(
  repoRoot,
  "tools/evidence/shenmue2-all-discs-summary.json",
);

function hex(offset, width = 4) {
  return `0x${(offset >>> 0).toString(16).padStart(width, "0")}`;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function signExtend8(value) {
  return value >= 0x80 ? value - 0x100 : value;
}

function isAsciiAreaCode(u32) {
  for (let i = 0; i < 4; i += 1) {
    const byte = (u32 >>> (i * 8)) & 0xff;
    const isDigit = byte >= 0x30 && byte <= 0x39;
    const isUpper = byte >= 0x41 && byte <= 0x5a;
    if (!isDigit && !isUpper) return false;
  }
  return true;
}

function u32ToAreaCode(u32) {
  return String.fromCharCode(
    u32 & 0xff,
    (u32 >>> 8) & 0xff,
    (u32 >>> 16) & 0xff,
    (u32 >>> 24) & 0xff,
  );
}

function formatClosingTime(value) {
  if (value === 0) return null;
  const hours = Math.floor(value / 100);
  const minutes = value % 100;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function parseLockCondition(bytes, offset) {
  if (offset === 0 || offset + LOCK_CONDITION_BYTE_LENGTH > bytes.length) return null;
  return {
    fileOffset: hex(offset),
    flagId: bytes.readUInt16LE(offset),
    conditionType: bytes.readUInt8(offset + 2),
    parameter: bytes.readUInt8(offset + 3),
    trailingValue: bytes.readUInt32LE(offset + 4),
  };
}

/**
 * Decodes the SH-4 area switch function in any Shenmue II DOORDAT/DOORTBL binary
 * (Discs 1, 3, or 4) without assuming a fixed literal-pool offset.
 */
export function decodeShenmue2DoorSwitch(input, extraCandidateCodes = []) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length < 16) {
    throw new Error("Door binary is too short to contain an SH-4 area switch");
  }

  const candidates = new Set();
  for (const code of extraCandidateCodes) {
    if (typeof code === "string" && /^[A-Z0-9]{4}$/.test(code)) {
      candidates.add(code);
    }
  }

  // Locate the literal pool by scanning PC-relative mov.l @(disp, PC), Rn
  // instructions and also track `add #imm, Rn` compiler-synthesized codes.
  const lastRegValue = new Map();
  let firstPoolOffset = bytes.length;
  const scanLimit = Math.min(bytes.length, MAX_SWITCH_SCAN_BYTES);
  for (let pc = 0; pc + 2 <= scanLimit; pc += 2) {
    if (pc >= firstPoolOffset) break;
    const insn = bytes.readUInt16LE(pc);
    if ((insn & 0xf000) === 0xd000) {
      const rn = (insn >> 8) & 0xf;
      const ea = ((pc + 4) & ~3) + (insn & 0xff) * 4;
      if (ea + 4 <= bytes.length) {
        if (ea < firstPoolOffset) firstPoolOffset = ea;
        const val = bytes.readUInt32LE(ea);
        lastRegValue.set(rn, val);
        if (isAsciiAreaCode(val)) candidates.add(u32ToAreaCode(val));
      }
    } else if ((insn & 0xf000) === 0x7000) {
      const rn = (insn >> 8) & 0xf;
      if (lastRegValue.has(rn)) {
        const derived = (lastRegValue.get(rn) + signExtend8(insn & 0xff)) >>> 0;
        lastRegValue.set(rn, derived);
        if (isAsciiAreaCode(derived)) candidates.add(u32ToAreaCode(derived));
      }
    }
  }

  const entries = [];
  for (const areaCode of candidates) {
    const tableOffset = evaluateSh4AreaSwitch(bytes, areaCode);
    if (tableOffset > 0 && tableOffset < bytes.length) {
      entries.push({ areaCode, tableOffset });
    }
  }
  entries.sort((left, right) => (
    left.tableOffset - right.tableOffset
    || left.areaCode.localeCompare(right.areaCode)
  ));

  return {
    switchTableOffset: firstPoolOffset < bytes.length ? hex(firstPoolOffset) : null,
    entries,
  };
}

export function parseShenmue2DoorDatAnyDisc(input, extraCandidateCodes = []) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const { switchTableOffset, entries } = decodeShenmue2DoorSwitch(bytes, extraCandidateCodes);

  const areas = entries.map(({ areaCode, tableOffset }) => {
    const records = [];
    for (
      let offset = tableOffset;
      offset + DOOR_RECORD_BYTE_LENGTH <= bytes.length;
      offset += DOOR_RECORD_BYTE_LENGTH
    ) {
      const enabled = bytes.readUInt32LE(offset);
      const sourceEntry = bytes.readUInt32LE(offset + 4);
      if (sourceEntry === 0xffffffff) break;
      const rawDestination = bytes.subarray(offset + 8, offset + 12).toString("ascii");
      const destinationEntry = bytes.readUInt8(offset + 12);
      const primaryDoorId = bytes.readUInt8(offset + 13);
      const secondaryDoorId = bytes.readUInt8(offset + 14);
      const doorIds = [];
      if (primaryDoorId !== 0) doorIds.push(primaryDoorId);
      if (secondaryDoorId !== 0) doorIds.push(secondaryDoorId);
      records.push({
        fileOffset: hex(offset),
        enabled: enabled !== 0,
        sourceEntry,
        destinationArea: /^[A-Z0-9]{4}$/.test(rawDestination) ? rawDestination : null,
        destinationEntry,
        doorIds,
      });
    }
    const destinations = [...new Set(
      records.map((record) => record.destinationArea).filter(Boolean),
    )].sort();
    return {
      areaCode,
      tableOffset: hex(tableOffset),
      recordCount: records.length,
      destinations,
      records,
    };
  });

  return {
    sha256: sha256(bytes),
    byteLength: bytes.length,
    switchTableOffset,
    areaCount: areas.length,
    totalRecords: areas.reduce((sum, area) => sum + area.recordCount, 0),
    areas,
  };
}

export function parseShenmue2DoorTblAnyDisc(input, extraCandidateCodes = []) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const { switchTableOffset, entries } = decodeShenmue2DoorSwitch(bytes, extraCandidateCodes);
  const lockConditionsByOffset = new Map();

  const areas = entries.map(({ areaCode, tableOffset }) => {
    const records = [];
    for (
      let offset = tableOffset;
      offset + DOOR_RECORD_BYTE_LENGTH <= bytes.length;
      offset += DOOR_RECORD_BYTE_LENGTH
    ) {
      let allZero = true;
      for (let i = 0; i < DOOR_RECORD_BYTE_LENGTH; i += 1) {
        if (bytes[offset + i] !== 0) {
          allZero = false;
          break;
        }
      }
      if (allZero) break;

      const doorId = bytes.readUInt8(offset);
      const doorSubFlags = bytes.readUInt8(offset + 1);
      const closingTime = bytes.readUInt16LE(offset + 4);
      const lockFlag = bytes.readUInt8(offset + 6);
      const openMode = bytes.readUInt8(offset + 7);
      const lockConditionOffset = bytes.readUInt32LE(offset + 8);
      const lockCondition = parseLockCondition(bytes, lockConditionOffset);
      if (lockCondition) {
        lockConditionsByOffset.set(lockConditionOffset, lockCondition);
      }

      records.push({
        fileOffset: hex(offset),
        doorId,
        doorSubFlags,
        closingTime,
        closingTimeFormatted: formatClosingTime(closingTime),
        lockFlag,
        openMode,
        lockConditionOffset: lockConditionOffset ? hex(lockConditionOffset) : null,
        lockCondition,
      });
    }
    const closingTimes = [...new Set(
      records.map((record) => record.closingTime).filter((value) => value !== 0),
    )].sort((left, right) => left - right);
    const lockFlagIds = [...new Set(
      records
        .map((record) => record.lockCondition?.flagId)
        .filter((value) => value !== undefined),
    )].sort((left, right) => left - right);
    return {
      areaCode,
      tableOffset: hex(tableOffset),
      recordCount: records.length,
      closingTimes,
      lockFlagIds,
      records,
    };
  });

  const lockConditions = [...lockConditionsByOffset.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([, condition]) => condition);

  const uniqueClosingTimes = [...new Set(
    areas.flatMap((area) => area.records.map((record) => record.closingTime)),
  )].sort((left, right) => left - right);

  const uniqueOpenModes = [...new Set(
    areas.flatMap((area) => area.records.map((record) => record.openMode)),
  )].sort((left, right) => left - right);

  return {
    sha256: sha256(bytes),
    byteLength: bytes.length,
    switchTableOffset,
    areaCount: areas.length,
    totalRecords: areas.reduce((sum, area) => sum + area.recordCount, 0),
    lockConditionCount: lockConditions.length,
    uniqueClosingTimes,
    uniqueOpenModes,
    lockConditions,
    areas,
  };
}

function resolveDiscDataDir(discDataRoot, disc) {
  const candidates = [
    path.join(discDataRoot, `shenmue2-disc${disc}-extracted`, "data"),
    path.join(discDataRoot, `shenmue2-disc${disc}-extracted`),
    path.join(discDataRoot, `disc${disc}`, "data"),
  ];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "MISC"))) {
      return candidate;
    }
  }
  throw new Error(`Shenmue II Disc ${disc} extracted data/MISC directory not found`);
}

function listSceneAreas(discDataDir, disc) {
  const sceneDir = path.join(discDataDir, "SCENE", `0${disc}`);
  if (!existsSync(sceneDir)) return [];
  return readdirSync(sceneDir)
    .filter((entry) => statSync(path.join(sceneDir, entry)).isDirectory())
    .sort();
}

export function buildShenmue2AllDiscsSummary(discDataRoot) {
  const discDirs = new Map(DISCS.map((disc) => [disc, resolveDiscDataDir(discDataRoot, disc)]));

  // First pass: collect scene areas, AREATBL, FLAG, and NPCAREA across all 4 discs
  // so every known area code is available as a candidate for SH-4 door switches.
  const allKnownAreaCodes = new Set();
  const sceneAreasByDisc = new Map();
  const areaTablesByDisc = new Map();
  const flagTablesByDisc = new Map();
  const npcAreaHashesByDisc = new Map();
  let sharedNpcArea = null;

  for (const disc of DISCS) {
    const dataDir = discDirs.get(disc);
    const miscDir = path.join(dataDir, "MISC");
    const sceneAreas = listSceneAreas(dataDir, disc);
    sceneAreasByDisc.set(disc, sceneAreas);
    for (const code of sceneAreas) allKnownAreaCodes.add(code);

    const areaTblBytes = readFileSync(path.join(miscDir, `AREATBL${disc}.BIN`));
    const areaTable = parseShenmue2AreaTable(areaTblBytes);
    areaTablesByDisc.set(disc, areaTable);
    for (const entry of areaTable.directory) {
      if (entry.areaCode) allKnownAreaCodes.add(entry.areaCode);
    }
    for (const group of areaTable.groups) {
      for (const record of group.records) {
        if (record.destinationArea) allKnownAreaCodes.add(record.destinationArea);
      }
    }

    const flagBytes = readFileSync(path.join(miscDir, `FLAG${disc}.BIN`));
    const flagTable = parseShenmue2FlagTable(flagBytes);
    flagTablesByDisc.set(disc, flagTable);
    for (const area of flagTable.areas) allKnownAreaCodes.add(area.areaCode);

    const npcBytes = readFileSync(path.join(miscDir, "NPCAREA.BIN"));
    const npcTable = parseShenmue2NpcAreaTable(npcBytes);
    npcAreaHashesByDisc.set(disc, npcTable.sha256);
    if (!sharedNpcArea) sharedNpcArea = npcTable;
    for (const record of npcTable.records) {
      for (const code of record.areaCodes) allKnownAreaCodes.add(code);
    }
  }

  // Verify cross-disc MISC table identity across all 4 extracted discs.
  const miscCrossCheckFiles = [
    "AREATBL1.BIN",
    "AREATBL2.BIN",
    "AREATBL3.BIN",
    "AREATBL4.BIN",
    "DOORDAT1.BIN",
    "DOORDAT3.BIN",
    "DOORDAT4.BIN",
    "DOORTBL1.BIN",
    "DOORTBL3.BIN",
    "DOORTBL4.BIN",
    "FLAG1.BIN",
    "FLAG2.BIN",
    "FLAG3.BIN",
    "FLAG4.BIN",
    "NPCAREA.BIN",
  ];
  const crossDiscMiscIdentity = {};
  for (const filename of miscCrossCheckFiles) {
    const hashes = DISCS.map((disc) => {
      const p = path.join(discDirs.get(disc), "MISC", filename);
      return existsSync(p) ? sha256(readFileSync(p)) : null;
    });
    const presentHashes = hashes.filter(Boolean);
    crossDiscMiscIdentity[filename] = {
      presentOnDiscs: DISCS.filter((_, idx) => hashes[idx] !== null),
      identicalAcrossPresentDiscs: new Set(presentHashes).size === 1,
      sha256: presentHashes[0] ?? null,
    };
  }

  // Second pass: decode door tables and assemble per-disc summaries.
  const discSummaries = [];
  const unifiedAreaMap = new Map();
  const ensureUnifiedArea = (code) => {
    if (!unifiedAreaMap.has(code)) {
      unifiedAreaMap.set(code, {
        areaCode: code,
        sceneDiscs: [],
        areaTableDiscs: [],
        doorDatDiscs: [],
        doorTblDiscs: [],
        flagDiscs: [],
        npcPacks: [],
      });
    }
    return unifiedAreaMap.get(code);
  };

  for (const record of sharedNpcArea.records) {
    if (record.areaCodesRaw === "MAP0") continue;
    for (const code of record.areaCodes) {
      const entry = ensureUnifiedArea(code);
      if (record.npcPack && !entry.npcPacks.includes(record.npcPack)) {
        entry.npcPacks.push(record.npcPack);
      }
    }
  }

  const disc1AreaSha = areaTablesByDisc.get(1).sha256;
  const disc1FlagSha = flagTablesByDisc.get(1).sha256;

  for (const disc of DISCS) {
    const dataDir = discDirs.get(disc);
    const miscDir = path.join(dataDir, "MISC");
    const sceneAreas = sceneAreasByDisc.get(disc);
    const areaTable = areaTablesByDisc.get(disc);
    const flagTable = flagTablesByDisc.get(disc);

    // Disc 2 shares Disc 1's Hong Kong door tables (no DOORDAT2/DOORTBL2 on disc).
    const nativeDoorDatPath = path.join(miscDir, `DOORDAT${disc}.BIN`);
    const nativeDoorTblPath = path.join(miscDir, `DOORTBL${disc}.BIN`);
    const doorDatUsesDisc1 = !existsSync(nativeDoorDatPath);
    const doorTblUsesDisc1 = !existsSync(nativeDoorTblPath);
    const doorDatFilename = doorDatUsesDisc1 ? "DOORDAT1.BIN" : `DOORDAT${disc}.BIN`;
    const doorTblFilename = doorTblUsesDisc1 ? "DOORTBL1.BIN" : `DOORTBL${disc}.BIN`;

    const doorDat = parseShenmue2DoorDatAnyDisc(
      readFileSync(path.join(miscDir, doorDatFilename)),
      allKnownAreaCodes,
    );
    const doorTbl = parseShenmue2DoorTblAnyDisc(
      readFileSync(path.join(miscDir, doorTblFilename)),
      allKnownAreaCodes,
    );

    const discAreaSet = new Set([
      ...sceneAreas,
      ...areaTable.directory.map((entry) => entry.areaCode).filter(Boolean),
    ]);
    const matchedNpcRecords = sharedNpcArea.records.filter(
      (record) => record.areaCodesRaw !== "MAP0"
        && record.areaCodes.some((code) => discAreaSet.has(code)),
    );
    const matchedNpcAreaCodes = [...new Set(
      matchedNpcRecords.flatMap((record) => record.areaCodes.filter((code) => discAreaSet.has(code))),
    )].sort();

    for (const code of sceneAreas) ensureUnifiedArea(code).sceneDiscs.push(disc);
    for (const entry of areaTable.directory) {
      if (entry.areaCode) ensureUnifiedArea(entry.areaCode).areaTableDiscs.push(disc);
    }
    for (const area of doorDat.areas) ensureUnifiedArea(area.areaCode).doorDatDiscs.push(disc);
    for (const area of doorTbl.areas) ensureUnifiedArea(area.areaCode).doorTblDiscs.push(disc);
    for (const area of flagTable.areas) ensureUnifiedArea(area.areaCode).flagDiscs.push(disc);

    const flagStarts = flagTable.areas.map((area) => area.flagStart);
    const flagEnds = flagTable.areas.map((area) => area.flagEnd);

    const uniqueDestinationAreas = [...new Set(
      areaTable.groups.flatMap((group) => group.records.map((record) => record.destinationArea)),
    ).values()].filter(Boolean).sort();

    discSummaries.push({
      disc,
      sceneFolder: `disc${disc}/data/SCENE/0${disc}`,
      sceneAreas: {
        count: sceneAreas.length,
        areaCodes: sceneAreas,
      },
      areaTable: {
        source: `disc${disc}/data/MISC/AREATBL${disc}.BIN`,
        sha256: areaTable.sha256,
        byteLength: areaTable.byteLength,
        identicalToDisc1: disc > 1 ? areaTable.sha256 === disc1AreaSha : undefined,
        groupCount: areaTable.groups.length,
        recordCount: areaTable.groups.reduce((sum, group) => sum + group.records.length, 0),
        directoryEntryCount: areaTable.directory.length,
        uniqueDestinationAreas,
        directory: areaTable.directory.map((entry) => ({
          areaCode: entry.areaCode,
          groupOffset: hex(entry.groupOffset),
          flag: entry.flag,
          defaultScript: entry.defaultScript,
        })),
      },
      doorDat: {
        source: `disc${disc}/data/MISC/${doorDatFilename}`,
        sharedFromDisc1: doorDatUsesDisc1,
        sha256: doorDat.sha256,
        byteLength: doorDat.byteLength,
        switchTableOffset: doorDat.switchTableOffset,
        areaCount: doorDat.areaCount,
        recordCount: doorDat.totalRecords,
        areas: doorDat.areas.map((area) => ({
          areaCode: area.areaCode,
          tableOffset: area.tableOffset,
          recordCount: area.recordCount,
          destinations: area.destinations,
        })),
      },
      doorTbl: {
        source: `disc${disc}/data/MISC/${doorTblFilename}`,
        sharedFromDisc1: doorTblUsesDisc1,
        sha256: doorTbl.sha256,
        byteLength: doorTbl.byteLength,
        switchTableOffset: doorTbl.switchTableOffset,
        areaCount: doorTbl.areaCount,
        recordCount: doorTbl.totalRecords,
        lockConditionCount: doorTbl.lockConditionCount,
        uniqueClosingTimes: doorTbl.uniqueClosingTimes,
        uniqueOpenModes: doorTbl.uniqueOpenModes,
        lockConditions: doorTbl.lockConditions,
        areas: doorTbl.areas.map((area) => ({
          areaCode: area.areaCode,
          tableOffset: area.tableOffset,
          recordCount: area.recordCount,
          closingTimes: area.closingTimes,
          lockFlagIds: area.lockFlagIds,
        })),
      },
      flagTable: {
        source: `disc${disc}/data/MISC/FLAG${disc}.BIN`,
        sha256: flagTable.sha256,
        byteLength: flagTable.byteLength,
        identicalToDisc1: disc > 1 ? flagTable.sha256 === disc1FlagSha : undefined,
        magic: flagTable.header.magic,
        areaIndexOffset: flagTable.header.areaIndexOffset,
        areaCount: flagTable.areaCount,
        minFlagId: flagStarts.length > 0 ? Math.min(...flagStarts) : null,
        maxFlagId: flagEnds.length > 0 ? Math.max(...flagEnds) : null,
        areas: flagTable.areas.map((area) => ({
          areaCode: area.areaCode,
          flagStart: area.flagStart,
          flagEnd: area.flagEnd,
          flagCount: area.flagCount,
        })),
      },
      npcArea: {
        source: `disc${disc}/data/MISC/NPCAREA.BIN`,
        sha256: npcAreaHashesByDisc.get(disc),
        version: sharedNpcArea.version,
        matchedRecordCount: matchedNpcRecords.length,
        matchedAreaCodes: matchedNpcAreaCodes,
      },
    });
  }

  const unifiedAreas = [...unifiedAreaMap.values()].sort((left, right) => (
    left.areaCode.localeCompare(right.areaCode)
  ));
  const gameplayNpcRecords = sharedNpcArea.records.filter(
    (record) => record.areaCodesRaw !== "MAP0",
  );

  return {
    format: "new-yokosuka-shenmue2-all-discs-summary-v1",
    overview: {
      discs: DISCS,
      totalUniqueAreas: unifiedAreas.length,
      uniqueSceneAreaCount: unifiedAreas.filter((area) => area.sceneDiscs.length > 0).length,
      uniqueAreaTableDirectoryCount: unifiedAreas.filter(
        (area) => area.areaTableDiscs.length > 0,
      ).length,
      uniqueDoorDatAreaCount: unifiedAreas.filter((area) => area.doorDatDiscs.length > 0).length,
      uniqueDoorTblAreaCount: unifiedAreas.filter((area) => area.doorTblDiscs.length > 0).length,
      uniqueFlagAreaCount: unifiedAreas.filter((area) => area.flagDiscs.length > 0).length,
      npcAreaVersion: sharedNpcArea.version,
      npcAreaRecordCount: sharedNpcArea.recordCount,
      npcAreaGameplayRecordCount: gameplayNpcRecords.length,
      npcAreaUniqueAreaCodeCount: unifiedAreas.filter((area) => area.npcPacks.length > 0).length,
      allMiscTablesIdenticalAcrossDiscs: Object.values(crossDiscMiscIdentity).every(
        (item) => item.identicalAcrossPresentDiscs,
      ),
      disc2SharesDisc1HongKongTables: (
        areaTablesByDisc.get(2).sha256 === disc1AreaSha
        && flagTablesByDisc.get(2).sha256 === disc1FlagSha
        && discSummaries[1].doorDat.sharedFromDisc1
        && discSummaries[1].doorTbl.sharedFromDisc1
      ),
    },
    crossDiscMiscIdentity,
    discs: discSummaries,
    npcAreaTable: {
      source: "disc1..4/data/MISC/NPCAREA.BIN",
      sha256: sharedNpcArea.sha256,
      byteLength: sharedNpcArea.byteLength,
      version: sharedNpcArea.version,
      recordStride: sharedNpcArea.recordStride,
      recordCount: sharedNpcArea.recordCount,
      gameplayRecordCount: gameplayNpcRecords.length,
      records: sharedNpcArea.records.map((record) => ({
        index: record.index,
        areaCodesRaw: record.areaCodesRaw,
        areaCodes: record.areaCodes,
        npcPack: record.npcPack,
        motionPacks: record.motionPacks,
        materialPacks: record.materialPacks,
        versionLabel: record.versionLabel,
      })),
    },
    unifiedAreas,
  };
}

function parseCliArgs(argv) {
  let discDataRoot = defaultDiscDataRoot;
  let outputPath = defaultOutputPath;
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--disc-data-root" && argv[i + 1]) {
      discDataRoot = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === "--out" && argv[i + 1]) {
      outputPath = path.resolve(argv[i + 1]);
      i += 1;
    } else {
      positional.push(arg);
    }
  }
  if (positional[0]) discDataRoot = path.resolve(positional[0]);
  if (positional[1]) outputPath = path.resolve(positional[1]);
  return { discDataRoot, outputPath };
}

function main() {
  const { discDataRoot, outputPath } = parseCliArgs(process.argv.slice(2));
  const summary = buildShenmue2AllDiscsSummary(discDataRoot);
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(summary, null, 2)}\n`);
  const counts = summary.discs.map((disc) => (
    `D${disc.disc}(scene=${disc.sceneAreas.count}, `
    + `areaDir=${disc.areaTable.directoryEntryCount}, `
    + `doorDat=${disc.doorDat.areaCount}/${disc.doorDat.recordCount}, `
    + `doorTbl=${disc.doorTbl.areaCount}/${disc.doorTbl.recordCount}, `
    + `flags=${disc.flagTable.areaCount})`
  )).join(", ");
  console.log(
    `Wrote Shenmue II Disc 1-4 summary (${summary.overview.totalUniqueAreas} unique areas; ${counts}) `
    + `to ${outputPath}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
