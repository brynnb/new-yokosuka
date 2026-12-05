import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseShenmue2AreaTable } from "./shenmue2-area-table.mjs";
import { parseShenmue2WorldCollisions } from "./shenmue2-world-collisions.mjs";
import { floorAtEntry } from "../worlds/build_shenmue2_play_worlds.mjs";
import {
  parseShenmue2DoorDatAnyDisc,
  parseShenmue2DoorTblAnyDisc,
} from "../worlds/extract_shenmue2_disc2_4_tables.mjs";

const PORTAL_HALF_WIDTH = 6;
const PORTAL_EDGE_PADDING = 1.5;
const PORTAL_VERTICAL_TOLERANCE = 12;
const DOOR_PORTAL_VERTICAL_TOLERANCE = 2.5;
const PORTAL_OFFSET = 2;
const FULL_TURN = Math.PI * 2;
const MAX_DOOR_MATCH_DISTANCE = 2.25;

const DEFAULT_EXTERNAL_DISC_ROOT = "/mnt/data6tb/Projects/New Yokosuka/shenmue2-disc-data";

// Guilin Disc 4 linear trail progression from Langhuishan to Shenhua's House.
// KRH1->KWM1 and KRM3->KWW1 are also explicitly linked in AREATBL4.BIN; the
// intermediate trail links connect each area's grounded trailhead to the next.
const GUILIN_TRAIL_CHAIN = Object.freeze([
  "KRH1",
  "KWM1",
  "KRM3",
  "KWW1",
  "KRC1",
  "KSH1",
]);

function hex(offset) {
  return `0x${offset.toString(16).padStart(4, "0")}`;
}

function browserPosition([x, y, z]) {
  return [-x, y, z];
}

function nativePosition([x, y, z]) {
  return [-x, y, z];
}

function controllerYaw(facing) {
  const value = -(facing & 0xffff) * FULL_TURN / 0x10000 + Math.PI;
  return ((value + Math.PI) % FULL_TURN + FULL_TURN) % FULL_TURN - Math.PI;
}

function facingFromDirection(dx, dz) {
  // Inverse of directionX = -Math.sin(a), directionZ = Math.cos(a)
  const angle = Math.atan2(-dx, dz);
  const normalized = ((angle % FULL_TURN) + FULL_TURN) % FULL_TURN;
  return Math.round(normalized * 0x10000 / FULL_TURN) & 0xffff;
}

function isNonZeroPosition(pos) {
  return Array.isArray(pos) && pos.length === 3 && pos.some((v) => Math.abs(v) > 0.001);
}

function sourceShapeFromBrowser(approach, facing, verticalTolerance = PORTAL_VERTICAL_TOLERANCE) {
  const nativeAngle = (facing & 0xffff) * FULL_TURN / 0x10000;
  const directionX = -Math.sin(nativeAngle);
  const directionZ = Math.cos(nativeAngle);
  const center = [
    approach[0] + directionX * PORTAL_OFFSET,
    approach[1],
    approach[2] + directionZ * PORTAL_OFFSET,
  ];
  const tangentX = -directionZ * PORTAL_HALF_WIDTH;
  const tangentZ = directionX * PORTAL_HALF_WIDTH;
  return {
    kind: "directional-portal",
    left: [center[0] - tangentX, center[1], center[2] - tangentZ],
    right: [center[0] + tangentX, center[1], center[2] + tangentZ],
    approach: [...approach],
    edgePadding: PORTAL_EDGE_PADDING,
    verticalTolerance,
  };
}

function resolveDiscRoot(repoRoot, disc) {
  const envOverride = process.env[`SHENMUE2_DISC${disc}_EXTRACTED_ROOT`];
  const candidates = [
    envOverride,
    process.env.SHENMUE2_DISC_DATA_ROOT
      ? path.join(process.env.SHENMUE2_DISC_DATA_ROOT, `shenmue2-disc${disc}-extracted`)
      : null,
    path.join(repoRoot, `.disc-work/shenmue2-disc${disc}-extracted`),
    path.join(DEFAULT_EXTERNAL_DISC_ROOT, `shenmue2-disc${disc}-extracted`),
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

function getRecordsForArea(areaTable, areaCode) {
  const entry = areaTable.directory.find((item) => item.areaCode === areaCode);
  if (!entry || entry.groupOffset === 0x10) return [];
  const group = areaTable.groups.find((candidate) => {
    const start = candidate.fileOffset;
    const end = candidate.records[candidate.records.length - 1].fileOffset;
    return entry.groupOffset >= start && entry.groupOffset <= end;
  });
  if (!group) return [];
  return group.records.filter((record) => record.fileOffset >= entry.groupOffset);
}

function doorNodeIdNumber(nodeId) {
  const match = /^R\d(\d\d)$/.exec(nodeId || "");
  return match ? Number.parseInt(match[1], 10) : null;
}

function loadDiscDoorEvidence(discRoot, disc, areaCodes) {
  const doorDatByArea = new Map();
  const doorTblByArea = new Map();
  // Disc 2 shares Disc 1's DOORDAT1/DOORTBL1 binary; Disc 3 & 4 use their own.
  const suffix = disc === 2 ? 1 : disc;
  const datPath = path.join(discRoot, `data/MISC/DOORDAT${suffix}.BIN`);
  const tblPath = path.join(discRoot, `data/MISC/DOORTBL${suffix}.BIN`);
  if (existsSync(datPath)) {
    try {
      const parsed = parseShenmue2DoorDatAnyDisc(readFileSync(datPath), areaCodes);
      for (const area of parsed.areas) {
        doorDatByArea.set(area.areaCode, area.records);
      }
    } catch {
      // Optional metadata; skip if binary format differs.
    }
  }
  if (existsSync(tblPath)) {
    try {
      const parsed = parseShenmue2DoorTblAnyDisc(readFileSync(tblPath), areaCodes);
      for (const area of parsed.areas) {
        doorTblByArea.set(
          area.areaCode,
          new Map(area.records.map((record) => [record.doorId, record])),
        );
      }
    } catch {
      // Optional metadata; skip if binary format differs.
    }
  }
  return { doorDatByArea, doorTblByArea };
}

function findDoorDatRecord(doorDatByArea, sourceArea, transition) {
  const records = doorDatByArea.get(sourceArea) || [];
  const destinationArea = transition.destination.area;
  return (
    records.find((record) => (
      record.sourceEntry === transition.source.entry
      && record.destinationArea === destinationArea
      && record.doorIds.length > 0
    ))
    || records.find((record) => (
      record.destinationArea === destinationArea
      && record.destinationEntry === transition.destination.entry
      && record.doorIds.length > 0
    ))
    || records.find((record) => (
      record.destinationArea === destinationArea
      && record.doorIds.length > 0
    ))
    || null
  );
}

function buildDoorSchedule(doorDatRecord, doorTblByArea, sourceArea) {
  if (!doorDatRecord) return null;
  const tblMap = doorTblByArea.get(sourceArea) || new Map();
  const records = doorDatRecord.doorIds
    .map((doorId) => tblMap.get(doorId))
    .filter(Boolean)
    .map((record) => ({
      doorId: record.doorId,
      doorTblFileOffset: record.fileOffset,
      doorSubFlags: record.doorSubFlags,
      closingTime: record.closingTime,
      closingTimeFormatted: record.closingTimeFormatted,
      openMode: record.openMode,
      lockFlag: record.lockFlag,
      lockCondition: record.lockCondition ? { ...record.lockCondition } : null,
    }));
  if (records.length === 0) return null;
  const positiveClosingTimes = records
    .map((record) => record.closingTime)
    .filter((value) => Number.isFinite(value) && value > 0);
  const earliestClosingTime = positiveClosingTimes.length > 0
    ? Math.min(...positiveClosingTimes)
    : null;
  const earliestClosingFormatted = earliestClosingTime !== null
    ? records.find((record) => record.closingTime === earliestClosingTime)
      ?.closingTimeFormatted || null
    : null;
  const lockConditions = [];
  const seenOffsets = new Set();
  for (const record of records) {
    if (record.lockCondition && !seenOffsets.has(record.lockCondition.fileOffset)) {
      seenOffsets.add(record.lockCondition.fileOffset);
      lockConditions.push(record.lockCondition);
    }
  }
  return {
    doorDatFileOffset: doorDatRecord.fileOffset,
    doorDatEnabled: doorDatRecord.enabled,
    doorIds: [...doorDatRecord.doorIds],
    closingTime: earliestClosingTime,
    closingTimeFormatted: earliestClosingFormatted,
    openModes: [...new Set(records.map((record) => record.openMode))],
    lockFlags: [...new Set(records.map((record) => record.lockFlag))],
    lockConditions,
    records,
  };
}

function findFurthestGroundedTrailPoint(collisionField, originBrowser) {
  let bestDist = -1;
  let bestPoint = null;
  for (const face of collisionField.faces || []) {
    const indices = [...new Set(face.slice(4))];
    if (indices.length < 3) continue;
    const pts = indices.map((index) => collisionField.vertices[index]);
    const cx = -pts.reduce((sum, v) => sum + v[0], 0) / pts.length;
    const cy = pts.reduce((sum, v) => sum + v[1], 0) / pts.length;
    const cz = pts.reduce((sum, v) => sum + v[2], 0) / pts.length;
    const dist = Math.hypot(cx - originBrowser[0], cz - originBrowser[2]);
    if (dist > bestDist) {
      const grounded = floorAtEntry(collisionField, { position: [cx, cy, cz], yaw: 0 });
      if (grounded) {
        bestDist = dist;
        bestPoint = grounded;
      }
    }
  }
  if (!bestPoint) return null;
  // Pull 3m inward toward origin if still grounded so the crossing line sits at
  // the trail's edge and the arrival spawn sits cleanly inside walkable terrain.
  const dx = originBrowser[0] - bestPoint[0];
  const dz = originBrowser[2] - bestPoint[2];
  const len = Math.hypot(dx, dz) || 1;
  const inwardCandidate = [
    bestPoint[0] + (dx / len) * 3,
    bestPoint[1],
    bestPoint[2] + (dz / len) * 3,
  ];
  const inwardGrounded = floorAtEntry(collisionField, {
    position: inwardCandidate,
    yaw: 0,
  });
  const approach = inwardGrounded || bestPoint;
  // Face outward away from origin (toward the trail's far edge).
  const outwardFacing = facingFromDirection(-dx / len, -dz / len);
  return {
    approach,
    outwardFacing,
    inwardFacing: (outwardFacing + 0x8000) & 0xffff,
  };
}

export function buildDisc2To4Transitions({
  repoRoot,
  nativeDoorGroupsForModel,
  nativeDoorMotion,
}) {
  const explorationPath = path.join(repoRoot, "play/data/shenmue2-exploration-worlds.json");
  if (!existsSync(explorationPath)) return [];
  const exploration = JSON.parse(readFileSync(explorationPath, "utf8"));
  const collisionDir = path.join(repoRoot, "public/data/native-collisions");

  const collisionFieldCache = new Map();
  const getCollisionField = (disc, area, fieldId) => {
    const key = `${disc}:${area}:${fieldId}`;
    if (collisionFieldCache.has(key)) return collisionFieldCache.get(key);
    const filePath = path.join(collisionDir, `${area}.json`);
    if (!existsSync(filePath)) {
      collisionFieldCache.set(key, null);
      return null;
    }
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    const variant = parsed.variants[parsed.discVariants[disc]];
    const field = variant?.fields.find((item) => item.id === fieldId)
      || variant?.fields[0]
      || null;
    collisionFieldCache.set(key, field);
    return field;
  };

  const allTransitions = [];

  for (const disc of [2, 3, 4]) {
    const discRoot = resolveDiscRoot(repoRoot, disc);
    if (!discRoot) continue;
    const areaTablePath = path.join(discRoot, `data/MISC/AREATBL${disc}.BIN`);
    if (!existsSync(areaTablePath)) continue;

    const discWorlds = exploration.worlds.filter((world) => world.disc === disc);
    const worldByArea = new Map(discWorlds.map((world) => [world.area, world]));
    const areaTable = parseShenmue2AreaTable(readFileSync(areaTablePath));
    const mapCollisionCache = new Map();

    const getMapCollision = (area) => {
      if (mapCollisionCache.has(area)) return mapCollisionCache.get(area);
      const world = worldByArea.get(area);
      if (!world) {
        mapCollisionCache.set(area, null);
        return null;
      }
      const mapinfoPath = path.join(discRoot, `data/SCENE/${world.scene}/${area}/MAPINFO.BIN`);
      if (!existsSync(mapinfoPath)) {
        mapCollisionCache.set(area, null);
        return null;
      }
      const parsed = parseShenmue2WorldCollisions(readFileSync(mapinfoPath));
      mapCollisionCache.set(area, parsed);
      return parsed;
    };

    const getMapField = (area) => {
      const world = worldByArea.get(area);
      const parsed = getMapCollision(area);
      if (!parsed || !world) return null;
      return parsed.fields.find((field) => field.id === world.nativeCollisionField)
        || parsed.fields[0]
        || null;
    };

    const groundBrowserPos = (area, position, yaw) => {
      const world = worldByArea.get(area);
      if (!world) return null;
      const field = getCollisionField(disc, area, world.nativeCollisionField);
      if (!field) return null;
      return floorAtEntry(field, { position, yaw });
    };

    const resolveDestinationArrival = (destArea, destEntry) => {
      const destRecords = getRecordsForArea(areaTable, destArea);
      const destRecord = destRecords.find((record) => record.id === destEntry) || null;
      const destMapField = getMapField(destArea);
      const destControl = (destMapField?.controls || []).find((control) => (
        control.type === -2
        && control.value === 29
        && control.id === destEntry
        && control.position
      )) || null;

      if (destRecord && isNonZeroPosition(destRecord.position)) {
        const yaw = controllerYaw(destRecord.facing);
        const grounded = groundBrowserPos(destArea, browserPosition(destRecord.position), yaw);
        if (grounded) {
          return {
            position: grounded,
            yaw,
            source: "areatbl",
            record: destRecord,
            control: destControl,
          };
        }
      }
      if (destControl) {
        const inwardFacing = (destControl.facing + 0x8000) & 0xffff;
        const yaw = controllerYaw(inwardFacing);
        const grounded = groundBrowserPos(destArea, browserPosition(destControl.position), yaw);
        if (grounded) {
          return {
            position: grounded,
            yaw,
            source: "fldd-control",
            record: destRecord,
            control: destControl,
          };
        }
      }
      return null;
    };

    const discTransitions = [];
    const seenIds = new Set();
    const seenSourceDestEntry = new Set();

    const hasOverlappingCrossing = (worldId, approach) => discTransitions.some((existing) => {
      if (existing.activation !== "crossing" || existing.source.worldId !== worldId) {
        return false;
      }
      const ea = existing.source.shape.approach;
      return Math.hypot(ea[0] - approach[0], ea[1] - approach[1], ea[2] - approach[2]) < 2.5;
    });

    const pushTransition = (transition) => {
      if (seenIds.has(transition.id)) return false;
      const routeKey = `${transition.source.worldId}:${transition.source.entry}`
        + `->${transition.destination.worldId}:${transition.destination.entry}`;
      if (seenSourceDestEntry.has(routeKey)) return false;
      if (
        transition.activation === "crossing"
        && hasOverlappingCrossing(transition.source.worldId, transition.source.shape.approach)
      ) {
        return false;
      }
      seenIds.add(transition.id);
      seenSourceDestEntry.add(routeKey);
      discTransitions.push(transition);
      return true;
    };

    // Pass A: Native FLDD type -2 value 29 exits paired with AREATBL{disc}.BIN
    for (const world of discWorlds) {
      const sourceArea = world.area;
      const records = getRecordsForArea(areaTable, sourceArea);
      const recordsById = new Map(records.map((record) => [record.id, record]));
      const mapCollision = getMapCollision(sourceArea);
      const mapField = getMapField(sourceArea);
      if (!mapField) continue;

      for (const control of mapField.controls) {
        if (control.type !== -2 || control.value !== 29 || !control.position) continue;
        const routeRecord = recordsById.get(control.id);
        if (
          !routeRecord
          || !routeRecord.destinationArea
          || routeRecord.destinationArea === sourceArea
          || !worldByArea.has(routeRecord.destinationArea)
        ) continue;

        const destArea = routeRecord.destinationArea;
        const destWorld = worldByArea.get(destArea);
        const sourceGrounded = groundBrowserPos(
          sourceArea,
          browserPosition(control.position),
          controllerYaw(control.facing),
        );
        if (!sourceGrounded) continue;

        const arrival = resolveDestinationArrival(destArea, routeRecord.destinationEntry);
        if (!arrival) continue;

        pushTransition({
          id: `s2d${disc}-${sourceArea.toLowerCase()}-fldd-exit-${control.id}`
            + `-to-${destArea.toLowerCase()}-entry-${routeRecord.destinationEntry}`,
          activation: "crossing",
          source: {
            worldId: world.id,
            entry: control.id,
            shape: sourceShapeFromBrowser(sourceGrounded, control.facing),
          },
          destination: {
            worldId: destWorld.id,
            area: destArea,
            entry: routeRecord.destinationEntry,
            browserSpawn: {
              position: arrival.position,
              yaw: arrival.yaw,
            },
          },
          evidence: {
            kind: "shenmue2-fldd-exit-areatbl-destination",
            disc,
            source: `data/SCENE/${world.scene}/${sourceArea}/MAPINFO.BIN FLDD`,
            sourceMapinfoSha256: mapCollision.sha256,
            sourceControlType: control.type,
            sourceControlValue: control.value,
            sourceControlFileOffset: hex(control.fileOffset),
            sourceControlPointerFileOffset: hex(control.pointerFileOffset),
            destinationSource: `data/MISC/AREATBL${disc}.BIN`,
            destinationTableSha256: areaTable.sha256,
            routeRecordFileOffset: hex(routeRecord.fileOffset),
            ...(arrival.record
              ? { destinationRecordFileOffset: hex(arrival.record.fileOffset) }
              : {}),
            ...(arrival.source === "fldd-control" && arrival.control
              ? { destinationControlFileOffset: hex(arrival.control.fileOffset) }
              : {}),
          },
        });
      }
    }

    // Pass B: Non-FLDD AREATBL{disc}.BIN door/interior routes (reciprocal & one-way)
    for (const world of discWorlds) {
      const sourceArea = world.area;
      if (disc === 4 && GUILIN_TRAIL_CHAIN.includes(sourceArea)) continue;
      const records = getRecordsForArea(areaTable, sourceArea);
      for (const sourceRecord of records) {
        const destArea = sourceRecord.destinationArea;
        if (!destArea || destArea === sourceArea || !worldByArea.has(destArea)) continue;
        if (!isNonZeroPosition(sourceRecord.position)) continue;
        const routeKey = `${world.id}:${sourceRecord.id}`
          + `->s2d${disc}${destArea.toLowerCase()}:${sourceRecord.destinationEntry}`;
        if (seenSourceDestEntry.has(routeKey)) continue;

        const sourceGrounded = groundBrowserPos(
          sourceArea,
          browserPosition(sourceRecord.position),
          controllerYaw(sourceRecord.facing),
        );
        if (!sourceGrounded) continue;

        const destWorld = worldByArea.get(destArea);
        const arrival = resolveDestinationArrival(destArea, sourceRecord.destinationEntry);
        if (!arrival) continue;

        const destRecords = getRecordsForArea(areaTable, destArea);
        const reciprocal = destRecords.find((candidate) => (
          candidate.id === sourceRecord.destinationEntry
          && candidate.destinationArea === sourceArea
          && candidate.destinationEntry === sourceRecord.id
        ));

        const added = pushTransition({
          id: `s2d${disc}-${sourceArea.toLowerCase()}-areatbl-${sourceRecord.id}`
            + `-to-${destArea.toLowerCase()}-${sourceRecord.destinationEntry}`
            + (reciprocal ? "" : "-one-way"),
          activation: "crossing",
          source: {
            worldId: world.id,
            entry: sourceRecord.id,
            shape: sourceShapeFromBrowser(
              sourceGrounded,
              sourceRecord.facing,
              DOOR_PORTAL_VERTICAL_TOLERANCE,
            ),
          },
          destination: {
            worldId: destWorld.id,
            area: destArea,
            entry: sourceRecord.destinationEntry,
            browserSpawn: {
              position: arrival.position,
              yaw: arrival.yaw,
            },
          },
          evidence: {
            kind: reciprocal
              ? "shenmue2-areatbl-door-pair"
              : "shenmue2-areatbl-event-entrance",
            disc,
            source: `data/MISC/AREATBL${disc}.BIN`,
            destinationTableSha256: areaTable.sha256,
            routeRecordFileOffset: hex(sourceRecord.fileOffset),
            ...(arrival.record
              ? { destinationRecordFileOffset: hex(arrival.record.fileOffset) }
              : {}),
            ...(arrival.source === "fldd-control" && arrival.control
              ? { destinationControlFileOffset: hex(arrival.control.fileOffset) }
              : {}),
            storyStateBypassed: true,
          },
        });

        // If one-way, emit a grounded return transition so players aren't trapped.
        if (added && !reciprocal) {
          const returnFacing = arrival.control
            ? arrival.control.facing
            : ((sourceRecord.facing + 0x8000) & 0xffff);
          const returnKey = `${destWorld.id}:${sourceRecord.destinationEntry}`
            + `->${world.id}:${sourceRecord.id}`;
          if (!seenSourceDestEntry.has(returnKey)) {
            pushTransition({
              id: `s2d${disc}-${destArea.toLowerCase()}-areatbl-${sourceRecord.destinationEntry}`
                + `-to-${sourceArea.toLowerCase()}-${sourceRecord.id}-generated-return`,
              activation: "crossing",
              source: {
                worldId: destWorld.id,
                entry: sourceRecord.destinationEntry,
                shape: sourceShapeFromBrowser(
                  arrival.position,
                  returnFacing,
                  DOOR_PORTAL_VERTICAL_TOLERANCE,
                ),
              },
              destination: {
                worldId: world.id,
                area: sourceArea,
                entry: sourceRecord.id,
                browserSpawn: {
                  position: sourceGrounded,
                  yaw: controllerYaw((sourceRecord.facing + 0x8000) & 0xffff),
                },
              },
              evidence: {
                kind: "shenmue2-areatbl-event-return",
                disc,
                source: `data/MISC/AREATBL${disc}.BIN`,
                destinationTableSha256: areaTable.sha256,
                routeRecordFileOffset: hex(sourceRecord.fileOffset),
                ...(arrival.control
                  ? { sourceControlFileOffset: hex(arrival.control.fileOffset) }
                  : {}),
                storyStateBypassed: true,
              },
            });
          }
        }
      }
    }

    // Pass C: Paired FLDD event seam for Disc 2 Worker's Pier <-> Rooftop Fight (AR02 <-> ARSF)
    if (disc === 2 && worldByArea.has("AR02") && worldByArea.has("ARSF")) {
      const ar02Field = getMapField("AR02");
      const arsfField = getMapField("ARSF");
      const ar02Ctrl = ar02Field?.controls.find(
        (c) => c.type === -2 && c.value === 29 && c.id === 82 && c.position,
      );
      const arsfCtrl = arsfField?.controls.find(
        (c) => c.type === -2 && c.value === 29 && c.id === 82 && c.position,
      );
      if (ar02Ctrl && arsfCtrl) {
        const ar02Grounded = groundBrowserPos(
          "AR02",
          browserPosition(ar02Ctrl.position),
          controllerYaw(ar02Ctrl.facing),
        );
        const arsfGrounded = groundBrowserPos(
          "ARSF",
          browserPosition(arsfCtrl.position),
          controllerYaw(arsfCtrl.facing),
        );
        if (ar02Grounded && arsfGrounded) {
          pushTransition({
            id: "s2d2-ar02-fldd-exit-82-to-arsf-entry-1",
            activation: "crossing",
            source: {
              worldId: "s2d2ar02",
              entry: 82,
              shape: sourceShapeFromBrowser(ar02Grounded, ar02Ctrl.facing),
            },
            destination: {
              worldId: "s2d2arsf",
              area: "ARSF",
              entry: 1,
              browserSpawn: {
                position: arsfGrounded,
                yaw: controllerYaw(arsfCtrl.facing),
              },
            },
            evidence: {
              kind: "shenmue2-paired-fldd-event-seam",
              disc: 2,
              source: "data/SCENE/02/AR02/MAPINFO.BIN FLDD",
              sourceControlFileOffset: hex(ar02Ctrl.fileOffset),
              destinationControlFileOffset: hex(arsfCtrl.fileOffset),
              storyStateBypassed: true,
            },
          });
          pushTransition({
            id: "s2d2-arsf-fldd-exit-82-to-ar02-entry-83",
            activation: "crossing",
            source: {
              worldId: "s2d2arsf",
              entry: 82,
              shape: sourceShapeFromBrowser(arsfGrounded, arsfCtrl.facing),
            },
            destination: {
              worldId: "s2d2ar02",
              area: "AR02",
              entry: 83,
              browserSpawn: {
                position: ar02Grounded,
                yaw: controllerYaw(ar02Ctrl.facing),
              },
            },
            evidence: {
              kind: "shenmue2-paired-fldd-event-seam",
              disc: 2,
              source: "data/SCENE/02/ARSF/MAPINFO.BIN FLDD",
              sourceControlFileOffset: hex(arsfCtrl.fileOffset),
              destinationControlFileOffset: hex(ar02Ctrl.fileOffset),
              storyStateBypassed: true,
            },
          });
        }
      }
    }

    // Pass D: Disc 4 Guilin trail & Shenhua's House chain
    if (disc === 4) {
      const guilinEndpoints = new Map();
      for (const area of GUILIN_TRAIL_CHAIN) {
        if (!worldByArea.has(area)) continue;
        const world = worldByArea.get(area);
        const mapField = getMapField(area);
        const colField = getCollisionField(4, area, world.nativeCollisionField);
        if (!mapField || !colField) continue;
        const exitCtrl = mapField.controls.find(
          (c) => c.type === -2 && c.value === 29 && c.position,
        );
        if (!exitCtrl) continue;
        const exitGrounded = groundBrowserPos(
          area,
          browserPosition(exitCtrl.position),
          controllerYaw(exitCtrl.facing),
        );
        if (!exitGrounded) continue;
        const farEnd = findFurthestGroundedTrailPoint(colField, exitGrounded);
        guilinEndpoints.set(area, {
          world,
          exitCtrl,
          exitGrounded,
          exitInwardYaw: controllerYaw((exitCtrl.facing + 0x8000) & 0xffff),
          farEnd,
        });
      }

      for (let i = 0; i < GUILIN_TRAIL_CHAIN.length - 1; i += 1) {
        const fromArea = GUILIN_TRAIL_CHAIN[i];
        const toArea = GUILIN_TRAIL_CHAIN[i + 1];
        const from = guilinEndpoints.get(fromArea);
        const to = guilinEndpoints.get(toArea);
        if (!from || !to) continue;

        // KRH1's native FLDD exit is its forward exit toward KWM1 (AREATBL4).
        // For intermediate areas (KWM1, KRM3, KWW1, KRC1), the native FLDD exit
        // is the trailhead connecting back to the previous area, and farEnd is
        // the forward trailhead leading onward toward Shenhua's House.
        const useNativeForward = fromArea === "KRH1";
        const forwardApproach = useNativeForward ? from.exitGrounded : from.farEnd?.approach;
        const forwardFacing = useNativeForward ? from.exitCtrl.facing : from.farEnd?.outwardFacing;
        const returnSpawnPos = useNativeForward ? from.exitGrounded : from.farEnd?.approach;
        const returnSpawnYaw = useNativeForward
          ? from.exitInwardYaw
          : controllerYaw(from.farEnd?.inwardFacing ?? 0);

        if (!forwardApproach || forwardFacing === undefined) continue;

        const areatblForward = getRecordsForArea(areaTable, fromArea).find(
          (r) => r.destinationArea === toArea,
        );

        // Forward: fromArea -> toArea
        pushTransition({
          id: `s2d4-${fromArea.toLowerCase()}-trail-to-${toArea.toLowerCase()}`,
          activation: "crossing",
          source: {
            worldId: from.world.id,
            entry: useNativeForward ? from.exitCtrl.id : 2,
            shape: sourceShapeFromBrowser(forwardApproach, forwardFacing),
          },
          destination: {
            worldId: to.world.id,
            area: toArea,
            entry: to.exitCtrl.id,
            browserSpawn: {
              position: to.exitGrounded,
              yaw: to.exitInwardYaw,
            },
          },
          evidence: {
            kind: areatblForward
              ? "shenmue2-guilin-areatbl-trail-link"
              : "shenmue2-guilin-trail-progression",
            disc: 4,
            source: `data/SCENE/04/${fromArea}/MAPINFO.BIN FLDD`,
            destinationSource: `data/SCENE/04/${toArea}/MAPINFO.BIN FLDD`,
            destinationControlFileOffset: hex(to.exitCtrl.fileOffset),
            ...(useNativeForward
              ? { sourceControlFileOffset: hex(from.exitCtrl.fileOffset) }
              : {}),
            ...(areatblForward
              ? {
                destinationTableSha256: areaTable.sha256,
                routeRecordFileOffset: hex(areatblForward.fileOffset),
              }
              : {}),
          },
        });

        // Return: toArea -> fromArea (via toArea's native FLDD exit control)
        pushTransition({
          id: `s2d4-${toArea.toLowerCase()}-trail-to-${fromArea.toLowerCase()}`,
          activation: "crossing",
          source: {
            worldId: to.world.id,
            entry: to.exitCtrl.id,
            shape: sourceShapeFromBrowser(to.exitGrounded, to.exitCtrl.facing),
          },
          destination: {
            worldId: from.world.id,
            area: fromArea,
            entry: useNativeForward ? from.exitCtrl.id : 2,
            browserSpawn: {
              position: returnSpawnPos,
              yaw: returnSpawnYaw,
            },
          },
          evidence: {
            kind: "shenmue2-guilin-trail-return",
            disc: 4,
            source: `data/SCENE/04/${toArea}/MAPINFO.BIN FLDD`,
            sourceControlFileOffset: hex(to.exitCtrl.fileOffset),
            destinationSource: `data/SCENE/04/${fromArea}/MAPINFO.BIN FLDD`,
            ...(useNativeForward
              ? { destinationControlFileOffset: hex(from.exitCtrl.fileOffset) }
              : {}),
          },
        });
      }
    }

    // Pass E: Attach native PROP.MT7 door bindings & door schedules on Disc 2–4
    // Only transitions that match a physical PROP door mesh switch to
    // activation: "interaction"; open seams and unbound doorways stay "crossing".
    const modelDir = path.join(repoRoot, `.disc-work/shenmue2-disc${disc}-models/models`);
    if (existsSync(modelDir) && typeof nativeDoorGroupsForModel === "function") {
      const { doorDatByArea, doorTblByArea } = loadDiscDoorEvidence(
        discRoot,
        disc,
        discWorlds.map((world) => world.area),
      );
      const transitionsByArea = new Map();
      for (const transition of discTransitions) {
        const sourceArea = transition.source.worldId.slice(4).toUpperCase();
        const doorDatRecord = findDoorDatRecord(doorDatByArea, sourceArea, transition);
        const doorSchedule = buildDoorSchedule(doorDatRecord, doorTblByArea, sourceArea);
        if (doorSchedule) transition.doorSchedule = doorSchedule;
        const list = transitionsByArea.get(sourceArea) || [];
        list.push({ transition, doorDatRecord });
        transitionsByArea.set(sourceArea, list);
      }

      for (const [area, routeEntries] of transitionsByArea) {
        const filename = `S2DC_D${disc}_${area}_MPK00_PROP.MT7`;
        const modelPath = path.join(modelDir, filename);
        if (!existsSync(modelPath)) continue;
        const groups = nativeDoorGroupsForModel(modelPath, filename);
        if (groups.length === 0) continue;

        const field = getMapField(area);
        const sourceDoorControls = (field?.controls || [])
          .filter(({ type }) => type === -7)
          .map(({ doorNodeId, doorParentNodeId, fileOffset }) => ({
            nodeId: doorNodeId,
            parentNodeId: doorParentNodeId,
            sourceFileOffset: `0x${fileOffset.toString(16)}`,
          }));
        if (sourceDoorControls.length === 0) continue;

        const claimedGroupOffsets = new Set();
        const orderedEntries = [...routeEntries].sort((left, right) => (
          left.transition.id.localeCompare(right.transition.id)
        ));

        for (const { transition, doorDatRecord } of orderedEntries) {
          const destArea = transition.destination.area;
          const destField = getMapField(destArea);
          const destDoorNodeIds = new Set(
            (destField?.controls || [])
              .filter(({ type }) => type === -7)
              .map(({ doorNodeId }) => doorNodeId),
          );

          let doorNodePairs = sourceDoorControls.filter(({ nodeId }) => (
            destDoorNodeIds.has(nodeId)
          ));
          let resolvedViaDoorDat = false;
          const datDoorIds = doorDatRecord?.doorIds || [];
          if (datDoorIds.length > 0) {
            const datIdSet = new Set(datDoorIds);
            if (doorNodePairs.length > 2) {
              const narrowed = doorNodePairs.filter(({ nodeId }) => (
                datIdSet.has(doorNodeIdNumber(nodeId))
              ));
              if (narrowed.length > 0) doorNodePairs = narrowed;
            } else if (doorNodePairs.length === 0) {
              const sourceMatched = sourceDoorControls.filter(({ nodeId }) => (
                datIdSet.has(doorNodeIdNumber(nodeId))
              ));
              if (sourceMatched.length > 0) {
                doorNodePairs = sourceMatched;
                resolvedViaDoorDat = true;
              }
            }
          }
          if (doorNodePairs.length === 0 || doorNodePairs.length > 2) continue;

          const control = field?.controls.find((candidate) => (
            candidate.type === -2
            && candidate.value === 29
            && candidate.id === transition.source.entry
            && candidate.position
          ));
          const pose = control?.position
            || nativePosition(transition.source.shape.approach);

          const exactLeafCount = groups.filter(
            ({ panels }) => panels.length === doorNodePairs.length,
          );
          if (!control && exactLeafCount.length === 0) continue;
          const eligibleGroups = exactLeafCount.length > 0 ? exactLeafCount : groups;
          const ranked = eligibleGroups.map((group) => ({
            ...group,
            distance: Math.hypot(
              group.position[0] - pose[0],
              group.position[1] - pose[1],
              group.position[2] - pose[2],
            ),
          })).sort((left, right) => left.distance - right.distance);

          const match = ranked[0];
          const runnerUpDistance = ranked[1]?.distance ?? Number.POSITIVE_INFINITY;
          if (
            !match
            || match.distance > MAX_DOOR_MATCH_DISTANCE
            || runnerUpDistance <= MAX_DOOR_MATCH_DISTANCE
          ) continue;

          const groupOffsetHex = `0x${match.node.offset.toString(16)}`;
          if (claimedGroupOffsets.has(groupOffsetHex)) continue;
          claimedGroupOffsets.add(groupOffsetHex);

          transition.activation = "interaction";
          transition.source.shape.verticalTolerance = DOOR_PORTAL_VERTICAL_TOLERANCE;
          transition.source.nativeDoor = {
            model: match.filename,
            groupNodeOffset: groupOffsetHex,
            panelNodeOffsets: match.panels.map((panel) => `0x${panel.offset.toString(16)}`),
            pickNodeOffsets: match.pickPanels.map((panel) => `0x${panel.offset.toString(16)}`),
            panelDirections: match.panelDirections,
            motion: nativeDoorMotion(match),
            binding: control
              ? "fldd-entry-to-prop-door"
              : (resolvedViaDoorDat
                ? "doordat-door-nodes-to-prop-door"
                : "areatbl-door-nodes-to-prop-door"),
            poseSourceFileOffset: control
              ? `0x${control.fileOffset.toString(16)}`
              : transition.evidence.routeRecordFileOffset,
            controllerNodePairs: doorNodePairs,
            matchDistance: match.distance,
            runnerUpDistance: Number.isFinite(runnerUpDistance) ? runnerUpDistance : null,
          };
        }
      }
    }

    allTransitions.push(...discTransitions);
  }

  return allTransitions;
}
