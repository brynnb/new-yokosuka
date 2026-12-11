import test from "node:test";
import assert from "node:assert/strict";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine.js";
import * as BABYLON from "../src/rendering/babylonCore.js";
import { LightyearForkliftPhysics } from "../src/LightyearForkliftPhysics.js";
import {
  MULTIPLAYER_PROTOCOL_VERSION,
  MultiplayerClient,
} from "../src/multiplayer/MultiplayerClient.js";

test("LightyearForkliftPhysics integrates with Babylon scene, syncs timeline, sends ly_ping/ly_input, and drives visual smoothing", async () => {
  const engine = new NullEngine();
  const scene = new BABYLON.Scene(engine);

  const sent = [];
  const fakeClient = {
    identity: { id: "player-1" },
    canSend: () => true,
    sendLightyearPing: (p) => {
      sent.push({ type: "ly_ping", ...p });
      return true;
    },
    sendLightyearInput: (inp) => {
      sent.push({ type: "ly_input", ...inp });
      return true;
    },
  };

  let fakeNow = 10.0;
  const physics = await LightyearForkliftPhysics.create(scene, {
    worldId: "ma00",
    groundY: 0,
    getMultiplayerClient: () => fakeClient,
    localPlayerId: () => "player-1",
    nowSeconds: () => fakeNow,
  });

  try {
    const crateVisual = new BABYLON.TransformNode("crate_vis", scene);
    const crateEntry = physics.addCargo({
      id: "cargo-job-1",
      visualRoot: crateVisual,
      dimensions: new BABYLON.Vector3(1.02, 1.02, 1.02),
      position: new BABYLON.Vector3(0, 0.51, 2.0),
    });
    assert.ok(physics.entries.has("cargo-job-1"));
    assert.equal(physics.needsSimulation(), false);

    physics.activateDynamicForklift("forklift-1", {
      position: new BABYLON.Vector3(0, 0, 0),
      orientation: BABYLON.Quaternion.Identity(),
      forkLift: 0,
    });
    assert.equal(physics.hasDynamicForklift("forklift-1"), true);

    // Exchange 3 pings + receive server state to complete Lightyear handshake
    for (let i = 0; i < 3; i += 1) {
      fakeNow += 0.1;
      physics.updatePresentation(0.1);
      const lastPing = sent.filter((m) => m.type === "ly_ping").at(-1);
      assert.equal(lastPing?.pingId, i + 1, "expected monotonic ly_ping");
      fakeNow += 0.04; // 40ms RTT
      physics.handleLightyearPong({
        pingId: lastPing.pingId,
        clientSentMs: lastPing.clientSentMs,
        serverProcessMs: 1.0,
        serverTick: 100 + i * 6,
      });
    }

    // Deliver authoritative server state at tick 120
    physics.handleLightyearState({
      worldId: "ma00",
      tick: 120,
      forklifts: [
        {
          id: "forklift-1",
          driverId: "player-1",
          p: [0, 0.05, 0],
          r: [0, 0, 0, 1],
          lv: [0, 0, 0],
          av: [0, 0, 0],
          lift: 0,
          targetLift: 0,
          steer: 0,
          roll: 0,
          yaw: 0,
        },
      ],
      crates: [
        {
          id: "cargo-job-1",
          style: "standard",
          p: [0, 0.51, 2.0],
          r: [0, 0, 0, 1],
          lv: [0, 0, 0],
          av: [0, 0, 0],
          carrier: "",
          sleeping: true,
        },
      ],
      inputs: {},
    });

    // Apply throttle + lift input and advance frames
    let appliedVisualPose = null;
    const fakeModeRuntime = {
      driving: true,
      applyLightyearVisualPose: (pose) => {
        appliedVisualPose = pose;
      },
    };
    physics.stepDynamicForklift("forklift-1", {
      throttle: 0.8,
      steering: 0,
      lift: 1.0,
    });
    for (let f = 0; f < 10; f += 1) {
      fakeNow += 1 / 60;
      physics.updatePresentation(1 / 60, { modeRuntime: fakeModeRuntime });
    }

    const stats = physics.debugStats();
    assert.equal(stats.synced, true, "Lightyear timeline should be synced");
    assert.ok(stats.localTick > 120, `localTick should lead server tick 120, got ${stats.localTick}`);
    assert.ok(
      sent.some((m) => m.type === "ly_input" && m.forkliftId === "forklift-1"),
      "expected 5-tick redundant ly_input packets transmitted",
    );
    assert.ok(appliedVisualPose && appliedVisualPose.position.z > 0.05, "forklift should predict forward immediately");
    assert.ok(crateEntry.node.position.z > 1.5, "crate Babylon node should stay synced");
  } finally {
    physics.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test("MultiplayerClient routes ly_ping, ly_input, ly_pong, and ly_state cleanly on protocol v8", () => {
  const sentFrames = [];
  const received = [];
  class FakeWS {
    static OPEN = 1;
    static CONNECTING = 0;
    constructor() {
      this.readyState = 1;
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      this.listeners.set(type, fn);
    }
    send(raw) {
      sentFrames.push(JSON.parse(raw));
    }
    close() {}
  }

  const client = new MultiplayerClient({
    url: "ws://localhost:8080/ws",
    WebSocketClass: FakeWS,
    callbacks: {
      onLightyearPong: (m) => received.push(m),
      onLightyearState: (m) => received.push(m),
    },
  });
  client.connect();
  client.connected = true;
  client.welcomed = true;

  assert.equal(client.sendLightyearPing({ pingId: 3, clientSentMs: 500 }), true);
  assert.equal(
    client.sendLightyearInput({
      worldId: "ma00",
      forkliftId: "forklift-1",
      endTick: 42,
      items: [{ v: { t: 1, s: 0, l: 0 } }],
    }),
    true,
  );
  assert.equal(sentFrames[0].type, "ly_ping");
  assert.equal(sentFrames[0].v, MULTIPLAYER_PROTOCOL_VERSION);
  assert.equal(sentFrames[1].type, "ly_input");
  assert.equal(sentFrames[1].endTick, 42);

  client.handleMessage(
    JSON.stringify({ v: MULTIPLAYER_PROTOCOL_VERSION, type: "ly_pong", pingId: 3, clientSentMs: 500, serverProcessMs: 0.2, serverTick: 40 }),
  );
  client.handleMessage(
    JSON.stringify({ v: MULTIPLAYER_PROTOCOL_VERSION, type: "ly_state", worldId: "ma00", tick: 40, forklifts: [], crates: [] }),
  );
  assert.equal(received.length, 2);
  assert.equal(received[0].type, "ly_pong");
  assert.equal(received[1].type, "ly_state");
});
