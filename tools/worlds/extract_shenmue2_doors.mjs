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

const SWITCH_AREA_TABLE_OFFSET = 0x0308;
const RECORD_BYTE_LENGTH = 0x10;
const LOCK_CONDITION_BYTE_LENGTH = 0x08;
const MAX_SH4_STEPS = 256;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const defaultSourceRoot = path.resolve(
  process.env.SHENMUE2_DISC1_EXTRACTED_ROOT
    || path.join(repoRoot, ".disc-work/shenmue2-disc1-extracted"),
);
const defaultOutputPath = path.join(
  repoRoot,
  "tools/evidence/shenmue2-disc1-doors.json",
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

function signExtend12(value) {
  return value >= 0x800 ? value - 0x1000 : value;
}

function toSigned32(value) {
  return value >= 0x80000000 ? value - 0x100000000 : value;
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

function areaCodeToU32(code) {
  return (
    code.charCodeAt(0)
    | (code.charCodeAt(1) << 8)
    | (code.charCodeAt(2) << 16)
    | (code.charCodeAt(3) << 24)
  ) >>> 0;
}

export function evaluateSh4AreaSwitch(input, areaCode) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const regs = new Uint32Array(16);
  regs[4] = typeof areaCode === "string" ? areaCodeToU32(areaCode) : (areaCode >>> 0);
  regs[15] = 0x10000;
  let tBit = 0;
  let pc = 0;

  function execSimple(insn, curPc) {
    if (insn === 0x0009) return; // nop
    if ((insn & 0xff0f) === 0x2f06) return; // mov.l rm, @-r15
    if ((insn & 0xf0ff) === 0x60f6) return; // mov.l @r15+, rn
    if ((insn & 0xf00f) === 0x6003) {
      regs[(insn >> 8) & 0xf] = regs[(insn >> 4) & 0xf];
      return;
    }
    if ((insn & 0xf000) === 0xd000) {
      const rn = (insn >> 8) & 0xf;
      const ea = ((curPc + 4) & ~3) + (insn & 0xff) * 4;
      regs[rn] = bytes.readUInt32LE(ea);
      return;
    }
    if ((insn & 0xf000) === 0xe000) {
      regs[(insn >> 8) & 0xf] = signExtend8(insn & 0xff) >>> 0;
      return;
    }
    if ((insn & 0xf000) === 0x7000) {
      const rn = (insn >> 8) & 0xf;
      regs[rn] = (regs[rn] + signExtend8(insn & 0xff)) >>> 0;
      return;
    }
    if ((insn & 0xf00f) === 0x3000) {
      tBit = regs[(insn >> 8) & 0xf] === regs[(insn >> 4) & 0xf] ? 1 : 0;
      return;
    }
    if ((insn & 0xf00f) === 0x3002) {
      tBit = regs[(insn >> 8) & 0xf] >= regs[(insn >> 4) & 0xf] ? 1 : 0;
      return;
    }
    if ((insn & 0xf00f) === 0x3006) {
      tBit = regs[(insn >> 8) & 0xf] > regs[(insn >> 4) & 0xf] ? 1 : 0;
      return;
    }
    if ((insn & 0xf00f) === 0x3003) {
      tBit = toSigned32(regs[(insn >> 8) & 0xf]) >= toSigned32(regs[(insn >> 4) & 0xf]) ? 1 : 0;
      return;
    }
    if ((insn & 0xf00f) === 0x3007) {
      tBit = toSigned32(regs[(insn >> 8) & 0xf]) > toSigned32(regs[(insn >> 4) & 0xf]) ? 1 : 0;
      return;
    }
    throw new Error(`Unsupported SH-4 opcode 0x${insn.toString(16)} at 0x${curPc.toString(16)}`);
  }

  for (let step = 0; step < MAX_SH4_STEPS; step += 1) {
    const insn = bytes.readUInt16LE(pc);
    let nextPc = pc + 2;
    if (insn === 0x000b) {
      execSimple(bytes.readUInt16LE(pc + 2), pc + 2);
      return regs[0];
    }
    if ((insn & 0xff00) === 0x8900) {
      if (tBit) nextPc = pc + 4 + signExtend8(insn & 0xff) * 2;
    } else if ((insn & 0xff00) === 0x8b00) {
      if (!tBit) nextPc = pc + 4 + signExtend8(insn & 0xff) * 2;
    } else if ((insn & 0xff00) === 0x8d00) {
      if (tBit) {
        execSimple(bytes.readUInt16LE(pc + 2), pc + 2);
        nextPc = pc + 4 + signExtend8(insn & 0xff) * 2;
      }
    } else if ((insn & 0xff00) === 0x8f00) {
      if (!tBit) {
        execSimple(bytes.readUInt16LE(pc + 2), pc + 2);
        nextPc = pc + 4 + signExtend8(insn & 0xff) * 2;
      }
    } else if ((insn & 0xf000) === 0xa000) {
      execSimple(bytes.readUInt16LE(pc + 2), pc + 2);
      nextPc = pc + 4 + signExtend12(insn & 0xfff) * 2;
    } else {
      execSimple(insn, pc);
    }
    pc = nextPc;
  }
  throw new Error(`SH-4 area switch did not return within ${MAX_SH4_STEPS} steps`);
}

export function decodeSh4AreaSwitch(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (bytes.length < SWITCH_AREA_TABLE_OFFSET + 4) {
    throw new Error("Door binary is truncated before SH-4 switch table at 0x0308");
  }

  const candidateCodes = new Set();
  for (let off = SWITCH_AREA_TABLE_OFFSET; off + 4 <= bytes.length; off += 4) {
    const u32 = bytes.readUInt32LE(off);
    if (!isAsciiAreaCode(u32)) break;
    candidateCodes.add(u32ToAreaCode(u32));
  }

  // Catch compiler-synthesized area codes (e.g. `add #-22, r1` turning WB00 into AB00).
  let lastR1 = null;
  for (let pc = 0; pc < SWITCH_AREA_TABLE_OFFSET; pc += 2) {
    const insn = bytes.readUInt16LE(pc);
    if ((insn & 0xff00) === 0xd100) {
      const ea = ((pc + 4) & ~3) + (insn & 0xff) * 4;
      if (ea + 4 <= bytes.length) lastR1 = bytes.readUInt32LE(ea);
    } else if ((insn & 0xff00) === 0x7100 && lastR1 !== null) {
      const derived = (lastR1 + signExtend8(insn & 0xff)) >>> 0;
      if (isAsciiAreaCode(derived)) {
        candidateCodes.add(u32ToAreaCode(derived));
      }
    }
  }

  const entries = [];
  for (const areaCode of candidateCodes) {
    const tableOffset = evaluateSh4AreaSwitch(bytes, areaCode);
    if (tableOffset > 0 && tableOffset < bytes.length) {
      entries.push({ areaCode, tableOffset });
    }
  }
  entries.sort((left, right) => (
    left.tableOffset - right.tableOffset
    || left.areaCode.localeCompare(right.areaCode)
  ));
  return entries;
}

export function parseShenmue2DoorDat(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const switchEntries = decodeSh4AreaSwitch(bytes);
  const areas = switchEntries.map(({ areaCode, tableOffset }) => {
    const records = [];
    for (
      let offset = tableOffset;
      offset + RECORD_BYTE_LENGTH <= bytes.length;
      offset += RECORD_BYTE_LENGTH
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
        enabledValue: enabled,
        sourceEntry,
        destinationArea: /^[A-Z0-9]{4}$/.test(rawDestination) ? rawDestination : null,
        destinationEntry,
        primaryDoorId,
        secondaryDoorId,
        doorIds,
      });
    }
    return {
      areaCode,
      tableOffset: hex(tableOffset),
      recordCount: records.length,
      records,
    };
  });

  return {
    format: "shenmue2-doordat1-v1",
    sha256: sha256(bytes),
    byteLength: bytes.length,
    switchTableOffset: hex(SWITCH_AREA_TABLE_OFFSET),
    areaCount: areas.length,
    totalRecords: areas.reduce((sum, area) => sum + area.recordCount, 0),
    areas,
  };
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

export function parseShenmue2DoorTbl(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const switchEntries = decodeSh4AreaSwitch(bytes);
  const lockConditionsByOffset = new Map();

  const areas = switchEntries.map(({ areaCode, tableOffset }) => {
    const records = [];
    for (
      let offset = tableOffset;
      offset + RECORD_BYTE_LENGTH <= bytes.length;
      offset += RECORD_BYTE_LENGTH
    ) {
      let allZero = true;
      for (let i = 0; i < RECORD_BYTE_LENGTH; i += 1) {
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
      const soundOrActionBytes = [
        bytes.readUInt8(offset + 12),
        bytes.readUInt8(offset + 13),
        bytes.readUInt8(offset + 14),
        bytes.readUInt8(offset + 15),
      ];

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
        soundOrActionBytes,
      });
    }
    return {
      areaCode,
      tableOffset: hex(tableOffset),
      recordCount: records.length,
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
    format: "shenmue2-doortbl1-v1",
    sha256: sha256(bytes),
    byteLength: bytes.length,
    switchTableOffset: hex(SWITCH_AREA_TABLE_OFFSET),
    areaCount: areas.length,
    totalRecords: areas.reduce((sum, area) => sum + area.recordCount, 0),
    lockConditionCount: lockConditions.length,
    uniqueClosingTimes,
    uniqueOpenModes,
    lockConditions,
    areas,
  };
}

export function buildShenmue2DoorsEvidence(doorDatBytes, doorTblBytes) {
  const doorDat = parseShenmue2DoorDat(doorDatBytes);
  const doorTbl = parseShenmue2DoorTbl(doorTblBytes);
  return {
    format: "new-yokosuka-shenmue2-doors-v1",
    sources: {
      doorDat: {
        path: "data/MISC/DOORDAT1.BIN",
        sha256: doorDat.sha256,
        byteLength: doorDat.byteLength,
      },
      doorTbl: {
        path: "data/MISC/DOORTBL1.BIN",
        sha256: doorTbl.sha256,
        byteLength: doorTbl.byteLength,
      },
    },
    summary: {
      doorDatAreaCount: doorDat.areaCount,
      doorDatRecordCount: doorDat.totalRecords,
      doorTblAreaCount: doorTbl.areaCount,
      doorTblRecordCount: doorTbl.totalRecords,
      lockConditionCount: doorTbl.lockConditionCount,
      uniqueClosingTimes: doorTbl.uniqueClosingTimes,
      uniqueOpenModes: doorTbl.uniqueOpenModes,
    },
    doorDat: {
      switchTableOffset: doorDat.switchTableOffset,
      areas: doorDat.areas,
    },
    doorTbl: {
      switchTableOffset: doorTbl.switchTableOffset,
      lockConditions: doorTbl.lockConditions,
      areas: doorTbl.areas,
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
  const doorDatPath = resolveMiscPath(sourceDir, "DOORDAT1.BIN");
  const doorTblPath = resolveMiscPath(sourceDir, "DOORTBL1.BIN");
  const evidence = buildShenmue2DoorsEvidence(
    readFileSync(doorDatPath),
    readFileSync(doorTblPath),
  );
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(
    `Wrote Shenmue II Disc 1 door evidence (${evidence.summary.doorDatAreaCount} DOORDAT1 areas, `
    + `${evidence.summary.doorTblAreaCount} DOORTBL1 areas, `
    + `${evidence.summary.lockConditionCount} lock conditions) to ${outputPath}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
