import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import {
  evaluateAuthCamera,
  parseAuthCamera,
} from "../src/AuthCamera.js";
import {
  evaluateAuthActor,
  parseAuthMovement,
} from "../src/AuthMovement.js";
import { parseAuthSequence } from "../src/AuthSequence.js";
import { parseAuthStrings } from "../src/AuthStrings.js";
import { parseAuthTrack } from "../src/AuthTrack.js";
import {
  parseShenmue2AuthContainer,
  parseShenmue2Pks,
  parseShenmue2PksAuth,
} from "../src/Shenmue2AuthContainer.js";

const SHENMUE2_DISC1_SCENE01 =
  "/run/user/1000/gvfs/smb-share:server=optiplex.local,share=shared/Brynn/Shenmue stuff/new-yokosuka/research-2026-10-25/extraction/shenmue2-disc1-extracted/data/SCENE/01";

const disc1Available = fs.existsSync(SHENMUE2_DISC1_SCENE01);
const disc1Test = (name, run) => test(name, {
  skip: !disc1Available && "requires mounted Shenmue II Disc 1 SCENE/01 directory",
}, run);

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

function buildV7Track({
  qstFilename = "0007A000.qst",
  durationFrames = 180,
  playbackRate = 1.25,
  actorTag = "AKIR",
} = {}) {
  const cameraId = tagValue("CAM0");
  const actor = tagValue(actorTag);
  const aseqHeader = Buffer.alloc(24);
  aseqHeader.writeUInt8(0, 0);
  aseqHeader.writeUInt8(7, 1);
  aseqHeader.writeUInt16LE(0, 2);
  aseqHeader.writeUInt32LE(durationFrames, 4);
  aseqHeader.write(qstFilename, 8, Math.min(16, qstFilename.length), "ascii");

  const aseq = chunk("ASEQ", Buffer.concat([
    aseqHeader,
    frame(1, [
      command(1, [cameraId, 0]),
      command(2, [actor, 0]),
      command(3, [actor, 0x1002, 10, 90, 0, floatBits(playbackRate)]),
      command(5, [actor, 0, 0xffffffff, 4, floatBits(2.5)]),
    ]),
    frame(60, [
      command(3, [actor, 0x1003, 0, 45, 1, floatBits(0.5)]),
      command(6, [actor, 0x00000102, 1, 0, 100, 0, 0, 0, floatBits(1.0)]),
    ]),
    Buffer.from([0xff, 0xff, 0xff, 0xff]),
  ]));

  const movementRecord = Buffer.concat([
    curve(1.5),
    curve(2.5),
    curve(3.5),
    curve(0),
    curve(90),
    curve(0),
    curve(null),
    curve(null),
    curve(null),
  ]);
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
    indexedSplineChunk("AMOV", [movementRecord]),
    stringChunk(["VOICE_01", "SFX_01"]),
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

test("parses synthetic Shenmue II ASEQ v7 header, .qst filename, and argc=6 motion playbackRate", () => {
  const trck = buildV7Track({
    qstFilename: "0008A000.qst",
    durationFrames: 180,
    playbackRate: 1.25,
  });

  const sequence = parseAuthSequence(trck);
  assert.equal(sequence.endian, 0);
  assert.equal(sequence.version, 7);
  assert.equal(sequence.durationFrames, 180);
  assert.equal(sequence.qstFilename, "0008A000.qst");
  assert.equal(sequence.timelineComplete, true);
  assert.deepEqual(sequence.actors, ["AKIR"]);
  assert.equal(sequence.motions.length, 2);
  assert.equal(sequence.motions[0].argc, 6);
  assert.equal(sequence.motions[0].motionBank, 0x10);
  assert.equal(sequence.motions[0].sequenceIndex, 1);
  assert.equal(sequence.motions[0].startFrame, 10);
  assert.equal(sequence.motions[0].endFrame, 90);
  assert.equal(sequence.motions[0].playbackRate, 1.25);
  assert.equal(sequence.motions[1].playbackRate, 0.5);

  const movement = parseAuthMovement(trck);
  assert.equal(movement.actors.length, 1);
  assert.equal(movement.actors[0].tag, "AKIR");
  assert.equal(evaluateAuthActor(movement.actors[0], 0).x, 1.5);

  const camera = parseAuthCamera(trck);
  assert.equal(camera.cameras.length, 1);
  assert.equal(evaluateAuthCamera(camera.cameras[0], 0).perspective, 45);

  const strings = parseAuthStrings(trck);
  assert.deepEqual(strings.strings, ["VOICE_01", "SFX_01"]);
});

test("enforces ASEQ v7 validation and preserves Shenmue I v5 strictness", () => {
  const trckV7 = buildV7Track();
  // Corrupt null-padding byte inside the 16-byte .qst filename field.
  const badPad = Buffer.from(trckV7);
  badPad[8 + 31] = 0x41;
  assert.throws(() => parseAuthSequence(badPad), /nonzero bytes after null padding/);

  // Reject argc=5 motion in v7.
  const aseqHeaderV7 = Buffer.alloc(24);
  aseqHeaderV7.writeUInt8(0, 0);
  aseqHeaderV7.writeUInt8(7, 1);
  aseqHeaderV7.writeUInt32LE(30, 4);
  aseqHeaderV7.write("0001A000.qst", 8, "ascii");
  const badV7Motion = chunk("TRCK", chunk("ASEQ", Buffer.concat([
    aseqHeaderV7,
    frame(0, [command(3, [tagValue("AKIR"), 0x1001, 0, 10, 0])]),
    Buffer.from([0xff, 0xff, 0xff, 0xff]),
  ])));
  assert.throws(() => parseAuthSequence(badV7Motion), /v7 motion command has argc 5, expected 6/);

  // Reject argc=6 motion in Shenmue I v5.
  const aseqHeaderV5 = Buffer.alloc(8);
  aseqHeaderV5.writeUInt8(0, 0);
  aseqHeaderV5.writeUInt8(5, 1);
  aseqHeaderV5.writeUInt32LE(30, 4);
  const badV5Motion = chunk("TRCK", chunk("ASEQ", Buffer.concat([
    aseqHeaderV5,
    frame(0, [command(3, [tagValue("AKIR"), 0x1001, 0, 10, 0, floatBits(1.0)])]),
    Buffer.from([0xff, 0xff, 0xff, 0xff]),
  ])));
  assert.throws(() => parseAuthSequence(badV5Motion), /v5 motion command has argc 6, expected 5/);
});

test("unwraps synthetic PKS (raw and gzip) and AUTHOR.AUTH containers into TRCK and AUVW slices", () => {
  const trckA = buildV7Track({ qstFilename: "0007A000.qst", playbackRate: 1.0 });
  const trckB = buildV7Track({ qstFilename: "0007B000.qst", playbackRate: 0.75 });
  const auvwA = chunk("AUVW", Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]));
  const auvwB = chunk("AUVW", Buffer.from([9, 10, 11, 12]));
  const authBuf = buildAuthContainer([
    { tag: "007A", trck: trckA, auvw: auvwA },
    { tag: "007B", trck: trckB, auvw: auvwB },
  ]);

  const files = [
    { name: "0007A", ext: "MOTN", data: Buffer.from("MOTNTEST") },
    { name: "AUTHOR", ext: "AUTH", data: authBuf },
  ];

  for (const compress of [false, true]) {
    const pksBytes = buildPksArchive(files, { compress });
    const parsed = parseShenmue2PksAuth(pksBytes);
    assert.equal(parsed.pks.compressed, compress);
    assert.equal(parsed.pks.entries.length, 2);
    assert.equal(parsed.authEntry.filename, "AUTHOR.AUTH");
    assert.deepEqual(parsed.scenes.map((scene) => scene.tag), ["007A", "007B"]);

    const sceneA = parsed.scene("007A");
    assert.equal(parseAuthTrack(sceneA.trck).chunks.length, 4);
    assert.equal(parseAuthSequence(sceneA.trck).qstFilename, "0007A000.qst");
    assert.deepEqual(Buffer.from(sceneA.auvw), auvwA);

    const sceneB = parsed.scene("007B");
    const seqB = parseAuthSequence(sceneB.trck);
    assert.equal(seqB.qstFilename, "0007B000.qst");
    assert.equal(seqB.motions[0].playbackRate, 0.75);
    assert.deepEqual(Buffer.from(sceneB.auvw), auvwB);
  }
});

test("Shenmue II container parsers fail closed on malformed headers and missing chunks", () => {
  assert.throws(() => parseShenmue2Pks(Buffer.from("NOT_PAKS_AT_ALL_0000000000000000")), /no PAKS header/);
  assert.throws(() => parseShenmue2AuthContainer(Buffer.from("NOPE\x08\x00\x00\x00")), /no AUTH header/);

  const missingTrck = buildAuthContainer([
    { tag: "BAD0", auvw: chunk("AUVW", Buffer.alloc(4)) },
  ]);
  assert.throws(() => parseShenmue2AuthContainer(missingTrck), /has no TRCK chunk/);

  const pksNoAuth = buildPksArchive([
    { name: "MAP", ext: "MAPM", data: Buffer.from("MAPDATA!") },
  ]);
  assert.equal(parseShenmue2Pks(pksNoAuth).entry("AUTHOR.AUTH"), null);
  assert.throws(() => parseShenmue2PksAuth(pksNoAuth), /no AUTHOR\.AUTH entry/);
});

disc1Test("parses real Disc 1 AR02/ARMWAUTH.PKS with variable v7 motion playback rates", () => {
  const bytes = fs.readFileSync(path.join(SHENMUE2_DISC1_SCENE01, "AR02/ARMWAUTH.PKS"));
  const auth = parseShenmue2PksAuth(bytes);
  assert.equal(auth.pks.compressed, false);
  assert.deepEqual(auth.scenes.map((scene) => scene.tag), ["YASA", "WON_"]);

  const yasa = auth.scene("YASA");
  const track = parseAuthTrack(yasa.trck);
  assert.deepEqual(track.chunks.map((c) => c.tag), ["ASEQ", "ACAM", "AMOV", "ASTR"]);
  assert.ok(yasa.auvw && yasa.auvw.byteLength > 8);
  assert.equal(Buffer.from(yasa.auvw.subarray(0, 4)).toString("ascii"), "AUVW");

  const sequence = parseAuthSequence(yasa.trck);
  assert.equal(sequence.version, 7);
  assert.equal(sequence.qstFilename, "0008A000.qst");
  assert.equal(sequence.timelineComplete, true);
  assert.ok(sequence.motions.length > 0);
  assert.ok(sequence.motions.every((m) => m.argc === 6 && Number.isFinite(m.playbackRate)));
  const rates = new Set(sequence.motions.map((m) => m.playbackRate));
  assert.ok(rates.has(1));
  assert.ok(rates.has(0.5));
  assert.ok(rates.has(0.75));
  assert.ok(rates.has(2));

  const camera = parseAuthCamera(yasa.trck);
  assert.equal(camera.cameras.length, 1);
  const movement = parseAuthMovement(yasa.trck);
  assert.ok(movement.actors.length > 0);
  const strings = parseAuthStrings(yasa.trck);
  assert.ok(strings.strings.length > 0);
});

disc1Test("parses real Disc 1 multi-scene WK00/KNMNAUTH.PKS through all Auth* parsers", () => {
  const bytes = fs.readFileSync(path.join(SHENMUE2_DISC1_SCENE01, "WK00/KNMNAUTH.PKS"));
  const auth = parseShenmue2PksAuth(bytes);
  assert.deepEqual(
    auth.scenes.map((scene) => scene.tag),
    ["FIRS", "END_", "TOMO", "SHOU", "WAZA", "BTFI", "SHO2"],
  );
  for (const scene of auth.scenes) {
    const sequence = parseAuthSequence(scene.trck);
    assert.equal(sequence.version, 7);
    assert.ok(sequence.qstFilename.endsWith(".qst"));
    assert.equal(sequence.timelineComplete, true);
    assert.ok(parseAuthCamera(scene.trck).cameras.length >= 1);
    assert.ok(parseAuthMovement(scene.trck).actors.length >= 1);
    assert.ok(parseAuthStrings(scene.trck).strings.length >= 1);
    assert.ok(scene.auvw && scene.auvw.byteLength >= 8);
  }
});

disc1Test("parses real Disc 1 gzip-compressed PKS archives (WK00/TKYB_A0.PKS and AR02/MPK00.PKS)", () => {
  const tkybBytes = fs.readFileSync(path.join(SHENMUE2_DISC1_SCENE01, "WK00/TKYB_A0.PKS"));
  const tkybAuth = parseShenmue2PksAuth(tkybBytes);
  assert.equal(tkybAuth.pks.compressed, true);
  assert.ok(tkybAuth.scenes.length >= 1);
  for (const scene of tkybAuth.scenes) {
    const sequence = parseAuthSequence(scene.trck);
    assert.equal(sequence.version, 7);
    assert.ok(sequence.qstFilename.endsWith(".qst"));
    assert.ok(parseAuthCamera(scene.trck).cameras.length >= 1);
    assert.ok(parseAuthMovement(scene.trck).actors.length >= 1);
    assert.ok(scene.auvw && scene.auvw.byteLength >= 8);
  }

  const mpkBytes = fs.readFileSync(path.join(SHENMUE2_DISC1_SCENE01, "AR02/MPK00.PKS"));
  const mpk = parseShenmue2Pks(mpkBytes);
  assert.equal(mpk.compressed, true);
  assert.ok(mpk.entries.length > 0);
  assert.equal(mpk.entry("AUTHOR.AUTH"), null);
});
