import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  NATIVE_LIP_SYNC_FORMAT,
  NATIVE_LIP_SYNC_TICK_RATE,
  NativeLipSyncCuePlayer,
  validateNativeLipSync,
} from "../src/NativeLipSync.js";
import {
  normalizeShenmue2SubtitleText,
  parseAhxAudioHeader,
  parseShenmue2SrfClipCues,
  parseShenmue2SrfRecords,
  parseShenmue2VoiceIdx,
  resolveShenmue2VoiceStream,
} from "../tools/lib/Shenmue2VoiceSrf.mjs";
import {
  OPENING_DIALOGUE_AREAS,
  parseVoiceReference,
} from "../tools/audio/extract_shenmue2_opening_dialogue.mjs";

function pad4(bytes) {
  const paddedLength = (bytes.length + 3) & ~3;
  const out = Buffer.alloc(paddedLength);
  bytes.copy(out);
  return out;
}

function makeChunk(tag, payload = Buffer.alloc(0)) {
  const body = pad4(Buffer.from(payload));
  const out = Buffer.alloc(8 + body.length);
  out.write(tag, 0, 4, "ascii");
  out.writeUInt32LE(tag === "ENDC" || tag === "ENDI" ? 0 : out.length, 4);
  body.copy(out, 8);
  return out;
}

function makeClipPayload(pairs) {
  const out = Buffer.alloc((pairs.length + 1) * 4);
  pairs.forEach(([shape, durationTicks], index) => {
    out.writeUInt16LE(shape, index * 4);
    out.writeUInt16LE(durationTicks, index * 4 + 2);
  });
  out.writeUInt32LE(0xffffffff, pairs.length * 4);
  return out;
}

function makeAhxBytes(sampleRate = 14000, totalSamples = 28000) {
  const out = Buffer.alloc(64);
  out.writeUInt16BE(0x8000, 0);
  out.writeUInt16BE(60, 2);
  out.writeUInt8(0x10, 4);
  out.writeUInt8(1, 7);
  out.writeUInt32BE(sampleRate, 8);
  out.writeUInt32BE(totalSamples, 12);
  return out;
}

function makeAfsArchive(members) {
  const align = value => (value + 0x7ff) & ~0x7ff;
  const headerSize = align(8 + members.length * 8);
  let cursor = headerSize;
  const extents = members.map((member) => {
    const offset = cursor;
    cursor = align(offset + member.bytes.length);
    return { ...member, offset, byteLength: member.bytes.length };
  });
  const directoryOffset = cursor;
  const totalSize = align(directoryOffset + members.length * 0x30);
  const out = Buffer.alloc(totalSize);
  out.write("AFS\0", 0, 4, "binary");
  out.writeUInt32LE(members.length, 4);
  extents.forEach((member, index) => {
    out.writeUInt32LE(member.offset, 8 + index * 8);
    out.writeUInt32LE(member.byteLength, 12 + index * 8);
    member.bytes.copy(out, member.offset);
    out.write(member.name.slice(0, 0x20), directoryOffset + index * 0x30, "ascii");
  });
  return out;
}

test("parseShenmue2SrfClipCues parses 60 Hz <HH> cues and skips zero-duration padding", () => {
  const payload = makeClipPayload([
    [5, 18],
    [1, 6],
    [0, 0],
  ]);
  const cues = parseShenmue2SrfClipCues(payload);
  assert.deepEqual(cues, [
    { shape: 5, durationTicks: 18 },
    { shape: 1, durationTicks: 6 },
  ]);

  assert.throws(
    () => parseShenmue2SrfClipCues(payload.subarray(0, payload.length - 4)),
    /terminator/,
  );
  assert.throws(
    () => parseShenmue2SrfClipCues(makeClipPayload([[6, 4]])),
    /invalid Shenmue II SRF CLIP cue/,
  );
  assert.throws(
    () => parseShenmue2SrfClipCues(makeClipPayload([[2, 0]])),
    /invalid Shenmue II SRF CLIP cue/,
  );
});

test("parseShenmue2SrfRecords decodes CHID, STDL, optional EXTD, CLIP, and ENDC", () => {
  // EUC-JP bytes: "Wan Chai" + "＆" (0xa1 0xf5) + "=@" + NUL
  const stdlBytes = Buffer.from([
    0x57, 0x61, 0x6e, 0x20, 0x43, 0x68, 0x61, 0x69,
    0xa1, 0xf5, 0x3d, 0x40, 0x00,
  ]);
  // EUC-JP bytes for "紅南街" (0xb9 0xc8 0xc6 0xee 0xb3 0xb9) + NUL
  const extdBytes = Buffer.from([0xb9, 0xc8, 0xc6, 0xee, 0xb3, 0xb9, 0x00]);

  const record0 = Buffer.concat([
    makeChunk("CHID", Buffer.from("RYO_", "ascii")),
    makeChunk("STDL", stdlBytes),
    makeChunk("EXTD", extdBytes),
    makeChunk("CLIP", makeClipPayload([[5, 18], [0, 4]])),
    makeChunk("ENDC"),
  ]);
  const record1 = Buffer.concat([
    makeChunk("CHID", Buffer.from("JOP_", "ascii")),
    makeChunk("CLIP", makeClipPayload([[2, 10]])),
    makeChunk("ENDC"),
  ]);

  const records = parseShenmue2SrfRecords(Buffer.concat([record0, record1]));
  assert.equal(records.length, 2);

  assert.equal(records[0].recordOffset, 0);
  assert.equal(records[0].speakerId, "RYO_");
  assert.equal(records[0].sourceText, "Wan Chai＆=@");
  assert.equal(records[0].displayText, "Wan Chai\n...");
  assert.equal(records[0].extendedSourceText, "紅南街");
  assert.equal(records[0].extendedDisplayText, "紅南街");
  assert.equal(records[0].lipSync.format, NATIVE_LIP_SYNC_FORMAT);
  assert.equal(records[0].lipSync.tickRate, NATIVE_LIP_SYNC_TICK_RATE);
  assert.deepEqual(records[0].lipSync.cues, [
    { shape: 5, durationTicks: 18 },
    { shape: 0, durationTicks: 4 },
  ]);

  const player = new NativeLipSyncCuePlayer();
  assert.equal(player.start(records[0].lipSync), true);
  assert.equal(player.snapshot().pose, 1);

  assert.equal(records[1].recordOffset, record0.length);
  assert.equal(records[1].speakerId, "JOP_");
  assert.equal(records[1].sourceText, null);
  assert.equal(records[1].displayText, null);
  assert.equal(records[1].extendedSourceText, null);
  assert.equal(normalizeShenmue2SubtitleText("A＆B=@"), "A\nB...");
});

test("parseShenmue2VoiceIdx parses IDXD, TABL, multi-group SIXD, and ENDI", () => {
  const idxd = Buffer.alloc(12);
  idxd.writeUInt16LE(3, 0); // afsMemberCount
  idxd.writeUInt16LE(2, 2); // voiceEntryCount

  const tabl = Buffer.alloc(16);
  tabl.write("A001", 0, 4, "ascii");
  tabl.writeUInt16LE(0, 4);
  tabl.writeUInt16LE(0, 6);
  tabl.write("D001", 8, 4, "ascii");
  tabl.writeUInt16LE(1, 12);
  tabl.writeUInt16LE(0xffff, 14);

  const sixd = Buffer.alloc(36);
  sixd.write("____0015", 0, 8, "ascii");
  sixd.writeUInt16LE(0, 8);
  sixd.writeUInt16LE(2, 10);
  sixd.write("____0015", 12, 8, "ascii");
  sixd.writeUInt16LE(1, 20);
  sixd.writeUInt16LE(0xffff, 22);
  sixd.write("eNDieNDi", 24, 8, "ascii");
  sixd.writeUInt32LE(2, 32);

  const idxBytes = Buffer.concat([
    makeChunk("IDXD", idxd),
    makeChunk("TABL", tabl),
    makeChunk("SIXD", sixd),
    makeChunk("ENDI"),
  ]);

  const idx = parseShenmue2VoiceIdx(idxBytes);
  assert.equal(idx.afsMemberCount, 3);
  assert.equal(idx.voiceEntryCount, 2);
  assert.equal(idx.streamId, "0015");
  assert.equal(idx.srfMemberIndex, 2);
  assert.equal(idx.sixd.groups.length, 2);
  assert.equal(idx.sixd.groups[1].srfMemberIndex, null);
  assert.deepEqual(idx.entries, [
    { suffix: "A001", afsMemberIndex: 0, srfDwordOffset: 0, srfByteOffset: 0 },
    { suffix: "D001", afsMemberIndex: 1, srfDwordOffset: 0xffff, srfByteOffset: null },
  ]);
});

test("resolveShenmue2VoiceStream resolves AHX dialogue and SPSD non-SRF members", () => {
  const srfBytes = Buffer.concat([
    makeChunk("CHID", Buffer.from("RYO_", "ascii")),
    makeChunk("STDL", Buffer.from("Hello=@\0", "ascii")),
    makeChunk("CLIP", makeClipPayload([[3, 12]])),
    makeChunk("ENDC"),
  ]);
  const ahxBytes = makeAhxBytes(14000, 28000);
  const spsdBytes = Buffer.from("SPSD\0\0\0\0\0\0\0\0\0\0\0\0", "ascii");
  assert.equal(parseAhxAudioHeader(ahxBytes).durationSeconds, 2);

  const afsBytes = makeAfsArchive([
    { name: "0015A001.ahx", bytes: ahxBytes },
    { name: "0015D001.str", bytes: spsdBytes },
    { name: "0015.SRF", bytes: srfBytes },
  ]);

  const idxd = Buffer.alloc(12);
  idxd.writeUInt16LE(3, 0);
  idxd.writeUInt16LE(2, 2);
  const tabl = Buffer.alloc(16);
  tabl.write("A001", 0, 4, "ascii");
  tabl.writeUInt16LE(0, 4);
  tabl.writeUInt16LE(0, 6);
  tabl.write("D001", 8, 4, "ascii");
  tabl.writeUInt16LE(1, 12);
  tabl.writeUInt16LE(0xffff, 14);
  const sixd = Buffer.alloc(24);
  sixd.write("____0015", 0, 8, "ascii");
  sixd.writeUInt16LE(0, 8);
  sixd.writeUInt16LE(2, 10);
  sixd.write("eNDieNDi", 12, 8, "ascii");
  sixd.writeUInt32LE(2, 20);
  const idxBytes = Buffer.concat([
    makeChunk("IDXD", idxd),
    makeChunk("TABL", tabl),
    makeChunk("SIXD", sixd),
    makeChunk("ENDI"),
  ]);

  const stream = resolveShenmue2VoiceStream({ afsBytes, idxBytes, label: "test:0015" });
  assert.equal(stream.streamId, "0015");
  assert.equal(stream.entries.length, 2);

  const dialogue = stream.entriesBySuffix.get("A001");
  assert.equal(dialogue.voiceId, "0015A001");
  assert.equal(dialogue.speakerId, "RYO_");
  assert.equal(dialogue.displayText, "Hello...");
  assert.equal(dialogue.audio.format, "AHX");
  assert.equal(dialogue.audio.durationSeconds, 2);
  assert.equal(dialogue.lipSync.cues.length, 1);

  const ambient = stream.entriesBySuffix.get("D001");
  assert.equal(ambient.voiceId, "0015D001");
  assert.equal(ambient.speakerId, null);
  assert.equal(ambient.lipSync, null);
  assert.equal(ambient.audio.format, "SPSD");
});

test("parseVoiceReference extracts streamId, voiceId, and suffix", () => {
  assert.deepEqual(parseVoiceReference("VOICE/0005/0005A001.aiff"), {
    streamId: "0005",
    voiceId: "0005A001",
    suffix: "A001",
  });
  assert.deepEqual(parseVoiceReference("VOICE\\0015\\0015c010.aiff"), {
    streamId: "0015",
    voiceId: "0015C010",
    suffix: "C010",
  });
  assert.equal(parseVoiceReference(null), null);
});

test("generated shenmue2-opening-dialogue.json evidence is portable, complete, and lip-sync valid", () => {
  const evidencePath = path.resolve(
    import.meta.dirname,
    "../tools/evidence/shenmue2-opening-dialogue.json",
  );
  const raw = fs.readFileSync(evidencePath, "utf8");
  assert.doesNotMatch(raw, /\/home\/|\/mnt\//i, "evidence JSON must not leak local machine paths");

  const data = JSON.parse(raw);
  assert.equal(data.schema, "new-yokosuka-shenmue2-opening-dialogue-v1");
  assert.equal(data.lipSyncFormat, NATIVE_LIP_SYNC_FORMAT);
  assert.deepEqual(data.areas, [...OPENING_DIALOGUE_AREAS]);

  assert.equal(data.summary.areaCount, OPENING_DIALOGUE_AREAS.length);
  assert.equal(data.summary.sceneCount, data.scenes.length);
  assert.equal(data.summary.streamCount, data.streams.length);
  assert.equal(data.summary.uniqueVoiceCount, data.voices.length);
  assert.equal(
    data.summary.dreamcastResolvedCount + data.summary.dreamcastUnresolvedCount,
    data.voices.length,
  );
  assert.ok(data.summary.dreamcastResolvedCount > 0);
  assert.equal(data.summary.xboxResolvedCount, data.summary.dreamcastResolvedCount);
  assert.ok(data.summary.xboxExtendedTextCount > 0);
  assert.ok(data.summary.subtitleParityCount > 0);

  const byId = new Map(data.voices.map(voice => [voice.voiceId, voice]));
  for (const voice of data.voices) {
    assert.equal(
      voice.xbox.resolved,
      voice.dreamcast.resolved,
      `${voice.voiceId} should have matching Dreamcast/Xbox resolution`,
    );
    if (voice.dreamcast.lipSync) {
      validateNativeLipSync(voice.dreamcast.lipSync);
    }
    if (voice.xbox.lipSync) {
      validateNativeLipSync(voice.xbox.lipSync);
    }
  }

  // Spot-check key opening, bag-theft, and guest-house lines
  const op02 = byId.get("0001B001");
  assert.ok(op02);
  assert.match(op02.dreamcast.displayText, /distant land in the East/);

  const ar01 = byId.get("0005A001");
  assert.ok(ar01);
  assert.equal(ar01.dreamcast.speakerId, "RYO_");
  assert.match(ar01.dreamcast.displayText, /Yan Tin Apartments/);
  assert.equal(ar01.xbox.subtitleMatchesDreamcast, true);
  assert.match(ar01.xbox.extendedDisplayText, /恩田楼/);

  const bagTheft = byId.get("0007B001");
  assert.ok(bagTheft);
  assert.equal(bagTheft.dreamcast.resolved, true);
  assert.equal(bagTheft.xbox.resolved, true);

  const guestHouse = byId.get("0015C001");
  assert.ok(guestHouse);
  assert.equal(guestHouse.dreamcast.resolved, true);
  assert.equal(guestHouse.xbox.resolved, true);
});

test("all 26 Shenmue II story audio packs exist with decoded voices, lip-sync cues, and decoded SFX", async () => {
  const { SHENMUE2_STORY_PACKS } = await import("../tools/audio/build_shenmue2_story_audio_packs.mjs");
  assert.equal(SHENMUE2_STORY_PACKS.length, 26);
  const audioRoot = path.resolve(import.meta.dirname, "../public/audio/world");
  const packsWithoutVoices = new Set(["kowloon-arrival", "guilin-langhuishan"]);
  const packsWithoutPlayableSfx = new Set(["kowloon-arrival"]);
  for (const pack of SHENMUE2_STORY_PACKS) {
    const manifestPath = path.join(audioRoot, `shenmue2-${pack}`, "manifest.json");
    assert.equal(fs.existsSync(manifestPath), true, `Missing audio manifest for ${pack}`);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    assert.equal(manifest.schema, "new-yokosuka-aseq-audio-pack-v2");
    assert.ok(Array.isArray(manifest.voices), `${pack} should have voices array`);
    if (!packsWithoutVoices.has(pack)) {
      assert.ok(manifest.voices.length > 0, `${pack} should have voices`);
    }
    for (const voice of manifest.voices) {
      assert.notEqual(voice.unavailable, true, `${pack} voice ${voice.voiceId} should be decoded`);
      assert.ok(voice.asset, `${pack} voice ${voice.voiceId} missing asset path`);
      assert.ok(voice.lipSync?.cues?.length > 0, `${pack} voice ${voice.voiceId} missing lipSync cues`);
      validateNativeLipSync(voice.lipSync);
    }
    const decodedSfx = (manifest.sounds || []).filter(s => !s.unavailable && s.asset);
    if (!packsWithoutPlayableSfx.has(pack)) {
      assert.ok(decodedSfx.length > 0, `${pack} should have decoded SFX`);
    }
  }
});
