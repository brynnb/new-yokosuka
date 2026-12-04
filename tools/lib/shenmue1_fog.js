const FOG_RECORD_SIZE = 80;
const DEMO_SUBCHUNK_SIZE = 12;
const FOG_SUBCHUNK_SIZE = 28;
const BACK_SUBCHUNK_SIZE = 40;

function requireToken(bytes, offset, limit, signature) {
  if (offset < 0 || offset + 8 > limit) {
    throw new Error(`${signature} token header exceeds its parent`);
  }
  if (bytes.toString("ascii", offset, offset + 4) !== signature) {
    throw new Error(`Expected ${signature} token at 0x${offset.toString(16)}`);
  }
  const size = bytes.readUInt32LE(offset + 4);
  if (size < 8 || offset + size > limit) {
    throw new Error(`Invalid ${signature} token size at 0x${offset.toString(16)}`);
  }
  return { offset, size, end: offset + size };
}

function unpackRgbFromWord(word) {
  const packed = word >>> 0;
  return [
    ((packed >>> 16) & 0xff) / 255,
    ((packed >>> 8) & 0xff) / 255,
    (packed & 0xff) / 255,
  ];
}

function isValidColorComponent(value) {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function parseFogRecord(bytes, offset, index) {
  const demo = requireToken(bytes, offset, offset + FOG_RECORD_SIZE, "DEMO");
  if (demo.size !== DEMO_SUBCHUNK_SIZE) {
    throw new Error(`DEMO subchunk at 0x${offset.toString(16)} has unexpected size ${demo.size}`);
  }
  const demoFlag = bytes.readUInt32LE(offset + 8);

  const fog = requireToken(bytes, demo.end, offset + FOG_RECORD_SIZE, "FOG ");
  if (fog.size !== FOG_SUBCHUNK_SIZE) {
    throw new Error(`Nested FOG subchunk at 0x${demo.end.toString(16)} has unexpected size ${fog.size}`);
  }
  const near = bytes.readFloatLE(fog.offset + 8);
  const far = bytes.readFloatLE(fog.offset + 12);
  const density = bytes.readFloatLE(fog.offset + 16);
  const packedColor = bytes.readUInt32LE(fog.offset + 20);
  const enabled = bytes.readUInt32LE(fog.offset + 24);
  if (![near, far, density].every(Number.isFinite)) {
    throw new Error(`Non-finite FOG parameter at 0x${fog.offset.toString(16)}`);
  }

  const back = requireToken(bytes, fog.end, offset + FOG_RECORD_SIZE, "BACK");
  if (back.size !== BACK_SUBCHUNK_SIZE) {
    throw new Error(`BACK subchunk at 0x${fog.end.toString(16)} has unexpected size ${back.size}`);
  }
  const rawRgba = [
    bytes.readFloatLE(back.offset + 8),
    bytes.readFloatLE(back.offset + 12),
    bytes.readFloatLE(back.offset + 16),
    bytes.readFloatLE(back.offset + 20),
  ];
  const backValid = rawRgba.every(isValidColorComponent);

  return {
    index,
    sourceOffset: offset,
    demoFlag,
    fog: {
      near,
      far,
      density,
      packedColor,
      color: unpackRgbFromWord(packedColor),
      enabled: enabled !== 0,
    },
    background: {
      valid: backValid,
      color: backValid ? rawRgba : null,
    },
  };
}

/**
 * Parse a Shenmue I MAPINFO outer "FOG " environment preset table (selected
 * at runtime by Dreamcast operation 0x0128). Each 80-byte record carries
 * nested DEMO (12B), FOG (28B), and BACK (40B) chunks.
 */
export function parseShenmue1FogTable(bytes) {
  if (!Buffer.isBuffer(bytes)) {
    throw new TypeError("Shenmue I FOG table input must be a Buffer");
  }
  const root = requireToken(bytes, 0, bytes.length, "FOG ");
  const payloadSize = root.size - 8;
  if (payloadSize < FOG_RECORD_SIZE || payloadSize % FOG_RECORD_SIZE !== 0) {
    throw new Error(
      `FOG table at 0x${root.offset.toString(16)} has invalid payload size ${payloadSize}`,
    );
  }
  const count = payloadSize / FOG_RECORD_SIZE;
  const presets = Array.from({ length: count }, (_, index) => (
    parseFogRecord(bytes, 8 + index * FOG_RECORD_SIZE, index)
  ));
  return {
    root: { sourceOffset: root.offset, size: root.size },
    presets,
  };
}

export function findShenmue1FogTables(bytes) {
  if (!Buffer.isBuffer(bytes)) {
    throw new TypeError("Shenmue I MAPINFO input must be a Buffer");
  }
  const tables = [];
  for (
    let offset = bytes.indexOf("FOG ", 0, "ascii");
    offset !== -1;
    offset = bytes.indexOf("FOG ", offset + 4, "ascii")
  ) {
    try {
      const table = parseShenmue1FogTable(bytes.subarray(offset));
      if (table.presets.length > 0) {
        tables.push({ offset, table });
      }
    } catch {
      // Nested FOG subchunks inside an 80-byte record fail outer validation
      // and are skipped cleanly.
    }
  }
  return tables;
}

export const SHENMUE1_FOG_RECORD_SIZE = FOG_RECORD_SIZE;
