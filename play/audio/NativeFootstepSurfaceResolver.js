import surfaceCatalog from "../data/native-footstep-surfaces.json" with {
  type: "json",
};
import actorProperties from "../data/native-actor-footstep-properties.json" with {
  type: "json",
};
import { FOOTSTEP_SURFACE_INDICES } from "./NativeFootstepCommands.js";

const EPSILON = 1e-6;

const { concrete, wood, dirt, stone } = FOOTSTEP_SURFACE_INDICES;

export const SHENMUE2_AREA_FOOTSTEP_SURFACES = Object.freeze({
  // Aberdeen piers, wharf, streets & interiors
  AB00: concrete,
  AK00: concrete,
  AK09: concrete,
  AKA3: wood,
  AKS0: stone,
  AKS1: stone,
  AKT0: wood,
  AKT1: wood,
  AKT2: wood,
  AKT3: wood,
  AKY0: wood,
  AR01: concrete,
  AR02: concrete,
  AR03: concrete,
  AR09: concrete,
  ARA0: stone,
  ARC0: stone,
  ARM0: wood,
  ARSF: concrete,
  ARZ0: wood,

  // Wan Chai quarters, Scarlet Hills, Man Mo Temple & interiors
  WB00: stone,
  WB01: wood,
  WBBK: stone,
  WE00: concrete,
  WECF: stone,
  WEG0: stone,
  WEM1: stone,
  WES1: stone,
  WESM: wood,
  WET0: stone,
  WK00: concrete,
  WK09: concrete,
  WKA0: wood,
  WN00: concrete,
  WR00: concrete,
  WRS2: stone,
  WS00: concrete,
  WS09: concrete,
  WSG1: wood,
  WSY0: wood,
  WT00: concrete,
  WTA0: wood,

  // Kowloon streets, gardens, industrial sites & building interiors
  Q100: concrete,
  Q109: concrete,
  Q200: concrete,
  Q300: concrete,
  QA22: stone,
  QB00: concrete,
  QBAA: wood,
  QC00: concrete,
  QCAE: wood,
  QD00: concrete,
  QDKJ: wood,
  QE00: concrete,
  QE09: concrete,
  QEDJ: wood,
  QEEC: concrete,
  QEHI: concrete,
  QF39: concrete,
  QF40: concrete,
  QFHG: concrete,
  QFRR: concrete,
  QGBT: stone,
  QLBT: concrete,
  QR00: concrete,
  QR09: concrete,
  QRC0: wood,
  QRR0: wood,
  QSFA: concrete,
  QSFB: stone,
  QSFC: stone,
  QSFD: concrete,
  QT09: concrete,
  QTB1: concrete,
  QTB2: concrete,
  QTB3: concrete,
  QTB4: concrete,

  // Guilin trails, fields, woods & Shenhua's House
  KRH1: dirt,
  KSH1: wood,
  KWM1: dirt,
  KWW1: dirt,
  KRC1: dirt,
  KRM3: dirt,

  // Additional Hong Kong exploration scenes
  TOFB: concrete,
  YMQB: concrete,
  YTQB: concrete,
});

export function normalizeShenmue2AreaCode(area) {
  const normalized = String(area || "").trim().toUpperCase();
  if (!normalized) return "";
  const match = normalized.match(/^S2(?:D\d)?([A-Z0-9]{4})$/);
  return match ? match[1] : normalized;
}

export function shenmue2FootstepSurfaceIndex(area) {
  const raw = String(area || "").trim().toUpperCase();
  if (!raw) return null;
  const code = normalizeShenmue2AreaCode(raw);
  if (Object.hasOwn(SHENMUE2_AREA_FOOTSTEP_SURFACES, code)) {
    return SHENMUE2_AREA_FOOTSTEP_SURFACES[code];
  }
  if (!raw.startsWith("S2")) return null;
  if (code.startsWith("K")) return dirt;
  if (code.startsWith("WB")) return stone;
  return concrete;
}

function cross([ax, az], [bx, bz]) {
  return ax * bz - az * bx;
}

function subtract([ax, az], [bx, bz]) {
  return [ax - bx, az - bz];
}

function pointInPolygon(point, vertices) {
  if (!Array.isArray(vertices) || vertices.length < 3) return false;
  let positive = false;
  let negative = false;
  for (let index = 0; index < vertices.length; index += 1) {
    const start = vertices[index];
    const end = vertices[(index + 1) % vertices.length];
    const side = cross(subtract(end, start), subtract(point, start));
    if (side > EPSILON) positive = true;
    if (side < -EPSILON) negative = true;
    if (positive && negative) return false;
  }
  return true;
}

function pointInParallelogram(point, { origin, edgeU, edgeV }) {
  const determinant = cross(edgeU, edgeV);
  if (Math.abs(determinant) <= EPSILON) return false;
  const relative = subtract(point, origin);
  const u = cross(relative, edgeV) / determinant;
  const v = cross(edgeU, relative) / determinant;
  return (
    u >= -EPSILON
    && u <= 1 + EPSILON
    && v >= -EPSILON
    && v <= 1 + EPSILON
  );
}

export function nativeSurfaceShapeContains(geometry, point) {
  if (!geometry || !Array.isArray(point)) return false;
  if (geometry.kind === "point") {
    return (
      Math.abs(point[0] - geometry.point[0]) <= EPSILON
      && Math.abs(point[1] - geometry.point[1]) <= EPSILON
    );
  }
  if (geometry.kind === "circle") {
    const [dx, dz] = subtract(point, geometry.center);
    return dx * dx + dz * dz <= geometry.radius * geometry.radius + EPSILON;
  }
  if (geometry.kind === "triangle" || geometry.kind === "polygon") {
    return pointInPolygon(point, geometry.vertices);
  }
  if (geometry.kind === "parallelogram") {
    return pointInParallelogram(point, geometry);
  }
  return false;
}

export function nativeActorFootstepSurfaceIndex({
  area,
  actorTag,
  catalog = actorProperties,
} = {}) {
  const property = catalog.actors?.[String(actorTag || "").toUpperCase()]
    ?.areas?.[String(area || "").toUpperCase()];
  const surfaceIndex = Number(property?.surfaceIndex);
  return property?.enabled === true
    && Number.isInteger(surfaceIndex)
    && surfaceIndex >= 0
    && surfaceIndex < 23
    ? surfaceIndex
    : null;
}

function cellIndexForPoint(grid, [x, z]) {
  if (
    x < grid.minimumX
    || x > grid.maximumX
    || z < grid.minimumZ
    || z > grid.maximumZ
  ) {
    return -1;
  }
  const column = Math.max(
    0,
    Math.min(grid.width - 1, Math.floor(
      (x - grid.minimumX) / grid.cellWidth,
    )),
  );
  const sourceRow = Math.max(
    0,
    Math.min(grid.height - 1, Math.floor(
      (z - grid.minimumZ) / grid.cellHeight,
    )),
  );
  // FUN_0c0b27c2 stores the Z cells from maximum to minimum.
  const row = grid.height - 1 - sourceRow;
  return row * grid.width + column;
}

export function nativeFootstepSurfaceIndexAt({
  area,
  actorTag,
  browserX,
  browserZ,
  fallbackSurfaceIndex = 0,
  catalog = surfaceCatalog,
  actorCatalog = actorProperties,
  actorStepRecord = null,
} = {}) {
  if (actorStepRecord && (!actorStepRecord.actorAvailable
    || !actorStepRecord.recordAvailable || actorStepRecord.enabledByte === 0)) return null;
  if (actorStepRecord && (!Number.isInteger(actorStepRecord.enabledByte)
    || !Number.isInteger(actorStepRecord.surfaceByte)
    || actorStepRecord.surfaceByte < 0 || actorStepRecord.surfaceByte >= 23)) {
    throw new RangeError("native STEP sound fields are unsupported");
  }
  const actorFallbackSurfaceIndex = actorStepRecord?.surfaceByte
    ?? nativeActorFootstepSurfaceIndex({
      area,
      actorTag,
      catalog: actorCatalog,
    })
    ?? shenmue2FootstepSurfaceIndex(area)
    ?? fallbackSurfaceIndex;
  const definition = catalog.areas?.[String(area || "").toUpperCase()];
  if (
    !definition
    || !Number.isFinite(browserX)
    || !Number.isFinite(browserZ)
  ) {
    return actorFallbackSurfaceIndex;
  }
  // MT5 rendering reflects source X. The native collision point constructed
  // by FUN_0c0b3986 also negates source Z before dispatching its shape test.
  const collisionPoint = [-browserX, -browserZ];
  const cellIndex = cellIndexForPoint(definition.grid, collisionPoint);
  if (cellIndex < 0) return actorFallbackSurfaceIndex;
  let selected = null;
  for (const recordIndex of definition.grid.cells[cellIndex] || []) {
    const record = definition.records[recordIndex];
    if (
      !record
      || record.suppressed
      || !nativeSurfaceShapeContains(record.geometry, collisionPoint)
    ) {
      continue;
    }
    const encoded = record.code & 0xffff;
    if (encoded > (selected?.encoded ?? 0)) {
      selected = { encoded, surfaceIndex: record.surfaceIndex };
    }
  }
  // FUN_0c17bb14 replaces collision result zero with the current area's
  // actor STEP property. This is authored actor data, not a terrain guess:
  // captured AKIR values differ between MFSY and JOMO.
  return selected?.surfaceIndex || actorFallbackSurfaceIndex;
}
