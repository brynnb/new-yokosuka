import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import {
  bindShenmue2NativeDoors,
  isDirectShenmue2DoorPick,
} from
  "../play/world/Shenmue2NativeDoors.js";

const catalog = JSON.parse(readFileSync(new URL(
  "../play/data/shenmue2-boundary-transitions.json",
  import.meta.url,
)));

test("S.I.C routes are bound to their exact native FLDD and PROP nodes", () => {
  const exterior = catalog.transitions.find(
    ({ id }) => id === "s2-we00-areatbl-78-to-wem1-1",
  );
  const interior = catalog.transitions.find(
    ({ id }) => id === "s2-wem1-areatbl-1-to-we00-78",
  );
  assert.deepEqual(exterior.source.nativeDoor, {
    model: "S2DC_D1_WE00_MPK00_PROP.MT7",
    groupNodeOffset: "0x780",
    panelNodeOffsets: ["0x7d4", "0x828"],
    pickNodeOffsets: ["0x7d4", "0x828"],
    panelDirections: [-1, 1],
    motion: {
      type: "hinged",
      sourceAxis: "y-rotation",
      sourceDirections: [-1, 1],
    },
    binding: "fldd-entry-to-prop-door",
    poseSourceFileOffset: "0xb4b0",
    controllerNodePairs: [
      {
        nodeId: "R239",
        parentNodeId: "R038",
        sourceFileOffset: "0xb5a0",
      },
      {
        nodeId: "R238",
        parentNodeId: "R038",
        sourceFileOffset: "0xb5b0",
      },
    ],
    matchDistance: exterior.source.nativeDoor.matchDistance,
    runnerUpDistance: exterior.source.nativeDoor.runnerUpDistance,
  });
  assert.equal(interior.source.nativeDoor.groupNodeOffset, "0x9c");
  assert.deepEqual(interior.source.nativeDoor.panelNodeOffsets, [
    "0xf0",
    "0x144",
  ]);
  assert.equal(interior.source.nativeDoor.poseSourceFileOffset, "0x1144");
});

test("Bar Swing binds its native grouped and sibling door layouts", () => {
  const exterior = catalog.transitions.find(
    ({ id }) => id === "s2-ar02-areatbl-88-to-ara0-1",
  );
  const interior = catalog.transitions.find(
    ({ id }) => id === "s2-ara0-areatbl-1-to-ar02-88",
  );
  assert.deepEqual(exterior.source.nativeDoor.panelNodeOffsets, [
    "0x3f0",
    "0x498",
  ]);
  assert.deepEqual(interior.source.nativeDoor.panelNodeOffsets, [
    "0x21c",
    "0x2c4",
  ]);
  assert.deepEqual(
    exterior.source.nativeDoor.controllerNodePairs.map(({ nodeId }) => nodeId),
    ["R220", "R221"],
  );
  assert.deepEqual(
    interior.source.nativeDoor.controllerNodePairs.map(({ nodeId }) => nodeId),
    ["R220", "R221"],
  );
  assert.equal(
    exterior.source.nativeDoor.binding,
    "areatbl-door-nodes-to-prop-door",
  );
  assert.equal(
    interior.source.nativeDoor.binding,
    "areatbl-door-nodes-to-prop-door",
  );
});

test("Pigeon Cafe binds one native pivot to both rendered panel pieces", () => {
  const exterior = catalog.transitions.find(
    ({ id }) => id === "s2-ar02-areatbl-89-to-arc0-1",
  );
  const interior = catalog.transitions.find(
    ({ id }) => id === "s2-arc0-areatbl-1-to-ar02-89",
  );
  assert.deepEqual(exterior.source.nativeDoor.panelNodeOffsets, ["0xad4"]);
  assert.deepEqual(exterior.source.nativeDoor.pickNodeOffsets, [
    "0xb28",
    "0xbd0",
  ]);
  assert.deepEqual(interior.source.nativeDoor.panelNodeOffsets, ["0x21c"]);
  assert.deepEqual(interior.source.nativeDoor.pickNodeOffsets, [
    "0x270",
    "0x318",
  ]);
  assert.equal(exterior.source.nativeDoor.controllerNodePairs[0].nodeId, "R702");
  assert.equal(interior.source.nativeDoor.controllerNodePairs[0].nodeId, "R702");
  assert.deepEqual(exterior.source.nativeDoor.motion, {
    type: "paired-sliding",
    sourceAxis: "x",
    sourceDirections: [1, -1],
  });
  assert.deepEqual(interior.source.nativeDoor.motion, {
    type: "paired-sliding",
    sourceAxis: "x",
    sourceDirections: [1, -1],
  });
});

test("every extracted S2 door has a statically classified motion", () => {
  const disc1Doors = catalog.transitions
    .filter(({ source }) => !source.worldId.startsWith("s2d") && source.nativeDoor)
    .map(({ source }) => source.nativeDoor);
  assert.equal(disc1Doors.length, 39);
  assert.equal(
    disc1Doors.filter(({ motion }) => motion.type === "paired-sliding").length,
    9,
  );
  assert.equal(
    disc1Doors.filter(({ motion }) => motion.type === "hinged").length,
    30,
  );
  const doors = catalog.transitions
    .map(({ source }) => source.nativeDoor)
    .filter(Boolean);
  assert.ok(doors.length >= 39);
  assert.ok(doors.every(({ motion }) => (
    (motion.type === "paired-sliding" || motion.type === "hinged")
    && motion.sourceDirections.every((direction) => Math.abs(direction) === 1)
  )));
  const uniqueGroups = new Set(
    catalog.transitions
      .filter(({ source }) => source.nativeDoor)
      .map(({ source }) => `${source.worldId}:${source.nativeDoor.groupNodeOffset}`),
  );
  assert.equal(uniqueGroups.size, doors.length);
});

test("expanded Disc 1 bindings cover single-leaf, DOORDAT-verified, paired-return, and timed-hour doors", () => {
  const byId = new Map(catalog.transitions.map((t) => [t.id, t]));

  // Single loose top-level interior door leaf
  const akt0Exit = byId.get("s2-akt0-areatbl-1-to-ak00-93");
  assert.equal(akt0Exit.source.nativeDoor.groupNodeOffset, "0x9c");
  assert.deepEqual(akt0Exit.source.nativeDoor.panelNodeOffsets, ["0x9c"]);
  assert.equal(akt0Exit.source.nativeDoor.motion.type, "hinged");

  // Cross-map differing local door IDs resolved via DOORDAT1
  const aky0Enter = byId.get("s2-ak00-areatbl-90-to-aky0-1");
  const aky0Exit = byId.get("s2-aky0-areatbl-1-to-ak00-90");
  assert.equal(aky0Enter.source.nativeDoor.binding, "doordat-door-nodes-to-prop-door");
  assert.equal(aky0Enter.source.nativeDoor.controllerNodePairs[0].nodeId, "R124");
  assert.equal(aky0Exit.source.nativeDoor.binding, "doordat-door-nodes-to-prop-door");
  assert.equal(aky0Exit.source.nativeDoor.controllerNodePairs[0].nodeId, "R101");
  assert.equal(aky0Enter.doorSchedule.closingTime, 2400);
  assert.equal(aky0Enter.doorSchedule.lockConditions[0].flagId, 820);

  // Newly bound paired-sliding doors
  const wes1Enter = byId.get("s2-we00-areatbl-79-to-wes1-1");
  const wes1Exit = byId.get("s2-wes1-areatbl-1-to-we00-79");
  assert.equal(wes1Enter.source.nativeDoor.motion.type, "paired-sliding");
  assert.equal(wes1Exit.source.nativeDoor.motion.type, "paired-sliding");
  assert.deepEqual(
    wes1Enter.source.nativeDoor.controllerNodePairs.map(({ nodeId }) => nodeId),
    ["R725"],
  );

  // Generated return paired to exact exterior door position (Yan Tin Apartments)
  const wka0Exit = byId.get("s2-wka0-areatbl-1-to-wk00-97-generated-return");
  assert.equal(wka0Exit.source.nativeDoor.groupNodeOffset, "0x6f0");
  assert.ok(wka0Exit.source.nativeDoor.matchDistance < 0.01);

  // Come Over Guest House binds canonical reciprocal route cleanly with R214/R215
  const wsy0Enter = byId.get("s2-ws00-areatbl-79-to-wsy0-1");
  assert.equal(wsy0Enter.source.nativeDoor.groupNodeOffset, "0x234");
  assert.deepEqual(
    wsy0Enter.source.nativeDoor.controllerNodePairs.map(({ nodeId }) => nodeId).sort(),
    ["R214", "R215"],
  );
  assert.equal(wsy0Enter.doorSchedule.closingTimeFormatted, "24:00");

  // Preserved closing-hour metadata from DOORTBL1
  assert.equal(byId.get("s2-ak00-areatbl-98-to-aks0-1").doorSchedule.closingTimeFormatted, "22:00");
  assert.equal(byId.get("s2-ar02-areatbl-90-to-arm0-1").doorSchedule.closingTimeFormatted, "20:00");
  assert.equal(byId.get("s2-we00-areatbl-77-to-wesm-1").doorSchedule.closingTimeFormatted, "20:00");
  assert.equal(byId.get("s2-wt00-areatbl-80-to-wta0-1").doorSchedule.lockConditions[0].flagId, 148);

  const disc1Scheduled = catalog.transitions.filter(
    (t) => !t.source.worldId.startsWith("s2d") && t.doorSchedule,
  );
  assert.equal(disc1Scheduled.length, 45);
  assert.equal(
    disc1Scheduled.filter((t) => t.doorSchedule.closingTime !== null).length,
    43,
  );
});

test("native S2 binding makes only the authored door panels clickable", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const modelRoot = new BABYLON.TransformNode("prop", scene);
  modelRoot._filename = "S2DC_D1_WE00_MPK00_PROP.MT7";
  const group = new BABYLON.TransformNode("group", scene);
  const left = new BABYLON.TransformNode("left", scene);
  const right = new BABYLON.TransformNode("right", scene);
  const staticFrame = new BABYLON.TransformNode("frame", scene);
  group.parent = modelRoot;
  left.parent = group;
  right.parent = group;
  staticFrame.parent = group;
  left.rotationQuaternion = BABYLON.Quaternion.Identity();
  right.rotationQuaternion = BABYLON.Quaternion.Identity();
  modelRoot._mt7Nodes = [
    { sourceNode: { offset: 0x780 }, transform: group },
    { sourceNode: { offset: 0x7d4, position: [-0.9, 0, 0] }, transform: left },
    { sourceNode: { offset: 0x828, position: [0.9, 0, 0] }, transform: right },
  ];
  const registered = [];
  const setMetadata = (target, property, value) => {
    for (const node of [target, ...target.getDescendants(false)]) {
      node.metadata = { ...(node.metadata || {}), [property]: value };
    }
  };
  const [door] = bindShenmue2NativeDoors({
    currentMeshes: [modelRoot],
    transitions: [catalog.transitions.find(
      ({ id }) => id === "s2-we00-areatbl-78-to-wem1-1",
    )],
    worldId: "s2we00",
    doorInteractions: {
      registerShenmue2Hinged(root, panels, transition) {
        const value = { root, panels, transition };
        registered.push(value);
        for (const panel of panels) {
          setMetadata(panel.transform, "interactiveDoor", value);
        }
        return value;
      },
    },
    setMetadata,
  });

  assert.equal(registered.length, 1);
  assert.equal(door.root, group);
  assert.equal(left.metadata.interactiveMapTransition.transition.id,
    "s2-we00-areatbl-78-to-wem1-1");
  assert.ok(left.metadata.interactiveDoor);
  assert.ok(right.metadata.interactiveDoor);
  assert.equal(group.metadata?.interactiveMapTransition, undefined);
  assert.equal(staticFrame.metadata?.interactiveMapTransition, undefined);
  assert.equal(staticFrame.metadata?.interactiveDoor, undefined);
  scene.dispose();
  engine.dispose();
});

test("native S2 binding follows extracted paired-slider motion metadata", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const modelRoot = new BABYLON.TransformNode("prop", scene);
  modelRoot._filename = "S2DC_D1_AR02_MPK00_PROP.MT7";
  const group = new BABYLON.TransformNode("group", scene);
  const node9a = new BABYLON.TransformNode("node-9a", scene);
  const node99 = new BABYLON.TransformNode("node-99", scene);
  group.parent = modelRoot;
  node9a.parent = group;
  node99.parent = group;
  modelRoot._mt7Nodes = [
    { sourceNode: { offset: 0xad4 }, transform: group },
    {
      sourceNode: { offset: 0xb28, parentOffset: 0xad4, id: 0x9a },
      transform: node9a,
    },
    {
      sourceNode: { offset: 0xbd0, parentOffset: 0xad4, id: 0x99 },
      transform: node99,
    },
  ];
  const calls = [];
  bindShenmue2NativeDoors({
    currentMeshes: [modelRoot],
    transitions: [catalog.transitions.find(
      ({ id }) => id === "s2-ar02-areatbl-89-to-arc0-1",
    )],
    worldId: "s2ar02",
    doorInteractions: {
      registerShenmue2PairedSliding(root, panels, transition) {
        calls.push({ root, panels, transition });
        return { type: "shenmue2-paired-sliding" };
      },
      registerShenmue2Hinged() {
        assert.fail("paired slider must not use the generic hinge adapter");
      },
    },
    setMetadata() {},
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].root, group);
  assert.deepEqual(calls[0].panels.map(({ sourceNode }) => sourceNode.id), [
    0x9a,
    0x99,
  ]);
  scene.dispose();
  engine.dispose();
});

test("native S2 doors require the normal visible-surface pick", () => {
  const door = { type: "shenmue2-hinged" };
  const doorMesh = { metadata: { interactiveDoor: door } };
  const wallMesh = { metadata: {} };
  assert.equal(isDirectShenmue2DoorPick(door, {
    hit: true,
    pickedMesh: doorMesh,
  }), true);
  assert.equal(isDirectShenmue2DoorPick(door, {
    hit: true,
    pickedMesh: wallMesh,
  }), false);
  assert.equal(isDirectShenmue2DoorPick(door, { hit: false }), false);
  assert.equal(isDirectShenmue2DoorPick(
    { type: "shenmue2-paired-sliding" },
    { hit: true, pickedMesh: wallMesh },
  ), false);
  assert.equal(isDirectShenmue2DoorPick(
    { type: "sliding" },
    { hit: true, pickedMesh: wallMesh },
  ), true);
});
