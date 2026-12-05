import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";

import {
  SHENMUE2_MOT_CURVE_COUNT,
  Shenmue2MotLoader,
} from "../src/Shenmue2MotLoader.js";
import {
  SHENMUE2_CUTSCENE_MOTION_BANK_LOWER_BOUND,
  buildShenmue2CutsceneMotionMap,
  createShenmue2CutsceneMotionBank,
  detectMotionBankFormat,
  evaluateShenmue2CutscenePose,
  evaluateShenmue2CutsceneVelocity,
  isShenmue2CutsceneMotionId,
  isShenmue2MotionBank,
  resolveShenmue2CutsceneMotionId,
  shenmue2CutsceneMotionIdForIndex,
} from "../src/Shenmue2CutsceneMotionAdapter.js";
import {
  evaluateShenmue2Mt7ControllerPose,
  evaluateShenmue2Mt7ControllerVelocity,
} from "../play/characters/Shenmue2ScheduledActorMotionRuntime.js";

const DISC1_DATA_ROOT = (
  "/run/user/1000/gvfs/smb-share:server=optiplex.local,share=shared/"
  + "Brynn/Shenmue stuff/new-yokosuka/research-2026-10-25/extraction/"
  + "shenmue2-disc1-extracted/data"
);
const AR02_0007A_PKS = path.join(DISC1_DATA_ROOT, "SCENE/01/AR02/0007A.PKS");
const OP02_MPK00_PKS = path.join(DISC1_DATA_ROOT, "SCENE/01/OP02/MPK00.PKS");
const DISC1_NPC_DIR = path.join(DISC1_DATA_ROOT, "SCENE/01/NPC");

function extractMotnEntriesFromPks(filePath) {
  let bytes = fs.readFileSync(filePath);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    bytes = zlib.gunzipSync(bytes);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ipacOffset = bytes.indexOf("IPAC");
  assert.notEqual(ipacOffset, -1, `${filePath} must contain an IPAC archive`);
  const contentOffset = view.getUint32(ipacOffset + 4, true);
  const entryCount = view.getUint32(ipacOffset + 8, true);
  const entries = [];
  for (let i = 0; i < entryCount; i += 1) {
    const off = ipacOffset + contentOffset + i * 20;
    const name = bytes.subarray(off, off + 8).toString("ascii").replace(/\0+$/, "");
    const ext = bytes.subarray(off + 8, off + 12).toString("ascii").replace(/\0+$/, "");
    const entryOffset = view.getUint32(off + 12, true);
    const entryLength = view.getUint32(off + 16, true);
    if (ext === "MOTN" || ext === "MOT") {
      entries.push({
        name: `${name}.${ext}`,
        bytes: bytes.subarray(
          ipacOffset + entryOffset,
          ipacOffset + entryOffset + entryLength,
        ),
      });
    }
  }
  return entries;
}

function encodeHalfFloat(value) {
  if (value === 0) return 0;
  const sign = value < 0 ? 1 : 0;
  const abs = Math.abs(value);
  const exp = Math.floor(Math.log2(abs));
  const biased = exp + 15;
  if (biased <= 0) return sign << 15;
  if (biased >= 31) return (sign << 15) | 0x7c00;
  const mantissa = Math.round((abs / Math.pow(2, exp) - 1) * 1024) & 0x3ff;
  return (sign << 15) | (biased << 10) | mantissa;
}

function buildCompactSequencePayload({
  flags = 0x0008,
  durationFrames = 60,
  curveDataOffset = null,
  interiorCounts = null,
  curveValues = null,
  scaleWord = 0x3c00,
} = {}) {
  const usesWideCounts = (flags & 0x0100) !== 0;
  const minHeaderSize = usesWideCounts ? 0x92 : 0x4e;
  const headerSize = curveDataOffset ?? minHeaderSize;
  const counts = interiorCounts || new Array(SHENMUE2_MOT_CURVE_COUNT).fill(0);
  const chunks = [];
  const header = Buffer.alloc(headerSize, 0);
  header.writeUInt16LE(scaleWord, 0);
  header.writeUInt16LE(flags, 2);
  header.writeUInt16LE(durationFrames, 4);
  header.writeUInt16LE(headerSize, 6);
  for (let i = 0; i < SHENMUE2_MOT_CURVE_COUNT; i += 1) {
    if (usesWideCounts) {
      header.writeUInt16LE(counts[i] || 0, 8 + i * 2);
    } else {
      header.writeUInt8(counts[i] || 0, 8 + i);
    }
  }
  chunks.push(header);

  for (let c = 0; c < SHENMUE2_MOT_CURVE_COUNT; c += 1) {
    const interior = counts[c] || 0;
    const spec = curveValues?.[c] || { start: 0, end: 0 };
    const curveBytes = Buffer.alloc(4 + interior * 6 + 4, 0);
    let cursor = 0;
    // Clear bit 0 so 4-byte shared-tangent sample is used.
    curveBytes.writeUInt16LE(encodeHalfFloat(spec.start ?? 0) & ~1, cursor);
    curveBytes.writeUInt16LE(0, cursor + 2);
    cursor += 4;
    for (let k = 0; k < interior; k += 1) {
      const val = typeof spec.at === "function" ? spec.at(k) : (spec.start ?? 0);
      curveBytes.writeUInt16LE(encodeHalfFloat(val) & ~1, cursor);
      curveBytes.writeUInt16LE(0, cursor + 2);
      curveBytes.writeUInt16LE(k + 1, cursor + 4);
      cursor += 6;
    }
    curveBytes.writeUInt16LE(encodeHalfFloat(spec.end ?? 0) & ~1, cursor);
    curveBytes.writeUInt16LE(0, cursor + 2);
    chunks.push(curveBytes);
  }
  return Buffer.concat(chunks);
}

function buildTmnmSequencePayload({ durationFrames = 20, nodeCount = 2 } = {}) {
  // 12-byte TMNM sequence header + nodeCount * 32-byte node records (all constants).
  const payload = Buffer.alloc(12 + nodeCount * 32, 0);
  payload.writeUInt16LE(durationFrames, 0);
  payload.writeUInt16LE(0xffff, 2);
  payload.writeUInt16LE(nodeCount, 8);
  const oneHalf = encodeHalfFloat(1);
  for (let n = 0; n < nodeCount; n += 1) {
    const rec = 12 + n * 32;
    // scalePointer = 0 -> constant half-float scales at +2, +4, +6
    payload.writeUInt16LE(0, rec);
    payload.writeUInt16LE(oneHalf, rec + 2);
    payload.writeUInt16LE(oneHalf, rec + 4);
    payload.writeUInt16LE(oneHalf, rec + 6);
    // rx constant = 0x4000 (90 deg = pi/2) for node 1
    if (n === 1) {
      payload.writeUInt16LE(0x4000, rec + 0x0a);
      payload.writeUInt16LE(encodeHalfFloat(2), rec + 0x16);
    }
  }
  return payload;
}

function buildSyntheticShenmue2Bank({
  sequences,
  motionIdLowerBound = 0x7f00,
  trailingTimestamp = null,
}) {
  const count = sequences.length;
  const seqTableOffset = 0x20;
  const nameTableOffset = seqTableOffset + count * 8;
  const nameStringsStart = nameTableOffset + count * 4;
  const nameBuffers = sequences.map(({ name }) => Buffer.from(`${name}\0`, "ascii"));
  const totalNameBytes = nameBuffers.reduce((sum, b) => sum + b.length, 0);
  const dataOffset = (nameStringsStart + totalNameBytes + 3) & ~3;

  const relOffsets = [];
  let cursor = 0;
  for (const { payload } of sequences) {
    relOffsets.push(cursor);
    cursor += payload.length;
  }

  let tailBuffer = Buffer.alloc(0);
  if (trailingTimestamp) {
    tailBuffer = Buffer.alloc(32, 0);
    tailBuffer.write(trailingTimestamp, 0, "ascii");
  }

  const totalSize = dataOffset + cursor + tailBuffer.length;
  const out = Buffer.alloc(totalSize, 0);
  out.writeUInt32LE(seqTableOffset, 0);
  out.writeUInt32LE(nameTableOffset, 4);
  out.writeUInt32LE(dataOffset, 8);
  out.writeUInt32LE((motionIdLowerBound + count + 1) >>> 0, 12);
  out.writeUInt32LE(totalSize, 16);
  out.writeUInt32LE(motionIdLowerBound, 20);
  out.writeUInt32LE(motionIdLowerBound + count + 1, 24);
  out.writeUInt32LE(1, 28);

  let nameCursor = nameStringsStart;
  for (let i = 0; i < count; i += 1) {
    out.writeUInt32LE(relOffsets[i], seqTableOffset + i * 8);
    out.writeUInt32LE(0, seqTableOffset + i * 8 + 4);
    out.writeUInt32LE(nameCursor, nameTableOffset + i * 4);
    nameBuffers[i].copy(out, nameCursor);
    nameCursor += nameBuffers[i].length;
    sequences[i].payload.copy(out, dataOffset + relOffsets[i]);
  }
  tailBuffer.copy(out, dataOffset + cursor);
  return out;
}

function buildMinimalShenmue1MotnBank(name = "S1_TEST_CLIP") {
  const seqTableOffset = 0x14;
  const nameTableOffset = seqTableOffset + 8;
  const nameStart = nameTableOffset + 4;
  const nameBuf = Buffer.from(`${name}\0`, "ascii");
  const dataOffset = (nameStart + nameBuf.length + 3) & ~3;
  // Minimal 12-byte S1 sequence header with empty blocks.
  const seqPayload = Buffer.alloc(12, 0);
  seqPayload.writeUInt16LE(10, 0);
  seqPayload.writeUInt16LE(0, 2);
  seqPayload.writeUInt16LE(12, 4);
  seqPayload.writeUInt16LE(12, 6);
  seqPayload.writeUInt16LE(12, 8);
  seqPayload.writeUInt16LE(12, 10);

  const totalSize = dataOffset + seqPayload.length;
  const out = Buffer.alloc(totalSize, 0);
  out.writeUInt32LE(seqTableOffset, 0);
  out.writeUInt32LE(nameTableOffset, 4);
  out.writeUInt32LE(dataOffset, 8);
  out.writeUInt32LE(2, 12);
  out.writeUInt32LE(totalSize, 16);
  out.writeUInt32LE(0, seqTableOffset);
  out.writeUInt32LE(0, seqTableOffset + 4);
  out.writeUInt32LE(nameStart, nameTableOffset);
  nameBuf.copy(out, nameStart);
  seqPayload.copy(out, dataOffset);
  return out;
}

test("detectMotionBankFormat distinguishes S2 .MOTN/.MOT from S1 MOTN", () => {
  const s2Cutscene = buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x7f00,
    sequences: [{ name: "RYOM_TEST", payload: buildCompactSequencePayload() }],
  });
  const s2Npc = buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x8000,
    sequences: [{ name: "NPC_TEST", payload: buildCompactSequencePayload() }],
  });
  const s1Motn = buildMinimalShenmue1MotnBank("S1_IDLE");

  const dCut = detectMotionBankFormat(s2Cutscene);
  assert.equal(dCut.format, "Shenmue2MOT");
  assert.equal(dCut.isShenmue2, true);
  assert.equal(dCut.isShenmue1, false);
  assert.equal(dCut.isCutsceneBank, true);
  assert.equal(dCut.motionIdLowerBound, 0x7f00);
  assert.equal(isShenmue2MotionBank(s2Cutscene), true);

  const dNpc = detectMotionBankFormat(s2Npc);
  assert.equal(dNpc.isShenmue2, true);
  assert.equal(dNpc.isCutsceneBank, false);
  assert.equal(dNpc.motionIdLowerBound, 0x8000);

  const dS1 = detectMotionBankFormat(s1Motn);
  assert.equal(dS1.format, "MOTN");
  assert.equal(dS1.isShenmue1, true);
  assert.equal(dS1.isShenmue2, false);
  assert.equal(dS1.isCutsceneBank, false);
  assert.equal(isShenmue2MotionBank(s1Motn), false);

  const dUnknown = detectMotionBankFormat(new Uint8Array(8));
  assert.equal(dUnknown.format, "unknown");
  assert.equal(dUnknown.isShenmue2, false);
});

test("bank 0x7f cutscene motion ID mapping resolves default and sub-bank bounds", () => {
  assert.equal(SHENMUE2_CUTSCENE_MOTION_BANK_LOWER_BOUND, 0x7f00);
  assert.equal(isShenmue2CutsceneMotionId(0x7f00), false);
  assert.equal(isShenmue2CutsceneMotionId(0x7f01), true);
  assert.equal(isShenmue2CutsceneMotionId(0x7fff), true);
  assert.equal(isShenmue2CutsceneMotionId(0x8001), false);

  assert.deepEqual(resolveShenmue2CutsceneMotionId(0x7f01), {
    motionId: 0x7f01,
    bank: "cutscene",
    motionIdLowerBound: 0x7f00,
    sequenceIndex: 0,
  });
  assert.deepEqual(resolveShenmue2CutsceneMotionId(0x7f0c), {
    motionId: 0x7f0c,
    bank: "cutscene",
    motionIdLowerBound: 0x7f00,
    sequenceIndex: 11,
  });
  assert.equal(resolveShenmue2CutsceneMotionId(0x7f00), null);

  // Sub-bank lower bound (e.g. AR01/SLEP.PKS -> 0x7f30)
  assert.deepEqual(
    resolveShenmue2CutsceneMotionId(0x7f31, {
      motionIdLowerBound: 0x7f30,
      motionIdUpperBound: 0x7f33,
    }),
    {
      motionId: 0x7f31,
      bank: "cutscene",
      motionIdLowerBound: 0x7f30,
      sequenceIndex: 0,
    },
  );
  assert.equal(
    resolveShenmue2CutsceneMotionId(0x7f33, {
      motionIdLowerBound: 0x7f30,
      motionIdUpperBound: 0x7f33,
    }),
    null,
  );
  assert.equal(shenmue2CutsceneMotionIdForIndex(0), 0x7f01);
  assert.equal(shenmue2CutsceneMotionIdForIndex(11), 0x7f0c);
  assert.equal(shenmue2CutsceneMotionIdForIndex(0, 0x7f30), 0x7f31);
});

test("Shenmue2MotLoader decodes wide uint16 (>255) keyframe counts, dynamic curveDataOffset, and strips 32-byte build timestamps", () => {
  const wideCounts = new Array(SHENMUE2_MOT_CURVE_COUNT).fill(0);
  wideCounts[0] = 260; // > 255 interior keyframes on root X
  const widePayload = buildCompactSequencePayload({
    flags: 0x0108,
    durationFrames: 300,
    curveDataOffset: 0x92,
    interiorCounts: wideCounts,
    curveValues: {
      0: { start: 1, end: 5, at: (k) => (k === 129 ? 3 : 2) },
    },
  });

  const dynamicOffsetPayload = buildCompactSequencePayload({
    flags: 0x0008,
    durationFrames: 30,
    curveDataOffset: 0x54, // larger than default 0x4e
    curveValues: {
      1: { start: 0.5, end: 2.5 },
    },
  });

  const bankBytes = buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x7f00,
    trailingTimestamp: "Wed Apr 18 22:57:25 2001\n",
    sequences: [
      { name: "WIDE_260_CLIP", payload: widePayload },
      { name: "DYN_OFFSET_CLIP", payload: dynamicOffsetPayload },
    ],
  });

  const parsed = Shenmue2MotLoader.parse(bankBytes);
  assert.equal(parsed.header.motionDataEnd, bankBytes.length - 32);
  assert.equal(parsed.sequences.length, 2);

  const [wideSeq, dynSeq] = parsed.sequences;
  assert.equal(wideSeq.valid, true);
  assert.equal(wideSeq.usesWideCounts, true);
  assert.equal(wideSeq.headerSize, 0x92);
  assert.equal(wideSeq.curves.length, 69);
  assert.equal(wideSeq.curves[0].interiorCount, 260);
  assert.equal(wideSeq.curves[0].samples.length, 262);
  assert.equal(Shenmue2MotLoader.sampleCurve(wideSeq.curves[0], 0), 1);
  assert.equal(Shenmue2MotLoader.sampleCurve(wideSeq.curves[0], 130), 3);
  assert.equal(Shenmue2MotLoader.sampleCurve(wideSeq.curves[0], 299), 5);

  assert.equal(dynSeq.valid, true);
  assert.equal(dynSeq.usesWideCounts, false);
  assert.equal(dynSeq.headerSize, 0x54);
  assert.equal(dynSeq.trailingByteLength, 0);
  assert.equal(Shenmue2MotLoader.sampleCurve(dynSeq.curves[1], 0), 0.5);
  assert.equal(Shenmue2MotLoader.sampleCurve(dynSeq.curves[1], 29), 2.5);
});

test("Shenmue2MotLoader delegates flags === 0xffff sequences to parseTmnmMotion and adapter evaluates both compact and TMNM poses", () => {
  const compactPayload = buildCompactSequencePayload({
    flags: 0x0001,
    durationFrames: 30,
    curveValues: {
      1: { start: 1, end: 2 },
      3: { start: 0.25, end: 0.75 },
    },
  });
  const tmnmPayload = buildTmnmSequencePayload({
    durationFrames: 24,
    nodeCount: 2,
  });

  const bankBytes = buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x7f00,
    trailingTimestamp: "Tue May  8 17:52:00 2001\n",
    sequences: [
      { name: "SINM_HUMANOID_CLIP", payload: compactPayload },
      { name: "TMN_TAK_HAWK_LP", payload: tmnmPayload },
    ],
  });

  const bank = createShenmue2CutsceneMotionBank(bankBytes);
  assert.equal(bank.isShenmue2, true);
  assert.equal(bank.isCutsceneBank, true);
  assert.equal(bank.sequences.length, 2);

  const idMap = buildShenmue2CutsceneMotionMap(bank);
  assert.equal(idMap.get(0x7f01)?.name, "SINM_HUMANOID_CLIP");
  assert.equal(idMap.get(0x7f02)?.name, "TMN_TAK_HAWK_LP");

  // Compact humanoid pose matches existing MT7 solver helpers exactly.
  const compactSeq = bank.getSequenceByMotionId(0x7f01);
  assert.equal(compactSeq.isTmnm, false);
  const adapterPose = bank.evaluatePose(0x7f01, 15);
  const runtimePose = evaluateShenmue2Mt7ControllerPose(compactSeq, 15);
  assert.equal(adapterPose.kind, "compact");
  assert.deepEqual(adapterPose.absoluteRootPosition, runtimePose.absoluteRootPosition);
  assert.deepEqual(adapterPose.rootPosition, runtimePose.rootPosition);
  assert.deepEqual(adapterPose.absoluteRotations, runtimePose.absoluteRotations);
  assert.deepEqual(adapterPose.rotations, runtimePose.rotations);

  const adapterVelocity = evaluateShenmue2CutsceneVelocity(compactSeq, 15);
  const runtimeVelocity = evaluateShenmue2Mt7ControllerVelocity(compactSeq, 15);
  assert.deepEqual(adapterVelocity.rootPosition, runtimeVelocity.rootPosition);
  assert.deepEqual(adapterVelocity.rotations, runtimeVelocity.rotations);

  // TMNM sequence delegates cleanly to parseTmnmMotion / sampleTmnmSequence.
  const tmnmSeq = bank.getSequenceByMotionId(0x7f02);
  assert.equal(tmnmSeq.valid, true);
  assert.equal(tmnmSeq.isTmnm, true);
  assert.equal(tmnmSeq.kind, "tmnm");
  assert.equal(tmnmSeq.flags, 0xffff);
  assert.equal(tmnmSeq.playbackKind, "loop");
  assert.equal(tmnmSeq.nodeCount, 2);

  const tmnmPose = evaluateShenmue2CutscenePose(tmnmSeq, 12);
  assert.equal(tmnmPose.kind, "tmnm");
  assert.equal(tmnmPose.nodes.length, 2);
  assert.equal(tmnmPose.nodes[0].sx, 1);
  assert.ok(Math.abs(tmnmPose.nodes[1].rx - Math.PI / 2) < 1e-6);
  assert.equal(tmnmPose.nodes[1].tx, 2);
  assert.equal(evaluateShenmue2CutsceneVelocity(tmnmSeq, 12), null);
});

test("real Disc 1 AR02/0007A.PKS decodes all 12 sequences including >255-keyframe uint16 clips", {
  skip: !fs.existsSync(AR02_0007A_PKS),
}, () => {
  const motnEntries = extractMotnEntriesFromPks(AR02_0007A_PKS);
  assert.equal(motnEntries.length, 1);
  const bank = createShenmue2CutsceneMotionBank(motnEntries[0].bytes);
  assert.equal(bank.isShenmue2, true);
  assert.equal(bank.isCutsceneBank, true);
  assert.equal(bank.motionIdLowerBound, 0x7f00);
  assert.equal(bank.motionIdUpperBound, 0x7f0d);
  assert.equal(bank.sequences.length, 12);
  assert.equal(bank.header.motionDataEnd, bank.header.fileSize - 32);

  for (const sequence of bank.sequences) {
    assert.equal(sequence.valid, true, `sequence ${sequence.index} (${sequence.name})`);
    assert.equal(sequence.isTmnm, false);
    assert.equal(sequence.curves.length, 69);
  }

  const wideSequences = bank.sequences.filter((sequence) => sequence.usesWideCounts);
  assert.ok(wideSequences.length >= 3, "expected wide-count sequences in AR02/0007A");
  for (const wide of wideSequences) {
    assert.equal(wide.headerSize, 0x92);
    assert.ok(
      wide.countBytes.some((count) => count > 255),
      `${wide.name} should contain a curve with >255 interior keyframes`,
    );
  }

  // Verify bank-0x7f lookup and MT7-solver-compatible pose evaluation.
  const firstResolved = bank.resolveMotionId(0x7f01);
  assert.equal(firstResolved?.sequenceIndex, 0);
  const wideMotionId = shenmue2CutsceneMotionIdForIndex(wideSequences[0].index);
  const pose = bank.evaluatePose(wideMotionId, 100);
  assert.equal(pose.kind, "compact");
  assert.equal(pose.absoluteRotations.length, 22);
  assert.ok(Number.isFinite(pose.absoluteRootPosition.y));
});

test("real Disc 1 OP02/MPK00.PKS decodes mixed compact, wide-count, and TMNM hawk sequences", {
  skip: !fs.existsSync(OP02_MPK00_PKS),
}, () => {
  const motnEntries = extractMotnEntriesFromPks(OP02_MPK00_PKS);
  assert.equal(motnEntries.length, 1);
  const bank = createShenmue2CutsceneMotionBank(motnEntries[0].bytes);
  assert.equal(bank.isShenmue2, true);
  assert.equal(bank.isCutsceneBank, true);
  assert.equal(bank.motionIdLowerBound, 0x7f00);
  assert.equal(bank.motionIdUpperBound, 0x7f14);
  assert.equal(bank.sequences.length, 19);
  assert.equal(bank.header.motionDataEnd, bank.header.fileSize - 32);

  for (const sequence of bank.sequences) {
    assert.equal(sequence.valid, true, `sequence ${sequence.index} (${sequence.name})`);
  }

  const tmnmSequences = bank.sequences.filter((sequence) => sequence.isTmnm);
  assert.equal(tmnmSequences.length, 4);
  assert.deepEqual(
    tmnmSequences.map(({ name, playbackKind, nodeCount }) => ({
      name,
      playbackKind,
      nodeCount,
    })),
    [
      { name: "TMN_TAK_0001A_HABATAKU_LP", playbackKind: "loop", nodeCount: 58 },
      { name: "TMN_TAK_0001A_HIROGERU_LP", playbackKind: "loop", nodeCount: 58 },
      { name: "TMN_TAK_0001A_TUNAGI_HABA_HIRO", playbackKind: "transition", nodeCount: 58 },
      { name: "TMN_TAK_0001A_TUNAGI_HIRO_HABA", playbackKind: "transition", nodeCount: 58 },
    ],
  );

  // Sample the hawk flap loop at mid-frame via the cutscene bank adapter.
  const hawkMotionId = shenmue2CutsceneMotionIdForIndex(tmnmSequences[0].index);
  const hawkPose = bank.evaluatePose(hawkMotionId, 12.5);
  assert.equal(hawkPose.kind, "tmnm");
  assert.equal(hawkPose.nodes.length, 58);
  assert.ok(hawkPose.nodes.every((node) => (
    [node.sx, node.sy, node.sz, node.rx, node.ry, node.rz, node.tx, node.ty, node.tz]
      .every(Number.isFinite)
  )));
});

test("real Disc 1 NPC area MOT banks remain backward compatible including wide-count and TMNM banks", {
  skip: !fs.existsSync(DISC1_NPC_DIR),
}, () => {
  const motFiles = fs.readdirSync(DISC1_NPC_DIR).filter((name) => name.endsWith(".MOT"));
  assert.ok(motFiles.length > 0);
  for (const filename of motFiles) {
    const parsed = Shenmue2MotLoader.parse(
      fs.readFileSync(path.join(DISC1_NPC_DIR, filename)),
    );
    assert.ok(parsed.sequences.length > 0, filename);
    assert.ok(
      parsed.sequences.every((sequence) => sequence.valid),
      `${filename} should decode every sequence cleanly`,
    );
  }
});
