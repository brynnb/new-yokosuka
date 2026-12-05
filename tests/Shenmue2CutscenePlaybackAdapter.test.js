import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gzipSync } from "node:zlib";
import * as BABYLON from "@babylonjs/core";

import { SHENMUE2_MOT_CURVE_COUNT } from "../src/Shenmue2MotLoader.js";
import { createShenmue2CutsceneMotionBank } from "../src/Shenmue2CutsceneMotionAdapter.js";
import { NativeCutscenePackageRuntime } from "../play/cutscenes/NativeCutscenePackageRuntime.js";
import { NativeAseqActivityRuntime } from "../play/events/NativeAseqActivityRuntime.js";
import { NativeAseqPresentationRuntime } from "../play/events/NativeAseqPresentationRuntime.js";
import {
  Shenmue2CutsceneActivityRuntime,
  Shenmue2CutscenePresentationRuntime,
  applyShenmue2TmnmActorPose,
  computeShenmue2MotionFrame,
  createShenmue2CutsceneMotionRuntime,
  isShenmue2CutscenePackage,
  resolveShenmue2AuthMotions,
  unwrapShenmue2CutsceneTrack,
} from "../play/cutscenes/Shenmue2CutscenePlaybackAdapter.js";

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function tagValue(tag) {
  const bytes = Buffer.alloc(4);
  bytes.write(tag, 0, 4, "ascii");
  return bytes.readUInt32LE(0);
}

function floatBits(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeFloatLE(value, 0);
  return bytes.readUInt32LE(0);
}

function command(type, args) {
  const bytes = Buffer.alloc(4 + args.length * 4);
  bytes.writeUInt8(type, 0);
  bytes.writeUInt8(args.length, 1);
  args.forEach((value, index) => bytes.writeUInt32LE(value >>> 0, 4 + index * 4));
  return bytes;
}

function frame(number, commands) {
  const header = Buffer.alloc(4);
  header.writeInt32LE(number, 0);
  return Buffer.concat([header, ...commands, Buffer.alloc(4)]);
}

function curve(value, time = 0) {
  if (value === null) return Buffer.alloc(4);
  const bytes = Buffer.alloc(16);
  bytes.writeUInt32LE(1, 0);
  bytes.writeFloatLE(time, 4);
  bytes.writeFloatLE(value, 8);
  bytes.writeFloatLE(0, 12);
  return bytes;
}

function chunk(tag, body) {
  const bytes = Buffer.alloc(8 + body.length);
  bytes.write(tag, 0, 4, "ascii");
  bytes.writeUInt32LE(bytes.length, 4);
  body.copy(bytes, 8);
  return bytes;
}

function indexedSplineChunk(tag, records) {
  const headerSize = 16 + (records.length + 1) * 4;
  const offsets = [];
  let nextOffset = headerSize;
  for (const record of records) {
    offsets.push(nextOffset);
    nextOffset += record.length;
  }
  offsets.push(nextOffset);
  const body = Buffer.alloc(headerSize - 8);
  body.writeUInt32LE(records.length, 4);
  offsets.forEach((offset, index) => body.writeUInt32LE(offset, 8 + index * 4));
  return chunk(tag, Buffer.concat([body, ...records]));
}

function stringChunk(strings) {
  const encoded = strings.map((text) => Buffer.from(`${text}\0`, "ascii"));
  const headerSize = 16 + (encoded.length + 1) * 4;
  const offsets = [];
  let nextOffset = headerSize;
  for (const item of encoded) {
    offsets.push(nextOffset);
    nextOffset += item.length;
  }
  offsets.push(nextOffset);
  const pad = (4 - (nextOffset % 4)) % 4;
  const body = Buffer.alloc(headerSize - 8);
  body.writeUInt32LE(encoded.length, 4);
  offsets.forEach((offset, index) => body.writeUInt32LE(offset, 8 + index * 4));
  return chunk("ASTR", Buffer.concat([body, ...encoded, Buffer.alloc(pad)]));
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
  curveValues = null,
} = {}) {
  const headerSize = 0x4e;
  const chunks = [];
  const header = Buffer.alloc(headerSize, 0);
  header.writeUInt16LE(0x3c00, 0);
  header.writeUInt16LE(flags, 2);
  header.writeUInt16LE(durationFrames, 4);
  header.writeUInt16LE(headerSize, 6);
  chunks.push(header);
  for (let c = 0; c < SHENMUE2_MOT_CURVE_COUNT; c += 1) {
    const spec = curveValues?.[c] || { start: 0, end: 0 };
    const curveBytes = Buffer.alloc(8, 0);
    curveBytes.writeUInt16LE(encodeHalfFloat(spec.start ?? 0) & ~1, 0);
    curveBytes.writeUInt16LE(0, 2);
    curveBytes.writeUInt16LE(encodeHalfFloat(spec.end ?? 0) & ~1, 4);
    curveBytes.writeUInt16LE(0, 6);
    chunks.push(curveBytes);
  }
  return Buffer.concat(chunks);
}

function buildTmnmSequencePayload({ durationFrames = 20, nodeCount = 2 } = {}) {
  const payload = Buffer.alloc(12 + nodeCount * 32, 0);
  payload.writeUInt16LE(durationFrames, 0);
  payload.writeUInt16LE(0xffff, 2);
  payload.writeUInt16LE(nodeCount, 8);
  const oneHalf = encodeHalfFloat(1);
  for (let n = 0; n < nodeCount; n += 1) {
    const rec = 12 + n * 32;
    payload.writeUInt16LE(0, rec);
    payload.writeUInt16LE(oneHalf, rec + 2);
    payload.writeUInt16LE(oneHalf, rec + 4);
    payload.writeUInt16LE(oneHalf, rec + 6);
    if (n === 1) {
      payload.writeUInt16LE(0x4000, rec + 0x0a); // rx = pi/2
      payload.writeUInt16LE(encodeHalfFloat(2), rec + 0x16); // tx = 2
    }
  }
  return payload;
}

function buildSyntheticShenmue2Bank({
  sequences,
  motionIdLowerBound = 0x7f00,
  trailingTimestamp = "Wed Apr 18 22:57:25 2001\n",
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

  const tailBuffer = trailingTimestamp ? Buffer.alloc(32, 0) : Buffer.alloc(0);
  if (trailingTimestamp) tailBuffer.write(trailingTimestamp, 0, "ascii");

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

function buildV7Track({
  qstFilename = "0007A000.qst",
  durationFrames = 20,
  actors = ["AKIR", "TAKA"],
  frames: customFrames = null,
} = {}) {
  const cameraId = tagValue("CAM0");
  const aseqHeader = Buffer.alloc(24);
  aseqHeader.writeUInt8(0, 0);
  aseqHeader.writeUInt8(7, 1);
  aseqHeader.writeUInt16LE(0, 2);
  aseqHeader.writeUInt32LE(durationFrames, 4);
  aseqHeader.write(qstFilename, 8, Math.min(16, qstFilename.length), "ascii");

  const defaultFrames = [
    frame(1, [
      command(1, [cameraId, 0]),
      ...actors.map((actorTag, index) => command(2, [tagValue(actorTag), index])),
      command(3, [tagValue(actors[0]), 0x7f01, 1, 30, 0, floatBits(0.5)]),
      ...(actors[1]
        ? [command(3, [tagValue(actors[1]), 0x7f02, 1, 20, 0, floatBits(1.0)])]
        : []),
      command(5, [tagValue(actors[0]), 0, 0xffffffff, 4, floatBits(1.0)]),
    ]),
  ];

  const aseq = chunk("ASEQ", Buffer.concat([
    aseqHeader,
    ...(customFrames || defaultFrames),
    Buffer.from([0xff, 0xff, 0xff, 0xff]),
  ]));

  const movementRecords = actors.map((_, idx) => Buffer.concat([
    curve(1 + idx),
    curve(2),
    curve(3),
    curve(0),
    curve(90),
    curve(0),
    curve(null),
    curve(null),
    curve(null),
  ]));
  const cameraFlags = Buffer.alloc(4);
  cameraFlags.writeUInt32LE(0x61, 0);
  const cameraRecord = Buffer.concat([
    cameraFlags,
    curve(10),
    curve(20),
    curve(30),
    curve(40),
    curve(50),
    curve(60),
    curve(0),
    curve(45),
  ]);

  return chunk("TRCK", Buffer.concat([
    aseq,
    indexedSplineChunk("ACAM", [cameraRecord]),
    indexedSplineChunk("AMOV", movementRecords),
    stringChunk(["S2_VOICE_01", "S2_SFX_01"]),
  ]));
}

function buildAuthContainer(scenes) {
  const records = scenes.map(({ tag, trck, auvw }) => {
    const children = [];
    if (trck) children.push(trck);
    if (auvw) children.push(auvw);
    return chunk(tag, Buffer.concat(children));
  });
  return chunk("AUTH", Buffer.concat(records));
}

function buildPksArchive(files, { compress = false } = {}) {
  const align16 = (value) => (value + 15) & ~15;
  const header = Buffer.alloc(16);
  header.write("PAKS", 0, 4, "ascii");
  header.writeUInt32LE(16, 4);

  let cursor = 16;
  const payloads = [];
  const dirEntries = [];
  for (const { name, ext, data } of files) {
    const offset = cursor;
    const buf = Buffer.from(data);
    payloads.push(buf);
    const paddedLen = align16(buf.length);
    if (paddedLen > buf.length) payloads.push(Buffer.alloc(paddedLen - buf.length));
    cursor += paddedLen;

    const entry = Buffer.alloc(20);
    entry.write(name.slice(0, 8), 0, "ascii");
    entry.write(ext.slice(0, 4), 8, "ascii");
    entry.writeUInt32LE(offset, 12);
    entry.writeUInt32LE(buf.length, 16);
    dirEntries.push(entry);
  }

  const ipacHeader = Buffer.alloc(16);
  ipacHeader.write("IPAC", 0, 4, "ascii");
  ipacHeader.writeUInt32LE(cursor, 4);
  ipacHeader.writeUInt32LE(files.length, 8);
  ipacHeader.writeUInt32LE(cursor, 12);

  const raw = Buffer.concat([header, ipacHeader, ...payloads, ...dirEntries]);
  return compress ? gzipSync(raw) : raw;
}

function createSyntheticMt7HumanoidModel(scene) {
  const root = new BABYLON.TransformNode("s2_actor_root", scene);
  const renderRoot = new BABYLON.TransformNode("s2_render_root", scene);
  renderRoot.parent = root;
  const mt7MotionNodes = [];
  const nodeSpecs = [
    { id: 0x7009, motionNodeIndex: 0, kind: "rotation" }, // RYO family root + pelvis
    { id: 0x01, motionNodeIndex: 8, kind: "solverRotation" }, // torso
    { id: 0x02, motionNodeIndex: 11, kind: "solverRotation" }, // head
    { id: 0x09, motionNodeIndex: 14, kind: "rotation" }, // right arm root
    { id: 0x05, motionNodeIndex: 15, kind: "solverBasis", pos: [-0.1495, 0, 0] },
    { id: 0x06, motionNodeIndex: 16, kind: "solverTarget", pos: [-0.28117, 0, 0] },
    { id: 0x07, motionNodeIndex: 17, kind: "solverTerminal", pos: [-0.192, 0, 0] },
    { id: 0x04, motionNodeIndex: 18, kind: "rotation" }, // left arm root
    { id: 0x0a, motionNodeIndex: 19, kind: "solverBasis", pos: [-0.1495, 0, 0] },
    { id: 0x0b, motionNodeIndex: 20, kind: "solverTarget", pos: [-0.28117, 0, 0] },
    { id: 0x0c, motionNodeIndex: 21, kind: "solverTerminal", pos: [-0.192, 0, 0] },
    { id: 0x10, motionNodeIndex: null, kind: "legRoot" },
    { id: 0x11, motionNodeIndex: 6, kind: "solverBasis", pos: [-0.41669, 0, 0] },
    { id: 0x12, motionNodeIndex: 7, kind: "solverTerminal", pos: [-0.42432, 0, 0] },
    { id: 0x15, motionNodeIndex: null, kind: "legRoot" },
    { id: 0x16, motionNodeIndex: 3, kind: "solverBasis", pos: [-0.41669, 0, 0] },
    { id: 0x17, motionNodeIndex: 4, kind: "solverTerminal", pos: [-0.42432, 0, 0] },
  ];
  for (let i = 0; i < nodeSpecs.length; i += 1) {
    const spec = nodeSpecs[i];
    const transform = new BABYLON.TransformNode(`node_${spec.id.toString(16)}`, scene);
    transform.parent = renderRoot;
    transform.rotationQuaternion = BABYLON.Quaternion.Identity();
    if (spec.pos) transform.position.set(...spec.pos);
    mt7MotionNodes.push({
      sourceNode: {
        id: spec.id,
        offset: (i + 1) * 0x20,
        parentOffset: i === 0 ? 0 : 0x20,
        position: spec.pos || [0, 0, 0],
        rotationRaw: [0, 0, 0],
      },
      transform,
      motionNodeIndex: spec.motionNodeIndex,
      motionControllerKind: spec.kind,
    });
  }
  let gpuRigUpdates = 0;
  return {
    actorCode: "AKIR",
    characterAssetFormat: "MT7",
    root,
    renderRoot,
    mt7MotionNodes,
    loader: {
      updateCharacterGpuRig() {
        gpuRigUpdates += 1;
      },
    },
    get gpuRigUpdates() {
      return gpuRigUpdates;
    },
  };
}

function createSyntheticTmnmActorModel(scene) {
  const root = new BABYLON.TransformNode("taka_root", scene);
  const renderRoot = new BABYLON.TransformNode("taka_render_root", scene);
  renderRoot.parent = root;
  const node0 = new BABYLON.TransformNode("taka_node_0", scene);
  const node1 = new BABYLON.TransformNode("taka_node_1", scene);
  node0.parent = renderRoot;
  node1.parent = node0;
  let gpuRigUpdates = 0;
  return {
    actorCode: "TAKA",
    characterAssetFormat: "MT7",
    root,
    renderRoot,
    mt7MotionNodes: [{ transform: node0 }, { transform: node1 }],
    loader: {
      updateCharacterGpuRig() {
        gpuRigUpdates += 1;
      },
    },
    get gpuRigUpdates() {
      return gpuRigUpdates;
    },
  };
}

function domNode() {
  return {
    hidden: true,
    replaceChildren() {},
    setAttribute() {},
    textContent: "",
  };
}

test("isShenmue2CutscenePackage detects S2 tags and leaves S1 packages untouched", () => {
  assert.equal(isShenmue2CutscenePackage({ game: "s2" }), true);
  assert.equal(isShenmue2CutscenePackage({ motionFormat: "s2-mot" }), true);
  assert.equal(isShenmue2CutscenePackage({ playback: { game: "s2" } }), true);
  assert.equal(isShenmue2CutscenePackage({ playback: { motionFormat: "s2-mot" } }), true);
  assert.equal(
    isShenmue2CutscenePackage({
      playback: { manifest: { schema: "new-yokosuka-s2-aseq-activity-pack-v1" } },
    }),
    true,
  );
  assert.equal(
    isShenmue2CutscenePackage({
      id: "drauth",
      worldId: "dobuita",
      playback: { manifest: { schema: "new-yokosuka-aseq-activity-pack-v1" } },
    }),
    false,
  );
});

test("unwrapShenmue2CutsceneTrack unwraps raw PKS, gzip PKS, AUTHOR.AUTH, and raw TRCK", async () => {
  const trckA = buildV7Track({ qstFilename: "0007A000.qst" });
  const trckB = buildV7Track({ qstFilename: "0007B000.qst" });
  const auvwA = chunk("AUVW", Buffer.from([1, 2, 3, 4]));
  const auth = buildAuthContainer([
    { tag: "007A", trck: trckA, auvw: auvwA },
    { tag: "007B", trck: trckB },
  ]);
  const rawPks = buildPksArchive([{ name: "AUTHOR", ext: "AUTH", data: auth }], { compress: false });
  const gzPks = buildPksArchive([{ name: "AUTHOR", ext: "AUTH", data: auth }], { compress: true });

  const fromRawPks = await unwrapShenmue2CutsceneTrack(rawPks, { sceneTag: "007A" });
  assert.equal(fromRawPks.containerKind, "pks");
  assert.equal(fromRawPks.sceneTag, "007A");
  assert.deepEqual(Buffer.from(fromRawPks.trck), trckA);
  assert.deepEqual(Buffer.from(fromRawPks.auvw), auvwA);

  const fromGzPks = await unwrapShenmue2CutsceneTrack(gzPks, { sceneTag: "007B" });
  assert.equal(fromGzPks.containerKind, "pks");
  assert.equal(fromGzPks.sceneTag, "007B");
  assert.deepEqual(Buffer.from(fromGzPks.trck), trckB);

  const fromAuth = await unwrapShenmue2CutsceneTrack(auth, { sceneTag: "007A" });
  assert.equal(fromAuth.containerKind, "auth");
  assert.deepEqual(Buffer.from(fromAuth.trck), trckA);

  const fromTrck = await unwrapShenmue2CutsceneTrack(trckA);
  assert.equal(fromTrck.containerKind, "trck");
  assert.deepEqual(Buffer.from(fromTrck.trck), trckA);
});

test("computeShenmue2MotionFrame applies ASEQ v7 playbackRate scaling accurately", () => {
  const sequence = { durationFrames: 60, isTmnm: false };

  // Half speed: 0.5x advances 0.5 frames per timeline frame and lasts 2x as long.
  const halfMotion = {
    sequence,
    commandFrame: 1,
    startFrame: 1,
    endFrame: 21,
    playbackRate: 0.5,
    hold: false,
  };
  assert.equal(computeShenmue2MotionFrame(halfMotion, 1).frame, 0);
  assert.equal(computeShenmue2MotionFrame(halfMotion, 2).frame, 0.5);
  assert.equal(computeShenmue2MotionFrame(halfMotion, 11).frame, 5);
  assert.equal(computeShenmue2MotionFrame(halfMotion, 41).frame, 20);
  assert.equal(computeShenmue2MotionFrame(halfMotion, 43).active, false);

  // Double speed: 2.0x advances 2 frames per timeline frame and expires in half the time.
  const doubleMotion = {
    sequence,
    commandFrame: 1,
    startFrame: 1,
    endFrame: 21,
    playbackRate: 2.0,
    hold: false,
  };
  assert.equal(computeShenmue2MotionFrame(doubleMotion, 1).frame, 0);
  assert.equal(computeShenmue2MotionFrame(doubleMotion, 6).frame, 10);
  assert.equal(computeShenmue2MotionFrame(doubleMotion, 11).frame, 20);
  assert.equal(computeShenmue2MotionFrame(doubleMotion, 12).active, false);

  // Fractional speed: 1.25x
  const fracMotion = {
    sequence,
    commandFrame: 1,
    startFrame: 10,
    endFrame: 50,
    playbackRate: 1.25,
    hold: false,
  };
  assert.equal(computeShenmue2MotionFrame(fracMotion, 1).frame, 9);
  assert.equal(computeShenmue2MotionFrame(fracMotion, 5).frame, 14);

  // Zero speed holds startFrame - 1 without expiring.
  const holdMotion = {
    sequence,
    commandFrame: 1,
    startFrame: 5,
    endFrame: 20,
    playbackRate: 0,
    hold: false,
  };
  assert.equal(computeShenmue2MotionFrame(holdMotion, 100).active, true);
  assert.equal(computeShenmue2MotionFrame(holdMotion, 100).frame, 4);
});

test("bank 0x7f motion dispatch resolves default 0x7f00, sub-bank 0x7f30, and shared S2 native banks", () => {
  const defaultBank = createShenmue2CutsceneMotionBank(buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x7f00,
    sequences: [
      { name: "RYO_OPENING_01", payload: buildCompactSequencePayload({ durationFrames: 40 }) },
      { name: "TMN_TAK_HAWK_LP", payload: buildTmnmSequencePayload({ durationFrames: 20, nodeCount: 2 }) },
    ],
  }));
  const subBank = createShenmue2CutsceneMotionBank(buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x7f30,
    sequences: [
      { name: "SLEP_SUBBANK_01", payload: buildCompactSequencePayload({ durationFrames: 30 }) },
    ],
  }));
  const npcBank = createShenmue2CutsceneMotionBank(buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x8000,
    sequences: [
      { name: "NPC_IDLE_01", payload: buildCompactSequencePayload({ durationFrames: 25 }) },
    ],
  }));

  const resolved = resolveShenmue2AuthMotions(
    {
      motions: [
        { recordOffset: 1, actorTag: "AKIR", motionId: 0x7f01, motionBank: 0x7f, sequenceIndex: 0, startFrame: 1, endFrame: 30, playbackRate: 1.0 },
        { recordOffset: 2, actorTag: "TAKA", motionId: 0x7f02, motionBank: 0x7f, sequenceIndex: 1, startFrame: 1, endFrame: 20, playbackRate: 1.0 },
        { recordOffset: 3, actorTag: "AKIR", motionId: 0x7f31, motionBank: 0x7f, sequenceIndex: 0x30, startFrame: 1, endFrame: 20, playbackRate: 0.75 },
        { recordOffset: 4, actorTag: "NPC0", motionId: 0x8001, motionBank: 0x80, sequenceIndex: 0, startFrame: 1, endFrame: 20, playbackRate: 1.0 },
      ],
    },
    new Map([[0x7f, [defaultBank, subBank]]]),
    { nativeMotionBanks: new Map([["npc", npcBank]]) },
  );

  assert.equal(resolved[0].motionValid, true);
  assert.equal(resolved[0].motionName, "RYO_OPENING_01");
  assert.equal(resolved[0].motionKind, "compact");

  assert.equal(resolved[1].motionValid, true);
  assert.equal(resolved[1].motionName, "TMN_TAK_HAWK_LP");
  assert.equal(resolved[1].motionKind, "tmnm");

  assert.equal(resolved[2].motionValid, true);
  assert.equal(resolved[2].motionName, "SLEP_SUBBANK_01");
  assert.equal(resolved[2].playbackRate, 0.75);

  assert.equal(resolved[3].motionValid, true);
  assert.equal(resolved[3].motionName, "NPC_IDLE_01");
});

test("TMNM actor animation applies per-node transforms to MT7 rig and wraps looping playback", (t) => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });

  const bank = createShenmue2CutsceneMotionBank(buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x7f00,
    sequences: [
      { name: "TMN_TAK_HAWK_LP", payload: buildTmnmSequencePayload({ durationFrames: 20, nodeCount: 2 }) },
    ],
  }));
  const tmnmSequence = bank.getSequenceByMotionId(0x7f01);
  const hawk = createSyntheticTmnmActorModel(scene);

  const motionRuntime = createShenmue2CutsceneMotionRuntime();
  assert.equal(motionRuntime.applyActivitySequence(hawk, { sequence: tmnmSequence, frame: 5 }), true);
  assert.equal(hawk.gpuRigUpdates, 1);
  assert.equal(hawk.latestTmnmPose.kind, "tmnm");
  assert.equal(hawk.latestTmnmPose.nodes.length, 2);
  // Node 1 has tx = 2 (X-reflected to -2 in browser coordinates) and rx = pi/2.
  assert.ok(Math.abs(hawk.mt7MotionNodes[1].transform.position.x - (-2)) < 1e-3);
  assert.ok(hawk.mt7MotionNodes[1].transform.rotationQuaternion);

  // Direct helper returns false on node-count mismatch.
  assert.equal(applyShenmue2TmnmActorPose({ mt7MotionNodes: [{ transform: hawk.mt7MotionNodes[0].transform }] }, tmnmSequence, 0), false);
});

test("NativeCutscenePackageRuntime runs an S2 PKS package end-to-end with playbackRate, compact MT7, and TMNM actors", async (t) => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });

  const bankBytes = buildSyntheticShenmue2Bank({
    motionIdLowerBound: 0x7f00,
    sequences: [
      {
        name: "RYO_ARRIVAL_01",
        payload: buildCompactSequencePayload({
          durationFrames: 40,
          curveValues: {
            1: { start: 0.25, end: 1.25 },
            3: { start: 0, end: 0.5 },
          },
        }),
      },
      {
        name: "TMN_TAK_HAWK_LP",
        payload: buildTmnmSequencePayload({ durationFrames: 20, nodeCount: 2 }),
      },
    ],
  });
  const trck = buildV7Track({
    qstFilename: "0001A010.qst",
    durationFrames: 10,
    actors: ["AKIR", "TAKA"],
  });
  const auth = buildAuthContainer([{ tag: "SCEX", trck }]);
  const pksBytes = buildPksArchive([
    { name: "0001A", ext: "MOTN", data: bankBytes },
    { name: "AUTHOR", ext: "AUTH", data: auth },
  ], { compress: true });

  const playerModel = createSyntheticMt7HumanoidModel(scene);
  const hawkModel = createSyntheticTmnmActorModel(scene);
  const camera = new BABYLON.FreeCamera("cam", new BABYLON.Vector3(0, 1, -5), scene);

  const completed = [];
  const stopped = [];
  const runtime = new NativeCutscenePackageRuntime({
    definition: {
      id: "s2-opening-test",
      worldId: "s2ar01",
      game: "s2",
      motionFormat: "s2-mot",
      actorDefinitions: [{ actorCode: "AKIR", label: "Ryo" }],
      actorTags: ["AKIR", "TAKA"],
      assets: {
        "cutscenes/0001A.PKS": "/assets/s2/0001A.PKS",
      },
      actors: { requirePlayer: true },
      playback: {
        manifest: {
          schema: "new-yokosuka-s2-aseq-activity-pack-v1",
          outputs: [
            {
              path: "cutscenes/0001A.PKS",
              byteLength: pksBytes.byteLength,
              sha256: sha256(pksBytes),
            },
          ],
          activities: [
            {
              slot: 0,
              activityId: "SCEX",
              sceneTag: "SCEX",
              assetPath: "cutscenes/0001A.PKS",
              durationFrames: 10,
              actors: ["AKIR", "TAKA"],
              binding: { kind: "map-embedded-slot", activityId: "SCEX" },
            },
          ],
        },
      },
    },
    scene,
    camera,
    getPlayerModel: () => playerModel,
    syncPlayerTransform() {},
    scheduledActors: {
      prepareActivityActors: async () => true,
      activityActor: (code) => (code === "TAKA" ? hawkModel : null),
      beginActivityActors: (_owner, codes) => codes.map((code) => {
        assert.equal(code, "TAKA");
        return { actorCode: "TAKA", root: hawkModel.root, model: hawkModel };
      }),
      endActivityActors: () => true,
    },
    motionRuntime: {},
    audioPreferences: {
      getState: () => ({ masterMuted: false, effectsMuted: false }),
      subscribe: () => () => {},
    },
    dialogueAudio: { attach() {}, detach() {} },
    dialogueDom: {
      root: domNode(),
      speaker: domNode(),
      sourceText: domNode(),
      japaneseText: domNode(),
      options: domNode(),
    },
    musicControls: {
      playTemporaryTrack: () => false,
      setPlaybackPaused: () => true,
      stopTemporaryTrack: () => true,
    },
    fetchArrayBuffer: async (url) => {
      assert.equal(url, "/assets/s2/0001A.PKS");
      return pksBytes.buffer.slice(pksBytes.byteOffset, pksBytes.byteOffset + pksBytes.byteLength);
    },
    onComplete: (id) => completed.push(id),
    onStopped: (reason, id) => stopped.push([reason, id]),
  });

  assert.equal(runtime.isShenmue2, true);
  assert.ok(runtime.activityRuntime instanceof Shenmue2CutsceneActivityRuntime);
  assert.ok(runtime.presentation instanceof Shenmue2CutscenePresentationRuntime);

  // Spy on applied S2 frames to verify 0.5x playbackRate scaling on AKIR and TMNM on TAKA.
  const appliedFrames = { AKIR: [], TAKA: [] };
  const origApplyMotion = runtime.actors.applyMotion.bind(runtime.actors);
  runtime.actors.applyMotion = (owner, actorTag, payload) => {
    appliedFrames[actorTag].push(payload.frame);
    return origApplyMotion(owner, actorTag, payload);
  };

  await runtime.start({
    id: "s2-opening-cutscene",
    activity: { slot: 0, binding: { kind: "map-embedded-slot", activityId: "SCEX" } },
  });
  assert.equal(runtime.active, true);
  // Primed frame 0 already applied both AKIR (compact MT7) and TAKA (TMNM).
  assert.equal(playerModel.gpuRigUpdates >= 1, true);
  assert.equal(hawkModel.gpuRigUpdates >= 1, true);
  assert.equal(hawkModel.latestTmnmPose.kind, "tmnm");

  // Step through all 10 frames + terminal frame.
  for (let step = 0; step < 11; step += 1) {
    runtime.update(1 / 30);
  }
  assert.deepEqual(completed, ["s2-opening-cutscene"]);
  assert.deepEqual(stopped, []);
  assert.equal(runtime.active, false);

  // AKIR ran at 0.5x playbackRate: frames 0, 0.5, 1.0, 1.5, ...
  assert.equal(appliedFrames.AKIR[0], 0);
  assert.equal(appliedFrames.AKIR[1], 0.5);
  assert.equal(appliedFrames.AKIR[2], 1.0);
  assert.equal(appliedFrames.AKIR[3], 1.5);
  // TAKA ran at 1.0x playbackRate: frames 0, 1, 2, 3, ...
  assert.equal(appliedFrames.TAKA[0], 0);
  assert.equal(appliedFrames.TAKA[1], 1);
  assert.equal(appliedFrames.TAKA[2], 2);
});

test("NativeCutscenePackageRuntime preserves 100% of S1 pipeline for untagged S1 packages", () => {
  const s1Manifest = JSON.parse(readFileSync(
    "play/assets/dobuita/drauth/manifest.json",
    "utf8",
  ));
  const vector = () => ({ x: 0, y: 0, z: 0, copyFrom() {}, set() {} });
  const s1MotionRuntime = { applyActivitySequence: () => true };
  const runtime = new NativeCutscenePackageRuntime({
    definition: {
      id: "drauth",
      worldId: "dobuita",
      actorDefinitions: [],
      actorTags: ["AKIR"],
      assets: {},
      actors: { requirePlayer: false },
      playback: { manifest: s1Manifest },
    },
    scene: {},
    camera: {
      position: vector(),
      rotation: vector(),
      upVector: vector(),
      fov: 1,
      minZ: 0.1,
      setTarget() {},
    },
    getPlayerModel: () => null,
    syncPlayerTransform() {},
    scheduledActors: {
      activityActor: () => null,
      beginActivityActors: () => [],
      endActivityActors: () => true,
    },
    motionRuntime: s1MotionRuntime,
    audioPreferences: { getState: () => ({}), subscribe: () => () => {} },
    dialogueAudio: { attach() {}, detach() {} },
    dialogueDom: {
      root: domNode(),
      speaker: domNode(),
      sourceText: domNode(),
      japaneseText: domNode(),
      options: domNode(),
    },
    musicControls: {
      playTemporaryTrack: () => false,
      setPlaybackPaused: () => true,
      stopTemporaryTrack: () => true,
    },
    fetchArrayBuffer: async () => new ArrayBuffer(0),
    onComplete() {},
    onStopped() {},
  });

  assert.equal(runtime.isShenmue2, false);
  assert.ok(runtime.activityRuntime instanceof NativeAseqActivityRuntime);
  assert.ok(runtime.presentation instanceof NativeAseqPresentationRuntime);
  assert.equal(runtime.actors.motionRuntime, s1MotionRuntime);
});
