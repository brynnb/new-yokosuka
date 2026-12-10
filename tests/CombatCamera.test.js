import assert from "node:assert/strict";
import test from "node:test";
import { CombatCamera } from "../src/CombatCamera.js";

function makeEncounter({
  player = { x: 0, y: 0, z: 0 },
  opponents = [{ id: "enemy", x: 0, y: 0, z: 2, defeated: false }],
  targetId = opponents[0].id,
  paired = false,
} = {}) {
  const entries = opponents.map((o) => ({
    id: o.id,
    actor: { position: () => ({ x: o.x, y: o.y || 0, z: o.z }) },
    combatant: { id: o.id, defeated: Boolean(o.defeated), action: null },
  }));
  return {
    active: true,
    controlsActive: true,
    playerActor: { position: () => ({ x: player.x, y: player.y || 0, z: player.z }) },
    player: {
      id: "ryo",
      targetId,
      action: paired ? { moveId: "overthrow", pairedTargetId: targetId } : null,
      reaction: null,
    },
    opponents: entries,
    get selectedEnemy() {
      return entries.find((e) => e.id === this.player.targetId) || entries[0];
    },
    get enemyActor() {
      return this.selectedEnemy.actor;
    },
    combat: {
      actionDefinition: (a) => (a && paired ? { synchronizedVictim: true } : null),
    },
  };
}

function makeController(overrides = {}) {
  return {
    cameraYaw: Math.PI,
    cameraPitch: 0.24,
    cameraDistance: 4,
    cameraResolvedDistance: 4,
    firstPerson: false,
    rightMouseDown: false,
    gamepadLookActive: false,
    touchLookPointerId: null,
    ...overrides,
  };
}

test("CombatCamera frames both fighters from a three-quarter side angle instead of directly behind Ryo", () => {
  const cam = new CombatCamera({ mode: "practice", reducedMotion: () => false });
  const controller = makeController({ cameraYaw: Math.PI });
  const encounter = makeEncounter({
    player: { x: 0, y: 0, z: 0 },
    opponents: [{ id: "enemy", x: 0, y: 0, z: 2 }],
  });

  let framing;
  for (let i = 0; i < 60; i++) {
    framing = cam.update(controller, encounter, 1 / 30);
  }
  // Focus sits between player (z=0) and opponent (z=2), weighted slightly toward Ryo.
  assert.ok(framing.target.z > 0.5 && framing.target.z < 1.2);
  // Camera yaw moves away from dead-behind (Math.PI) to a side angle.
  assert.ok(Math.abs(controller.cameraYaw - Math.PI) > 0.5);
});

test("CombatCamera pulls back for nearby crowds and punches in on paired throws and KOs", () => {
  const cam = new CombatCamera({ mode: "practice", reducedMotion: () => false });
  const controller = makeController();
  const solo = makeEncounter({
    opponents: [{ id: "a", x: 0, z: 1.8 }],
  });
  let soloFrame;
  for (let i = 0; i < 80; i++) soloFrame = cam.update(controller, solo, 1 / 30);

  const crowd = makeEncounter({
    opponents: [
      { id: "a", x: 0, z: 1.8 },
      { id: "b", x: -2.2, z: 1.5 },
      { id: "c", x: 2.5, z: 2.0 },
    ],
  });
  let crowdFrame;
  for (let i = 0; i < 80; i++) crowdFrame = cam.update(controller, crowd, 1 / 30);
  assert.ok(crowdFrame.distance > soloFrame.distance + 0.4, "crowd pulls camera back");

  const paired = makeEncounter({
    opponents: [{ id: "a", x: 0, z: 1.5 }],
    paired: true,
  });
  let pairedFrame;
  for (let i = 0; i < 80; i++) pairedFrame = cam.update(controller, paired, 1 / 30);
  assert.ok(pairedFrame.distance < soloFrame.distance - 0.3, "paired throw punches in");
  assert.ok(pairedFrame.pitch < soloFrame.pitch);
});

test("CombatCamera adds damped impact shake and respects prefers-reduced-motion", () => {
  let reduced = false;
  const cam = new CombatCamera({ mode: "practice", reducedMotion: () => reduced });
  const controller = makeController();
  const encounter = makeEncounter();

  cam.recordImpact({ type: "hit", heavy: true, defeated: true });
  const peak = cam.update(controller, encounter, 0.016);
  assert.ok(peak.shakeOffset);
  const peakMag = Math.hypot(peak.shakeOffset.x, peak.shakeOffset.y, peak.shakeOffset.z);
  assert.ok(peakMag > 0.01);

  reduced = true;
  const suppressed = cam.update(controller, encounter, 0.016);
  assert.equal(suppressed.shakeOffset, null);

  reduced = false;
  let settled;
  for (let i = 0; i < 30; i++) settled = cam.update(controller, encounter, 1 / 30);
  assert.equal(settled.shakeOffset, null, "shake trauma decays to zero");
});

test("CombatCamera preserves Story opening yaw and manual player orbit while smoothly flipping off obstructed walls", () => {
  const cam = new CombatCamera({ mode: "story", reducedMotion: () => false });
  const encounter = makeEncounter({
    player: { x: 0, z: 0 },
    opponents: [{ id: "a", x: 0, z: 2 }],
  });
  const controller = makeController({ cameraYaw: Math.PI + 0.35 });
  cam.syncFromOpeningPose(controller, encounter);

  // Manual orbit stays untouched on stationary updates.
  controller.cameraYaw += 0.4;
  const manualYaw = controller.cameraYaw;
  cam.update(controller, encounter, 1 / 30);
  assert.equal(controller.cameraYaw, manualYaw);

  // Severe wall clipping triggers a smooth flip to the clearer side.
  const practiceCam = new CombatCamera({ mode: "practice", reducedMotion: () => false });
  const c2 = makeController({ cameraYaw: Math.PI + 0.8, cameraResolvedDistance: 0.7 });
  practiceCam.update(c2, encounter, 1 / 30);
  const initialSide = practiceCam.sideSign;
  for (let i = 0; i < 20; i++) practiceCam.update(c2, encounter, 1 / 30);
  assert.equal(practiceCam.sideSign, -initialSide);
});
