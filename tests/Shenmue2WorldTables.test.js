import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  parseShenmue2AreaTable,
  parseShenmue2SourceAreaDirectory,
} from "../tools/lib/shenmue2-area-table.mjs";
import {
  parseShenmue2DoorDat,
  parseShenmue2DoorTbl,
} from "../tools/worlds/extract_shenmue2_doors.mjs";
import {
  parseShenmue2FlagTable,
  parseShenmue2NpcAreaTable,
} from "../tools/worlds/extract_shenmue2_flags_and_npcs.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const doorsEvidencePath = path.join(repoRoot, "tools/evidence/shenmue2-disc1-doors.json");
const flagsNpcsEvidencePath = path.join(repoRoot, "tools/evidence/shenmue2-disc1-flags-npcs.json");

function buildSyntheticAreaTableBuffer({ includeDirectory = true } = {}) {
  const headerSize = 0x10;
  const recordSize = 0x20;
  const groupBytes = recordSize * 2; // 1 record + 1 terminator
  const tableEnd = headerSize + groupBytes;
  const dirEntrySize = 0x1c;
  const totalSize = includeDirectory ? tableEnd + dirEntrySize * 3 : tableEnd;
  const buf = Buffer.alloc(totalSize);

  buf.writeUInt32LE(tableEnd, 0x0c);

  // Group 0 record at 0x10
  buf.writeUInt32LE(1, 0x10);
  buf.write("WS00", 0x14, "ascii");
  buf.writeUInt32LE(2, 0x18);
  buf.writeFloatLE(10.5, 0x1c);
  buf.writeFloatLE(1.25, 0x20);
  buf.writeFloatLE(-4.0, 0x24);
  buf.writeUInt16LE(0x4000, 0x28);

  // Group 0 terminator at 0x30
  buf.writeUInt32LE(0xffffffff, 0x30);

  if (includeDirectory) {
    // Entry 0: WK00
    buf.write("WK00", tableEnd, "ascii");
    buf.writeUInt32LE(0x0010, tableEnd + 4);
    buf.writeUInt32LE(2, tableEnd + 8);
    buf.write("dummy\0", tableEnd + 12, "ascii");

    // Entry 1: 1000
    const entry1 = tableEnd + dirEntrySize;
    buf.write("1000", entry1, "ascii");
    buf.writeUInt32LE(0x0010, entry1 + 4);
    buf.writeUInt32LE(0, entry1 + 8);
    buf.write("1000.EV1\0", entry1 + 12, "ascii");

    // Entry 2: sentinel
    const entry2 = tableEnd + dirEntrySize * 2;
    buf.writeUInt32LE(0xffffffff, entry2);
  }
  return buf;
}

test("parseShenmue2AreaTable parses groups and Source-Area Directory while staying backward-compatible", () => {
  const withDir = parseShenmue2AreaTable(buildSyntheticAreaTableBuffer({ includeDirectory: true }));
  assert.equal(withDir.format, "shenmue2-areatbl1-v1");
  assert.equal(withDir.tableEnd, 0x50);
  assert.equal(withDir.groups.length, 1);
  assert.equal(withDir.groups[0].fileOffset, 0x10);
  assert.equal(withDir.groups[0].records[0].destinationArea, "WS00");
  assert.equal(withDir.groups[0].records[0].destinationEntry, 2);
  assert.deepEqual(withDir.groups[0].records[0].position, [10.5, 1.25, -4]);
  assert.equal(withDir.groups[0].records[0].facing, 0x4000);

  assert.equal(withDir.sourceAreaDirectory.offset, 0x50);
  assert.equal(withDir.sourceAreaDirectory.stride, 28);
  assert.equal(withDir.sourceAreaDirectory.slotCount, 3);
  assert.equal(withDir.directory.length, 2);
  assert.deepEqual(withDir.directory[0], {
    fileOffset: 0x50,
    index: 0,
    areaCode: "WK00",
    groupOffset: 0x10,
    flag: 2,
    defaultScript: "dummy",
  });
  assert.deepEqual(withDir.directory[1], {
    fileOffset: 0x6c,
    index: 1,
    areaCode: "1000",
    groupOffset: 0x10,
    flag: 0,
    defaultScript: "1000.EV1",
  });

  const standaloneDir = parseShenmue2SourceAreaDirectory(
    buildSyntheticAreaTableBuffer({ includeDirectory: true }),
  );
  assert.deepEqual(standaloneDir, withDir.sourceAreaDirectory);

  const withoutDir = parseShenmue2AreaTable(
    buildSyntheticAreaTableBuffer({ includeDirectory: false }),
  );
  assert.equal(withoutDir.groups.length, 1);
  assert.deepEqual(withoutDir.directory, []);
  assert.equal(withoutDir.sourceAreaDirectory.slotCount, 0);
});

test("parseShenmue2FlagTable and parseShenmue2NpcAreaTable decode synthetic binaries", () => {
  // Synthetic FLAG1.BIN with _OHA header pointing to 0x20
  const flagBuf = Buffer.alloc(0x20 + 12 * 3);
  flagBuf.write("_OHA", 0, "ascii");
  flagBuf.writeUInt32LE(8, 4);
  flagBuf.writeUInt32LE(0x20 / 4, 24); // word 6 -> byte offset 0x20
  flagBuf.write("AK00", 0x20, "ascii");
  flagBuf.writeUInt32LE(806, 0x24);
  flagBuf.writeUInt32LE(1249, 0x28);
  flagBuf.write("AR02", 0x2c, "ascii");
  flagBuf.writeUInt32LE(1300, 0x30);
  flagBuf.writeUInt32LE(1310, 0x34);
  // 12 zero bytes terminator at 0x38

  const parsedFlags = parseShenmue2FlagTable(flagBuf);
  assert.equal(parsedFlags.header.magic, "_OHA");
  assert.equal(parsedFlags.header.areaIndexOffset, "0x00020");
  assert.equal(parsedFlags.areaCount, 2);
  assert.equal(parsedFlags.areas[0].areaCode, "AK00");
  assert.equal(parsedFlags.areas[0].flagStart, 806);
  assert.equal(parsedFlags.areas[0].flagEnd, 1249);
  assert.equal(parsedFlags.areas[0].flagCount, 444);

  // Synthetic NPCAREA.BIN with version 7 + 1 record + 0 terminator + string pool
  const npcBuf = Buffer.alloc(0x80);
  npcBuf.writeUInt32LE(7, 0);
  const poolBase = 0x24;
  const areaOff = poolBase; // "AR01\0" (5 -> pad to 0x2c)
  const packOff = 0x2c; // "NPC_AR01.BIN\0"
  const mptArrOff = 0x3c; // [mptStrOff, 0]
  const mptStrOff = 0x44; // "AR01.MPT\0"
  const matArrOff = 0x50; // [matStrOff, 0]
  const matStrOff = 0x58; // "NPC0_7.MAT\0"
  const labelOff = 0x64; // "NPC AR01 Version \0"

  npcBuf.writeUInt32LE(areaOff, 0x04);
  npcBuf.writeUInt32LE(packOff, 0x08);
  npcBuf.writeUInt32LE(mptArrOff, 0x0c);
  npcBuf.writeUInt32LE(0xffff1e26, 0x10);
  npcBuf.writeUInt32LE(matArrOff, 0x14);
  npcBuf.writeUInt32LE(labelOff, 0x18);
  npcBuf.writeUInt32LE(0x00010000, 0x1c);
  npcBuf.writeUInt32LE(0, 0x20); // terminator

  npcBuf.write("AR01\0", areaOff, "ascii");
  npcBuf.write("NPC_AR01.BIN\0", packOff, "ascii");
  npcBuf.writeUInt32LE(mptStrOff, mptArrOff);
  npcBuf.write("AR01.MPT\0", mptStrOff, "ascii");
  npcBuf.writeUInt32LE(matStrOff, matArrOff);
  npcBuf.write("NPC0_7.MAT\0", matStrOff, "ascii");
  npcBuf.write("NPC AR01 Version \0", labelOff, "ascii");

  const parsedNpc = parseShenmue2NpcAreaTable(npcBuf);
  assert.equal(parsedNpc.version, 7);
  assert.equal(parsedNpc.recordCount, 1);
  assert.deepEqual(parsedNpc.records[0].areaCodes, ["AR01"]);
  assert.equal(parsedNpc.records[0].npcPack, "NPC_AR01.BIN");
  assert.deepEqual(parsedNpc.records[0].motionPacks, ["AR01.MPT"]);
  assert.deepEqual(parsedNpc.records[0].materialPacks, ["NPC0_7.MAT"]);
  assert.equal(parsedNpc.records[0].versionLabel, "NPC AR01 Version");
});

test("parseShenmue2DoorDat and parseShenmue2DoorTbl reject truncated inputs", () => {
  assert.throws(() => parseShenmue2DoorDat(Buffer.alloc(16)), /truncated/i);
  assert.throws(() => parseShenmue2DoorTbl(Buffer.alloc(16)), /truncated/i);
});

test("generated Disc 1 door evidence decodes DOORDAT1 and DOORTBL1 completely with no personal paths", () => {
  const raw = readFileSync(doorsEvidencePath, "utf8");
  assert.doesNotMatch(raw, /\/home\/|\/run\/user\/|optiplex|gvfs|brynn/i);

  const evidence = JSON.parse(raw);
  assert.equal(evidence.format, "new-yokosuka-shenmue2-doors-v1");
  assert.equal(evidence.sources.doorDat.path, "data/MISC/DOORDAT1.BIN");
  assert.equal(evidence.sources.doorTbl.path, "data/MISC/DOORTBL1.BIN");
  assert.equal(evidence.doorDat.switchTableOffset, "0x0308");
  assert.equal(evidence.doorTbl.switchTableOffset, "0x0308");

  assert.equal(evidence.summary.doorDatAreaCount, 31);
  assert.equal(evidence.summary.doorTblAreaCount, 31);
  assert.equal(evidence.summary.doorTblRecordCount, 189);
  assert.equal(evidence.summary.lockConditionCount, 14);
  assert.deepEqual(
    evidence.summary.uniqueClosingTimes,
    [0, 1800, 1900, 2000, 2100, 2200, 2300, 2400],
  );
  assert.deepEqual(evidence.summary.uniqueOpenModes, [0, 1, 2, 3]);

  // Verify DOORDAT1 AK00 routing records
  const ak00Dat = evidence.doorDat.areas.find((a) => a.areaCode === "AK00");
  assert.ok(ak00Dat);
  assert.equal(ak00Dat.tableOffset, "0x0730");
  assert.equal(ak00Dat.recordCount, 8);
  const toAks0 = ak00Dat.records.find((r) => r.destinationArea === "AKS0");
  assert.ok(toAks0);
  assert.equal(toAks0.sourceEntry, 98);
  assert.equal(toAks0.destinationEntry, 1);
  assert.deepEqual(toAks0.doorIds, [5]);

  // Verify AR02 and AR03 share 0x08a0 in DOORDAT1
  const ar02Dat = evidence.doorDat.areas.find((a) => a.areaCode === "AR02");
  const ar03Dat = evidence.doorDat.areas.find((a) => a.areaCode === "AR03");
  assert.equal(ar02Dat.tableOffset, "0x08a0");
  assert.equal(ar03Dat.tableOffset, "0x08a0");

  // Verify compiler-synthesized AB00 switch entry is decoded in DOORTBL1
  const ab00Tbl = evidence.doorTbl.areas.find((a) => a.areaCode === "AB00");
  assert.ok(ab00Tbl);
  assert.equal(ab00Tbl.tableOffset, "0x0b54");
  assert.equal(ab00Tbl.recordCount, 2);

  // Verify AK00 DOORTBL1 lock conditions and closing times
  const ak00Tbl = evidence.doorTbl.areas.find((a) => a.areaCode === "AK00");
  assert.ok(ak00Tbl);
  const door24 = ak00Tbl.records.find((r) => r.doorId === 24);
  assert.equal(door24.closingTime, 2400);
  assert.equal(door24.closingTimeFormatted, "24:00");
  assert.equal(door24.openMode, 2);
  assert.equal(door24.lockCondition.flagId, 820);
});

test("generated Disc 1 flags and NPC evidence decodes FLAG1 and NPCAREA cleanly with no personal paths", () => {
  const raw = readFileSync(flagsNpcsEvidencePath, "utf8");
  assert.doesNotMatch(raw, /\/home\/|\/run\/user\/|optiplex|gvfs|brynn/i);

  const evidence = JSON.parse(raw);
  assert.equal(evidence.format, "new-yokosuka-shenmue2-flags-npcs-v1");
  assert.equal(evidence.sources.flag1.path, "data/MISC/FLAG1.BIN");
  assert.equal(evidence.sources.npcArea.path, "data/MISC/NPCAREA.BIN");

  assert.equal(evidence.summary.flagMagic, "_OHA");
  assert.equal(evidence.summary.flagAreaIndexOffset, "0x127d8");
  assert.equal(evidence.summary.flagAreaCount, 77);
  assert.equal(evidence.summary.npcAreaVersion, 7);
  assert.equal(evidence.summary.npcAreaRecordCount, 78);
  assert.equal(evidence.summary.npcAreaGameplayRecordCount, 77);

  // Spot-check FLAG1 entries
  assert.equal(evidence.flagTable.areas[0].areaCode, "vend");
  assert.equal(evidence.flagTable.areas[0].flagStart, 234);
  assert.equal(evidence.flagTable.areas[0].flagEnd, 308);
  const ak00Flag = evidence.flagTable.areas.find((a) => a.areaCode === "AK00");
  assert.ok(ak00Flag);
  assert.equal(ak00Flag.flagStart, 806);
  assert.equal(ak00Flag.flagEnd, 1249);
  assert.equal(evidence.flagTable.areas[76].areaCode, "dumy");

  // Spot-check cross-table consistency: AK00 door lock flag 820 lies inside AK00's FLAG1 range
  const doors = JSON.parse(readFileSync(doorsEvidencePath, "utf8"));
  const ak00LockCond = doors.doorTbl.lockConditions.find((c) => c.flagId === 820);
  assert.ok(ak00LockCond);
  assert.ok(
    ak00LockCond.flagId >= ak00Flag.flagStart && ak00LockCond.flagId <= ak00Flag.flagEnd,
  );

  // Spot-check NPCAREA entries
  const ar01Npc = evidence.npcAreaTable.records.find((r) => r.areaCodesRaw === "AR01");
  assert.ok(ar01Npc);
  assert.equal(ar01Npc.npcPack, "NPC_AR01.BIN");
  assert.deepEqual(ar01Npc.motionPacks, ["AR01.MPT"]);
  assert.ok(ar01Npc.materialPacks.includes("NPC0_7.MAT"));
});
