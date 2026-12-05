import {
  NATIVE_MOUTH_POSE_BY_SRF_SHAPE,
  nativeLipSyncDescriptor,
  validateNativeLipSync,
} from "../../src/NativeLipSync.js";
import { afsMembers } from "./NativeAseqAudioPack.mjs";

const SECTOR_ALIGNMENT = 0x800;
const CHUNK_HEADER_BYTES = 8;
const CLIP_ENTRY_BYTES = 4;
const CLIP_TERMINATOR = 0xffffffff;
const IDX_ENTRY_BYTES = 8;
const SIXD_SENTINEL = "eNDieNDi";

const asciiDecoder = new TextDecoder("ascii");
const eucJpDecoder = new TextDecoder("euc-jp", { fatal: true });
const shiftJisDecoder = new TextDecoder("shift_jis");

function toBytes(input, label) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError(`${label} must be binary data`);
}

function toDataView(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function align(value, alignment = SECTOR_ALIGNMENT) {
  return (value + alignment - 1) & ~(alignment - 1);
}

function readTag(bytes, offset) {
  return asciiDecoder.decode(bytes.subarray(offset, offset + 4));
}

function decodeEucJpText(bytes) {
  let byteLength = bytes.byteLength;
  while (byteLength > 0 && bytes[byteLength - 1] === 0) byteLength -= 1;
  const payload = bytes.subarray(0, byteLength);
  if (payload.every(value => value < 0x80)) {
    return asciiDecoder.decode(payload);
  }
  try {
    return eucJpDecoder.decode(payload);
  } catch {
    return shiftJisDecoder.decode(payload);
  }
}

export function normalizeShenmue2SubtitleText(sourceText) {
  if (typeof sourceText !== "string") return null;
  return sourceText.replaceAll("＆", "\n").replaceAll("=@", "...");
}

/** Parse a Shenmue II CLIP chunk payload: 4-byte <HH> (shape, durationTicks@60Hz) ending in 0xffffffff. */
export function parseShenmue2SrfClipCues(input) {
  const bytes = toBytes(input, "Shenmue II SRF CLIP payload");
  const view = toDataView(bytes);
  if (bytes.byteLength === 0) return Object.freeze([]);
  if (
    bytes.byteLength < CLIP_ENTRY_BYTES
    || bytes.byteLength % CLIP_ENTRY_BYTES !== 0
  ) {
    throw new Error("invalid Shenmue II SRF CLIP payload layout");
  }
  const terminatorOffset = bytes.byteLength - CLIP_ENTRY_BYTES;
  if (view.getUint32(terminatorOffset, true) !== CLIP_TERMINATOR) {
    throw new Error("missing Shenmue II SRF CLIP 0xffffffff terminator");
  }
  const cues = [];
  for (let offset = 0; offset < terminatorOffset; offset += CLIP_ENTRY_BYTES) {
    const shape = view.getUint16(offset, true);
    const durationTicks = view.getUint16(offset + 2, true);
    if (shape === 0 && durationTicks === 0) {
      continue;
    }
    if (shape >= NATIVE_MOUTH_POSE_BY_SRF_SHAPE.length || durationTicks <= 0) {
      throw new Error(
        `invalid Shenmue II SRF CLIP cue at offset ${offset} (shape=${shape}, durationTicks=${durationTicks})`,
      );
    }
    cues.push(Object.freeze({ shape, durationTicks }));
  }
  return Object.freeze(cues);
}

/** Parse Shenmue II chunked .SRF records: CHID, optional STDL, optional EXTD, CLIP, and ENDC. */
export function parseShenmue2SrfRecords(input) {
  const bytes = toBytes(input, "Shenmue II SRF data");
  const view = toDataView(bytes);
  const records = [];
  let cursor = 0;

  while (cursor < bytes.byteLength) {
    let remainingAllZero = true;
    for (let i = cursor; i < bytes.byteLength; i += 1) {
      if (bytes[i] !== 0) {
        remainingAllZero = false;
        break;
      }
    }
    if (remainingAllZero) break;

    if (cursor + 4 <= bytes.byteLength && view.getUint32(cursor, true) === 0) {
      let next = align(cursor);
      if (next === cursor) next += SECTOR_ALIGNMENT;
      if (next > bytes.byteLength) {
        throw new Error(`truncated Shenmue II SRF sector padding at offset ${cursor}`);
      }
      for (let i = cursor; i < next; i += 1) {
        if (bytes[i] !== 0) {
          throw new Error(`invalid Shenmue II SRF sector padding at offset ${i}`);
        }
      }
      cursor = next;
      continue;
    }

    const recordOffset = cursor;
    let speakerId = null;
    let sourceText = null;
    let extendedSourceText = null;
    let cues = null;
    let terminated = false;

    while (cursor < bytes.byteLength) {
      if (cursor + CHUNK_HEADER_BYTES > bytes.byteLength) {
        throw new Error(`truncated Shenmue II SRF chunk header at offset ${cursor}`);
      }
      const tag = readTag(bytes, cursor);
      const chunkSize = view.getUint32(cursor + 4, true);

      if (tag === "ENDC") {
        if (chunkSize !== 0) {
          throw new Error(`invalid Shenmue II SRF ENDC size ${chunkSize} at offset ${cursor}`);
        }
        cursor += CHUNK_HEADER_BYTES;
        terminated = true;
        break;
      }

      if (
        chunkSize < CHUNK_HEADER_BYTES
        || chunkSize % 4 !== 0
        || cursor + chunkSize > bytes.byteLength
      ) {
        throw new Error(
          `invalid Shenmue II SRF chunk ${tag} size ${chunkSize} at offset ${cursor}`,
        );
      }

      const payload = bytes.subarray(cursor + CHUNK_HEADER_BYTES, cursor + chunkSize);
      if (tag === "CHID") {
        if (payload.byteLength !== 4) {
          throw new Error(`invalid Shenmue II SRF CHID payload length ${payload.byteLength}`);
        }
        const rawSpeaker = asciiDecoder.decode(payload).replace(/\0+$/g, "");
        if ([...rawSpeaker].some(ch => {
          const code = ch.charCodeAt(0);
          return code < 0x20 || code > 0x7e;
        })) {
          throw new Error(`invalid Shenmue II SRF speaker ID at offset ${cursor}`);
        }
        speakerId = rawSpeaker;
      } else if (tag === "STDL") {
        sourceText = decodeEucJpText(payload);
      } else if (tag === "EXTD") {
        extendedSourceText = decodeEucJpText(payload);
      } else if (tag === "CLIP") {
        cues = parseShenmue2SrfClipCues(payload);
      } else {
        throw new Error(`unsupported Shenmue II SRF chunk ${tag} at offset ${cursor}`);
      }

      cursor += chunkSize;
    }

    if (!terminated) {
      throw new Error(`unterminated Shenmue II SRF record starting at offset ${recordOffset}`);
    }
    if (speakerId === null) {
      throw new Error(`Shenmue II SRF record at offset ${recordOffset} is missing CHID`);
    }

    const lipSync = validateNativeLipSync(nativeLipSyncDescriptor(cues ?? []));
    records.push(Object.freeze({
      index: records.length,
      recordOffset,
      speakerId,
      sourceText,
      displayText: normalizeShenmue2SubtitleText(sourceText),
      extendedSourceText,
      extendedDisplayText: normalizeShenmue2SubtitleText(extendedSourceText),
      lipSync,
    }));
  }

  return Object.freeze(records);
}

/** Parse a Shenmue II companion .IDX file: IDXD, TABL, SIXD, and ENDI. */
export function parseShenmue2VoiceIdx(input) {
  const bytes = toBytes(input, "Shenmue II voice IDX data");
  const view = toDataView(bytes);
  let cursor = 0;

  let afsMemberCount = null;
  let voiceEntryCount = null;
  let entries = null;
  let sixd = null;
  let terminated = false;

  while (cursor < bytes.byteLength) {
    if (cursor + CHUNK_HEADER_BYTES > bytes.byteLength) {
      throw new Error(`truncated Shenmue II IDX chunk header at offset ${cursor}`);
    }
    const tag = readTag(bytes, cursor);
    const chunkSize = view.getUint32(cursor + 4, true);

    if (tag === "ENDI") {
      if (chunkSize !== 0) {
        throw new Error(`invalid Shenmue II IDX ENDI size ${chunkSize}`);
      }
      cursor += CHUNK_HEADER_BYTES;
      terminated = true;
      break;
    }

    if (
      chunkSize < CHUNK_HEADER_BYTES
      || chunkSize % 4 !== 0
      || cursor + chunkSize > bytes.byteLength
    ) {
      throw new Error(`invalid Shenmue II IDX chunk ${tag} size ${chunkSize} at offset ${cursor}`);
    }

    const payload = bytes.subarray(cursor + CHUNK_HEADER_BYTES, cursor + chunkSize);
    const payloadView = toDataView(payload);

    if (tag === "IDXD") {
      if (payload.byteLength < 4) {
        throw new Error(`invalid Shenmue II IDX IDXD payload length ${payload.byteLength}`);
      }
      afsMemberCount = payloadView.getUint16(0, true);
      voiceEntryCount = payloadView.getUint16(2, true);
    } else if (tag === "TABL") {
      if (payload.byteLength % IDX_ENTRY_BYTES !== 0) {
        throw new Error(`invalid Shenmue II IDX TABL payload length ${payload.byteLength}`);
      }
      const parsed = [];
      for (let offset = 0; offset < payload.byteLength; offset += IDX_ENTRY_BYTES) {
        const suffix = asciiDecoder
          .decode(payload.subarray(offset, offset + 4))
          .replace(/\0+$/g, "");
        const afsMemberIndex = payloadView.getUint16(offset + 4, true);
        const srfDwordOffset = payloadView.getUint16(offset + 6, true);
        parsed.push(Object.freeze({
          suffix,
          afsMemberIndex,
          srfDwordOffset,
          srfByteOffset: srfDwordOffset === 0xffff ? null : srfDwordOffset * 4,
        }));
      }
      entries = Object.freeze(parsed);
    } else if (tag === "SIXD") {
      if (payload.byteLength < 24 || (payload.byteLength - 12) % 12 !== 0) {
        throw new Error(`invalid Shenmue II IDX SIXD payload length ${payload.byteLength}`);
      }
      const sentinelOffset = payload.byteLength - 12;
      const sentinel = asciiDecoder.decode(payload.subarray(sentinelOffset, sentinelOffset + 8));
      if (sentinel !== SIXD_SENTINEL) {
        throw new Error(`invalid Shenmue II IDX SIXD sentinel ${JSON.stringify(sentinel)}`);
      }
      const entryCount = payloadView.getUint32(sentinelOffset + 8, true);
      const groups = [];
      for (let offset = 0; offset < sentinelOffset; offset += 12) {
        const prefix = asciiDecoder.decode(payload.subarray(offset, offset + 4)).replace(/\0+$/g, "");
        const streamId = asciiDecoder.decode(payload.subarray(offset + 4, offset + 8)).replace(/\0+$/g, "");
        const firstMemberIndex = payloadView.getUint16(offset + 8, true);
        const rawSrfIndex = payloadView.getUint16(offset + 10, true);
        groups.push(Object.freeze({
          prefix,
          streamId,
          firstMemberIndex,
          srfMemberIndex: rawSrfIndex === 0xffff ? null : rawSrfIndex,
        }));
      }
      const primary = groups.find(group => group.srfMemberIndex !== null) || groups[0];
      sixd = Object.freeze({
        prefix: primary.prefix,
        streamId: primary.streamId,
        firstMemberIndex: primary.firstMemberIndex,
        srfMemberIndex: primary.srfMemberIndex,
        sentinel,
        entryCount,
        groups: Object.freeze(groups),
      });
    } else {
      throw new Error(`unsupported Shenmue II IDX chunk ${tag} at offset ${cursor}`);
    }

    cursor += chunkSize;
  }

  if (!terminated) {
    throw new Error("unterminated Shenmue II IDX file (missing ENDI)");
  }
  if (afsMemberCount === null || entries === null || sixd === null) {
    throw new Error("incomplete Shenmue II IDX file (requires IDXD, TABL, and SIXD)");
  }
  if (entries.length !== voiceEntryCount) {
    throw new Error(
      `Shenmue II IDX entry count mismatch: IDXD declares ${voiceEntryCount}, TABL has ${entries.length}`,
    );
  }
  if (sixd.entryCount !== voiceEntryCount) {
    throw new Error(
      `Shenmue II IDX SIXD entry count mismatch: IDXD declares ${voiceEntryCount}, SIXD has ${sixd.entryCount}`,
    );
  }

  return Object.freeze({
    afsMemberCount,
    voiceEntryCount,
    streamId: sixd.streamId,
    srfMemberIndex: sixd.srfMemberIndex,
    sixd,
    entries,
  });
}

/** Parse a CRI AHX/ADX header for sample rate, channel count, and exact duration. */
export function parseAhxAudioHeader(input, label = "AHX stream") {
  const bytes = toBytes(input, label);
  const view = toDataView(bytes);
  if (bytes.byteLength < 16 || view.getUint16(0, false) !== 0x8000) {
    throw new Error(`${label} does not start with a CRI AHX 0x8000 header`);
  }
  const copyrightOffset = view.getUint16(2, false);
  const encoding = view.getUint8(4);
  const channelCount = view.getUint8(7);
  const sampleRate = view.getUint32(8, false);
  const totalSamples = view.getUint32(12, false);
  if (sampleRate <= 0 || channelCount <= 0) {
    throw new Error(`${label} has invalid AHX audio parameters`);
  }
  return Object.freeze({
    format: encoding === 0x10 || encoding === 0x11 ? "AHX" : "ADX",
    encoding,
    copyrightOffset,
    channelCount,
    sampleRate,
    totalSamples,
    durationSeconds: Number((totalSamples / sampleRate).toFixed(6)),
  });
}

function parseStreamAudioHeader(input, label) {
  const bytes = toBytes(input, label);
  if (bytes.byteLength >= 4 && readTag(bytes, 0) === "SPSD") {
    return Object.freeze({
      format: "SPSD",
      encoding: null,
      copyrightOffset: null,
      channelCount: null,
      sampleRate: null,
      totalSamples: null,
      durationSeconds: null,
    });
  }
  return parseAhxAudioHeader(bytes, label);
}

/** Resolve a Shenmue II voice stream bundle (.AFS + .IDX + embedded .SRF) into indexed entries. */
export function resolveShenmue2VoiceStream({ afsBytes, idxBytes, label = "Shenmue II stream" }) {
  const idx = parseShenmue2VoiceIdx(idxBytes);
  const members = afsMembers(Buffer.from(toBytes(afsBytes, `${label} AFS`)), `${label} AFS`);
  if (members.length !== idx.afsMemberCount) {
    throw new Error(
      `${label} AFS member count (${members.length}) does not match IDX IDXD (${idx.afsMemberCount})`,
    );
  }

  const srfMember = idx.srfMemberIndex !== null ? members[idx.srfMemberIndex] : null;
  if (!srfMember || !srfMember.name.toUpperCase().endsWith(".SRF")) {
    throw new Error(`${label} IDX SIXD srfMemberIndex ${idx.srfMemberIndex} is not an .SRF member`);
  }

  const srfRecords = parseShenmue2SrfRecords(srfMember.bytes);
  const recordByOffset = new Map(srfRecords.map(record => [record.recordOffset, record]));
  const entriesBySuffix = new Map();
  const entries = idx.entries.map((entry) => {
    const member = members[entry.afsMemberIndex];
    if (!member) {
      throw new Error(`${label} IDX entry ${entry.suffix} points past AFS member count`);
    }
    const record = entry.srfByteOffset === null
      ? null
      : recordByOffset.get(entry.srfByteOffset);
    if (entry.srfByteOffset !== null && !record) {
      throw new Error(
        `${label} IDX entry ${entry.suffix} srfByteOffset 0x${entry.srfByteOffset.toString(16)} did not match any SRF record`,
      );
    }
    const voiceId = `${idx.streamId}${entry.suffix}`.toUpperCase();
    const audio = parseStreamAudioHeader(member.bytes, `${label} ${member.name}`);
    const resolved = Object.freeze({
      voiceId,
      streamId: idx.streamId,
      suffix: entry.suffix,
      afsMemberIndex: entry.afsMemberIndex,
      afsMemberName: member.name,
      afsByteOffset: member.offset,
      afsByteLength: member.byteLength,
      srfDwordOffset: entry.srfDwordOffset,
      srfByteOffset: entry.srfByteOffset,
      srfRecordIndex: record ? record.index : null,
      speakerId: record ? record.speakerId : null,
      sourceText: record ? record.sourceText : null,
      displayText: record ? record.displayText : null,
      extendedSourceText: record ? record.extendedSourceText : null,
      extendedDisplayText: record ? record.extendedDisplayText : null,
      lipSync: record ? record.lipSync : null,
      audio,
      memberBytes: member.bytes,
    });
    entriesBySuffix.set(entry.suffix.toUpperCase(), resolved);
    return resolved;
  });

  return Object.freeze({
    streamId: idx.streamId,
    idx,
    srfMemberName: srfMember.name,
    srfMemberIndex: srfMember.index,
    srfByteLength: srfMember.byteLength,
    srfRecordCount: srfRecords.length,
    entries: Object.freeze(entries),
    entriesBySuffix,
  });
}
