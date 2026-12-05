#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { parseAuthCamera } from "../../src/AuthCamera.js";
import { AUTH_MOVEMENT_CHANNELS } from "../../src/AuthMovement.js";
import { parseAuthSplineCurve } from "../../src/AuthSpline.js";
import { parseAuthStrings } from "../../src/AuthStrings.js";
import { parseAuthTrack, readAuthTag } from "../../src/AuthTrack.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const DEFAULT_OUTPUT = path.join(
  REPO_ROOT,
  "tools/evidence/shenmue2-opening-pack-prototype.json",
);
const TICK_RATE = 30;

const SOURCE_SPECS = Object.freeze([
  { area: "OP02", relPath: "SCENE/01/OP02/MAPINFO.BIN", kind: "mapinfo" },
  { area: "OP02", relPath: "SCENE/01/OP02/MPK00.PKS", kind: "pks" },
  { area: "0004", relPath: "SCENE/01/0004/MAPINFO.BIN", kind: "mapinfo" },
  { area: "0004", relPath: "SCENE/01/0004/MPK00.PKS", kind: "pks" },
  { area: "AR01", relPath: "SCENE/01/AR01/MAPINFO.BIN", kind: "mapinfo" },
  { area: "AR01", relPath: "SCENE/01/AR01/MPK00.PKS", kind: "pks" },
  { area: "AR01", relPath: "SCENE/01/AR01/SLEP.PKS", kind: "pks" },
]);

const ASEQ_V7_COMMANDS = Object.freeze({
  0: Object.freeze({ name: "end", argumentCounts: Object.freeze([0]) }),
  1: Object.freeze({ name: "camera", argumentCounts: Object.freeze([2]) }),
  2: Object.freeze({ name: "move", argumentCounts: Object.freeze([2]) }),
  3: Object.freeze({ name: "motion", argumentCounts: Object.freeze([5, 6]) }),
  4: Object.freeze({ name: "effect", argumentCounts: Object.freeze([4]) }),
  5: Object.freeze({ name: "voice", argumentCounts: Object.freeze([5]) }),
  6: Object.freeze({ name: "sound", argumentCounts: Object.freeze([3, 9]) }),
});

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function roundSeconds(value) {
  return Math.round(value * 1000) / 1000;
}

function isPrintableTag(tag) {
  return /^[\x20-\x7e]{4}$/.test(tag);
}

function littleEndianWordHex(view, offset) {
  return Array.from(
    { length: 4 },
    (_, index) => view.getUint8(offset + index).toString(16).padStart(2, "0"),
  ).join("");
}

function parseCliArgs(argv) {
  let discRoot = process.env.SHENMUE2_DISC1_EXTRACTED_ROOT || null;
  let outputPath = DEFAULT_OUTPUT;
  let checkOnly = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--disc-root" && argv[i + 1]) {
      discRoot = argv[++i];
    } else if (arg === "--output" && argv[i + 1]) {
      outputPath = path.resolve(argv[++i]);
    } else if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/cutscenes/build_shenmue2_opening_pack.mjs --disc-root <disc1-data-dir> [--output <json-path>] [--check]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!discRoot) {
    throw new Error(
      "Missing Disc 1 data root. Pass --disc-root <path-to-disc1-data> or set SHENMUE2_DISC1_EXTRACTED_ROOT.",
    );
  }
  const normalizedRoot = fs.existsSync(path.join(discRoot, "SCENE"))
    ? discRoot
    : path.join(discRoot, "data");
  if (!fs.existsSync(path.join(normalizedRoot, "SCENE/01/OP02/MAPINFO.BIN"))) {
    throw new Error("Disc 1 data root does not contain SCENE/01/OP02/MAPINFO.BIN.");
  }
  return { discRoot: normalizedRoot, outputPath, checkOnly };
}

function unpackPksArchive(buffer) {
  const gzipped = buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
  const uncompressed = gzipped ? gunzipSync(buffer) : buffer;
  let ipacBuffer = uncompressed;
  let wrapper = "IPAC";
  if (uncompressed.subarray(0, 4).toString("ascii") === "PAKS") {
    wrapper = gzipped ? "GZIP+PAKS+IPAC" : "PAKS+IPAC";
    const headerSize = uncompressed.readUInt32LE(4);
    ipacBuffer = uncompressed.subarray(headerSize);
  } else if (gzipped) {
    wrapper = "GZIP+IPAC";
  }
  if (ipacBuffer.subarray(0, 4).toString("ascii") !== "IPAC") {
    throw new Error(
      `Expected IPAC inside PKS archive, found ${JSON.stringify(ipacBuffer.subarray(0, 4).toString("ascii"))}`,
    );
  }
  const tableOffset = ipacBuffer.readUInt32LE(4);
  const memberCount = ipacBuffer.readUInt32LE(8);
  const members = [];
  for (let i = 0; i < memberCount; i += 1) {
    const entryOffset = tableOffset + i * 20;
    const name = ipacBuffer
      .subarray(entryOffset, entryOffset + 8)
      .toString("ascii")
      .replace(/\0+$/, "");
    const ext = ipacBuffer
      .subarray(entryOffset + 8, entryOffset + 12)
      .toString("ascii")
      .replace(/\0+$/, "");
    const offset = ipacBuffer.readUInt32LE(entryOffset + 12);
    const byteLength = ipacBuffer.readUInt32LE(entryOffset + 16);
    const data = ipacBuffer.subarray(offset, offset + byteLength);
    members.push({
      index: i,
      name: ext ? `${name}.${ext}` : name,
      extension: ext,
      offset,
      byteLength,
      sha256: sha256(data),
      data,
    });
  }
  return {
    wrapper,
    gzipped,
    uncompressedBytes: uncompressed.length,
    memberCount,
    members,
  };
}

function parseAseqV7(trckBuffer, strings) {
  const track = parseAuthTrack(trckBuffer);
  const view = track.view;
  const chunk = track.chunk("ASEQ");
  if (chunk.byteLength < 20) throw new Error("ASEQ chunk is truncated.");
  const endian = view.getUint8(chunk.offset + 8);
  const version = view.getUint8(chunk.offset + 9);
  const reserved = view.getUint16(chunk.offset + 10, true);
  const durationFrames = view.getUint32(chunk.offset + 12, true);
  if (endian !== 0) throw new Error(`Unsupported ASEQ endian ${endian}.`);
  if (reserved !== 0) throw new Error("ASEQ header reserved field is nonzero.");

  let cursor = chunk.offset + 16;
  let qstName = null;
  if (version >= 7) {
    if (cursor + 16 > chunk.endOffset) {
      throw new Error("ASEQ v7 .qst name header is truncated.");
    }
    qstName = trckBuffer
      .subarray(cursor, cursor + 16)
      .toString("ascii")
      .replace(/\0+$/, "");
    cursor += 16;
  }

  const commandCounts = {};
  const actors = [];
  const cameraIds = [];
  const cameraIndices = new Set();
  const voices = [];
  const sounds = [];
  let frameCount = 0;
  let motionCount = 0;
  let previousFrame = -1;
  let sawTerminator = false;

  while (cursor < chunk.endOffset) {
    if (cursor + 4 > chunk.endOffset) {
      throw new Error("ASEQ ends inside a frame number.");
    }
    const frame = view.getInt32(cursor, true);
    cursor += 4;
    if (frame === -1) {
      sawTerminator = true;
      break;
    }
    if (frame < previousFrame || frame > durationFrames) {
      throw new Error(
        `ASEQ frame ${frame} is outside ordered duration 0..${durationFrames}.`,
      );
    }
    previousFrame = frame;
    frameCount += 1;

    let sawFrameEnd = false;
    while (cursor < chunk.endOffset) {
      if (cursor + 4 > chunk.endOffset) {
        throw new Error("ASEQ ends inside a command header.");
      }
      const type = view.getUint8(cursor);
      const argc = view.getUint8(cursor + 1);
      const cmdReserved = view.getUint16(cursor + 2, true);
      cursor += 4;
      const def = ASEQ_V7_COMMANDS[type];
      if (!def) throw new Error(`Unknown ASEQ v7 command type ${type}.`);
      if (!def.argumentCounts.includes(argc)) {
        throw new Error(`ASEQ ${def.name} command has unexpected argc ${argc}.`);
      }
      if (cmdReserved !== 0) {
        throw new Error(`ASEQ ${def.name} reserved field is nonzero.`);
      }
      if (type === 0) {
        sawFrameEnd = true;
        break;
      }
      commandCounts[def.name] = (commandCounts[def.name] || 0) + 1;
      const argOffset = cursor;
      const argEnd = cursor + argc * 4;
      if (argEnd > chunk.endOffset) {
        throw new Error(`ASEQ ${def.name} arguments are truncated.`);
      }
      const args = Array.from(
        { length: argc },
        (_, i) => view.getUint32(argOffset + i * 4, true),
      );
      cursor = argEnd;

      if (type === 1) {
        const cameraId = readAuthTag(view, argOffset);
        cameraIds.push(cameraId);
        cameraIndices.add(args[1]);
      } else if (type === 2) {
        const actorTag = readAuthTag(view, argOffset);
        actors[args[1]] = actorTag;
      } else if (type === 3) {
        motionCount += 1;
      } else if (type === 5) {
        const actorTag = readAuthTag(view, argOffset);
        const stringIndex = args[1];
        const lipIndex = args[2] === 0xffffffff ? null : args[2];
        const flags = args[3];
        const durationSeconds = roundSeconds(view.getFloat32(argOffset + 16, true));
        voices.push({
          frame,
          atSeconds: roundSeconds(frame / TICK_RATE),
          actorTag,
          stringIndex,
          reference: strings[stringIndex] ?? null,
          lipIndex,
          flags,
          durationSeconds,
        });
      } else if (type === 6) {
        const rawTag = readAuthTag(view, argOffset);
        const actorTag = isPrintableTag(rawTag) ? rawTag : null;
        const commandHex = littleEndianWordHex(view, argOffset + 4);
        const stringIndex = args[2];
        const entry = {
          frame,
          atSeconds: roundSeconds(frame / TICK_RATE),
          actorTag,
          commandHex,
          stringIndex,
          reference: strings[stringIndex] ?? null,
          stop: commandHex === "ffffffff",
        };
        if (argc >= 9) {
          entry.volume = args[4];
          entry.durationSeconds = roundSeconds(view.getFloat32(argOffset + 32, true));
        }
        sounds.push(entry);
      }
    }
    if (!sawFrameEnd) {
      throw new Error(`ASEQ frame ${frame} missing END command.`);
    }
  }

  if (!sawTerminator || cursor !== chunk.endOffset) {
    throw new Error("ASEQ did not terminate cleanly at chunk boundary.");
  }

  return {
    version,
    endian,
    qstName,
    durationFrames,
    durationSeconds: roundSeconds(durationFrames / TICK_RATE),
    frameCount,
    timelineComplete: true,
    commandCounts,
    motionCount,
    actors,
    cameraIndices: [...cameraIndices].sort((a, b) => a - b),
    voices,
    sounds,
  };
}

function parseAmovStandalone(trckBuffer, actorTags) {
  const track = parseAuthTrack(trckBuffer);
  const view = track.view;
  const chunk = track.chunk("AMOV", { required: false });
  if (!chunk) {
    return {
      present: false,
      actorCount: 0,
      validActorCount: 0,
      durationSeconds: 0,
      actors: [],
    };
  }
  const amov = chunk.offset;
  const chunkSize = chunk.byteLength;
  const actorCount = view.getUint32(amov + 12, true);
  const headerSize = 16 + (actorCount + 1) * 4;
  if (headerSize > chunkSize) {
    throw new Error("AMOV actor table is truncated.");
  }
  const offsets = Array.from(
    { length: actorCount + 1 },
    (_, i) => view.getUint32(amov + 16 + i * 4, true),
  );
  if (
    offsets[0] < headerSize
    || offsets.at(-1) !== chunkSize
    || offsets.some((off, i) => off > chunkSize || (i > 0 && off < offsets[i - 1]))
  ) {
    throw new Error("AMOV actor offsets are invalid.");
  }

  const actors = [];
  for (let i = 0; i < actorCount; i += 1) {
    let cursor = amov + offsets[i];
    const end = amov + offsets[i + 1];
    let maxTime = 0;
    for (const channelName of AUTH_MOVEMENT_CHANNELS) {
      const parsed = parseAuthSplineCurve(view, cursor, end);
      const lastTime = parsed.curve.times.at(-1) ?? 0;
      if (lastTime > maxTime) maxTime = lastTime;
      cursor = parsed.nextOffset;
      void channelName;
    }
    if (cursor !== end) {
      throw new Error(`AMOV actor ${i} has trailing bytes.`);
    }
    actors.push({
      index: i,
      tag: actorTags[i] || null,
      durationSeconds: roundSeconds(maxTime),
    });
  }

  return {
    present: true,
    chunkBytes: chunkSize,
    actorCount,
    validActorCount: actors.length,
    durationSeconds: roundSeconds(
      Math.max(0, ...actors.map((actor) => actor.durationSeconds)),
    ),
    actors,
  };
}

function extractEmbeddedTracks(buffer, { area, sourcePath, archiveMember = null }) {
  const scenes = [];
  const marker = Buffer.from("TRCK", "ascii");
  let offset = 0;
  while ((offset = buffer.indexOf(marker, offset)) !== -1) {
    if (offset + 8 > buffer.length) break;
    const trckSize = buffer.readUInt32LE(offset + 4);
    if (trckSize < 16 || offset + trckSize > buffer.length) {
      offset += 4;
      continue;
    }
    const trckSlice = buffer.subarray(offset, offset + trckSize);
    let track;
    try {
      track = parseAuthTrack(trckSlice);
    } catch {
      offset += 4;
      continue;
    }

    const recordLabel = offset >= 8
      ? buffer.subarray(offset - 8, offset - 4).toString("ascii")
      : null;
    const recordTag = recordLabel && isPrintableTag(recordLabel)
      ? recordLabel
      : null;

    const astr = parseAuthStrings(trckSlice);
    const aseq = parseAseqV7(trckSlice, astr.strings);
    const acam = parseAuthCamera(trckSlice);
    const amov = parseAmovStandalone(trckSlice, aseq.actors);

    const uniqueVoiceRefs = [
      ...new Set(aseq.voices.map((v) => v.reference).filter(Boolean)),
    ];
    const uniqueSoundRefs = [
      ...new Set(aseq.sounds.map((s) => s.reference).filter(Boolean)),
    ];

    scenes.push({
      id: `${area.toLowerCase()}:${archiveMember ? `${archiveMember}:` : ""}${recordTag || `trck_${offset.toString(16)}`}`,
      area,
      sourcePath,
      ...(archiveMember ? { archiveMember } : {}),
      recordTag,
      trckOffsetHex: `0x${offset.toString(16)}`,
      trckBytes: trckSize,
      trckSha256: sha256(trckSlice),
      chunks: track.chunks.map((c) => ({ tag: c.tag, bytes: c.byteLength })),
      aseq: {
        version: aseq.version,
        qstName: aseq.qstName,
        durationFrames: aseq.durationFrames,
        durationSeconds: aseq.durationSeconds,
        tickRate: TICK_RATE,
        frameCount: aseq.frameCount,
        timelineComplete: aseq.timelineComplete,
        commandCounts: aseq.commandCounts,
        motionCount: aseq.motionCount,
        actorCount: aseq.actors.length,
        actors: aseq.actors,
        cameraIndices: aseq.cameraIndices,
      },
      acam: {
        cameraCount: acam.cameras.length,
        durationSeconds: roundSeconds(acam.duration),
        cameras: acam.cameras.map((cam) => ({
          index: cam.index,
          flagsHex: `0x${cam.flags.toString(16)}`,
          durationSeconds: roundSeconds(cam.duration),
        })),
      },
      amov,
      astr: {
        stringCount: astr.strings.length,
        voiceReferenceCount: uniqueVoiceRefs.length,
        soundReferenceCount: uniqueSoundRefs.length,
        voiceReferences: uniqueVoiceRefs,
        soundReferences: uniqueSoundRefs,
      },
      voiceCueCount: aseq.voices.length,
      soundCueCount: aseq.sounds.length,
      voices: aseq.voices,
      sounds: aseq.sounds,
    });

    offset += trckSize;
  }
  return scenes;
}

function buildPrototypeReport(discRoot) {
  const sources = [];
  const scenes = [];

  for (const spec of SOURCE_SPECS) {
    const absPath = path.join(discRoot, spec.relPath);
    const bytes = fs.readFileSync(absPath);
    const entry = {
      area: spec.area,
      path: `disc1/data/${spec.relPath}`,
      kind: spec.kind,
      bytes: bytes.length,
      sha256: sha256(bytes),
    };

    if (spec.kind === "mapinfo") {
      entry.magic = bytes.subarray(0, 4).toString("ascii");
      const extracted = extractEmbeddedTracks(bytes, {
        area: spec.area,
        sourcePath: entry.path,
      });
      entry.embeddedSceneCount = extracted.length;
      scenes.push(...extracted);
    } else if (spec.kind === "pks") {
      const archive = unpackPksArchive(bytes);
      const extensionCounts = {};
      for (const m of archive.members) {
        const key = m.extension || "(none)";
        extensionCounts[key] = (extensionCounts[key] || 0) + 1;
      }
      entry.wrapper = archive.wrapper;
      entry.uncompressedBytes = archive.uncompressedBytes;
      entry.memberCount = archive.memberCount;
      entry.extensionCounts = extensionCounts;
      entry.keyMembers = archive.members
        .filter((m) => ["AUTH", "MOTN", "CHRM"].includes(m.extension))
        .map((m) => ({
          name: m.name,
          extension: m.extension,
          bytes: m.byteLength,
          sha256: m.sha256,
        }));

      let embeddedSceneCount = 0;
      for (const m of archive.members) {
        if (m.extension === "AUTH" || m.data.indexOf(Buffer.from("TRCK")) !== -1) {
          const extracted = extractEmbeddedTracks(m.data, {
            area: spec.area,
            sourcePath: entry.path,
            archiveMember: m.name,
          });
          embeddedSceneCount += extracted.length;
          scenes.push(...extracted);
        }
      }
      entry.embeddedSceneCount = embeddedSceneCount;
    }

    sources.push(entry);
  }

  const totalDurationSeconds = roundSeconds(
    scenes.reduce((sum, s) => sum + s.aseq.durationSeconds, 0),
  );
  const totalVoiceCues = scenes.reduce((sum, s) => sum + s.voiceCueCount, 0);
  const totalSoundCues = scenes.reduce((sum, s) => sum + s.soundCueCount, 0);

  return {
    schema: "new-yokosuka-shenmue2-opening-pack-prototype-v1",
    disc: "shenmue2-disc1",
    sourceRootConvention: "disc1/data/SCENE/01/{OP02,0004,AR01}",
    summary: {
      sourceFileCount: sources.length,
      sceneCount: scenes.length,
      scenesByArea: {
        OP02: scenes.filter((s) => s.area === "OP02").length,
        "0004": scenes.filter((s) => s.area === "0004").length,
        AR01: scenes.filter((s) => s.area === "AR01").length,
      },
      aseqVersions: [...new Set(scenes.map((s) => s.aseq.version))].sort(),
      totalDurationSeconds,
      totalVoiceCues,
      totalSoundCues,
      allTimelinesComplete: scenes.every((s) => s.aseq.timelineComplete),
      allAmovActorsValid: scenes.every(
        (s) => s.amov.validActorCount === s.amov.actorCount,
      ),
    },
    sources,
    scenes,
  };
}

const { discRoot, outputPath, checkOnly } = parseCliArgs(process.argv.slice(2));
const report = buildPrototypeReport(discRoot);
const serialized = `${JSON.stringify(report, null, 2)}\n`;

if (serialized.includes("/home/") || serialized.includes("/run/user/")) {
  throw new Error("Refusing to write personal filesystem paths into evidence JSON.");
}

if (checkOnly) {
  const existing = fs.readFileSync(outputPath, "utf8");
  if (existing !== serialized) {
    throw new Error(`${path.relative(REPO_ROOT, outputPath)} is out of date.`);
  }
  console.log(`Verified ${path.relative(REPO_ROOT, outputPath)} (${report.summary.sceneCount} scenes).`);
} else {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, serialized);
  console.log(
    `Wrote ${path.relative(REPO_ROOT, outputPath)} (${report.summary.sourceFileCount} sources, ${report.summary.sceneCount} scenes, ${report.summary.totalVoiceCues} voice cues, ${report.summary.totalSoundCues} sound cues).`,
  );
}
