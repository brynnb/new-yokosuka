import assert from "node:assert/strict";
import test from "node:test";

import {
  deriveNativeAseqCallOwnership,
  isNativeAseqTerminalCall,
  nativeAseqGeneratedFunctionBounds,
  nativeAseqGoverningActivityFrame,
  nativeAseqGoverningActivityRange,
} from "../tools/lib/NativeAseqScriptOwnership.mjs";

test("terminal cleanup can wait after ASEQ but cannot return to playback", () => {
  const fn={entryBlock:"poll",blocks:[
    {id:"poll",actions:[{operationId:0x50,semanticId:"native-operation-0050-aseq-activity-control",
      arguments:[{value:0xffffffff}],resultComparison:{comparison:"equal",constant:0,
        resolvedBranch:{comparisonTrueSuccessor:"wait",comparisonFalseSuccessor:"playing"}}}],successors:["wait","playing"]},
    {id:"playing",actions:[{callFileOffset:"pose"}],successors:["poll"]},
    {id:"wait",actions:[],successors:["wait","cleanup"]},
    {id:"cleanup",actions:[{callFileOffset:"release"}],successors:[]},
  ]};
  assert.equal(isNativeAseqTerminalCall(fn,"release"),true);
  assert.equal(isNativeAseqTerminalCall(fn,"pose"),false);
  fn.blocks[3].successors.push("poll");
  assert.equal(isNativeAseqTerminalCall(fn,"release"),true,
    "a later scheduler edge must not invalidate the proven path up to cleanup");
  fn.blocks[1].successors.push("cleanup");
  assert.equal(isNativeAseqTerminalCall(fn,"release"),false,
    "a command also reachable before playback finishes is not terminal cleanup");
  fn.blocks[1].successors.pop();
  fn.entryBlock="cleanup";
  assert.equal(isNativeAseqTerminalCall(fn,"release"),false,
    "a command also reachable from initial entry is not terminal cleanup");
  fn.entryBlock="poll";
  fn.blocks[1].successors.push("missing");
  assert.equal(isNativeAseqTerminalCall(fn,"release"),false,
    "unknown branch targets cannot prove exclusive cleanup");
  fn.blocks[1].successors.pop();
  fn.blocks[0].actions[0].resultComparison.resolvedBranch.comparisonTrueSuccessor="playing";
  assert.equal(isNativeAseqTerminalCall(fn,"release"),false);
});

function writeFunctionPrologue(bytes, offset) {
  bytes.writeUInt16LE(0x2de6, offset);
  bytes.writeUInt16LE(0x4d22, offset + 2);
  bytes.writeUInt16LE(0x7de0, offset + 4);
  bytes.writeUInt16LE(0x6ed3, offset + 6);
}

function writeFrameBlock(bytes, offset, frame, blockEnd) {
  bytes.writeUInt16LE(0x54e0, offset);
  bytes.writeUInt16LE(0xe500 | frame, offset + 2);
  bytes.writeUInt16LE(0x3450, offset + 4);
  bytes.writeUInt16LE(0x344a, offset + 6);
  bytes.writeUInt16LE(0x6043, offset + 8);
  bytes.writeUInt16LE(0x8800, offset + 10);
  bytes.writeUInt16LE(0x8b02, offset + 12);
  bytes.writeUInt16LE(0xd108, offset + 14);
  bytes.writeUInt16LE(0x0123, offset + 16);
  bytes.writeUInt16LE(0x0009, offset + 18);
  bytes.writeUInt32LE(blockEnd - (offset + 20), 0x60);
}

function fixture() {
  const bytes = Buffer.alloc(0xc0);
  writeFunctionPrologue(bytes, 0x20);
  writeFrameBlock(bytes, 0x30, 5, 0x60);
  writeFunctionPrologue(bytes, 0x70); // unrelated generated room function
  writeFunctionPrologue(bytes, 0x80);
  return bytes;
}

test("native ASEQ call ownership derives track and frame from SH-4 boundaries", () => {
  const bytes = fixture();
  assert.deepEqual(
    deriveNativeAseqCallOwnership({
      bytes,
      trackFunctions: [
        { trackIndex: 15, functionOffset: 0x80 },
        { trackIndex: 20, functionOffset: 0x20 },
      ],
      callFileOffset: 0x50,
    }),
    {
      trackIndex: 20,
      frame: 5,
      functionOffset: 0x20,
      functionEndOffset: 0x70,
    },
  );
  assert.equal(nativeAseqGoverningActivityFrame(bytes, 0x20, 0x50), 5);
  assert.deepEqual(nativeAseqGeneratedFunctionBounds(bytes, 0x20), {
    functionOffset: 0x20,
    functionEndOffset: 0x70,
  });
});

test("native ASEQ ownership derives strict callback frame ranges", () => {
  const bytes = Buffer.alloc(0xc0);
  writeFunctionPrologue(bytes, 0x20);
  const offset = 0x30;
  bytes.writeUInt16LE(0xe044, offset);
  bytes.writeUInt16LE(0x04ee, offset + 2);
  bytes.writeUInt16LE(0xd50b, offset + 4);
  bytes.writeUInt16LE(0x3457, offset + 6);
  bytes.writeUInt16LE(0x344a, offset + 8);
  bytes.writeUInt16LE(0xe044, offset + 10);
  bytes.writeUInt16LE(0x05ee, offset + 12);
  bytes.writeUInt16LE(0xd60b, offset + 14);
  bytes.writeUInt16LE(0x3657, offset + 16);
  bytes.writeUInt16LE(0x355a, offset + 18);
  bytes.writeUInt16LE(0x2459, offset + 20);
  bytes.writeUInt16LE(0x6043, offset + 22);
  bytes.writeUInt16LE(0x8800, offset + 24);
  bytes.writeUInt16LE(0x8b02, offset + 26);
  bytes.writeUInt16LE(0xd10d, offset + 28);
  bytes.writeUInt16LE(0x0123, offset + 30);
  bytes.writeUInt32LE(10, 0x64);
  bytes.writeUInt32LE(20, 0x6c);
  bytes.writeUInt32LE(0x70 - (offset + 34), 0x84);
  assert.deepEqual(nativeAseqGoverningActivityRange(bytes, 0x20, 0x54), {
    firstFrame: 11,
    lastFrame: 19,
  });
});

test("native ASEQ ownership reads signed word clocks without shifting their gates", () => {
  const bytes = fixture();
  bytes.writeUInt16LE(0x85e1, 0x2e); // mov.w @(2,r14),r0
  bytes.writeUInt16LE(0x6403, 0x30); // mov r0,r4; comparison follows
  assert.equal(nativeAseqGoverningActivityFrame(bytes, 0x20, 0x50), 5);
  assert.throws(() => nativeAseqGoverningActivityFrame(bytes, 0x20, 0x62), /no governing ASEQ frame/);
  bytes.writeUInt16LE(0x640c, 0x30); // not the generated signed word load
  assert.throws(() => nativeAseqGoverningActivityFrame(bytes, 0x20, 0x50), /no governing ASEQ frame/);
});

test("native ASEQ ownership reads immediate-indexed word and long clocks", () => {
  for (const instruction of [0x04ed, 0x04ee]) {
    const bytes = fixture();
    bytes.writeUInt16LE(0xe03e, 0x2e); // mov #62,r0: beyond a word's disp4 range
    bytes.writeUInt16LE(instruction, 0x30); // mov.w/l @(r0,r14),r4
    assert.equal(nativeAseqGoverningActivityFrame(bytes, 0x20, 0x50), 5);
    assert.throws(() => nativeAseqGoverningActivityFrame(bytes, 0x20, 0x62), /no governing ASEQ frame/);
    bytes.writeUInt16LE(0xe13e, 0x2e); // a different register does not define r0
    assert.throws(() => nativeAseqGoverningActivityFrame(bytes, 0x20, 0x50), /no governing ASEQ frame/);
    bytes.writeUInt16LE(0xe03e, 0x2e);
    bytes.writeUInt16LE(instruction ^ 0x0100, 0x30); // result is not in r4
    assert.throws(() => nativeAseqGoverningActivityFrame(bytes, 0x20, 0x50), /no governing ASEQ frame/);
  }
});

test("native ASEQ ownership does not cross an unrelated function boundary", () => {
  assert.throws(
    () => deriveNativeAseqCallOwnership({
      bytes: fixture(),
      trackFunctions: [
        { trackIndex: 20, functionOffset: 0x20 },
        { trackIndex: 15, functionOffset: 0x80 },
      ],
      callFileOffset: 0x74,
    }),
    /expected one ASEQ track owner; found 0/,
  );
});

test("native ASEQ ownership rejects duplicate function declarations", () => {
  assert.throws(
    () => deriveNativeAseqCallOwnership({
      bytes: fixture(),
      trackFunctions: [
        { trackIndex: 20, functionOffset: 0x20 },
        { trackIndex: 15, functionOffset: 0x20 },
      ],
      callFileOffset: 0x50,
    }),
    /function 0x20 has duplicate tracks/,
  );
});

test("native ASEQ range ownership supports arbitrary stack offsets, disp4 loads, imm8 bounds, and inclusive comparisons", () => {
  const bytes = Buffer.alloc(0xc0);
  writeFunctionPrologue(bytes, 0x20);
  const offset = 0x30;
  // disp4 mov.l @(8,r14),r4 + imm8 bounds (10 <= frame <= 20)
  bytes.writeUInt16LE(0x54e2, offset);
  bytes.writeUInt16LE(0xe50a, offset + 2);
  bytes.writeUInt16LE(0x3453, offset + 4); // cmp/ge r5,r4
  bytes.writeUInt16LE(0x344a, offset + 6);
  bytes.writeUInt16LE(0x55e2, offset + 8);
  bytes.writeUInt16LE(0xe614, offset + 10);
  bytes.writeUInt16LE(0x3653, offset + 12); // cmp/ge r5,r6
  bytes.writeUInt16LE(0x355a, offset + 14);
  bytes.writeUInt16LE(0x2459, offset + 16);
  bytes.writeUInt16LE(0x6043, offset + 18);
  bytes.writeUInt16LE(0x8800, offset + 20);
  bytes.writeUInt16LE(0x8b02, offset + 22);
  bytes.writeUInt16LE(0xd10e, offset + 24);
  bytes.writeUInt16LE(0x0123, offset + 26);
  bytes.writeUInt32LE(0x70 - (offset + 30), 0x84);
  assert.deepEqual(nativeAseqGoverningActivityRange(bytes, 0x20, 0x54), {
    firstFrame: 10,
    lastFrame: 20,
  });

  // Indexed stack offset other than 0x44 (e.g. 0x50)
  const indexed = Buffer.alloc(0xc0);
  writeFunctionPrologue(indexed, 0x20);
  indexed.writeUInt16LE(0xe050, offset);
  indexed.writeUInt16LE(0x04ee, offset + 2);
  indexed.writeUInt16LE(0xe505, offset + 4);
  indexed.writeUInt16LE(0x3457, offset + 6);
  indexed.writeUInt16LE(0x344a, offset + 8);
  indexed.writeUInt16LE(0xe050, offset + 10);
  indexed.writeUInt16LE(0x05ee, offset + 12);
  indexed.writeUInt16LE(0xe60f, offset + 14);
  indexed.writeUInt16LE(0x3657, offset + 16);
  indexed.writeUInt16LE(0x355a, offset + 18);
  indexed.writeUInt16LE(0x2459, offset + 20);
  indexed.writeUInt16LE(0x6043, offset + 22);
  indexed.writeUInt16LE(0x8800, offset + 24);
  indexed.writeUInt16LE(0x8b02, offset + 26);
  indexed.writeUInt16LE(0xd10d, offset + 28);
  indexed.writeUInt16LE(0x0123, offset + 30);
  indexed.writeUInt32LE(0x70 - (offset + 34), 0x84);
  assert.deepEqual(nativeAseqGoverningActivityRange(indexed, 0x20, 0x54), {
    firstFrame: 6,
    lastFrame: 14,
  });
});
