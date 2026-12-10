import {
  COMBAT_EVASIVE_ACTIONS,
  COMBAT_TICKS_PER_SECOND,
  DEFAULT_GUARD_STABILITY,
  MARTIAL_ARTS_MOVES,
  MARTIAL_ARTS_STRINGS,
  MartialArtsCombat,
  MartialArtsEnemyAI,
  createCombatant,
  combatMoveAvailable,
  canAct,
  isGuarding,
  distanceAndFacing,
  opponentPosition,
  queueCombatCommand,
  resolveDominoCollision,
  resolveWallSlam,
  setCombatCommandOverride,
  startCombatEvade,
  startCombatMove,
  startEnemyGrabAcquisition,
} from "../../src/MartialArtsCombat.js";
import { COMBAT_ARCHETYPE_MOVES } from "../../src/CombatArchetypes.js";
import {
  positionAuthoredCombatPair,
} from "./CombatChoreography.js";
import { adjacentCombatTarget } from "../../src/CombatTargetSelection.js";

export const COMBAT_PRACTICE_PLAYER_MAX_HEALTH = 100;
export const RECOVERY_BUFFER_WINDOW_TICKS = 6;
export const COMBAT_HITSTOP_SECONDS = Object.freeze({
  guard: 0.045,
  light: 0.055,
  heavy: 0.095,
  ko: 0.135,
});

function selectHitImpactSound(event, move) {
  if (event.type === "guard-broken") return "guardHeavy";
  if (event.type === "guarded") {
    return (move?.knockdown || move?.category === "leg" || (event.damage || 0) >= 16)
      ? "guardHeavy"
      : "guard";
  }
  if (
    event.defeated
    || event.knockdown
    || move?.kind === "counter"
    || move?.kind === "throw"
    || (event.damage || 0) >= 18
  ) {
    return "hitHeavy";
  }
  return move?.category === "leg" ? "hitKick" : "hitLight";
}

function resolveImpactPosition(attackerActor, defenderActor, move, guarded) {
  const defenderBase = defenderActor?.position?.();
  if (
    !defenderBase
    || !Number.isFinite(defenderBase.x)
    || !Number.isFinite(defenderBase.z)
  ) {
    return null;
  }
  const baseY = Number.isFinite(defenderBase.y) ? defenderBase.y : 0;
  const attackerBase = attackerActor?.position?.();
  const moveCategory = move?.category || "hand";
  const bodyHeight = Number.isFinite(defenderActor.targetHeight) && defenderActor.targetHeight > 0
    ? Math.max(0.7, defenderActor.targetHeight * (moveCategory === "leg" ? 0.56 : 0.68))
    : (moveCategory === "leg" ? 0.95 : 1.18);
  const defenderBody = defenderActor?.contactPointFor?.({
    role: guarded ? "guard" : "body",
    moveCategory,
    towardPosition: attackerBase || null,
  }) || { x: defenderBase.x, y: baseY + bodyHeight, z: defenderBase.z };
  const attackLimb = attackerActor?.contactPointFor?.({
    role: "attack",
    moveCategory,
    towardPosition: defenderBody,
  });
  if (attackLimb) {
    // Blend toward the active limb while anchoring on the contact plane so
    // sparks sit visibly right at the fist/foot or raised guard forearm.
    const limbWeight = guarded ? 0.45 : 0.65;
    return {
      x: defenderBody.x + (attackLimb.x - defenderBody.x) * limbWeight,
      y: defenderBody.y + (attackLimb.y - defenderBody.y) * limbWeight,
      z: defenderBody.z + (attackLimb.z - defenderBody.z) * limbWeight,
    };
  }
  // Geometric front-surface fallback when bone matrices are unavailable.
  if (attackerBase && Number.isFinite(attackerBase.x) && Number.isFinite(attackerBase.z)) {
    const dx = attackerBase.x - defenderBase.x;
    const dz = attackerBase.z - defenderBase.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-4) {
      const surfaceOffset = Math.min(0.35, dist * 0.4);
      return {
        x: defenderBase.x + (dx / dist) * surfaceOffset,
        y: baseY + bodyHeight,
        z: defenderBase.z + (dz / dist) * surfaceOffset,
      };
    }
  }
  return { x: defenderBase.x, y: baseY + bodyHeight, z: defenderBase.z };
}

function selectReactionKey(event, move, attacker, defender, reactionSequences) {
  if (event.defeated) return "defeated";
  if (event.type === "guard-broken") {
    return reactionSequences.guardBreak
      ? "guardBreak"
      : (reactionSequences.hitHeavy ? "hitHeavy" : "hit");
  }
  if (event.knockdown) return "knockdown";
  if (event.type === "guarded") {
    if ((move?.knockdown || move?.category === "leg") && reactionSequences.guardHeavy) {
      return "guardHeavy";
    }
    return "guard";
  }
  if (attacker && defender) {
    const sector = opponentPosition(attacker, defender);
    if (sector === "back" && reactionSequences.hitBack) return "hitBack";
    if (sector === "side") {
      const dx = attacker.x - defender.x;
      const dz = attacker.z - defender.z;
      const rightX = Math.cos(defender.yaw);
      const rightZ = -Math.sin(defender.yaw);
      const sideKey = dx * rightX + dz * rightZ >= 0 ? "hitRight" : "hitLeft";
      if (reactionSequences[sideKey]) return sideKey;
    }
  }
  if ((event.damage || 0) >= 16 && reactionSequences.hitHeavy) return "hitHeavy";
  if (move?.category === "leg" && reactionSequences.hitTop) return "hitTop";
  return "hit";
}

function remainingRecoveryTicks(combatant) {
  if (!combatant?.reaction || combatant.defeated) return 0;
  return Math.max(
    combatant.guardStun || 0,
    combatant.hitStun || 0,
    Number.isFinite(combatant.knockdown) ? combatant.knockdown : 0,
  );
}

function syncCombatant(combatant, actor) {
  const position = actor.position();
  combatant.x = position.x;
  combatant.z = position.z;
  combatant.yaw = actor.yaw();
}

function containsAttackCommand(commands) {
  return commands.some((command) => (
    command === "hand"
    || command === "leg"
    || command === "throw"
  ));
}

function alignSynchronizedPair(actor, defender, choreographyId, anchor) {
  const authored = positionAuthoredCombatPair(
    actor,
    defender,
    choreographyId,
    { anchor },
  );
  if (authored) return authored;
  const sharedOrigin = (
    actor.activeOneShotRootMotionKind?.() === "pose"
    && defender.activeOneShotRootMotionKind?.() === "pose"
  );
  defender.alignPairedTo?.(actor, {
    distance: sharedOrigin ? 0 : null,
  });
  actor.setSharedPair?.(sharedOrigin);
  defender.setSharedPair?.(sharedOrigin);
  return { sharedOrigin };
}

export class CombatEncounterRuntime {
  constructor({
    input,
    playerActor,
    enemyActor,
    enemies = null,
    projectTargets = () => [],
    onStateChanged = () => {},
    moves = MARTIAL_ARTS_MOVES,
    extraMoves = COMBAT_ARCHETYPE_MOVES,
    enemyAI = new MartialArtsEnemyAI(),
    sounds = null,
    effects = null,
    reactionSequences = {},
    reactionBanks = {},
    hitstopEnabled = false,
    onImpact = null,
    onProficiencyChanged = null,
    playerOptions = {},
    autoRematch = true,
    allowControlExit = true,
    preservePlacement = false,
    waitForFirstAttack = true,
    maxAttackers = Infinity,
  }) {
    this.input = input;
    this.playerActor = playerActor;
    this.onStateChanged = onStateChanged;
    this.moves = moves;
    this.projectTargets = projectTargets;
    this.sounds = sounds;
    this.effects = effects;
    this.reactionSequences = reactionSequences;
    this.reactionBanks = reactionBanks;
    this.hitstopEnabled = Boolean(hitstopEnabled);
    this.onImpact = onImpact;
    this.onProficiencyChanged = onProficiencyChanged;
    Object.assign(this, { autoRematch, allowControlExit, preservePlacement, waitForFirstAttack, maxAttackers });
    this.combat = new MartialArtsCombat({ moves, extraMoves });
    this.player = this.combat.add(createCombatant({
      id: "ryo",
      team: "player",
      maxHealth: COMBAT_PRACTICE_PLAYER_MAX_HEALTH,
      // Existing combat balance uses expert variants (>0x37). Move ownership
      // is separate: Story supplies its earned repertoire via playerOptions.
      proficiency: 100,
      ...playerOptions,
    }));
    this.playerMoves = this.player.allowedMoveIds === null ? moves : Object.freeze(
      Object.fromEntries(Object.entries(moves).filter(([, move]) => combatMoveAvailable(this.player, move))),
    );
    this.enemies = (enemies || [{ id: "enemy", name: "Chai", actor: enemyActor, ai: enemyAI }])
      .map(entry => ({ ...entry, combatant: this.combat.add(createCombatant({
        id: entry.id, team: entry.team || "enemy", ...entry.combatOptions,
      })) }));
    if (!this.opponents.length) throw new Error("Combat encounter needs an opponent");
    this.actors = new Map([
      [this.player.id, playerActor],
      ...this.enemies.map(entry => [entry.id, entry.actor]),
    ]);
    this.player.targetId = this.opponents[0].id;
    this.active = false;
    this.aiAccumulator = 0;
    this.enemyOffenseUnlocked = false;
    this.lastEvents = [];
    this.commandResult = null;
    this.commandResultSeconds = 0;
    this.controlsActive = false;
    this.controlsExitRequested = false;
    this.hitstopRemaining = 0;
    this.bufferedRecoveryCommands = [];
    for (const entry of this.enemies) entry.actor.setEnabled(false);
  }

  get hitstopActive() {
    return this.hitstopRemaining > 0;
  }

  get selectedEnemy() {
    return this.opponents.find(entry => entry.id === this.player.targetId) || this.opponents[0];
  }
  get enemy() { return this.selectedEnemy.combatant; }
  get enemyActor() { return this.selectedEnemy.actor; }
  get opponents() { return this.enemies.filter(entry => entry.combatant.team !== this.player.team); }
  get enemiesDefeated() { return this.opponents.every(entry => entry.combatant.defeated); }
  get enemiesBusy() {
    // Defeat poses intentionally persist; a fallen partner must not prevent X
    // from leaving combat while the remaining partners are still alive.
    return this.enemies.some(({ combatant }) => !combatant.defeated && (combatant.action || combatant.reaction));
  }

  acquireTarget() {
    if (this.player.targetId && !this.enemy.defeated) return false;
    const next = this.combat.nearestOpponent(this.player)?.id || null;
    const changed = next !== this.player.targetId;
    this.player.targetId = next;
    return changed;
  }

  changeTarget(direction) {
    if (!this.active || !this.controlsActive || this.player.defeated) return false;
    const next = adjacentCombatTarget(this.projectTargets(this.opponents), this.player.targetId, direction);
    if (next === this.player.targetId) return false;
    this.player.targetId = next;
    this.onStateChanged(this.snapshot());
    return true;
  }

  resetCombatants() {
    this.sounds?.reset();
    this.combat.accumulator = 0;
    this.aiAccumulator = 0;
    this.hitstopRemaining = 0;
    this.bufferedRecoveryCommands.length = 0;
    this.commandResult = null;
    this.commandResultSeconds = 0;
    // Let the player establish the first exchange. Without this gate Chai's
    // AI starts ticking as soon as the arena finishes loading, so his hit
    // reaction can replace Ryo's first move animation before it is visible.
    this.enemyOffenseUnlocked = !this.waitForFirstAttack;
    for (const entry of this.enemies) {
      if (entry.ai) entry.ai.cooldown = COMBAT_TICKS_PER_SECOND;
    }
    for (const combatant of this.combat.combatants.values()) {
      combatant.health = combatant.maxHealth;
      combatant.action = null;
      combatant.reaction = null;
      combatant.guardHeld = false;
      combatant.guardStun = 0;
      combatant.guardStability = combatant.maxGuardStability || DEFAULT_GUARD_STABILITY;
      combatant.guardBreakCooldown = 0;
      combatant.hitStun = 0;
      combatant.knockdown = 0;
      combatant.invulnerability = 0;
      combatant.throwEscapeTicks = 0;
      combatant.crouchWindowTicks = 0;
      combatant.evadeCooldownTicks = 0;
      combatant.knockbackVx = 0;
      combatant.knockbackVz = 0;
      combatant.knockbackTicks = 0;
      combatant.knockbackAttackerId = null;
      combatant.wallSlammed = false;
      combatant.dominoImmunityTicks = 0;
      combatant.commandQueue.length = 0;
      combatant.commandIdleTicks = 0;
      combatant.stringCommands.length = 0;
      combatant.activeStringId = null;
      combatant.activeFollowupId = null;
      combatant.defeated = false;
    }
    // Defeat and knockdown clips deliberately hold their final frame. Clear
    // that render-side state as well as the simulation state so a fresh bout
    // cannot leave either fighter frozen in the previous round's pose.
    this.playerActor.releaseReaction?.();
    for (const entry of this.enemies) {
      entry.actor.releaseReaction?.();
      if (this.preservePlacement) {
        // Story authoring owns world placement, not the practice formation.
      } else if (entry.placement) {
        entry.actor.placeAtOffset(this.playerActor, entry.placement);
      } else if (entry.actor.placeBeside) {
        entry.actor.placeBeside(this.playerActor, 2);
      } else {
        entry.actor.placeRelativeTo(this.playerActor, 2);
      }
      syncCombatant(entry.combatant, entry.actor);
    }
    syncCombatant(this.player, this.playerActor);
    this.player.targetId = this.combat.nearestOpponent(this.player)?.id || null;
  }

  setActive(active) {
    const next = Boolean(active);
    if (next === this.active) return false;
    this.input.discardCommands?.();
    this.input.consumeCommands();
    this.input.consumeControlsToggle?.();
    this.input.consumeTargetChanges?.();
    this.active = next;
    this.controlsActive = next;
    this.controlsExitRequested = false;
    for (const entry of this.enemies) entry.actor.setEnabled(next);
    if (next) this.resetCombatants();
    else {
      this.sounds?.reset();
      this.effects?.clearScope?.("combat");
    }
    this.player.guardHeld = false;
    for (const entry of this.enemies) entry.combatant.guardHeld = false;
    this.onStateChanged(this.snapshot());
    return true;
  }

  setControlsActive(active) {
    const next = Boolean(active);
    if (!this.active || next === this.controlsActive) return false;
    this.input.discardCommands?.();
    this.input.consumeCommands();
    this.controlsActive = next;
    this.controlsExitRequested = false;
    this.player.guardHeld = false;
    for (const entry of this.enemies) entry.combatant.guardHeld = false;
    this.onStateChanged(this.snapshot());
    return true;
  }

  toggle() {
    return this.setActive(!this.active);
  }

  snapshot() {
    const commandFeedback = this.playerCommandFeedback();
    return {
      active: this.active,
      controlsActive: this.controlsActive,
      targetId: this.player.targetId,
      targetName: this.player.targetId ? this.selectedEnemy.name : "All defeated",
      opponentsRemaining: this.opponents.filter(entry => !entry.combatant.defeated).length,
      playerHealth: this.player.health,
      playerMaxHealth: this.player.maxHealth,
      enemyHealth: this.enemy.health,
      enemyMaxHealth: this.enemy.maxHealth,
      playerGuarding: isGuarding(this.player),
      enemyGuarding: isGuarding(this.enemy),
      playerGuardStability: this.player.guardStability ?? DEFAULT_GUARD_STABILITY,
      playerMaxGuardStability: this.player.maxGuardStability ?? DEFAULT_GUARD_STABILITY,
      playerGuardBroken: (this.player.guardBreakCooldown || 0) > 0,
      playerThrowEscapeActive: Boolean(
        this.player.reaction?.kind === "paired"
        && (this.player.throwEscapeTicks || 0) > 0,
      ),
      playerMoveProficiency: { ...(this.player.moveProficiency || {}) },
      enemyArchetypeLabel: this.selectedEnemy?.archetypeLabel || this.selectedEnemy?.archetype?.label || null,
      playerDefeated: this.player.defeated,
      enemyDefeated: this.enemy.defeated,
      playerMoveId: this.player.action?.moveId || null,
      playerActionLabel: this.combat.actionDefinition(
        this.player.action,
      )?.label || null,
      playerInputTokens: commandFeedback.tokens,
      playerResolvedMoveLabel: commandFeedback.moveLabel,
      playerCommandLocked: commandFeedback.locked,
      playerCommandConnected: commandFeedback.connected,
      playerCommandMissed: commandFeedback.missed,
      playerCommandDamage: commandFeedback.damage,
      enemyMoveId: this.enemy.action?.moveId || null,
      playerOpponentPosition: opponentPosition(this.player, this.enemy),
      playerMovementLocked: this.playerMovementLocked,
    };
  }

  validQueuedPlayerCommands() {
    const definitions = [
      ...Object.values(this.moves).map((move) => move.input || []),
      ...MARTIAL_ARTS_STRINGS.map((string) => string.input),
    ];
    const accepted = [];
    for (const command of this.player.commandQueue) {
      const candidate = [...accepted, command];
      if (!definitions.some((input) => (
        candidate.length <= input.length
        && candidate.every((token, index) => token === input[index])
      ))) {
        break;
      }
      accepted.push(command);
    }
    return accepted;
  }

  playerCommandFeedback() {
    const action = this.player.action;
    const actionMove = this.combat.actionDefinition(action);
    const pendingThrowMove = action?.acquisitionStage
      ? this.moves[action.pendingThrowMoveId]
      : null;
    // Grab/Long Grab are range-check animations shared by every throw. The
    // pending throw ID is already the command that the player resolved, so
    // keep its real input and name visible instead of exposing the internal
    // acquisition-stage label.
    if (pendingThrowMove) {
      return {
        tokens: [...(
          pendingThrowMove.nativeInput
          || pendingThrowMove.input
          || []
        )],
        moveLabel: pendingThrowMove.label,
        locked: true,
        connected: false,
        missed: false,
        damage: null,
      };
    }
    if (this.commandResult) return { ...this.commandResult };
    let tokens;
    if (this.player.stringCommands.length > 0) {
      // stringCommands contains only tokens accepted by the native string
      // matcher. An incompatible queued key belongs to a later action and
      // must not visually corrupt the current combination.
      tokens = [...this.player.stringCommands];
    } else if (actionMove && !action?.stringStage) {
      tokens = [...(actionMove.nativeInput || actionMove.input || [])];
    } else {
      tokens = this.validQueuedPlayerCommands();
    }
    const matchingStrings = this.player.stringCommands.length > 0
      ? MARTIAL_ARTS_STRINGS.filter(
        (definition) => (
          this.player.stringCommands.length <= definition.input.length
          && this.player.stringCommands.every(
            (command, index) => (
              command === definition.input[index]
            ),
          )
        ),
      )
      : [];
    const completedString = matchingStrings.find(
      (definition) => (
        definition.input.length === this.player.stringCommands.length
      ),
    );
    const stringWindowOpen = Boolean(
      action
      && actionMove
      && action.tick <= actionMove.startup + actionMove.active + 3
    );
    const canExtendString = Boolean(
      stringWindowOpen
      && matchingStrings.some(
        (definition) => (
          definition.input.length > this.player.stringCommands.length
        ),
      )
    );
    const locked = Boolean(actionMove && !canExtendString);
    const missed = Boolean(
      action
      && actionMove
      && action.tick >= actionMove.startup + actionMove.active
      && action.connected?.size === 0
    );
    const connected = Boolean(action?.connected?.size > 0);
    return {
      tokens,
      moveLabel: completedString?.label || (
        actionMove && (!action?.stringStage || locked)
          ? actionMove.label
          : null
      ),
      locked,
      connected,
      missed,
      damage: connected && Number.isFinite(action?.damageDealt)
        ? action.damageDealt
        : null,
    };
  }

  playerTargetYaw() {
    if (!this.player.targetId) return null;
    const player = this.playerActor.position();
    const actor = this.actors.get(this.player.action?.lockedTargetId) || this.enemyActor;
    const enemy = actor.position();
    return Math.atan2(enemy.x - player.x, enemy.z - player.z);
  }

  get playerMovementLocked() {
    return Boolean(
      this.active
      && this.controlsActive
      && (
        this.player.action
        || this.player.reaction
        || this.player.defeated
      )
    );
  }

  selectPlayerMove(moveId) {
    return setCombatCommandOverride(this.player, moveId, this.moves);
  }

  performPlayerMove(moveId) {
    const move = this.moves[moveId];
    if (
      !combatMoveAvailable(this.player, move)
      || !this.active
      || !this.controlsActive
      || this.player.defeated
    ) {
      return false;
    }
    syncCombatant(this.player, this.playerActor);
    syncCombatant(this.enemy, this.enemyActor);
    if (
      move.positionCondition
      && move.positionCondition !== opponentPosition(this.player, this.enemy)
    ) {
      return false;
    }
    setCombatCommandOverride(this.player, moveId, this.moves);
    for (const command of move.input) {
      queueCombatCommand(this.player, command);
    }
    this.commandResult = null;
    this.commandResultSeconds = 0;
    this.onStateChanged(this.snapshot());
    return true;
  }

  performPlayerString(stringId) {
    const definition = MARTIAL_ARTS_STRINGS.find(
      (candidate) => candidate.id === stringId,
    );
    if (
      !definition
      || !this.active
      || !this.controlsActive
      || this.player.defeated
    ) {
      return false;
    }
    for (const command of definition.input) {
      queueCombatCommand(this.player, command);
    }
    this.commandResult = null;
    this.commandResultSeconds = 0;
    this.onStateChanged(this.snapshot());
    return true;
  }

  executeEnemyDecision(decision, entry = this.selectedEnemy, target = this.player) {
    const { combatant: enemy, actor: enemyActor } = entry;
    const targetActor = this.actors.get(target.id);
    enemy.guardHeld = decision.kind === "guard";
    if (Number.isFinite(decision.turnYaw)) {
      enemyActor.setYaw(decision.turnYaw);
    }
    if (decision.kind === "approach") {
      entry.movementState = "combatAdvance";
      enemyActor.moveFacing(decision.distance * (entry.speedScale ?? 1));
    } else if (decision.kind === "retreat") {
      entry.movementState = "combatRetreat";
      enemyActor.moveFacing(-decision.distance * (entry.speedScale ?? 1));
    } else if (decision.kind === "strafeLeft") {
      entry.movementState = "combatStrafeLeft";
      enemyActor.strafe?.(-decision.distance * (entry.speedScale ?? 1));
    } else if (decision.kind === "strafeRight") {
      entry.movementState = "combatStrafeRight";
      enemyActor.strafe?.(decision.distance * (entry.speedScale ?? 1));
    } else if (decision.kind === "evade") {
      const evadeEvent = startCombatEvade(enemy, decision.evadeId);
      if (evadeEvent) this.processEvent(evadeEvent);
    } else if (decision.kind === "grab") {
      const move = this.moves[decision.moveId] || this.combat.extraMoves[decision.moveId];
      const grabEvent = startEnemyGrabAcquisition(enemy, move, target);
      if (grabEvent) this.processEvent(grabEvent);
    } else if (decision.kind === "move") {
      const move = this.moves[decision.moveId] || this.combat.extraMoves[decision.moveId];
      if (startCombatMove(enemy, move, {
        lockedTargetId: target.id,
        defender: target,
        enemyVariant: true,
      })) {
        const pairAnchor = enemyActor.combatVisualPosition?.()
          || enemyActor.position();
        enemyActor.playMove(decision.moveId, {
          holdLastFrame: Boolean(move?.synchronizedVictim),
        });
        this.sounds?.start(enemy.id, {
          bank: move?.bank === "global" ? "global" : "battle",
          sequence: move?.enemyAnimation || move?.animation,
        });
        if (move?.synchronizedVictim) {
          // Establish the common authored yaw before a traveling receiver
          // captures its world-space root-motion origin.
          targetActor.alignPairedTo?.(enemyActor);
          const playVictim = (
            targetActor.playOpponentMoveVictim
            || targetActor.playMoveVictim
          );
          playVictim?.call(targetActor, decision.moveId, {
            highProficiency: enemy.action.highProficiency,
            holdLastFrame: true,
          });
          this.sounds?.start(target.id, {
            bank: move?.enemyVictimAnimation ? (move?.bank === "global" ? "global" : "battle") : "global",
            sequence: move?.enemyVictimAnimation || move?.victimAnimation,
          });
          alignSynchronizedPair(
            enemyActor,
            targetActor,
            decision.moveId,
            pairAnchor,
          );
        }
      }
    }
  }

  processEvent(event) {
    if (event.type === "followup-stage-started") {
      const actor = this.actors.get(event.combatantId);
      const defender = this.actors.get(event.defenderId);
      const stage = this.combat.followupStages[event.followupId];
      const pairAnchor = actor.combatVisualPosition?.() || actor.position();
      actor.playFollowupStage?.(event.followupId, {
        blendSeconds: 2 / COMBAT_TICKS_PER_SECOND,
        holdLastFrame: Boolean(stage?.synchronizedVictim),
      });
      this.sounds?.start(event.combatantId, {
        bank: "global",
        sequence: stage?.animation,
      });
      if (stage?.victimAnimation && event.defenderId) {
        defender.alignPairedTo?.(actor);
        defender.playFollowupVictim?.(event.followupId, {
          blendSeconds: 2 / COMBAT_TICKS_PER_SECOND,
          holdLastFrame: true,
        });
        this.sounds?.start(event.defenderId, {
          bank: "global",
          sequence: stage.victimAnimation,
        });
        alignSynchronizedPair(
          actor,
          defender,
          event.followupId,
          pairAnchor,
        );
      }
      return;
    }
    if (event.type === "evade-started") {
      const actor = this.actors.get(event.combatantId);
      actor?.playEvade?.(event.evadeId, {
        blendSeconds: 2 / COMBAT_TICKS_PER_SECOND,
      });
      const base = actor?.position?.();
      if (this.effects && base && Number.isFinite(base.x)) {
        this.effects.spawnKnockdownDust?.(
          { x: base.x, y: (base.y || 0) + 0.04, z: base.z },
          { scope: "combat", scale: 0.65 },
        );
      }
      return;
    }
    if (event.type === "throw-acquisition-started") {
      const actor = this.actors.get(event.combatantId);
      if (event.enemyGrab) {
        actor?.playMove?.(event.stageId, {
          blendSeconds: 2 / COMBAT_TICKS_PER_SECOND,
        });
      } else {
        actor.playFollowupStage?.(event.stageId, {
          blendSeconds: 2 / COMBAT_TICKS_PER_SECOND,
        });
      }
      const stage = this.combat.followupStages[event.stageId]
        || this.combat.actionDefinition({ moveId: event.stageId });
      this.sounds?.start(event.combatantId, {
        bank: "global",
        sequence: stage?.animation,
      });
      return;
    }
    if (event.type === "string-stage-started") {
      const actor = this.actors.get(event.combatantId);
      actor.playStringStage?.(event.stageId, {
        blendSeconds: 2 / COMBAT_TICKS_PER_SECOND,
      });
      this.sounds?.start(event.combatantId, {
        bank: "global",
        sequence: this.combat.stringStages[event.stageId]?.animation,
      });
      return;
    }
    if (event.type === "move-started") {
      const actor = this.actors.get(event.combatantId);
      const combatant = this.combat.combatants.get(event.combatantId);
      const move = this.combat.actionDefinition({ moveId: event.moveId });
      const pairAnchor = actor.combatVisualPosition?.() || actor.position();
      actor.playMove(event.moveId, {
        highProficiency: event.highProficiency,
        holdLastFrame: Boolean(move?.synchronizedVictim),
      });
      if (move?.synchronizedVictim && event.defenderId && combatant?.action?.enemyVariant) {
        const defender = this.actors.get(event.defenderId);
        defender?.alignPairedTo?.(actor);
        const playVictim = defender?.playOpponentMoveVictim || defender?.playMoveVictim;
        playVictim?.call(defender, event.moveId, {
          highProficiency: event.highProficiency,
          holdLastFrame: true,
        });
        this.sounds?.start(event.defenderId, {
          bank: move?.enemyVictimAnimation ? (move?.bank === "global" ? "global" : "battle") : "global",
          sequence: move?.enemyVictimAnimation || move?.victimAnimation,
        });
        alignSynchronizedPair(actor, defender, event.moveId, pairAnchor);
        return;
      }
      const actorIsPlayer = event.combatantId === this.player.id;
      this.sounds?.start(event.combatantId, {
        bank: actorIsPlayer ? "global" : "battle",
        sequence: actorIsPlayer
          ? (
            event.highProficiency && move?.highProficiencyAnimation
              ? move.highProficiencyAnimation
              : move?.animation
          )
          : move?.enemyAnimation || move?.animation,
      });
      if (
        move?.synchronizedVictim
        && event.defenderId
      ) {
        const defender = this.actors.get(event.defenderId);
        // Actor and victim MOTN clips are authored in one shared orientation.
        // Leaving the victim facing the attacker reverses its extracted root
        // trajectory and makes a shoulder throw travel away from the actor.
        defender.alignPairedTo?.(actor);
        defender.playMoveVictim?.(event.moveId, {
          highProficiency: event.highProficiency,
          holdLastFrame: true,
        });
        this.sounds?.start(event.defenderId, {
          bank: "global",
          sequence: (
            event.highProficiency && move.highProficiencyVictimAnimation
              ? move.highProficiencyVictimAnimation
              : move.victimAnimation
          ),
        });
        alignSynchronizedPair(
          actor,
          defender,
          event.moveId,
          pairAnchor,
        );
      }
      return;
    }
    if (event.type === "repositioned") {
      const attacker = this.actors.get(event.attackerId);
      attacker.setCombatPosition?.(event.x, event.z, event.yaw);
      return;
    }
    if (event.type === "move-ended") {
      this.sounds?.stop(event.combatantId);
      const move = this.combat.actionDefinition({ moveId: event.moveId });
      if (
        move?.synchronizedVictim
        && event.defenderId
        && !event.continued
      ) {
        const actor = this.actors.get(event.combatantId);
        const defender = this.actors.get(event.defenderId);
        const sharedOrigin = (
          actor.activeOneShotRootMotionKind?.() === "pose"
          && defender.activeOneShotRootMotionKind?.() === "pose"
        );
        let transferredFacing = false;
        if (!sharedOrigin) {
          const source = actor.position();
          const target = defender.position();
          const deltaX = target.x - source.x;
          const deltaZ = target.z - source.z;
          // Traveling paired clips hand their final world direction back to
          // stance. A shared pose-root pair has coincident world roots, so its
          // authored yaw remains authoritative instead.
          if (Math.hypot(deltaX, deltaZ) > 1e-6) {
            actor.setYaw(Math.atan2(deltaX, deltaZ));
            transferredFacing = true;
          }
        }
        // A held actor clip owns the pair through its complete authored
        // lifetime. Shared pose-root pairs bake the actor's final local root
        // offset into world space as this one-shot is released.
        if (!actor.releasePaired?.({
          atomic: transferredFacing,
        })) {
          actor.releaseReaction?.();
        }
      }
      return;
    }
    if (event.type === "get-up-started") {
      const actor = this.actors.get(event.combatantId);
      if (this.reactionSequences.getUp) {
        actor?.playReaction?.("getUp", event);
        this.sounds?.start(event.combatantId, {
          bank: this.reactionBanks.getUp || "global",
          sequence: this.reactionSequences.getUp,
        });
      }
      return;
    }
    if (event.type === "recovered") {
      const actor = this.actors.get(event.combatantId);
      if (!actor.releasePaired?.()) actor.releaseReaction?.();
      this.sounds?.stop(event.combatantId);
      return;
    }
    if (event.type === "throw-acquisition-failed") {
      const actor = this.actors.get(event.combatantId);
      const move = this.moves[event.moveId] || this.combat.extraMoves[event.moveId];
      if (this.reactionSequences.missedThrow) {
        actor?.playReaction?.("missedThrow", event);
      }
      if (event.combatantId === this.player.id && move) {
        this.commandResult = {
          tokens: [...(move.nativeInput || move.input || [])],
          moveLabel: move.label,
          locked: true,
          connected: false,
          missed: true,
          damage: null,
        };
        this.commandResultSeconds = 0.35;
      }
      return;
    }
    if (event.type === "throw-escaped") {
      const attacker = this.actors.get(event.attackerId);
      const defender = this.actors.get(event.defenderId);
      attacker?.releasePaired?.();
      defender?.releasePaired?.();
      attacker?.playThrowEscape?.(event.moveId, "attacker", {
        blendSeconds: 2 / COMBAT_TICKS_PER_SECOND,
      });
      defender?.playThrowEscape?.(event.moveId, "defender", {
        blendSeconds: 2 / COMBAT_TICKS_PER_SECOND,
      });
      const pos = resolveImpactPosition(attacker, defender, null, true);
      if (this.effects && pos) {
        this.effects.spawnGuardSpark?.(pos, { scope: "combat", scale: 1.2 });
      }
      this.sounds?.playImpact?.("guard", { volumeScale: 1.1 });
      this.onImpact?.({
        type: "guarded",
        attackerId: event.attackerId,
        defenderId: event.defenderId,
        moveId: event.moveId,
        heavy: true,
        counter: true,
        damage: 0,
        position: pos,
      });
      if (event.defenderId === this.player.id) {
        this.commandResult = {
          tokens: ["throw"],
          moveLabel: "Throw Escape!",
          locked: true,
          connected: true,
          missed: false,
          damage: null,
        };
        this.commandResultSeconds = 0.7;
      }
      return;
    }
    if (event.type === "wall-slam") {
      const actor = this.actors.get(event.combatantId);
      const pos = actor?.position?.();
      if (this.effects && pos) {
        const contact = { x: pos.x, y: (pos.y || 0) + 0.9, z: pos.z };
        this.effects.spawnImpactSpark?.(contact, { scope: "combat", scale: 1.25, intensity: 1.3 });
        this.effects.spawnKnockdownDust?.(
          { x: pos.x, y: (pos.y || 0) + 0.15, z: pos.z },
          { scope: "combat", scale: 1.25 },
        );
      }
      this.sounds?.playImpact?.("knockdown", { volumeScale: 1.15 });
      this.onImpact?.({
        type: "hit",
        attackerId: event.attackerId,
        defenderId: event.combatantId,
        moveId: "wallSlam",
        heavy: true,
        knockdown: true,
        defeated: Boolean(event.defeated),
        damage: event.damage || 0,
        position: pos,
      });
      if (event.defeated) {
        actor?.playReaction?.("defeated", event);
      } else if (this.reactionSequences.hitHeavy) {
        actor?.playReaction?.("hitHeavy", event);
      }
      return;
    }
    if (event.type === "domino-impact") {
      const defender = this.actors.get(event.defenderId);
      const pos = defender?.position?.();
      if (this.effects && pos) {
        this.effects.spawnImpactSpark?.(
          { x: event.x, y: (pos.y || 0) + 0.9, z: event.z },
          { scope: "combat", scale: 1.15 },
        );
        this.effects.spawnKnockdownDust?.(
          { x: pos.x, y: (pos.y || 0) + 0.08, z: pos.z },
          { scope: "combat", scale: 1.1 },
        );
      }
      this.sounds?.playImpact?.(event.knockdown ? "knockdown" : "hitHeavy", { volumeScale: 1.05 });
      this.onImpact?.({
        type: "hit",
        attackerId: event.attackerId,
        defenderId: event.defenderId,
        moveId: "domino",
        heavy: true,
        knockdown: Boolean(event.knockdown),
        defeated: Boolean(event.defeated),
        damage: event.damage || 0,
        position: pos,
      });
      const reaction = event.defeated
        ? "defeated"
        : event.knockdown
          ? "knockdown"
          : (this.reactionSequences.hitHeavy ? "hitHeavy" : "hit");
      defender?.playReaction?.(reaction, event);
      return;
    }
    if (event.type === "proficiency-gained") {
      if (event.combatantId === this.player.id) {
        this.onProficiencyChanged?.({ ...(this.player.moveProficiency || {}) }, event);
        if (event.tierUp) {
          const move = this.moves[event.moveId];
          if (move) {
            this.commandResult = {
              tokens: [...(move.nativeInput || move.input || [])],
              moveLabel: `${move.label} (${event.tier.toUpperCase()})`,
              locked: true,
              connected: true,
              missed: false,
              damage: null,
            };
            this.commandResultSeconds = 1.1;
          }
        }
      }
      return;
    }
    if (event.type !== "hit" && event.type !== "guarded" && event.type !== "guard-broken") return;
    const attacker = this.actors.get(event.attackerId);
    const defender = this.actors.get(event.defenderId);
    const move = this.combat.actionDefinition({ moveId: event.moveId });
    const heavy = Boolean(
      event.defeated
      || event.knockdown
      || event.guardBroken
      || move?.kind === "counter"
      || move?.kind === "throw"
      || (event.damage || 0) >= 16,
    );
    const impactPosition = resolveImpactPosition(
      attacker,
      defender,
      move,
      event.type === "guarded" || event.type === "guard-broken",
    );
    if (event.type === "guard-broken" && event.attackerId === this.player.id) {
      this.commandResult = {
        tokens: [...(move?.nativeInput || move?.input || [])],
        moveLabel: "Guard Break!",
        locked: true,
        connected: true,
        missed: false,
        damage: null,
      };
      this.commandResultSeconds = 0.7;
    }
    if (this.effects && impactPosition) {
      const attackerBase = attacker?.position?.();
      const defenderBase = defender?.position?.();
      let sparkDirection = null;
      if (
        attackerBase && defenderBase
        && Number.isFinite(attackerBase.x) && Number.isFinite(defenderBase.x)
      ) {
        const dx = defenderBase.x - attackerBase.x;
        const dz = defenderBase.z - attackerBase.z;
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) {
          sparkDirection = { x: (dx / len) * 1.4, y: 0.45, z: (dz / len) * 1.4 };
        }
      }
      if (event.type === "guarded") {
        this.effects.spawnGuardSpark?.(impactPosition, {
          scope: "combat",
          direction: sparkDirection,
          scale: heavy ? 1.15 : 0.95,
        });
      } else {
        this.effects.spawnImpactSpark?.(impactPosition, {
          scope: "combat",
          direction: sparkDirection,
          scale: event.defeated ? 1.5 : heavy ? 1.25 : 1,
          intensity: event.defeated ? 1.5 : heavy ? 1.3 : 1,
        });
        if ((event.knockdown || event.defeated) && defenderBase) {
          this.effects.spawnKnockdownDust?.(
            { x: defenderBase.x, y: (defenderBase.y || 0) + 0.05, z: defenderBase.z },
            { scope: "combat", scale: event.defeated ? 1.3 : 1 },
          );
        }
      }
    }
    this.sounds?.playImpact?.(selectHitImpactSound(event, move), {
      volumeScale: event.defeated ? 1.25 : heavy ? 1.1 : 1,
    });
    if (this.hitstopEnabled) {
      const hitstopDuration = event.type === "guarded"
        ? COMBAT_HITSTOP_SECONDS.guard
        : event.defeated
          ? COMBAT_HITSTOP_SECONDS.ko
          : heavy
            ? COMBAT_HITSTOP_SECONDS.heavy
            : COMBAT_HITSTOP_SECONDS.light;
      this.hitstopRemaining = Math.max(this.hitstopRemaining, hitstopDuration);
    }
    this.onImpact?.({
      type: event.type,
      attackerId: event.attackerId,
      defenderId: event.defenderId,
      moveId: event.moveId,
      heavy,
      knockdown: Boolean(event.knockdown),
      defeated: Boolean(event.defeated),
      counter: move?.kind === "counter",
      paired: Boolean(move?.synchronizedVictim),
      damage: event.damage || 0,
      position: impactPosition,
    });
    // A synchronized follow-up starts its victim clip alongside Ryo's clip.
    // Its later damage frame must not restart that paired animation.
    if (move?.synchronizedVictim) return;
    if (
      event.type === "hit"
      && (move?.kind === "throw" || move?.kind === "counter")
      && move.victimAnimation
      && !event.defeated
      && defender.playMoveVictim?.(event.moveId, {
        highProficiency: event.highProficiency,
        holdLastFrame: event.knockdown,
      })
    ) {
      this.sounds?.start(event.defenderId, {
        bank: "global",
        sequence: (
          event.highProficiency && move.highProficiencyVictimAnimation
            ? move.highProficiencyVictimAnimation
            : move.victimAnimation
        ),
      });
      return;
    }
    const reaction = selectReactionKey(
      event,
      move,
      this.combat.combatants.get(event.attackerId),
      this.combat.combatants.get(event.defenderId),
      this.reactionSequences,
    );
    defender.playReaction(reaction, event);
    this.sounds?.start(event.defenderId, {
      bank: this.reactionBanks[reaction] || (reaction === "defeatedIdle" ? "global" : "battle"),
      sequence: this.reactionSequences[reaction],
    });
  }

  update(deltaSeconds) {
    if (this.input.consumeToggle()) this.toggle();
    if (!this.active) {
      this.input.consumeCommands();
      this.input.consumeControlsToggle?.();
      this.input.consumeTargetChanges?.();
      return [];
    }
    if (this.input.consumeControlsToggle?.() && this.allowControlExit) {
      if (!this.controlsActive) {
        this.setControlsActive(true);
      } else if (this.player.defeated || this.enemiesDefeated) {
        this.resetCombatants();
        this.setControlsActive(false);
      } else if (
        this.playerMovementLocked
        || this.enemiesBusy
      ) {
        // Finish an authored attack/reaction pair before returning to normal
        // locomotion so neither actor is stranded in a one-shot pose.
        this.controlsExitRequested = true;
      } else {
        this.setControlsActive(false);
      }
    }
    if (!this.controlsActive) {
      this.input.discardCommands?.();
      this.input.consumeCommands();
      this.player.guardHeld = false;
      return [];
    }

    const previousCommandFeedback = JSON.stringify(
      this.playerCommandFeedback(),
    );
    const previousOpponentPosition = opponentPosition(this.player, this.enemy);
    for (const entry of this.enemies) syncCombatant(entry.combatant, entry.actor);
    for (const entry of this.enemies) entry.movementState = null;
    syncCombatant(this.player, this.playerActor);
    let targetChanged = this.acquireTarget();
    for (const direction of this.input.consumeTargetChanges?.() || []) {
      targetChanged = this.changeTarget(direction) || targetChanged;
    }
    const frameSeconds = Math.min(0.1, Math.max(0, deltaSeconds));
    this.sounds?.update(frameSeconds);
    if (this.commandResult) {
      this.commandResultSeconds -= frameSeconds;
      if (this.commandResultSeconds <= 0) {
        this.commandResult = null;
        this.commandResultSeconds = 0;
      }
    }
    const previousPlayerGuard = isGuarding(this.player);
    const previousEnemyGuard = isGuarding(this.enemy);
    for (const { combatant, actor } of this.enemies) {
      if (!combatant.defeated && !this.player.action && !this.player.reaction
        && !combatant.action && !combatant.reaction
        && this.playerActor.keepDistanceFrom?.(actor, this.player.radius + combatant.radius)) {
        syncCombatant(this.player, this.playerActor);
      }
    }
    // Crowd members also need room from each other: otherwise several AI
    // fighters can occupy the same point and attack through one another.
    // Leave action/reaction poses alone, especially paired choreography.
    for (let i = 0; i < this.enemies.length; i++) {
      const first = this.enemies[i];
      if (first.combatant.defeated || first.combatant.action || first.combatant.reaction) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const next = this.enemies[j];
        if (next.combatant.defeated || next.combatant.action || next.combatant.reaction) continue;
        if (next.actor.keepDistanceFrom?.(first.actor, first.combatant.radius + next.combatant.radius)) {
          syncCombatant(next.combatant, next.actor);
        }
      }
    }
    const actionTarget = this.combat.combatants.get(this.player.action?.lockedTargetId);
    const playerFacing = distanceAndFacing(this.player, actionTarget || this.enemy);
    const playerRecovering = Boolean(
      this.player.reaction
      && !this.player.defeated
    );
    const recoveryTicks = remainingRecoveryTicks(this.player);
    // Allow late-recovery reversal/wake-up buffering during block stun, short
    // hit stun, or the final wake-up frames of a knockdown, while still
    // discarding early inputs during long knockdowns or paired throws.
    const canEscapeThrow = Boolean(
      this.player.reaction?.kind === "paired"
      && (this.player.throwEscapeTicks || 0) > 0
      && !this.player.defeated,
    );
    const canBufferRecovery = Boolean(
      playerRecovering
      && recoveryTicks > 0
      && recoveryTicks <= RECOVERY_BUFFER_WINDOW_TICKS
      && !this.player.reaction?.pairedAttackerId,
    );
    if (playerRecovering && !canBufferRecovery && !canEscapeThrow) {
      this.input.discardCommands?.();
      this.bufferedRecoveryCommands.length = 0;
    }
    const consumedPlayerCommands = this.input.consumeCommands();
    const consumedEvades = this.input.consumeEvades?.() || [];
    let playerCommands = [];
    if (canEscapeThrow) {
      playerCommands = consumedPlayerCommands.filter((cmd) => cmd === "throw");
    } else if (canBufferRecovery) {
      if (consumedPlayerCommands.length > 0) {
        this.bufferedRecoveryCommands.push(...consumedPlayerCommands);
        if (this.bufferedRecoveryCommands.length > 6) {
          this.bufferedRecoveryCommands.splice(
            0,
            this.bufferedRecoveryCommands.length - 6,
          );
        }
      }
    } else if (!playerRecovering) {
      playerCommands = this.bufferedRecoveryCommands.length > 0
        ? [...this.bufferedRecoveryCommands.splice(0), ...consumedPlayerCommands]
        : consumedPlayerCommands;
    }
    const immediateEvents = [];
    if (consumedEvades.length > 0 && canAct(this.player)) {
      const evadeEvent = startCombatEvade(this.player, consumedEvades.at(-1));
      if (evadeEvent) {
        immediateEvents.push(evadeEvent);
        playerCommands = [];
      }
    }
    if (playerCommands.length > 0) {
      this.commandResult = null;
      this.commandResultSeconds = 0;
    }
    const activePlayerMove = this.combat.actionDefinition(
      this.player.action,
    );
    const pairedFacingLocked = Boolean(
      this.player.action
      && activePlayerMove?.synchronizedVictim
    );
    if (this.player.targetId && !pairedFacingLocked && !this.player.reaction) {
      this.playerActor.setYaw(playerFacing.targetYaw);
      this.player.yaw = playerFacing.targetYaw;
    }
    // A held defeat pose previously made every later J/K/L press appear
    // broken: the simulation correctly ignored commands from a defeated
    // combatant, but offered no way to start another exchange. Treat the
    // next attack as an explicit rematch and preserve that same input.
    if (
      this.autoRematch && containsAttackCommand(playerCommands)
      && (this.player.defeated || this.enemiesDefeated)
    ) {
      this.resetCombatants();
    }
    for (const command of playerCommands) {
      queueCombatCommand(this.player, command);
    }
    // Holding W/S continuously to close distance or back away is casual spacing
    // movement, not a deliberate directional special-move prefix. Expire a lone
    // held direction token once the tap window passes so a subsequent J/K press
    // executes a clean base strike instead of an unintended directional move.
    const staleDirection = this.input.staleSpacingDirection?.();
    if (
      staleDirection
      && this.player.commandQueue.length === 1
      && this.player.commandQueue[0] === staleDirection
    ) {
      this.player.commandQueue.length = 0;
      this.player.commandIdleTicks = 0;
    }
    // Keep physical intent through recovery. The simulation decides when it
    // can block; filtering here left a one-tick gap when recovery and a hit
    // occurred in the same update. Presentation uses isGuarding, not intent.
    this.player.guardHeld = this.input.guarding;

    // Hitstop freezes simulation & fighter poses briefly on impact while still
    // recording player commands pressed during the freeze frames.
    let simSeconds = frameSeconds;
    if (this.hitstopRemaining > 0) {
      simSeconds = Math.max(0, frameSeconds - this.hitstopRemaining);
      this.hitstopRemaining = Math.max(0, this.hitstopRemaining - frameSeconds);
    }

    // Do not replay time spent on loading screens or suspended browser tabs
    // as a burst of attacks on the first visible frame.
    if (this.enemyOffenseUnlocked && simSeconds > 0) {
      this.aiAccumulator += simSeconds * COMBAT_TICKS_PER_SECOND;
      while (this.aiAccumulator >= 1) {
        this.aiAccumulator -= 1;
        let attackers = this.opponents.filter(entry => entry.combatant.action).length;
        for (const entry of this.enemies) {
          if (!entry.ai || entry.combatant.defeated) continue;
          syncCombatant(entry.combatant, entry.actor);
          // Smart ally target selection: pick the nearest living enemy (preferring
          // flankers not already locked by Ryo so Gui Zhang watches Ryo's back).
          let target = this.combat.nearestOpponent(entry.combatant);
          if (entry.combatant.team === this.player.team && this.opponents.length > 1) {
            const flanker = this.opponents
              .filter((opp) => !opp.combatant.defeated && opp.id !== this.player.targetId)
              .sort((a, b) => (
                Math.hypot(a.combatant.x - entry.combatant.x, a.combatant.z - entry.combatant.z)
                - Math.hypot(b.combatant.x - entry.combatant.x, b.combatant.z - entry.combatant.z)
              ))[0];
            if (flanker) target = flanker.combatant;
          }
          if (!target) continue;
          const waitingTurn = Boolean(
            entry.combatant.team !== this.player.team
            && canAct(entry.combatant)
            && attackers >= this.maxAttackers,
          );
          const aiContext = {
            waitingTurn,
            targetActiveMove: this.combat.actionDefinition(target.action),
            resolveMove: (id) => this.moves[id] || this.combat.extraMoves[id] || null,
          };
          let decision = entry.ai.decide(entry.combatant, target, aiContext);
          // Crowd spacing must not override an authored reaction/paired clip.
          // Tactical archetype AIs handle waitingTurn via flanking; legacy AI keeps retreat/guard.
          if (waitingTurn && !entry.ai.archetype) {
            const relation = distanceAndFacing(entry.combatant, target);
            decision = { kind: relation.distance < 2 ? "retreat" : "guard", turnYaw: relation.targetYaw, distance: .05 };
          } else if (
            (decision.kind === "move" || decision.kind === "grab")
            && entry.combatant.team !== this.player.team
          ) {
            attackers++;
          }
          this.executeEnemyDecision(decision, entry, target);
        }
      }
    }

    const events = [
      ...immediateEvents,
      ...(simSeconds > 0 ? this.combat.update(simSeconds) : []),
    ];
    // Apply smooth evade bursts and physical knockback with wall-slam & domino collisions.
    if (simSeconds > 0) {
      const tickScale = simSeconds * COMBAT_TICKS_PER_SECOND;
      const allCombatants = [...this.combat.combatants.values()];
      for (const combatant of allCombatants) {
        const actor = this.actors.get(combatant.id);
        if (!actor) continue;
        if (combatant.action?.evasive) {
          const evade = COMBAT_EVASIVE_ACTIONS[combatant.action.moveId];
          if (evade && evade.duration > 0) {
            const stepFrac = tickScale / evade.duration;
            const yaw = actor.yaw();
            const forward = (evade.burstForward || 0) * stepFrac;
            const right = (evade.burstRight || 0) * stepFrac;
            const dx = right * Math.cos(yaw) + forward * Math.sin(yaw);
            const dz = -right * Math.sin(yaw) + forward * Math.cos(yaw);
            if (Math.abs(dx) + Math.abs(dz) > 1e-6) {
              actor.moveBy?.(dx, dz);
              syncCombatant(combatant, actor);
            }
          }
        }
        if ((combatant.knockbackTicks || 0) > 0 && !combatant.reaction?.pairedAttackerId) {
          const speed = Math.hypot(combatant.knockbackVx || 0, combatant.knockbackVz || 0);
          const dx = (combatant.knockbackVx || 0) * simSeconds;
          const dz = (combatant.knockbackVz || 0) * simSeconds;
          const moved = actor.moveBy?.(dx, dz);
          syncCombatant(combatant, actor);
          const attacker = this.combat.combatants.get(combatant.knockbackAttackerId) || null;
          if (moved?.hitWall) {
            const wallEvent = resolveWallSlam(combatant, attacker, {
              speed,
              wallNormalX: moved.wallNormalX,
              wallNormalZ: moved.wallNormalZ,
            });
            if (wallEvent) events.push(wallEvent);
          }
          for (const other of allCombatants) {
            const dominoEvent = resolveDominoCollision(combatant, other, attacker);
            if (dominoEvent) events.push(dominoEvent);
          }
          const decay = Math.pow(0.84, tickScale);
          combatant.knockbackVx *= decay;
          combatant.knockbackVz *= decay;
          combatant.knockbackTicks = Math.max(0, combatant.knockbackTicks - tickScale);
          if (combatant.knockbackTicks <= 0.01) {
            combatant.knockbackTicks = 0;
            combatant.knockbackVx = 0;
            combatant.knockbackVz = 0;
          }
        }
      }
    }
    // If recovery just completed on this update, flush buffered wake-up /
    // block-stun reversal inputs so the fighter responds immediately.
    if (
      !this.player.reaction
      && !this.player.defeated
      && this.bufferedRecoveryCommands.length > 0
    ) {
      for (const command of this.bufferedRecoveryCommands.splice(0)) {
        queueCombatCommand(this.player, command);
      }
      if (!this.player.action) {
        const started = this.combat.startQueuedMove(this.player);
        if (started) events.push(started);
      }
    }
    // A direction or the first half of a chord is not yet an attack. Let Ryo
    // visibly establish the first authored move before Chai's AI clock starts;
    // otherwise Chai can interrupt a still-buffered command and make the
    // player animation appear not to work.
    if (
      !this.enemyOffenseUnlocked
      && events.some((event) => (
        event.type === "move-started"
        && event.combatantId === this.player.id
      ))
    ) {
      this.enemyOffenseUnlocked = true;
    }
    for (const event of events) this.processEvent(event);
    targetChanged = this.acquireTarget() || targetChanged;
    this.lastEvents = events;
    if (
      this.controlsExitRequested
      && !this.playerMovementLocked
      && !this.enemiesBusy
    ) {
      this.setControlsActive(false);
    }
    const guardChanged = (
      isGuarding(this.player) !== previousPlayerGuard
      || isGuarding(this.enemy) !== previousEnemyGuard
    );
    const commandFeedbackChanged = previousCommandFeedback !== JSON.stringify(
      this.playerCommandFeedback(),
    );
    const opponentPositionChanged = previousOpponentPosition !== (
      opponentPosition(this.player, this.enemy)
    );
    if (
      events.length > 0
      || targetChanged
      || guardChanged
      || commandFeedbackChanged
      || opponentPositionChanged
    ) {
      this.onStateChanged(this.snapshot(), events);
    }
    return events;
  }

  dispose() {
    this.setActive(false);
    this.input.dispose();
  }
}
