import { readAuthAscii, readAuthTag } from "./AuthTrack.js";

const PAKS_HEADER_SIZE = 16;
const IPAC_HEADER_SIZE = 16;
const IPAC_ENTRY_SIZE = 20;

let defaultGunzipSync = null;
if (typeof process !== "undefined" && process.versions?.node) {
  const zlibModule = "node:zlib";
  const { gunzipSync } = await import(/* @vite-ignore */ zlibModule);
  defaultGunzipSync = (bytes) => {
    const out = gunzipSync(bytes);
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  };
}

function isGzipBytes(bytes) {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function defaultGunzipAsync(bytes) {
  if (defaultGunzipSync) return defaultGunzipSync(bytes);
  if (typeof DecompressionStream === "function") {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error("Gzip decompression is unavailable in this environment.");
}

function bytesFor(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError("Shenmue II container input must be an ArrayBuffer or typed-array view.");
}

function viewFor(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function isPrintableTag(tag) {
  return /^[\x20-\x7e]{4}$/.test(tag);
}

function readPaddedAscii(view, offset, length) {
  let end = length;
  for (let index = 0; index < length; index += 1) {
    if (view.getUint8(offset + index) === 0) {
      end = index;
      break;
    }
  }
  return readAuthAscii(view, offset, end).trimEnd();
}

/**
 * Unwrap a Shenmue II PKS archive (optional gzip wrapper + 16-byte PAKS header
 * + IPAC entry directory) and return sliced entry views.
 */
export function parseShenmue2Pks(input, { gunzip } = {}) {
  const raw = bytesFor(input);
  const compressed = isGzipBytes(raw);
  let bytes = raw;
  if (compressed) {
    const inflate = gunzip || defaultGunzipSync;
    if (typeof inflate !== "function") {
      throw new Error(
        "Shenmue II PKS gzip decompression requires a gunzip option or parseShenmue2PksAsync in this environment.",
      );
    }
    bytes = bytesFor(inflate(raw));
  }
  return parseUncompressedPks(bytes, compressed);
}

/** Async variant of parseShenmue2Pks supporting browser DecompressionStream. */
export async function parseShenmue2PksAsync(input, { gunzip } = {}) {
  const raw = bytesFor(input);
  const compressed = isGzipBytes(raw);
  const bytes = compressed
    ? bytesFor(await (gunzip ? gunzip(raw) : defaultGunzipAsync(raw)))
    : raw;
  return parseUncompressedPks(bytes, compressed);
}

function parseUncompressedPks(bytes, compressed) {
  const view = viewFor(bytes);

  if (bytes.byteLength < PAKS_HEADER_SIZE + IPAC_HEADER_SIZE) {
    throw new Error("Shenmue II PKS archive is truncated.");
  }
  if (readAuthTag(view, 0) !== "PAKS") {
    throw new Error("Shenmue II PKS archive has no PAKS header.");
  }
  const paksHeaderSize = view.getUint32(4, true);
  if (paksHeaderSize !== PAKS_HEADER_SIZE) {
    throw new Error(`Shenmue II PKS header size ${paksHeaderSize} is not supported.`);
  }

  const ipacOffset = paksHeaderSize;
  if (readAuthTag(view, ipacOffset) !== "IPAC") {
    throw new Error("Shenmue II PKS archive has no IPAC header after PAKS.");
  }
  const tableOffset = view.getUint32(ipacOffset + 4, true);
  const entryCount = view.getUint32(ipacOffset + 8, true);
  const contentSize = view.getUint32(ipacOffset + 12, true);
  const tableAbsOffset = ipacOffset + tableOffset;
  const tableEndOffset = tableAbsOffset + entryCount * IPAC_ENTRY_SIZE;
  if (tableOffset < IPAC_HEADER_SIZE || tableEndOffset > bytes.byteLength) {
    throw new Error("Shenmue II IPAC directory table is out of bounds.");
  }

  const entries = [];
  const byFilename = new Map();
  for (let index = 0; index < entryCount; index += 1) {
    const entryOffset = tableAbsOffset + index * IPAC_ENTRY_SIZE;
    const name = readPaddedAscii(view, entryOffset, 8);
    const extension = readPaddedAscii(view, entryOffset + 8, 4);
    const filename = extension ? `${name}.${extension}` : name;
    const dataOffset = view.getUint32(entryOffset + 12, true);
    const byteLength = view.getUint32(entryOffset + 16, true);
    const absStart = ipacOffset + dataOffset;
    const absEnd = absStart + byteLength;
    if (dataOffset < IPAC_HEADER_SIZE || absEnd > tableAbsOffset) {
      throw new Error(`Shenmue II IPAC entry ${filename} extends outside archive content.`);
    }
    const entry = Object.freeze({
      index,
      name,
      extension,
      filename,
      offset: dataOffset,
      byteLength,
      data: bytes.subarray(absStart, absEnd),
    });
    entries.push(entry);
    const key = filename.toUpperCase();
    if (!byFilename.has(key)) byFilename.set(key, entry);
  }

  return {
    compressed,
    paksHeaderSize,
    contentSize,
    tableOffset,
    entries: Object.freeze(entries),
    entry(filename, { required = false } = {}) {
      const match = byFilename.get(String(filename).toUpperCase()) || null;
      if (!match && required) {
        throw new Error(`Shenmue II PKS archive has no ${filename} entry.`);
      }
      return match;
    },
  };
}

/**
 * Parse a Shenmue II AUTHOR.AUTH container ("AUTH" + u32 size + sequential 4CC
 * named scene records, each containing a size-delimited TRCK chunk and sibling
 * AUVW chunk).
 */
export function parseShenmue2AuthContainer(input) {
  const bytes = bytesFor(input);
  const view = viewFor(bytes);
  if (bytes.byteLength < 8 || readAuthTag(view, 0) !== "AUTH") {
    throw new Error("Shenmue II AUTHOR.AUTH container has no AUTH header.");
  }
  const byteLength = view.getUint32(4, true);
  if (byteLength !== bytes.byteLength) {
    throw new Error(
      `Shenmue II AUTH size ${byteLength} does not match input size ${bytes.byteLength}.`,
    );
  }

  const scenes = [];
  const byTag = new Map();
  let cursor = 8;
  while (cursor < byteLength) {
    if (cursor + 8 > byteLength) {
      throw new Error("Shenmue II AUTH container ends inside a scene record header.");
    }
    const tag = readAuthTag(view, cursor);
    if (!isPrintableTag(tag)) {
      throw new Error("Shenmue II AUTH scene record tag is not a printable four-character tag.");
    }
    const recordSize = view.getUint32(cursor + 4, true);
    if (recordSize < 8 || recordSize % 4 !== 0) {
      throw new Error(`Shenmue II AUTH scene ${tag} has invalid size ${recordSize}.`);
    }
    const recordEnd = cursor + recordSize;
    if (recordEnd > byteLength) {
      throw new Error(`Shenmue II AUTH scene ${tag} extends beyond the container.`);
    }

    let trck = null;
    let auvw = null;
    let inner = cursor + 8;
    while (inner < recordEnd) {
      if (inner + 8 > recordEnd) {
        throw new Error(`Shenmue II AUTH scene ${tag} ends inside a child chunk header.`);
      }
      const chunkTag = readAuthTag(view, inner);
      const chunkSize = view.getUint32(inner + 4, true);
      if (chunkSize < 8 || chunkSize % 4 !== 0) {
        throw new Error(`Shenmue II AUTH scene ${tag} chunk ${chunkTag} has invalid size ${chunkSize}.`);
      }
      const chunkEnd = inner + chunkSize;
      if (chunkEnd > recordEnd) {
        throw new Error(`Shenmue II AUTH scene ${tag} chunk ${chunkTag} extends beyond the scene record.`);
      }
      const slice = bytes.subarray(inner, chunkEnd);
      if (chunkTag === "TRCK") {
        if (trck) throw new Error(`Shenmue II AUTH scene ${tag} contains duplicate TRCK chunks.`);
        trck = slice;
      } else if (chunkTag === "AUVW") {
        if (auvw) throw new Error(`Shenmue II AUTH scene ${tag} contains duplicate AUVW chunks.`);
        auvw = slice;
      } else {
        throw new Error(`Shenmue II AUTH scene ${tag} contains unsupported chunk ${chunkTag}.`);
      }
      inner = chunkEnd;
    }

    if (!trck) {
      throw new Error(`Shenmue II AUTH scene ${tag} has no TRCK chunk.`);
    }

    const record = Object.freeze({
      tag,
      offset: cursor,
      byteLength: recordSize,
      trck,
      auvw,
    });
    scenes.push(record);
    if (!byTag.has(tag)) byTag.set(tag, record);
    cursor = recordEnd;
  }

  return {
    byteLength,
    scenes: Object.freeze(scenes),
    scene(tag, { required = true } = {}) {
      const match = byTag.get(tag) || null;
      if (!match && required) {
        throw new Error(`Shenmue II AUTH container has no scene ${tag}.`);
      }
      return match;
    },
  };
}

/**
 * Unwrap a Shenmue II PKS archive and parse its embedded AUTHOR.AUTH container.
 */
export function parseShenmue2PksAuth(input, options) {
  const pks = parseShenmue2Pks(input, options);
  const authEntry = pks.entry("AUTHOR.AUTH", { required: true });
  const container = parseShenmue2AuthContainer(authEntry.data);
  return {
    pks,
    authEntry,
    byteLength: container.byteLength,
    scenes: container.scenes,
    scene: container.scene,
  };
}

/** Async variant of parseShenmue2PksAuth supporting browser DecompressionStream. */
export async function parseShenmue2PksAuthAsync(input, options) {
  const pks = await parseShenmue2PksAsync(input, options);
  const authEntry = pks.entry("AUTHOR.AUTH", { required: true });
  const container = parseShenmue2AuthContainer(authEntry.data);
  return {
    pks,
    authEntry,
    byteLength: container.byteLength,
    scenes: container.scenes,
    scene: container.scene,
  };
}
