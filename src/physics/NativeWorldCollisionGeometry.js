// Pure-JS extractor converting Shenmue 1 native COLI JSON definitions
// (`public/data/native-collisions/MFSY.json`, `MA00.json`, etc.) into static
// trimesh wall geometry shared identically by browser and Node Rapier worlds.

const CIRCLE_TESSELLATION = 16;
const SEGMENT_EPSILON_SQUARED = 1e-10;
const DEFAULT_WALL_LOWER_Y = -2;
const DEFAULT_WALL_UPPER_Y = 12;

function browserPoint([nativeX, nativeZ]) {
  return [-nativeX, -nativeZ];
}

export function extractGeometrySegments(geometry) {
  if (!geometry) return [];
  if (geometry.kind === "segment") {
    return [[browserPoint(geometry.start), browserPoint(geometry.end)]];
  }
  if (geometry.kind === "circle") {
    const [cx, cz] = browserPoint(geometry.center);
    const radius = Number(geometry.radius) || 0;
    if (radius <= 1e-4) return [];
    const verts = [];
    for (let i = 0; i < CIRCLE_TESSELLATION; i += 1) {
      const angle = (i / CIRCLE_TESSELLATION) * Math.PI * 2;
      verts.push([cx + Math.cos(angle) * radius, cz + Math.sin(angle) * radius]);
    }
    return verts.map((v, i) => [v, verts[(i + 1) % verts.length]]);
  }

  let nativeVertices = null;
  if (geometry.kind === "polyline" || geometry.kind === "polygon") {
    nativeVertices = geometry.vertices;
  } else if (geometry.kind === "parallelogram") {
    const { origin, edgeU, edgeV } = geometry;
    nativeVertices = [
      origin,
      [origin[0] + edgeU[0], origin[1] + edgeU[1]],
      [origin[0] + edgeU[0] + edgeV[0], origin[1] + edgeU[1] + edgeV[1]],
      [origin[0] + edgeV[0], origin[1] + edgeV[1]],
    ];
  }
  if (!Array.isArray(nativeVertices) || nativeVertices.length < 2) return [];
  const verts = nativeVertices.map(browserPoint);
  const edgeCount =
    geometry.kind === "polyline" ? verts.length - 1 : verts.length;
  const segments = [];
  for (let i = 0; i < edgeCount; i += 1) {
    segments.push([verts[i], verts[(i + 1) % verts.length]]);
  }
  return segments;
}

// Extracts blocking wall trimesh buffers `{ vertices: Float32Array, indices: Uint32Array, segmentCount }`
// from a parsed native collision area JSON (matching NativeWorldCollision.js).
export function buildNativeCollisionWallTrimesh(
  areaDefinition,
  {
    fieldId = null,
    disc = null,
    lowerY = DEFAULT_WALL_LOWER_Y,
    upperY = DEFAULT_WALL_UPPER_Y,
  } = {},
) {
  if (!areaDefinition?.variants) return null;
  const discVariants = areaDefinition.discVariants || {};
  const variantId =
    (disc != null && discVariants[String(disc)]) ||
    Object.values(discVariants)[0] ||
    Object.keys(areaDefinition.variants)[0];
  const variant = areaDefinition.variants[variantId];
  if (!variant?.fields?.length) return null;

  const targetFieldId = String(
    fieldId || areaDefinition.defaultField || "0000",
  ).toUpperCase();
  const field =
    variant.fields.find((f) => String(f.id || "").toUpperCase() === targetFieldId) ||
    variant.fields[0];
  if (!field?.sections?.length) return null;

  const positions = [];
  const indices = [];
  let segmentCount = 0;

  for (const section of field.sections) {
    for (const record of section.records || []) {
      // Code 10 is stair-boundary (non-blocking) in NativeWorldCollision.js
      if (Number(record.code) === 10) continue;
      for (const [start, end] of extractGeometrySegments(record.geometry)) {
        const dx = end[0] - start[0];
        const dz = end[1] - start[1];
        if (dx * dx + dz * dz <= SEGMENT_EPSILON_SQUARED) continue;
        const base = positions.length / 3;
        positions.push(
          start[0], lowerY, start[1],
          end[0], lowerY, end[1],
          end[0], upperY, end[1],
          start[0], upperY, start[1],
        );
        // Double-sided wall quad so vehicles/crates collide from either side.
        indices.push(
          base, base + 1, base + 2,
          base, base + 2, base + 3,
          base + 2, base + 1, base,
          base + 3, base + 2, base,
        );
        segmentCount += 1;
      }
    }
  }

  if (indices.length === 0) return null;
  return {
    vertices: new Float32Array(positions),
    indices: new Uint32Array(indices),
    segmentCount,
  };
}
