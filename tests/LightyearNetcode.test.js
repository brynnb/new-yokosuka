import test from "node:test";
import assert from "node:assert/strict";
import {
  AVIAN_3D_ROLLBACK_TOLERANCES,
  CorrectionEase,
  CorrectionPolicy,
  HistoryBuffer,
  INPUT_BUFFER_CAPACITY,
  InputBuffer,
  InputDelayConfig,
  LocalTimelineSync,
  PingManager,
  PredictionWindowWait,
  RemoteTimeline,
  RollbackController,
  RttEstimatorEwma,
  SyncContext,
  VisualSmoothingPipeline,
  applyInputMessage,
  createSyncConfig,
  encodeInputMessage,
  hermiteQuat,
  hermiteRigidBodyState,
  quatAngleBetween,
  quatFromScaledAxis,
  quatIdentity,
  shouldRollbackBodyState,
} from "../src/netcode/lightyear/index.js";

function approx(actual, expected, eps = 1e-4, label = "") {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label} expected ${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`,
  );
}

test("RttEstimatorEwma initializes, tracks EWMA, and clamps outliers like Lightyear", () => {
  const est = new RttEstimatorEwma();
  est.update(0.08);
  approx(est.rttSecs(), 0.08, 1e-6, "sample 1 srtt");
  approx(est.jitterSecs(), 0.02, 1e-6, "sample 1 jitter");

  est.update(0.08);
  est.update(0.08);
  const beforeSpike = est.rttSecs();
  // Massive 2.0s spike should be clamped to max(min(srtt+3*dev, srtt*3, srtt+0.5), srtt*1.2)
  est.update(2.0);
  const afterSpike = est.rttSecs();
  assert.ok(afterSpike < beforeSpike + 0.02, `spike leaked: ${afterSpike}`);
  assert.ok(afterSpike > beforeSpike, "spike should still move slightly upward");
});

test("PingManager ignores out-of-order pongs and subtracts server processing time", () => {
  const pm = new PingManager({ pingIntervalSecs: 0.1 });
  const p1 = pm.maybeCreatePing(0.1, 1.0);
  const p2 = pm.maybeCreatePing(0.1, 1.1);
  assert.equal(p1.pingId, 1);
  assert.equal(p2.pingId, 2);

  // Receive p2 first (80ms elapsed - 10ms server process = 70ms RTT)
  assert.equal(
    pm.receivePong({ pingId: 2, serverProcessSecs: 0.01 }, 1.18),
    true,
  );
  approx(pm.rttSecs(), 0.07, 1e-6, "rtt");
  assert.equal(pm.latencySamplesRecv, 1);

  // Out-of-order p1 must be rejected!
  assert.equal(
    pm.receivePong({ pingId: 1, serverProcessSecs: 0 }, 1.2),
    false,
  );
  assert.equal(pm.latencySamplesRecv, 1);
});

test("RemoteTimeline waits for 3 latency samples, ignores old ticks, and uses dynamic EMA alpha", () => {
  const rt = new RemoteTimeline();
  const dt = 1 / 60;
  // Rejected while < 3 samples
  assert.equal(rt.receiveRemoteTick(100, 0.06, 0.002, dt, 2), false);
  assert.equal(rt.initialized, false);

  // First valid sample snaps offset immediately: 100 + (0.03 / (1/60)) = 101.8
  assert.equal(rt.receiveRemoteTick(100, 0.06, 0.001, dt, 3), true);
  assert.equal(rt.initialized, true);
  approx(rt.currentEstimate(), 101.8, 1e-4, "initial estimate");

  // Out-of-order older tick rejected
  assert.equal(rt.receiveRemoteTick(99, 0.06, 0.001, dt, 3), false);

  // Low jitter (1ms -> alpha=0.10) reacts faster than high jitter (10ms -> alpha=0.02)
  const lowJitter = new RemoteTimeline();
  const highJitter = new RemoteTimeline();
  lowJitter.receiveRemoteTick(100, 0.06, 0.001, dt, 3);
  highJitter.receiveRemoteTick(100, 0.06, 0.01, dt, 3);
  lowJitter.receiveRemoteTick(110, 0.06, 0.001, dt, 3);
  highJitter.receiveRemoteTick(110, 0.06, 0.01, dt, 3);
  assert.ok(
    lowJitter.currentEstimate() > highJitter.currentEstimate(),
    "low jitter should converge faster than high jitter",
  );
});

test("SyncContext hysteresis matches Lightyear sign-flip and resync thresholds", () => {
  const cfg = createSyncConfig();
  const ctx = new SyncContext();

  // Need 3 consecutive same-sign errors > 1.0 before adjusting speed
  assert.equal(ctx.speedAdjustment(cfg, 2.0).kind, "doNothing");
  assert.equal(ctx.speedAdjustment(cfg, 2.0).kind, "doNothing");
  const adj = ctx.speedAdjustment(cfg, 2.0);
  assert.equal(adj.kind, "speedAdjust");
  assert.ok(adj.ratio < 1.0, "positive offset (ahead) slows down");

  // Sign flip skips adjustment without resetting consecutiveErrors
  assert.equal(ctx.speedAdjustment(cfg, -2.0).kind, "doNothing");
  const adjNeg = ctx.speedAdjustment(cfg, -2.0);
  assert.equal(adjNeg.kind, "speedAdjust");
  assert.ok(adjNeg.ratio > 1.0, "negative offset (behind) speeds up");

  // Error > maxErrorMargin triggers resync and resets consecutiveErrors
  assert.equal(ctx.speedAdjustment(cfg, 12.0).kind, "resync");
  assert.equal(ctx.consecutiveErrors, 0);
});

test("LocalTimelineSync handshakes, resyncs cleanly, and PredictionWindowWait enforces hysteresis", () => {
  const pm = new PingManager({ pingIntervalSecs: 0.1 });
  const rt = new RemoteTimeline();
  const sync = new LocalTimelineSync();
  const dt = 1 / 60;

  for (let i = 0; i < 3; i += 1) {
    const ping = pm.maybeCreatePing(0.1, i * 0.1);
    pm.receivePong({ pingId: ping.pingId, serverProcessSecs: 0 }, i * 0.1 + 0.06);
  }
  rt.receiveRemoteTick(500, pm.rttSecs(), pm.jitterSecs(), dt, pm.latencySamplesRecv);

  const first = sync.sync(0, rt, pm, dt);
  assert.equal(first.action, "resync");
  assert.ok(first.tickDelta > 500, `expected jump ahead of server 500, got ${first.tickDelta}`);

  const pww = new PredictionWindowWait();
  pww.update(10, 5, 6);
  assert.equal(pww.isWaiting(), false);
  pww.update(11, 5, 6); // depth = 6 >= 6 -> wait
  assert.equal(pww.isWaiting(), true);
  pww.update(11, 6, 6); // depth = 5 > 4 -> still waiting (hysteresis = 2)
  assert.equal(pww.isWaiting(), true);
  pww.update(11, 7, 6); // depth = 4 <= 4 -> resume
  assert.equal(pww.isWaiting(), false);

  const balanced = InputDelayConfig.balanced();
  assert.equal(balanced.computeInputDelayTicks(0.03, dt), 2);
  assert.equal(balanced.computeInputDelayTicks(0.25, dt), 8);
});

test("InputBuffer handles 64-slot wraparound, hold-last gaps, popKeepingLast, and 5-tick redundant packet loss", () => {
  const buf = new InputBuffer();
  buf.set(1, { throttle: 1, steering: 0, lift: 0 });
  // Gap fill: ticks 2 and 3 repeat tick 1
  buf.set(4, { throttle: 0.5, steering: 1, lift: 0 });
  assert.deepEqual(buf.get(2), { throttle: 1, steering: 0, lift: 0 });
  assert.deepEqual(buf.get(3), { throttle: 1, steering: 0, lift: 0 });
  assert.deepEqual(buf.get(4), { throttle: 0.5, steering: 1, lift: 0 });

  // Read-time predict does not mutate buffer
  assert.deepEqual(buf.predict(10), { throttle: 0.5, steering: 1, lift: 0 });
  assert.equal(buf.endTick(), 4);

  // popKeepingLast preserves newest anchor
  buf.popKeepingLast(10);
  assert.equal(buf.len, 1);
  assert.deepEqual(buf.getLastWithTick(), {
    tick: 4,
    value: { throttle: 0.5, steering: 1, lift: 0 },
  });

  // 64-slot wraparound keeps latest 64 ticks
  const sender = new InputBuffer();
  for (let t = 1; t <= 90; t += 1) {
    sender.set(t, { throttle: t % 2, steering: 0, lift: 0 });
  }
  assert.equal(sender.len, INPUT_BUFFER_CAPACITY);
  assert.equal(sender.startTick, 90 - 64 + 1);
  assert.equal(sender.endTick(), 90);

  // Redundant 5-tick compression recovers from 2 dropped packets
  const receiver = new InputBuffer();
  const msg85 = encodeInputMessage(sender, 85, { redundancy: 5 });
  applyInputMessage(receiver, msg85);
  assert.equal(receiver.lastRemoteTick, 85);

  // Drop 86 and 87; deliver 88 (which includes 84..88)
  const msg88 = encodeInputMessage(sender, 88, { redundancy: 5 });
  const res = applyInputMessage(receiver, msg88);
  assert.equal(res.earliestMismatchTick, 86);
  assert.equal(receiver.lastRemoteTick, 88);
  assert.deepEqual(receiver.get(86), sender.get(86));
  assert.deepEqual(receiver.get(87), sender.get(87));
  assert.deepEqual(receiver.get(88), sender.get(88));
});

test("HistoryBuffer binary search, clearUntilTick re-stamp, clearAfterTick preservation, and updateTicks", () => {
  const hb = new HistoryBuffer();
  hb.addUpdate(10, { x: 1 });
  hb.addUpdate(15, { x: 2 });
  hb.addUpdate(20, { x: 3 });

  assert.deepEqual(hb.get(12), { x: 1 });
  assert.deepEqual(hb.get(15), { x: 2 });
  assert.deepEqual(hb.get(25), { x: 3 });

  // clearAfterTick(15) keeps <= 15 intact for consecutive deeper rollbacks
  hb.clearAfterTick(15);
  assert.equal(hb.len(), 2);
  assert.deepEqual(hb.get(10), { x: 1 });
  assert.deepEqual(hb.get(15), { x: 2 });

  // clearUntilTick(12) keeps anchor <= 12 and re-stamps it to 12
  hb.clearUntilTick(12);
  assert.equal(hb.oldestTick(), 12);
  assert.deepEqual(hb.get(12), { x: 1 });

  hb.updateTicks(100);
  assert.equal(hb.oldestTick(), 112);
  assert.equal(hb.latestTick(), 115);
});

test("Avian 3D Hermite interpolation preserves endpoints, scales velocity by dt, and unwraps full revolution", () => {
  const start = {
    position: { x: 0, y: 0, z: 0 },
    rotation: quatIdentity(),
    linearVelocity: { x: 4, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: Math.PI * 2 },
  };
  const end = {
    position: { x: 0, y: 0, z: 0 },
    rotation: quatIdentity(),
    linearVelocity: { x: 0, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: Math.PI * 2 },
  };

  // Matches Lightyear's `hermite_scales_velocity_by_sample_interval`
  const oneSec = hermiteRigidBodyState(start, end, 0.5, 1.0);
  const twoSec = hermiteRigidBodyState(start, end, 0.5, 2.0);
  approx(oneSec.position.x, 0.5, 1e-5, "1s velocity bulge");
  approx(twoSec.position.x, 1.0, 1e-5, "2s velocity bulge");

  // Matches Lightyear's `hermite_unwraps_full_revolution` (180 deg at t=0.5)
  const expectedHalfTurn = quatFromScaledAxis({ x: 0, y: 0, z: Math.PI });
  assert.ok(
    quatAngleBetween(oneSec.rotation, expectedHalfTurn) < 1e-4,
    "full revolution should pass through 180 deg at t=0.5",
  );

  // Endpoints preserved
  const at0 = hermiteRigidBodyState(start, end, 0.0, 1 / 60);
  const at1 = hermiteRigidBodyState(start, end, 1.0, 1 / 60);
  approx(at0.position.x, start.position.x, 1e-6);
  approx(at1.position.x, end.position.x, 1e-6);
});

test("VisualSmoothingPipeline decays errors exponentially, handles rotation, and auto-removes converged corrections", () => {
  const pipeline = new VisualSmoothingPipeline({
    policy: CorrectionPolicy.default(), // 0.5 every 0.2s
  });
  const s1 = {
    position: { x: 0, y: 0, z: 0 },
    rotation: quatIdentity(),
    linearVelocity: { x: 0, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    forkLift: 0,
  };
  pipeline.recordFixedTick("crate-1", s1);
  const firstPose = pipeline.computeVisualPose("crate-1", {
    overstep: 1,
    sampleDeltaSecs: 1 / 60,
    dtSecs: 1 / 60,
    nowSecs: 0,
  });
  approx(firstPose.position.x, 0, 1e-6);

  // Simulate rollback jump of +1.0m on X and 0.4 rad on Y
  pipeline.savePreviousVisual("crate-1");
  const jumped = {
    position: { x: 1.0, y: 0, z: 0 },
    rotation: quatFromScaledAxis({ x: 0, y: 0.4, z: 0 }),
    linearVelocity: { x: 0, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    forkLift: 0.2,
  };
  pipeline.repairPostRollback("crate-1", jumped, jumped);

  // After 0.2s (one half-life), error should be ~50% (rendered x ~ 0.5)
  const afterHalfLife = pipeline.computeVisualPose("crate-1", {
    overstep: 1,
    sampleDeltaSecs: 1 / 60,
    dtSecs: 0.2,
    nowSecs: 0.2,
  });
  approx(afterHalfLife.position.x, 0.5, 1e-4, "half-life position decay");
  approx(afterHalfLife.forkLift, 0.1, 1e-4, "half-life forkLift decay");
  approx(
    quatAngleBetween(afterHalfLife.rotation, quatFromScaledAxis({ x: 0, y: 0.2, z: 0 })),
    0,
    1e-3,
    "half-life rotation decay",
  );

  // Bounded Smoothstep reaches 0 at duration
  const bounded = CorrectionEase.smoothstep();
  approx(bounded.remaining(0, 0.5), 1.0, 1e-6);
  approx(bounded.remaining(0.5, 0.5), 0.0, 1e-6);

  // After sufficient time, VisualCorrection auto-removes once below tolerance
  for (let i = 1; i <= 30; i += 1) {
    pipeline.computeVisualPose("crate-1", {
      overstep: 1,
      sampleDeltaSecs: 1 / 60,
      dtSecs: 0.1,
      nowSecs: 0.2 + i * 0.1,
    });
  }
  assert.equal(pipeline.corrections.has("crate-1"), false);
});

test("RollbackController detects mismatch, snaps mid-replay checkpoints, replays deterministically, and never exceeds maxRollbackTicks", () => {
  const rc = new RollbackController({
    policy: { state: "check", input: "check", maxRollbackTicks: 20 },
  });

  // Simple 1D physics state: x += vx * dt
  let stateX = 0;
  let vx = 1;
  const dt = 0.1;
  const makeBodies = () =>
    new Map([
      [
        "crate-1",
        {
          position: { x: stateX, y: 0, z: 0 },
          rotation: quatIdentity(),
          linearVelocity: { x: vx, y: 0, z: 0 },
          angularVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
    ]);

  // Predict ticks 0..5 with vx = 1 -> x = 0, 0.1, 0.2, 0.3, 0.4, 0.5
  rc.recordPredictionTick(0, makeBodies(), { stateX, vx });
  for (let t = 1; t <= 5; t += 1) {
    stateX += vx * dt;
    rc.currentTick = t;
    rc.recordPredictionTick(t, makeBodies(), { stateX, vx });
  }

  // Confirmed checkpoint at tick 2 says another forklift bumped crate to x=0.5, vx=2!
  rc.recordConfirmedCheckpoint(
    2,
    new Map([
      [
        "crate-1",
        {
          position: { x: 0.5, y: 0, z: 0 },
          rotation: quatIdentity(),
          linearVelocity: { x: 2, y: 0, z: 0 },
          angularVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
    ]),
  );

  // Check within tolerance does not trigger rollback
  assert.equal(
    shouldRollbackBodyState(
      { position: { x: 0, y: 0, z: 0 }, rotation: quatIdentity(), linearVelocity: { x: 0, y: 0, z: 0 }, angularVelocity: { x: 0, y: 0, z: 0 } },
      { position: { x: 0.005, y: 0, z: 0 }, rotation: quatIdentity(), linearVelocity: { x: 0.05, y: 0, z: 0 }, angularVelocity: { x: 0, y: 0, z: 0 } },
      AVIAN_3D_ROLLBACK_TOLERANCES,
    ),
    false,
  );

  const decision = rc.checkRollback({
    currentTick: 5,
    confirmedTick: 2,
  });
  assert.equal(decision.rejected, false);
  assert.equal(decision.rollbackTick, 2);
  assert.equal(decision.delta, 3);

  let prevVisualSaved = false;
  let repairedPrev = null;
  let repairedCurr = null;
  const replayed = rc.executeRollback({
    rollbackTick: decision.rollbackTick,
    currentTick: 5,
    kind: decision.kind,
    savePreviousVisuals: () => {
      prevVisualSaved = true;
    },
    restoreWorldAtTick: (_tick, snap) => {
      stateX = snap.stateX;
      vx = snap.vx;
    },
    applyConfirmedAtTick: (_tick, confirmedMap) => {
      const c = confirmedMap.get("crate-1");
      if (c) {
        stateX = c.position.x;
        vx = c.linearVelocity.x;
      }
    },
    stepSimulationAtTick: () => {
      stateX += vx * dt;
    },
    captureBodies: makeBodies,
    captureWorldSnapshot: () => ({ stateX, vx }),
    repairFrameInterpolation: (_id, prev, curr) => {
      repairedPrev = prev;
      repairedCurr = curr;
    },
  });

  assert.equal(prevVisualSaved, true);
  assert.equal(replayed.replayedTicks, 3);
  // 0.5 + 3 * (2 * 0.1) = 1.1
  approx(stateX, 1.1, 1e-6, "replayed x at tick 5");
  approx(repairedPrev.position.x, 0.9, 1e-6, "FrameInterpolation prev repaired to tick 4");
  approx(repairedCurr.position.x, 1.1, 1e-6, "FrameInterpolation curr repaired to tick 5");

  // Guard: rollback beyond maxRollbackTicks is rejected
  rc.recordConfirmedCheckpoint(
    0,
    new Map([
      [
        "crate-1",
        {
          position: { x: 99, y: 0, z: 0 },
          rotation: quatIdentity(),
          linearVelocity: { x: 0, y: 0, z: 0 },
          angularVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
    ]),
  );
  rc.lastProcessedConfirmedTick = null;
  const tooOld = rc.checkRollback({ currentTick: 50, confirmedTick: 0 });
  assert.equal(tooOld.rejected, true);
  assert.equal(tooOld.reason, "exceeds_max_rollback_ticks");
});

test("VisualSmoothingPipeline commitRollbackCorrections isolates rollback error from normal forward motion and preserves targetLift/carrier in cloneBodyState", () => {
  const pipeline = new VisualSmoothingPipeline();
  const dt = 1 / 60;
  const tick10 = {
    position: { x: 0, y: 0, z: 1.0 },
    rotation: quatIdentity(),
    linearVelocity: { x: 0, y: 0, z: 6.0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    forkLift: 0.8,
    targetLift: 0.815,
    supportedByForkliftId: "forklift-1",
  };
  const tick11 = {
    position: { x: 0, y: 0, z: 1.1 },
    rotation: quatIdentity(),
    linearVelocity: { x: 0, y: 0, z: 6.0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    forkLift: 0.8,
    targetLift: 0.815,
    supportedByForkliftId: "forklift-1",
  };
  pipeline.recordFixedTick("fl", tick10);
  pipeline.recordFixedTick("fl", tick11);
  // Render previous frame at overstep 0.25 -> z = 1.025
  pipeline.computeVisualPose("fl", { overstep: 0.25, sampleDeltaSecs: dt, dtSecs: dt, nowSecs: 1.0 });

  // Rollback occurs with tiny 0.002m simulation delta at overstep 0.5,
  // followed by a new fixed step to tick 12 (z = 1.2).
  pipeline.savePreviousVisual("fl", tick11, { overstep: 0.5, sampleDeltaSecs: dt });
  const tick11Repaired = { ...tick11, position: { x: 0, y: 0, z: 1.102 } };
  pipeline.repairPostRollback("fl", tick10, tick11Repaired);
  pipeline.commitRollbackCorrections({ overstep: 0.5, sampleDeltaSecs: dt, nowSecs: 1.016 });

  // Because the true rollback delta was only 0.002m (< 0.01m tolerance), NO
  // artificial correction should be created from normal forward motion!
  assert.equal(pipeline.corrections.has("fl"), false);

  // Advance to tick 12 and verify pose does not freeze or lag behind.
  const tick12 = { ...tick11Repaired, position: { x: 0, y: 0, z: 1.202 } };
  pipeline.recordFixedTick("fl", tick12);
  const rendered = pipeline.computeVisualPose("fl", { overstep: 0.5, sampleDeltaSecs: dt, dtSecs: dt, nowSecs: 1.016 });
  approx(rendered.position.z, 1.152, 1e-3, "smooth forward motion without rollback lag");

  // Confirm RollbackController HistoryBuffer preserves targetLift & supportedByForkliftId.
  const rc = new RollbackController();
  rc.recordConfirmedCheckpoint(11, new Map([["fl", tick11]]));
  const stored = rc.confirmedHistory("fl").get(11);
  approx(stored.targetLift, 0.815, 1e-6, "targetLift preserved");
  assert.equal(stored.supportedByForkliftId, "forklift-1");
});
