// Compact little-endian binary codec for shared static terrain trimeshes
// (`public/data/forklift-terrain/MFSY.bin`, `MA00.bin`) loaded identically by
// browser clients and the server's Node Rapier 3D physics worker.
//
// Layout (all little-endian):
//   [0..3]   uint32 magic = 0x5254594e ("NYTR")
//   [4..7]   uint32 version = 1
//   [8..11]  uint32 vertexCount (number of 3D vertices, floats = vertexCount * 3)
//   [12..15] uint32 indexCount  (number of triangle indices, tris = indexCount / 3)
//   [16 .. 16 + vertexCount*12)  Float32Array vertices
//   [.. end]                     Uint32Array indices

export const BINARY_TERRAIN_MAGIC = 0x5254594e;
export const BINARY_TERRAIN_VERSION = 1;
const HEADER_BYTES = 16;

export function encodeBinaryTerrainTrimesh({ vertices, indices }) {
  if (!(vertices instanceof Float32Array) || !(indices instanceof Uint32Array)) {
    throw new TypeError("encodeBinaryTerrainTrimesh expects Float32Array vertices and Uint32Array indices");
  }
  if (vertices.length % 3 !== 0 || indices.length % 3 !== 0) {
    throw new RangeError("vertices and indices must be multiples of 3");
  }
  const vertexCount = vertices.length / 3;
  const indexCount = indices.length;
  const vertexBytes = vertices.byteLength;
  const totalBytes = HEADER_BYTES + vertexBytes + indices.byteLength;
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);
  view.setUint32(0, BINARY_TERRAIN_MAGIC, true);
  view.setUint32(4, BINARY_TERRAIN_VERSION, true);
  view.setUint32(8, vertexCount, true);
  view.setUint32(12, indexCount, true);

  new Uint8Array(buffer, HEADER_BYTES, vertexBytes).set(
    new Uint8Array(vertices.buffer, vertices.byteOffset, vertexBytes),
  );
  new Uint8Array(buffer, HEADER_BYTES + vertexBytes, indices.byteLength).set(
    new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength),
  );
  return new Uint8Array(buffer);
}

export function decodeBinaryTerrainTrimesh(input) {
  let bytes;
  if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    throw new TypeError("decodeBinaryTerrainTrimesh expects ArrayBuffer or TypedArray");
  }
  if (bytes.byteLength < HEADER_BYTES) {
    throw new RangeError("Binary terrain buffer too small for header");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  if (magic !== BINARY_TERRAIN_MAGIC || version !== BINARY_TERRAIN_VERSION) {
    throw new Error(`Unsupported binary terrain header (magic=0x${magic.toString(16)}, version=${version})`);
  }
  const vertexCount = view.getUint32(8, true);
  const indexCount = view.getUint32(12, true);
  const vertexBytes = vertexCount * 3 * 4;
  const indexBytes = indexCount * 4;
  if (bytes.byteLength < HEADER_BYTES + vertexBytes + indexBytes) {
    throw new RangeError("Binary terrain buffer truncated");
  }

  // Copy into freshly aligned ArrayBuffers so Float32Array/Uint32Array views
  // are safe even if `input` was a Node Buffer slice with non-4-byte offset.
  const vertCopy = bytes.slice(HEADER_BYTES, HEADER_BYTES + vertexBytes);
  const idxCopy = bytes.slice(
    HEADER_BYTES + vertexBytes,
    HEADER_BYTES + vertexBytes + indexBytes,
  );
  return {
    vertices: new Float32Array(vertCopy.buffer),
    indices: new Uint32Array(idxCopy.buffer),
    vertexCount,
    triangleCount: indexCount / 3,
  };
}
