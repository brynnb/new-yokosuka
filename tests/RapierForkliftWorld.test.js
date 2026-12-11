import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  decodeBinaryTerrainTrimesh,
} from "../src/physics/BinaryTerrainTrimesh.js";
import {
  buildNativeCollisionWallTrimesh,
} from "../src/physics/NativeWorldCollisionGeometry.js";
import {
  PHYSICS_FIXED_DT,
  RapierForkliftWorld,
} from "../src/physics/RapierForkliftWorld.js";
import {
  InputBuffer,
  LocalTimelineSync,
  PingManager,
  RemoteTimeline,
  RollbackController,
  VisualSmoothingPipeline,
  applyInputMessage,
  encodeInputMessage,
  vec3Dist,
} from "../src/netcode/lightyear/index.js";

test("Lowering tines onto a grounded crate physically lifts the forklift front wheels", async () => {
  const world = await RapierForkliftWorld.create({ groundY: 0 });
  try {
    // Place forklift facing +Z with tines raised above a grounded crate right in front
    world.addForklift({
      id: "forklift-1",
      position: { x: 0, y: 0, z: 0 },
      yaw: 0,
      forkLift: 1.5,
    });
    // Crate directly beneath tines (tines span z in [+0.67, +1.76])
    world.addCrate({
      id: "cargo-1",
      position: { x: 0, y: 0.51, z: 1.22 },
    });

    // Let forklift settle on its 4 wheels first (holding tines high)
    for (let i = 0; i < 45; i += 1) {
      world.step({ "forklift-1": { throttle: 0, steering: 0, lift: 0 } });
    }
    const before = world.getForkliftPose("forklift-1");
    const crateBefore = world.getCratePose("cargo-1");

    // Lower tines steadily onto the top of the crate!
    let maxFrontWheelLift = 0;
    let minForkWorldY = Infinity;
    for (let i = 0; i < 90; i += 1) {
      world.step({ "forklift-1": { throttle: 0, steering: 0, lift: -1 } });
      const pose = world.getForkliftPose("forklift-1");
      const forkWorld = world.world
        .getRigidBody(world.forklifts.get("forklift-1").forkHandle)
        .translation();
      const q = pose.rotation;
      // Rotate local (0, 0, +1) by pose.rotation: noseUp > 0 means front lifted UP!
      const noseUp = 2 * (q.y * q.z - q.w * q.x);
      const frontY = pose.position.y + noseUp * 0.52;
      if (frontY > maxFrontWheelLift) maxFrontWheelLift = frontY;
      if (forkWorld.y < minForkWorldY) minForkWorldY = forkWorld.y;
    }

    const crateAfter = world.getCratePose("cargo-1");

    // Tines must NOT pass inside the crate (crate top sits at y ~ 1.02m)!
    assert.ok(
      minForkWorldY > 0.98,
      `tines passed inside crate! minForkWorldY=${minForkWorldY.toFixed(3)}`,
    );
    // Hydraulic push against the crate must physically lift the front of the forklift!
    assert.ok(
      maxFrontWheelLift > before.position.y + 0.15,
      `expected forklift nose to lift off ground; beforeY=${before.position.y.toFixed(3)}, maxFrontY=${maxFrontWheelLift.toFixed(3)}`,
    );
    // Crate stays supported on ground (not blasted through floor)
    assert.ok(
      crateAfter.position.y > 0.4 && Math.abs(crateAfter.position.y - crateBefore.position.y) < 0.15,
      `crate should remain solid on ground, got y=${crateAfter.position.y.toFixed(3)}`,
    );
  } finally {
    world.dispose();
  }
});

test("Sliding tines at lift=0 under crate and raising lifts and carries crate solidly while driving & turning", async () => {
  const world = await RapierForkliftWorld.create({ groundY: 0 });
  try {
    world.addForklift({
      id: "forklift-1",
      position: { x: 0, y: 0, z: 0 },
      yaw: 0,
      forkLift: 0,
    });
    // Place crate ahead so forklift drives tines straight into its lower insertion pocket
    world.addCrate({
      id: "cargo-1",
      position: { x: 0, y: 0.51, z: 2.3 },
    });

    // Settle 20 ticks
    for (let i = 0; i < 20; i += 1) world.step();

    // Drive forward slowly until tines slide under crate (z_forklift ~ 1.08 => tines center at 2.30)
    for (let i = 0; i < 65; i += 1) {
      const p = world.getForkliftPose("forklift-1");
      const throttle = p.position.z < 1.0 ? 0.35 : 0;
      world.step({ "forklift-1": { throttle, steering: 0, lift: 0 } });
    }

    // Raise forks for 45 ticks (~0.95m lift)
    for (let i = 0; i < 45; i += 1) {
      world.step({ "forklift-1": { throttle: 0, steering: 0, lift: 1 } });
    }
    const liftedCrate = world.getCratePose("cargo-1");
    const liftedForklift = world.getForkliftPose("forklift-1");
    assert.ok(
      liftedCrate.position.y > 1.1,
      `expected crate lifted off ground (>1.1m), got y=${liftedCrate.position.y.toFixed(3)} (forkLift=${liftedForklift.forkLift.toFixed(3)})`,
    );

    // Drive forward & turn right for 90 ticks (1.5 seconds) and verify crate rides solidly on tines!
    for (let i = 0; i < 90; i += 1) {
      world.step({
        "forklift-1": { throttle: 0.6, steering: 0.45, lift: 0 },
      });
    }
    const flEnd = world.getForkliftPose("forklift-1");
    const crEnd = world.getCratePose("cargo-1");
    // Expected tine center in world space: flEnd.position + rot * (0, 0.075 + forkLift, 1.213)
    const q = flEnd.rotation;
    const tx = 2 * (q.y * 1.213);
    const ty = 2 * (-q.x * 1.213);
    const tz = 0;
    const fwdX = 2 * (q.x * q.z + q.w * q.y);
    const fwdZ = 1 - 2 * (q.x * q.x + q.y * q.y);
    const expectedX = flEnd.position.x + fwdX * 1.213;
    const expectedZ = flEnd.position.z + fwdZ * 1.213;
    const horizDist = Math.hypot(crEnd.position.x - expectedX, crEnd.position.z - expectedZ);
    assert.ok(
      flEnd.position.z > 2.5,
      `forklift should have driven forward, got z=${flEnd.position.z.toFixed(2)}`,
    );
    assert.ok(
      crEnd.position.y > 1.0 && horizDist < 0.45,
      `crate should remain solidly seated on tines while turning! crateY=${crEnd.position.y.toFixed(3)}, horizOffset=${horizDist.toFixed(3)}`,
    );
    void tx; void ty; void tz;
  } finally {
    world.dispose();
  }
});

test("Two forklifts interact symmetrically with the same crate (zero ownership)", async () => {
  const world = await RapierForkliftWorld.create({ groundY: 0 });
  try {
    // Forklift A on the left (-X) pushing +X; Forklift B on the right (+X) pushing -X
    world.addForklift({
      id: "forklift-1",
      position: { x: -3.0, y: 0, z: 0 },
      yaw: Math.PI / 2, // facing +X
      forkLift: 0.5,
    });
    world.addForklift({
      id: "forklift-2",
      position: { x: 3.0, y: 0, z: 0 },
      yaw: -Math.PI / 2, // facing -X
      forkLift: 0.5,
    });
    world.addCrate({
      id: "cargo-shared",
      position: { x: 0, y: 0.51, z: 0 },
    });

    // First: Forklift 1 drives into the crate alone -> crate moves +X
    for (let i = 0; i < 55; i += 1) {
      world.step({
        "forklift-1": { throttle: 0.5, steering: 0, lift: 0 },
        "forklift-2": { throttle: 0, steering: 0, lift: 0 },
      });
    }
    const afterPush1 = world.getCratePose("cargo-shared");
    assert.ok(
      afterPush1.position.x > 0.25,
      `forklift-1 should push shared crate +X, got x=${afterPush1.position.x.toFixed(3)}`,
    );

    // Immediately: Forklift 2 drives in and pushes it back -X with zero ownership handover delay!
    for (let i = 0; i < 80; i += 1) {
      world.step({
        "forklift-1": { throttle: -0.3, steering: 0, lift: 0 },
        "forklift-2": { throttle: 0.7, steering: 0, lift: 0 },
      });
    }
    const afterPush2 = world.getCratePose("cargo-shared");
    assert.ok(
      afterPush2.position.x < afterPush1.position.x - 0.5,
      `forklift-2 should immediately push shared crate back -X without ownership lock! before=${afterPush1.position.x.toFixed(3)}, after=${afterPush2.position.x.toFixed(3)}`,
    );
  } finally {
    world.dispose();
  }
});

test("Snapshot/restore with MFSY native collision trimesh is bit-exact deterministic and fast", async () => {
  const mfsyJson = JSON.parse(
    fs.readFileSync(
      new URL("../public/data/native-collisions/MFSY.json", import.meta.url),
      "utf8",
    ),
  );
  const wallTrimesh = buildNativeCollisionWallTrimesh(mfsyJson);
  assert.ok(wallTrimesh && wallTrimesh.segmentCount > 100);

  const world = await RapierForkliftWorld.create({ groundY: 0, wallTrimesh });
  try {
    world.addForklift({ id: "forklift-1", position: { x: -0.8, y: 0, z: 33 }, yaw: Math.PI });
    world.addForklift({ id: "forklift-2", position: { x: 1.6, y: 0, z: 33 }, yaw: Math.PI });
    world.addForklift({ id: "forklift-3", position: { x: 4.0, y: 0, z: 33 }, yaw: Math.PI });
    world.addCrate({ id: "cargo-job-1", position: { x: -7.42, y: 0.51, z: 17 } });
    world.addCrate({ id: "cargo-job-2", position: { x: -10.4, y: 0.51, z: 20 } });
    world.addCrate({ id: "cargo-job-3", position: { x: -14.0, y: 0.51, z: 23 } });

    for (let i = 0; i < 10; i += 1) world.step();

    const snap = world.takeSnapshot();
    const script = (t) => ({
      "forklift-1": { throttle: 0.8, steering: Math.sin(t * 0.1) * 0.5, lift: t > 5 ? 1 : 0 },
      "forklift-2": { throttle: 0.4, steering: -0.3, lift: 0 },
    });

    const t0 = performance.now();
    for (let t = 0; t < 20; t += 1) world.step(script(t));
    const elapsedMs = performance.now() - t0;
    const run1 = world.captureBodyStates();

    world.restoreSnapshot(snap);
    for (let t = 0; t < 20; t += 1) world.step(script(t));
    const run2 = world.captureBodyStates();

    for (const [id, s1] of run1) {
      const s2 = run2.get(id);
      assert.equal(s1.position.x, s2.position.x, `${id} pos.x exact`);
      assert.equal(s1.position.y, s2.position.y, `${id} pos.y exact`);
      assert.equal(s1.position.z, s2.position.z, `${id} pos.z exact`);
      assert.equal(s1.rotation.x, s2.rotation.x, `${id} rot.x exact`);
      assert.equal(s1.rotation.y, s2.rotation.y, `${id} rot.y exact`);
      assert.equal(s1.rotation.z, s2.rotation.z, `${id} rot.z exact`);
      assert.equal(s1.rotation.w, s2.rotation.w, `${id} rot.w exact`);
    }
    // Sanity check performance: 20 ticks of full harbor + 3 forklifts + 3 crates < 200ms
    assert.ok(
      elapsedMs < 200,
      `20 ticks took ${elapsedMs.toFixed(1)}ms (avg ${(elapsedMs / 20).toFixed(2)}ms/tick)`,
    );
  } finally {
    world.dispose();
  }
});

test("Lightyear + Rapier 2-client simulated network: 0 solo rollbacks & smooth convergence under 80ms RTT + 5% drop", async () => {
  const spawnAll = async () => {
    const w = await RapierForkliftWorld.create({ groundY: 0 });
    w.addForklift({ id: "forklift-1", position: { x: -2.2, y: 0, z: 0 }, yaw: Math.PI / 2 });
    w.addForklift({ id: "forklift-2", position: { x: 2.2, y: 0, z: 0 }, yaw: -Math.PI / 2 });
    w.addCrate({ id: "cargo-1", position: { x: 0, y: 0.51, z: 0 } });
    return w;
  };

  const serverWorld = await spawnAll();
  const client1World = await spawnAll();
  const client2World = await spawnAll();

  try {
    const serverInputs = {
      "forklift-1": new InputBuffer(),
      "forklift-2": new InputBuffer(),
    };
    const makeClient = (id, world) => ({
      id,
      world,
      ping: new PingManager(),
      remote: new RemoteTimeline(),
      sync: new LocalTimelineSync(),
      rollback: new RollbackController({ policy: { state: "check", input: "check", maxRollbackTicks: 20 } }),
      smoothing: new VisualSmoothingPipeline(),
      inputBuffers: {
        "forklift-1": new InputBuffer(),
        "forklift-2": new InputBuffer(),
      },
      localTick: 0,
      pendingInputMismatchTick: null,
    });

    const c1 = makeClient("forklift-1", client1World);
    const c2 = makeClient("forklift-2", client2World);

    // Phase A: Establish synced timelines (simulating 80ms RTT = 40ms one-way ~ 3 ticks ahead)
    for (const c of [c1, c2]) {
      for (let i = 0; i < 3; i += 1) {
        const p = c.ping.maybeCreatePing(0.1, i * 0.1);
        c.ping.receivePong({ pingId: p.pingId, serverProcessSecs: 0 }, i * 0.1 + 0.08);
      }
      c.remote.receiveRemoteTick(0, c.ping.rttSecs(), c.ping.jitterSecs(), PHYSICS_FIXED_DT, 3);
      const res = c.sync.sync(0, c.remote, c.ping, PHYSICS_FIXED_DT);
      assert.equal(res.action, "resync");
      // Step client ahead to `leadTicks` so client inputs arrive before server processes them!
      const lead = 5;
      c.localTick = 0;
      c.rollback.recordPredictionTick(0, c.world.captureBodyStates(), c.world.takeSnapshot());
      for (let t = 1; t <= lead; t += 1) {
        const zero = { throttle: 0, steering: 0, lift: 0 };
        c.inputBuffers[c.id].set(t, zero);
        c.world.step({
          "forklift-1": c.inputBuffers["forklift-1"].predict(t) || zero,
          "forklift-2": c.inputBuffers["forklift-2"].predict(t) || zero,
        });
        c.localTick = t;
        c.rollback.currentTick = t;
        c.rollback.recordPredictionTick(t, c.world.captureBodyStates(), c.world.takeSnapshot());
        for (const [eid, st] of c.world.captureBodyStates()) c.smoothing.recordFixedTick(eid, st);
      }
    }

    // Delayed packet queues (3 ticks one-way = ~50ms, deterministic 5% loss via mod)
    const c2sQueue = [];
    const s2cQueue = [];
    let packetSeq = 0;
    let serverTick = 0;
    const zeroInput = { throttle: 0, steering: 0, lift: 0 };

    // Simulate 120 ticks (2 seconds):
    // Ticks 1..50: ONLY client 1 drives (solo) -> client 1 should have 0 rollbacks!
    // Ticks 51..120: BOTH client 1 and client 2 collide on cargo-1 -> rollback + smooth convergence!
    let soloRollbacksC1 = 0;

    for (let step = 1; step <= 120; step += 1) {
      // 1. Clients capture local input, predict locally, and send redundant 5-tick packet
      for (const c of [c1, c2]) {
        const nextTick = c.localTick + 1;
        let inp = { throttle: 0, steering: 0, lift: 0 };
        if (c.id === "forklift-1") {
          inp = { throttle: 0.65, steering: 0, lift: nextTick > 25 && nextTick < 40 ? 1 : 0 };
        } else if (step > 50) {
          inp = { throttle: 0.75, steering: 0, lift: 0 };
        }
        c.inputBuffers[c.id].set(nextTick, inp);
        const msg = encodeInputMessage(c.inputBuffers[c.id], nextTick, { redundancy: 5 });
        packetSeq += 1;
        // Drop 5% of packets (5-tick redundancy recovers cleanly!)
        if (packetSeq % 20 !== 0) {
          c2sQueue.push({ deliverAt: step + 2, forkliftId: c.id, msg });
        }

        const stepInputs = {
          "forklift-1": c.inputBuffers["forklift-1"].predict(nextTick) || zeroInput,
          "forklift-2": c.inputBuffers["forklift-2"].predict(nextTick) || zeroInput,
        };
        c.world.step(stepInputs);
        c.localTick = nextTick;
        c.rollback.currentTick = nextTick;
        const bodies = c.world.captureBodyStates();
        c.rollback.recordPredictionTick(nextTick, bodies, c.world.takeSnapshot());
        for (const [eid, st] of bodies) c.smoothing.recordFixedTick(eid, st);
      }

      // 2. Deliver client->server inputs
      for (let i = c2sQueue.length - 1; i >= 0; i -= 1) {
        if (c2sQueue[i].deliverAt <= step) {
          const pkt = c2sQueue[i];
          c2sQueue.splice(i, 1);
          applyInputMessage(serverInputs[pkt.forkliftId], pkt.msg);
        }
      }

      // 3. Server steps authoritative tick & broadcasts every 3 ticks (20 Hz)
      serverTick += 1;
      const srvIn = {
        "forklift-1": serverInputs["forklift-1"].predict(serverTick) || zeroInput,
        "forklift-2": serverInputs["forklift-2"].predict(serverTick) || zeroInput,
      };
      serverWorld.step(srvIn);
      // Keep last 10 ticks on server so 5-tick redundant rebroadcasts stay populated!
      serverInputs["forklift-1"].popKeepingLast(serverTick - 10);
      serverInputs["forklift-2"].popKeepingLast(serverTick - 10);

      if (serverTick % 3 === 0) {
        const snapshot = serverWorld.captureBodyStates();
        const rebroadcastInputs = {
          "forklift-1": encodeInputMessage(serverInputs["forklift-1"], serverTick, { redundancy: 5 }),
          "forklift-2": encodeInputMessage(serverInputs["forklift-2"], serverTick, { redundancy: 5 }),
        };
        s2cQueue.push({
          deliverAt: step + 2,
          tick: serverTick,
          snapshot,
          rebroadcastInputs,
        });
      }

      // 4. Deliver server->client states & run Lightyear check_rollback + replay + VisualCorrection
      for (let i = s2cQueue.length - 1; i >= 0; i -= 1) {
        if (s2cQueue[i].deliverAt <= step) {
          const pkt = s2cQueue[i];
          s2cQueue.splice(i, 1);

          for (const c of [c1, c2]) {
            // Apply rebroadcast inputs for remote forklifts
            let mismatchTick = null;
            for (const otherId of ["forklift-1", "forklift-2"]) {
              if (otherId === c.id) continue;
              const applied = applyInputMessage(
                c.inputBuffers[otherId],
                pkt.rebroadcastInputs[otherId],
                { defaultValue: zeroInput },
              );
              if (
                applied.earliestMismatchTick !== null &&
                (mismatchTick === null || applied.earliestMismatchTick < mismatchTick)
              ) {
                mismatchTick = applied.earliestMismatchTick;
              }
            }

            c.rollback.recordConfirmedCheckpoint(pkt.tick, pkt.snapshot);
            const decision = c.rollback.checkRollback({
              currentTick: c.localTick,
              confirmedTick: pkt.tick,
              inputMismatchTick: mismatchTick,
            });
            if (decision && !decision.rejected) {
              c.rollback.executeRollback({
                rollbackTick: decision.rollbackTick,
                currentTick: c.localTick,
                kind: decision.kind,
                savePreviousVisuals: () => {
                  for (const [eid, st] of c.world.captureBodyStates()) {
                    c.smoothing.savePreviousVisual(eid, st);
                  }
                },
                restoreWorldAtTick: (_tick, snap) => {
                  if (snap) c.world.restoreSnapshot(snap);
                },
                applyConfirmedAtTick: (_tick, confirmedMap) => {
                  c.world.applyConfirmedStates(confirmedMap);
                },
                stepSimulationAtTick: (t) => {
                  c.world.step({
                    "forklift-1": c.inputBuffers["forklift-1"].predict(t) || zeroInput,
                    "forklift-2": c.inputBuffers["forklift-2"].predict(t) || zeroInput,
                  });
                },
                captureBodies: () => c.world.captureBodyStates(),
                captureWorldSnapshot: () => c.world.takeSnapshot(),
                repairFrameInterpolation: (eid, prev, curr) => {
                  c.smoothing.repairPostRollback(eid, prev, curr);
                },
              });
            }
          }
        }
      }

      // 5. Render-frame visual smoothing pass (Step A -> B -> C)
      for (const c of [c1, c2]) {
        for (const eid of ["forklift-1", "forklift-2", "cargo-1"]) {
          c.smoothing.computeVisualPose(eid, {
            overstep: 1,
            sampleDeltaSecs: PHYSICS_FIXED_DT,
            dtSecs: PHYSICS_FIXED_DT,
            nowSecs: step * PHYSICS_FIXED_DT,
          });
        }
      }

      if (step === 45) {
        soloRollbacksC1 = c1.rollback.rollbackCount;
      }
    }

    // During solo phase (ticks 1..45), client 1 predicted bit-identically with 0 rollbacks!
    assert.equal(
      soloRollbacksC1,
      0,
      `expected 0 false rollbacks during solo driving, got ${soloRollbacksC1}`,
    );

    // After two forklifts battle over cargo-1, client 1 and client 2 must converge
    // tightly to server's authoritative state at the same tick!
    const srvCrateAtLast = serverWorld.getCratePose("cargo-1");
    const c1CrateAtSrv = c1.rollback.predictionHistory("cargo-1").get(serverTick);
    const c2CrateAtSrv = c2.rollback.predictionHistory("cargo-1").get(serverTick);
    assert.ok(c1CrateAtSrv && c2CrateAtSrv, "both clients should retain prediction history at serverTick");
    const err1 = vec3Dist(c1CrateAtSrv.position, srvCrateAtLast.position);
    const err2 = vec3Dist(c2CrateAtSrv.position, srvCrateAtLast.position);
    assert.ok(
      err1 < 0.08 && err2 < 0.08,
      `expected tight convergence after 2-forklift collision! err1=${err1.toFixed(4)}m, err2=${err2.toFixed(4)}m`,
    );
  } finally {
    serverWorld.dispose();
    client1World.dispose();
    client2World.dispose();
  }
});

test("Forklift chassis uses lowered 0.26m center of mass and stays planted during normal turns", async () => {
  const world = await RapierForkliftWorld.create({ groundY: 0 });
  try {
    world.addForklift({ id: "fl-com", position: { x: 0, y: 0, z: 0 }, yaw: 0, driverId: "p1" });
    const fl = world.forklifts.get("fl-com");
    const chassis = world.world.getRigidBody(fl.chassisHandle);
    assert.ok(
      Math.abs(chassis.mass() - 3110) < 1,
      `expected 3110 kg chassis mass, got ${chassis.mass()}`,
    );
    assert.ok(
      Math.abs(chassis.worldCom().y - 0.26) < 0.02,
      `expected lowered worldCom.y ~0.26m, got ${chassis.worldCom().y.toFixed(4)}m`,
    );

    // Accelerate to ~4.5 m/s and steer hard for 1.5 seconds (the speed that flipped the 1.00m COM).
    let minUpDot = 1;
    for (let i = 0; i < 150; i += 1) {
      const input = i < 55
        ? { throttle: 0.55, steering: 0, lift: 0 }
        : { throttle: 0.55, steering: 1, lift: 0 };
      world.step({ "fl-com": input });
      const pose = world.getForkliftPose("fl-com");
      minUpDot = Math.min(minUpDot, pose.upDot);
    }
    assert.ok(
      minUpDot > 0.9,
      `expected forklift to stay planted during moderate-speed turn, got minUpDot=${minUpDot.toFixed(4)}`,
    );
  } finally {
    world.dispose();
  }
});

test("Carried crate keeps tines seated inside its lower pallet slot with zero upward drift", async () => {
  const world = await RapierForkliftWorld.create({ groundY: 0 });
  try {
    world.addForklift({ id: "fl", position: { x: 0, y: 0, z: 0 }, yaw: 0, driverId: "p1" });
    world.addCrate({ id: "c1", position: { x: 0, y: 0.51, z: 3.0 } });

    for (let i = 0; i < 60; i += 1) {
      const fz = world.world.getRigidBody(world.forklifts.get("fl").forkHandle).translation().z;
      world.step({ fl: { throttle: fz < 2.9 ? 0.35 : 0, steering: 0, lift: 0 } });
    }
    for (let i = 0; i < 20; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 0 } });
    for (let i = 0; i < 36; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 1 } });

    const fl = world.forklifts.get("fl");
    // Carry and drive gently for 4 seconds: vertOffset must stay pinned around 0.4355m
    // (tines inside the 10.2cm pallet slot), never drifting up to 0.5375m (pallet on top of tines).
    let maxVertOffset = 0;
    let minVertOffset = Infinity;
    for (let i = 0; i < 240; i += 1) {
      world.step({ fl: { throttle: 0.25, steering: 0.1, lift: 0 } });
      const f = world.world.getRigidBody(fl.forkHandle).translation();
      const c = world.getCratePose("c1");
      const offset = c.position.y - f.y;
      if (i >= 30) {
        maxVertOffset = Math.max(maxVertOffset, offset);
        minVertOffset = Math.min(minVertOffset, offset);
      }
    }
    const finalFork = world.world.getRigidBody(fl.forkHandle).translation();
    const finalCrate = world.getCratePose("c1");
    const crateBottomY = finalCrate.position.y - 0.51;

    assert.equal(finalCrate.supportedByForkliftId, "fl");
    assert.ok(
      crateBottomY < finalFork.y - 0.04,
      `expected pallet bottom below tine center (tines inside pallet), got bottom=${crateBottomY.toFixed(4)} vs forkY=${finalFork.y.toFixed(4)}`,
    );
    assert.ok(
      maxVertOffset < 0.46 && minVertOffset > 0.41,
      `expected crate to remain seated at ~0.4355m without upward drift, got [${minVertOffset.toFixed(4)}, ${maxVertOffset.toFixed(4)}]`,
    );
  } finally {
    world.dispose();
  }
});

test("Lowering a carried crate onto another crate settles it cleanly so reversing leaves the stack intact", async () => {
  const world = await RapierForkliftWorld.create({ groundY: 0 });
  try {
    world.addForklift({ id: "fl", position: { x: 0, y: 0, z: 0 }, yaw: 0, driverId: "p1" });
    world.addCrate({ id: "c1", position: { x: 0, y: 0.51, z: 2.3 } });
    world.addCrate({ id: "c2", position: { x: 0, y: 0.51, z: 5.5 } });

    for (let i = 0; i < 20; i += 1) world.step();
    for (let i = 0; i < 70; i += 1) {
      const fz = world.world.getRigidBody(world.forklifts.get("fl").forkHandle).translation().z;
      world.step({ fl: { throttle: fz < 2.25 ? 0.35 : 0, steering: 0, lift: 0 } });
    }
    for (let i = 0; i < 20; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 0 } });
    for (let i = 0; i < 65; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 1 } });

    for (let i = 0; i < 160; i += 1) {
      const cz = world.getCratePose("c1").position.z;
      const spd = world.getForkliftPose("fl").forwardSpeed;
      let throttle = 0;
      if (cz < 5.35) throttle = Math.min(0.4, (5.5 - cz) * 0.3);
      else if (spd > 0.1) throttle = -0.3;
      world.step({ fl: { throttle, steering: 0, lift: 0 } });
    }
    for (let i = 0; i < 30; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 0 } });

    // Lower onto c2 (holding lower past contact to mirror real player timing)
    for (let i = 0; i < 45; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: -1 } });
    const stackedBeforeReverse = world.getCratePose("c1");
    assert.equal(stackedBeforeReverse.supportedByForkliftId, null, "stack transfer should release fork support");

    // Immediately reverse straight out without lowering all the way to 0
    for (let i = 0; i < 90; i += 1) world.step({ fl: { throttle: -0.5, steering: 0, lift: 0 } });
    for (let i = 0; i < 60; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 0 } });

    const flAfter = world.getForkliftPose("fl");
    const c1After = world.getCratePose("c1");
    const c2After = world.getCratePose("c2");

    assert.ok(flAfter.position.z < 2.5, `forklift should have backed well away, got z=${flAfter.position.z.toFixed(2)}`);
    assert.equal(c1After.supportedByForkliftId, null);
    assert.equal(world.crates.get("c1").tineBypassForkliftId, null, "tine bypass should clear once forklift withdraws");
    assert.ok(
      Math.abs(c1After.position.y - 1.53) < 0.04,
      `top crate should remain stacked at y~1.53m, got ${c1After.position.y.toFixed(4)}`,
    );
    assert.ok(
      Math.hypot(c1After.position.x - c2After.position.x, c1After.position.z - c2After.position.z) < 0.12,
      `top crate should stay squarely atop bottom crate without being dragged back! c1=(${c1After.position.x.toFixed(3)},${c1After.position.z.toFixed(3)}) c2=(${c2After.position.x.toFixed(3)},${c2After.position.z.toFixed(3)})`,
    );
  } finally {
    world.dispose();
  }
});

test("Tipped crate auto-rights upright after 2 seconds untouched and resets timer if overlapped by a forklift", async () => {
  const world = await RapierForkliftWorld.create({ groundY: 0 });
  try {
    const q90 = { x: Math.sin(Math.PI / 4), y: 0, z: 0, w: Math.cos(Math.PI / 4) };
    world.addCrate({ id: "tipped", position: { x: 4, y: 0.51, z: 4 }, orientation: q90 });
    world.addForklift({ id: "fl", position: { x: -4, y: 0.06, z: -4 }, yaw: 0, driverId: "p1" });

    // Before 2.0s (1.75s = 105 ticks), crate remains tipped.
    for (let i = 0; i < 105; i += 1) world.step();
    const before = world.getCratePose("tipped");
    const upBefore = 1 - 2 * (before.rotation.x ** 2 + before.rotation.z ** 2);
    assert.ok(upBefore < 0.65, `expected crate still tipped before 2s, upY=${upBefore}`);

    // Past 2.0s (total 2.25s = 135 ticks), crate stands cleanly upright with zero velocity.
    for (let i = 0; i < 30; i += 1) world.step();
    const after = world.getCratePose("tipped");
    const upAfter = 1 - 2 * (after.rotation.x ** 2 + after.rotation.z ** 2);
    assert.ok(upAfter > 0.99, `expected crate upright after 2s, upY=${upAfter}`);
    assert.ok(Math.abs(after.position.y - 0.51) < 0.03, `expected grounded y~0.51, got ${after.position.y}`);

    // Tipped crate directly overlapped by a forklift's tines must wait until clear.
    world.addCrate({ id: "blocked", position: { x: -4, y: 0.51, z: -4 + 1.213 }, orientation: q90 });
    for (let i = 0; i < 180; i += 1) world.step();
    const blocked = world.getCratePose("blocked");
    const upBlocked = 1 - 2 * (blocked.rotation.x ** 2 + blocked.rotation.z ** 2);
    assert.ok(upBlocked < 0.65, `expected crate overlapped by forklift not to auto-right yet, upY=${upBlocked}`);
  } finally {
    world.dispose();
  }
});

test("Holding a lifted crate with zero inputs causes zero idle yaw creep across centered and off-center loads", async () => {
  for (const [label, xOff, zOff] of [
    ["centered", 0, 0],
    ["xOff=+0.08", 0.08, 0],
    ["xOff=-0.08", -0.08, 0],
    ["zOff=+0.15", 0, 0.15],
    ["zOff=-0.15", 0, -0.15],
  ]) {
    const world = await RapierForkliftWorld.create({ groundY: 0 });
    try {
      world.addForklift({ id: "fl", position: { x: 0, y: 0.06, z: 0 }, yaw: 0, driverId: "p1" });
      world.addCrate({ id: "c1", position: { x: xOff, y: 0.51, z: 1.213 + zOff } });
      for (let i = 0; i < 30; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 0 } });
      for (let i = 0; i < 60; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 1 } });
      const startPose = world.getForkliftPose("fl");
      // Hold zero inputs for 5 full seconds
      for (let i = 0; i < 300; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 0 } });
      const endPose = world.getForkliftPose("fl");
      const deltaYawDeg = Math.abs(((endPose.yaw - startPose.yaw) * 180) / Math.PI);
      assert.equal(world.getCratePose("c1").supportedByForkliftId, "fl", `${label}: crate should stay carried`);
      assert.ok(
        deltaYawDeg < 0.1,
        `${label}: expected <0.1 deg idle yaw drift over 5s, got ${deltaYawDeg.toFixed(4)} deg`,
      );
      assert.ok(
        Math.abs(endPose.angularVelocity.y) < 0.002,
        `${label}: expected ~0 idle yaw rate, got ${endPose.angularVelocity.y}`,
      );
    } finally {
      world.dispose();
    }
  }
});

test("Turning while carrying a crate preserves fork tangential velocity and targetLift across confirmed-state rollbacks", async () => {
  const world = await RapierForkliftWorld.create({ groundY: 0 });
  try {
    world.addForklift({ id: "fl", position: { x: 0, y: 0.06, z: 0 }, yaw: 0, driverId: "p1" });
    world.addCrate({ id: "c1", position: { x: 0.05, y: 0.51, z: 1.213 } });
    for (let i = 0; i < 20; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 0 } });
    for (let i = 0; i < 50; i += 1) world.step({ fl: { throttle: 0, steering: 0, lift: 1 } });
    // Drive forward and turn hard right with box lifted
    for (let i = 0; i < 90; i += 1) world.step({ fl: { throttle: 0.8, steering: 1, lift: 0 } });

    const beforePose = world.getForkliftPose("fl");
    const beforeFork = world.world.getRigidBody(world.forklifts.get("fl").forkHandle);
    const beforeForkVel = { ...beforeFork.linvel() };
    const captured = world.captureBodyStates();

    // Round-trip through confirmed state application (simulating Lightyear rollback)
    world.applyConfirmedStates(captured);
    const afterFork = world.world.getRigidBody(world.forklifts.get("fl").forkHandle);
    const afterForkVel = afterFork.linvel();
    const afterFl = world.forklifts.get("fl");

    assert.ok(
      Math.abs(afterFl.targetLift - beforePose.targetLift) < 1e-6,
      `targetLift must survive rollback (${afterFl.targetLift} vs ${beforePose.targetLift})`,
    );
    const velDiff = Math.hypot(
      afterForkVel.x - beforeForkVel.x,
      afterForkVel.z - beforeForkVel.z,
    );
    assert.ok(
      velDiff < 0.15,
      `fork tangential velocity must be preserved on rollback, got diff=${velDiff.toFixed(4)}`,
    );
    assert.equal(world.getCratePose("c1").supportedByForkliftId, "fl");
  } finally {
    world.dispose();
  }
});

test("Real MFSY 3D terrain blocks dock railing/boat, drops forklifts off open dock edge into harbor, and uses fast dynamic snapshots", async () => {
  const terrainTrimesh = decodeBinaryTerrainTrimesh(
    fs.readFileSync(
      new URL("../public/data/forklift-terrain/MFSY.bin", import.meta.url),
    ),
  );
  const wallTrimesh = buildNativeCollisionWallTrimesh(
    JSON.parse(
      fs.readFileSync(
        new URL("../public/data/native-collisions/MFSY.json", import.meta.url),
        "utf8",
      ),
    ),
  );
  assert.ok(terrainTrimesh.triangleCount > 30000, "expected real MFSY 3D terrain mesh");

  const world = await RapierForkliftWorld.create({
    groundY: 0,
    terrainTrimesh,
    wallTrimesh,
  });
  try {
    // 1. Driving straight into the 45-degree railing & moored boat (-X / -Z from
    //    playground) must stop cleanly on the pier instead of entering the boat.
    world.addForklift({
      id: "fl-boat",
      position: { x: -7.4, y: 0.05, z: 17 },
      yaw: -Math.PI * 0.75,
      driverId: "p1",
    });
    for (let i = 0; i < 180; i += 1) {
      world.step({ "fl-boat": { throttle: 0.85, steering: 0, lift: 0 } });
    }
    const boatPose = world.getForkliftPose("fl-boat");
    assert.ok(
      boatPose.position.x + boatPose.position.z > 0.5,
      `forklift should be stopped by the pier railing/boat barrier instead of driving through the boat, got (${boatPose.position.x.toFixed(2)}, ${boatPose.position.z.toFixed(2)})`,
    );
    assert.ok(
      boatPose.position.y > -0.5,
      `forklift stopped at barrier should stay on the pier, got y=${boatPose.position.y.toFixed(2)}`,
    );
    world.removeForklift("fl-boat");

    // 2. Driving off the open dock edge (+X / -Z) physically drops off the dock
    //    into the harbor instead of floating at y=0 over water!
    world.addForklift({
      id: "fl-drop",
      position: { x: -7.4, y: 0.05, z: 17 },
      yaw: 2.35,
      driverId: "p1",
    });
    let minFallY = Infinity;
    for (let i = 0; i < 160; i += 1) {
      world.step({ "fl-drop": { throttle: 0.85, steering: 0, lift: 0 } });
      minFallY = Math.min(minFallY, world.getForkliftPose("fl-drop").position.y);
    }
    assert.ok(
      minFallY < -4.0,
      `forklift driving off open dock edge must fall into the harbor instead of floating at y=0, minFallY=${minFallY.toFixed(2)}`,
    );
    world.removeForklift("fl-drop");

    // 3. Lightweight dynamic snapshot/restore stays fast (<2ms) and deterministic.
    world.addForklift({
      id: "fl-snap",
      position: { x: -0.8, y: 0.05, z: 33 },
      yaw: Math.PI,
      driverId: "p1",
    });
    world.addCrate({ id: "c-snap", position: { x: -7.4, y: 0.51, z: 17 } });
    for (let i = 0; i < 30; i += 1) {
      world.step({ "fl-snap": { throttle: 0.6, steering: 0.2, lift: 0.5 } });
    }
    const t0 = performance.now();
    const snap = world.takeSnapshot();
    const snapMs = performance.now() - t0;
    assert.equal(snap.mode, "dynamic");
    assert.ok(snapMs < 2.0, `dynamic snapshot must be fast, took ${snapMs.toFixed(2)}ms`);

    for (let i = 0; i < 20; i += 1) {
      world.step({ "fl-snap": { throttle: 0.7, steering: -0.3, lift: 0 } });
    }
    const afterFirstRun = world.getForkliftPose("fl-snap");

    const t1 = performance.now();
    assert.equal(world.restoreSnapshot(snap), true);
    const restoreMs = performance.now() - t1;
    assert.ok(restoreMs < 2.0, `dynamic restore must be fast, took ${restoreMs.toFixed(2)}ms`);

    for (let i = 0; i < 20; i += 1) {
      world.step({ "fl-snap": { throttle: 0.7, steering: -0.3, lift: 0 } });
    }
    const afterReplay = world.getForkliftPose("fl-snap");
    const replayErr = Math.hypot(
      afterReplay.position.x - afterFirstRun.position.x,
      afterReplay.position.y - afterFirstRun.position.y,
      afterReplay.position.z - afterFirstRun.position.z,
    );
    assert.ok(
      replayErr < 0.005,
      `dynamic snapshot replay should match cleanly, err=${replayErr.toFixed(5)}`,
    );
  } finally {
    world.dispose();
  }
});
