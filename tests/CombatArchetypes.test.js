import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  COMBAT_ARCHETYPES,
  COMBAT_ARCHETYPE_MOVES,
  TacticalCombatAI,
  archetypePrebakeMoveIds,
  resolveCombatArchetype,
} from "../src/CombatArchetypes.js";
import {
  COMBAT_EVASIVE_ACTIONS,
  MARTIAL_ARTS_MOVES,
  createCombatant,
  startCombatMove,
} from "../src/MartialArtsCombat.js";
import { MotnLoader } from "../src/MotnLoader.js";

test("archetype catalog defines distinct fighting styles and tag resolutions", () => {
  const expectedIds = [
    "brawler",
    "kickboxer",
    "boxer",
    "bruiser",
    "karate",
    "delinquent",
    "enoki",
    "murasaki",
    "pedro",
    "satoshi",
    "charlie",
    "chai",
    "guizhang",
    "fuku",
  ];
  for (const id of expectedIds) {
    const archetype = COMBAT_ARCHETYPES[id];
    assert.ok(archetype, `missing archetype ${id}`);
    assert.ok(archetype.stance, `${id} needs a stance`);
    assert.ok(Object.keys(archetype.combos).length >= 2, `${id} needs at least 2 combo routes`);
    const prebake = archetypePrebakeMoveIds(archetype);
    assert.ok(prebake.length >= 3, `${id} should prebake its repertoire`);
    for (const moveId of prebake) {
      assert.ok(
        COMBAT_ARCHETYPE_MOVES[moveId]
          || COMBAT_EVASIVE_ACTIONS[moveId]
          || MARTIAL_ARTS_MOVES[moveId],
        `${id} references unknown combat action ${moveId}`,
      );
    }
  }

  assert.equal(resolveCombatArchetype({ tag: "CHAI" }).id, "chai");
  assert.equal(resolveCombatArchetype({ tag: "KISY" }).id, "guizhang");
  assert.equal(resolveCombatArchetype({ tag: "ENKI" }).id, "enoki");
  assert.equal(resolveCombatArchetype({ tag: "MRSK" }).id, "murasaki");
  assert.equal(resolveCombatArchetype({ tag: "PEDR" }).id, "pedro");
  assert.equal(resolveCombatArchetype({ tag: "STSI" }).id, "satoshi");
  assert.equal(resolveCombatArchetype({ tag: "CHRL" }).id, "charlie");
  assert.equal(resolveCombatArchetype({ tag: "FUKU" }).id, "fuku");
  assert.equal(resolveCombatArchetype({ id: "enemy" }).id, "chai");
  assert.equal(resolveCombatArchetype({ id: "partner-left" }).id, "brawler");
  assert.equal(resolveCombatArchetype({ id: "partner-center" }).id, "karate");
  assert.equal(resolveCombatArchetype({ id: "partner-right" }).id, "bruiser");
  // Generic thug tags rotate deterministically across distinct street styles.
  const styles = new Set([0, 1, 2, 3, 4].map((index) => (
    resolveCombatArchetype({ tag: `THG${index}`, index }).id
  )));
  assert.ok(styles.size >= 4);
});

test("TacticalCombatAI chains multi-hit combos, flanks when waiting, guards/evades reactively, and uses fair grabs", () => {
  // 1. Multi-hit combo execution: once a combo opener lands, follow-up steps fire in order.
  const karate = COMBAT_ARCHETYPES.karate;
  const rolls = [0.2, 0.2, 0.0, 0.1, 0.0]; // flankSign, aggression pass, pick opener 0, trigger combo, pick followup 0
  const ai = new TacticalCombatAI({ archetype: karate, random: () => rolls.shift() ?? 0.1 });
  ai.cooldown = 0;
  const enemy = createCombatant({ id: "thug", team: "enemy", z: 1.05, yaw: Math.PI });
  const ryo = createCombatant({ id: "ryo", team: "player", z: 0, yaw: 0 });
  const first = ai.decide(enemy, ryo, {});
  assert.equal(first.kind, "move");
  assert.equal(first.moveId, karate.openers[0]);
  // After cooldown ticks down, the queued combo follow-up fires next.
  ai.cooldown = 0;
  const second = ai.decide(enemy, ryo, {});
  assert.equal(second.kind, "move");
  assert.ok(
    karate.combos[first.moveId].includes(second.moveId),
    `expected combo follow-up after ${first.moveId}, got ${second.moveId}`,
  );

  // 2. Waiting attackers circle/flank rather than standing frozen.
  const flankerAi = new TacticalCombatAI({ archetype: COMBAT_ARCHETYPES.brawler, random: () => 0.2 });
  flankerAi.cooldown = 0;
  const flanker = createCombatant({ id: "flanker", team: "enemy", z: 1.65, yaw: Math.PI });
  const flankDecision = flankerAi.decide(flanker, ryo, { waitingTurn: true });
  assert.ok(
    flankDecision.kind === "strafeLeft" || flankDecision.kind === "strafeRight",
    `expected flank strafe, got ${flankDecision.kind}`,
  );

  // 3. Acrobatic bosses (Chai) evade incoming strikes reactively.
  const chaiAi = new TacticalCombatAI({ archetype: COMBAT_ARCHETYPES.chai, random: () => 0.05 });
  chaiAi.cooldown = 0;
  startCombatMove(ryo, MARTIAL_ARTS_MOVES.tigerKnuckle);
  const reaction = chaiAi.decide(enemy, ryo, { targetActiveMove: MARTIAL_ARTS_MOVES.tigerKnuckle });
  assert.equal(reaction.kind, "evade");
  assert.ok(COMBAT_ARCHETYPES.chai.evades.includes(reaction.evadeId));

  // 4. Defensive fighters (Enoki) guard reactively against incoming strikes.
  const guardRolls = [0.5, 0.99, 0.05]; // flankSign, skip evade roll, trigger guard roll
  const guardAi = new TacticalCombatAI({ archetype: COMBAT_ARCHETYPES.enoki, random: () => guardRolls.shift() ?? 0.05 });
  guardAi.cooldown = 0;
  const guardDecision = guardAi.decide(enemy, ryo, { targetActiveMove: MARTIAL_ARTS_MOVES.tigerKnuckle });
  assert.equal(guardDecision.kind, "guard");

  // 5. Bruisers use telegraphed grabs only when target is standing and vulnerable.
  const bruiserAi = new TacticalCombatAI({ archetype: COMBAT_ARCHETYPES.bruiser, random: () => 0.01 });
  bruiserAi.cooldown = 0;
  ryo.action = null;
  enemy.z = 0.9;
  const grabDecision = bruiserAi.decide(enemy, ryo, {});
  assert.equal(grabDecision.kind, "grab");
  assert.ok(COMBAT_ARCHETYPES.bruiser.grabs.includes(grabDecision.moveId));
  // Never initiate grabs against invulnerable or knocked-down targets.
  bruiserAi.cooldown = 0;
  ryo.invulnerability = 20;
  const safeDecision = bruiserAi.decide(enemy, ryo, {});
  assert.notEqual(safeDecision.kind, "grab");
});

test("archetype binary sequences exist and decode cleanly when local disc motion banks are present", () => {
  const root = path.resolve(process.cwd(), "motion");
  const bankFiles = {
    global: path.join(root, "MOTION.BIN"),
    battle: path.join(root, "M_FGT1.BIN"),
    chai: path.join(root, "M_FGT4.BIN"),
  };
  if (!fs.existsSync(bankFiles.global) || !fs.existsSync(bankFiles.battle)) {
    return;
  }
  const loaders = {};
  for (const [key, filepath] of Object.entries(bankFiles)) {
    if (!fs.existsSync(filepath)) continue;
    const raw = fs.readFileSync(filepath);
    loaders[key] = new MotnLoader(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  }
  const verify = (bank, name, context) => {
    const loader = loaders[bank];
    if (!loader) return;
    const seq = loader.getSequence(name);
    assert.ok(seq && seq.valid && seq.durationFrames > 0, `invalid sequence ${bank}:${name} (${context})`);
  };
  for (const arch of Object.values(COMBAT_ARCHETYPES)) {
    verify(arch.stanceBank, arch.stance, `${arch.id}.stance`);
    verify(arch.guardBank, arch.guard, `${arch.id}.guard`);
    for (const [dir, name] of Object.entries(arch.locomotion)) {
      verify(arch.locomotionBank, name, `${arch.id}.locomotion.${dir}`);
    }
  }
  for (const [id, move] of Object.entries(COMBAT_ARCHETYPE_MOVES)) {
    verify(move.bank || "battle", move.animation, `move.${id}`);
    if (move.victimAnimation) {
      verify(move.victimBank || "global", move.victimAnimation, `move.${id}.victim`);
    }
    if (move.escapeAttackerAnimation) {
      verify(move.escapeBank || "global", move.escapeAttackerAnimation, `move.${id}.escapeAttacker`);
    }
    if (move.escapeVictimAnimation) {
      verify(move.escapeBank || "global", move.escapeVictimAnimation, `move.${id}.escapeVictim`);
    }
  }
  for (const [id, evade] of Object.entries(COMBAT_EVASIVE_ACTIONS)) {
    verify(evade.bank || "global", evade.animation, `evade.${id}`);
  }
});
