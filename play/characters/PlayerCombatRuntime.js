import { createCombatActorAdapter } from "../combat/CombatActorAdapter.js";
import {
  COMBAT_EVASIVE_ACTIONS,
  ENEMY_GRAB_ACQUIRE_STAGE,
  MARTIAL_ARTS_FOLLOWUP_STAGES,
  MARTIAL_ARTS_MOVES,
  isGuarding,
} from "../../src/MartialArtsCombat.js";
import {
  COMBAT_ARCHETYPE_MOVES,
  TacticalCombatAI,
  archetypePrebakeMoveIds,
  resolveCombatArchetype,
} from "../../src/CombatArchetypes.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { CombatTargetIndicator } from "../combat/CombatTargetIndicator.js";
import { AnimationStateMachine } from "./AnimationStateMachine.js";
import { CombatEncounterRuntime } from "../combat/CombatEncounterRuntime.js";
import { createNativeParticleEffectsRuntime } from "../effects/NativeParticleEffects.js";
import { CombatInput } from "../combat/CombatInput.js";
import { createCombatRootMotionApplier } from "../combat/CombatRootMotion.js";
import { CombatCamera } from "../../src/CombatCamera.js";

export function combatPlayerAnimationState(encounter, movement) {
  if (!encounter?.controlsActive) return null;
  if (isGuarding(encounter.player)) return "combatGuard";
  if (!movement.moving && !movement.turning) return "combatStance";
  return {
    backward: "combatRetreat",
    left: "combatStrafeLeft",
    right: "combatStrafeRight",
  }[movement.combatDirection] || "combatAdvance";
}

export class PlayerCombatRuntime {
  constructor({
    enemyRoot,
    enemyModelOffset,
    playerRoot,
    playerAnimation,
    getPlayerModel = () => null,
    characterRuntime,
    createCharacterModel,
    enemyCharacter,
    getController,
    getBinding,
    sounds,
    onStateChanged,
    onImpact = null,
    getMoveProficiency = () => ({}),
    saveMoveProficiency = () => {},
    animationConfig,
    combatConfig,
  }) {
    this.enemyRoot = enemyRoot;
    this.enemyModelOffset = enemyModelOffset;
    this.playerRoot = playerRoot;
    this.playerAnimation = playerAnimation;
    this.getPlayerModel = getPlayerModel;
    this.characterRuntime = characterRuntime;
    this.createCharacterModel = createCharacterModel;
    this.enemyCharacter = enemyCharacter;
    this.getController = getController;
    this.getBinding = getBinding;
    this.sounds = sounds;
    this.onStateChanged = onStateChanged;
    this.onImpact = onImpact;
    this.getMoveProficiency = getMoveProficiency;
    this.saveMoveProficiency = saveMoveProficiency;
    this.animationConfig = animationConfig;
    this.combatConfig = combatConfig;
    this.enemies = [];
    this.encounter = null;
    this.combatCamera = new CombatCamera({ mode: "practice" });
  }

  async load({ motion, fightMotion, chaiMotion = null, supplementalMotions }) {
    try {
      // One active Chai sparring boss and three distinct practice partners
      // showcasing Shenmue's real extracted enemy fighting styles.
      const chaiArchetype = resolveCombatArchetype({ id: "enemy" });
      const roster = [
        {
          id: "enemy",
          name: "Chai",
          archetype: chaiArchetype,
          placement: { right: 0, forward: 2 },
          ai: new TacticalCombatAI({ archetype: chaiArchetype }),
        },
        { id: "partner-left", name: "Partner 1", archetype: resolveCombatArchetype({ id: "partner-left" }), placement: { right: -2, forward: 4 } },
        { id: "partner-center", name: "Partner 2", archetype: resolveCombatArchetype({ id: "partner-center" }), placement: { right: 0.8, forward: 6 } },
        { id: "partner-right", name: "Partner 3", archetype: resolveCombatArchetype({ id: "partner-right" }), placement: { right: 2, forward: 4 } },
      ];
      for (const definition of roster) {
        await this.loadEnemy(definition, { motion, fightMotion, chaiMotion, supplementalMotions });
      }
      const scene = this.playerRoot.getScene();
      this.targetIndicator = new CombatTargetIndicator(scene, () => this.encounter);
      this.effects = createNativeParticleEffectsRuntime({ scene });
      const input = new CombatInput({
        enableToggle: false,
        targetingEnabled: () => this.controlsActive,
        getBindings: () => ({
          controls: this.getBinding("cancel"),
          hand: this.getBinding("combatHand"),
          leg: this.getBinding("combatLeg"),
          throw: this.getBinding("combatThrow"),
          guard: this.getBinding("combatGuard"),
          run: this.getBinding("run"),
          up: this.getBinding("moveForward"),
          down: this.getBinding("moveBackward"),
          left: this.getBinding("moveLeft"),
          right: this.getBinding("moveRight"),
          targetLeft: this.getBinding("combatTargetLeft"),
          targetRight: this.getBinding("combatTargetRight"),
        }),
      });
      this.encounter = new CombatEncounterRuntime({
        input,
        playerActor: createCombatActorAdapter({
          root: this.playerRoot,
          animation: this.playerAnimation,
          playerRoot: this.playerRoot,
          getController: this.getController,
          getModel: () => this.getPlayerModel(),
        }),
        playerOptions: {
          proficiency: 0,
          moveProficiency: this.getMoveProficiency(),
          trackProficiency: true,
        },
        enemies: this.enemies,
        projectTargets: entries => this.targetIndicator.projectTargets(entries),
        sounds: this.sounds,
        effects: this.effects,
        reactionSequences: this.combatConfig.reactions,
        reactionBanks: this.combatConfig.reactionBanks,
        hitstopEnabled: true,
        onImpact: (detail) => {
          this.combatCamera.recordImpact(detail);
          this.onImpact?.(detail);
        },
        onProficiencyChanged: (proficiencies) => this.saveMoveProficiency(proficiencies),
        onStateChanged: this.onStateChanged,
      });
    } catch (error) {
      this.disposeEnemies();
      throw error;
    }
  }

  async loadEnemy(definition, { motion, fightMotion, chaiMotion = null, supplementalMotions }) {
    const enemyModel = await this.createCharacterModel(this.enemyCharacter);
    if (this.disposed) {
      enemyModel.root.dispose(false, true);
      throw new Error("Combat runtime was disposed");
    }
    const enemyLoader = enemyModel.loader;
    const enemyRoot = enemyModel.root;
    const scene = this.enemyRoot.getScene();
    const first = this.enemies.length === 0;
    const root = first ? this.enemyRoot : new TransformNode(`combat_${definition.id}`, scene);
    const offset = first ? this.enemyModelOffset : new TransformNode(`combat_${definition.id}_offset`, scene);
    offset.parent = root;
    offset.rotation.y = Math.PI;
    enemyRoot.parent = offset;
    root.setEnabled(false);
    const entry = {
      ...definition,
      archetypeLabel: definition.archetype?.label || null,
      combatOptions: {
        ...(definition.combatOptions || {}),
        archetype: definition.archetype?.id || null,
      },
      root,
      offset,
      modelRoot: enemyRoot,
      ownsRoot: !first,
    };
    this.enemies.push(entry);
    const resolveEnemyMove = (position, dx, dz) => {
      const combatant = this.encounter?.combat?.combatants?.get(definition.id);
      if (combatant?.action?.synchronizedVictim || combatant?.reaction?.kind === "paired") {
        return null;
      }
      return this.getController()?.resolveHorizontalMove?.(position, dx, dz) || null;
    };
    const animation = entry.animation = this.createOpponentAnimation(
      root,
      enemyRoot,
      enemyLoader,
      { motion, fightMotion, chaiMotion, supplementalMotions },
      0,
      definition.archetype || null,
      resolveEnemyMove,
    );
    // The grounding helper excludes disabled meshes. Enable only for this
    // synchronous pose/bounds query, under the world loading cover.
    root.setEnabled(true);
    animation.apply();
    const minimumY = this.characterRuntime.minimumWorldY(enemyRoot);
    if (Number.isFinite(minimumY)) {
      offset.position.y += -minimumY + 0.003;
      animation.apply();
    }
    const targetHeight = enemyRoot.getHierarchyBoundingVectors(true).max.y - root.position.y + 0.12;
    root.setEnabled(false);
    entry.actor = createCombatActorAdapter({
      root, animation, targetHeight, playerRoot: this.playerRoot,
      getController: this.getController,
      getModel: () => this.characterRuntime.presentationModel(enemyLoader, enemyRoot, root),
      resolveMove: resolveEnemyMove,
      setEnabled: enabled => root.setEnabled(enabled),
    });
  }

  createOpponentAnimation(
    root,
    enemyRoot,
    enemyLoader,
    { motion, fightMotion, chaiMotion = null, supplementalMotions },
    yawOffset = 0,
    archetype = null,
    resolveMove = null,
  ) {
    const enemyRetarget = this.characterRuntime.buildRetargetMatrices(
      enemyLoader,
      enemyRoot,
    );
    const applyRootMotion = createCombatRootMotionApplier(
      root,
      () => {},
      () => root.rotation.y - yawOffset,
      resolveMove || ((position, dx, dz) => (
        this.getController()?.resolveHorizontalMove?.(position, dx, dz) || null
      )),
    );
    const animation = new AnimationStateMachine({
      ...this.animationConfig,
      emotes: [],
      runtimeEmotes: [],
      pickerEmoteIds: new Set(),
      applyPose: ({ routedMatrices, controllerMatrices, oneShotRootMotion }) => {
        applyRootMotion(oneShotRootMotion);
        this.characterRuntime.applyHumanoidAnimationPose(
          enemyLoader,
          enemyRoot,
          this.characterRuntime.retargetWithMap(routedMatrices, enemyRetarget),
          controllerMatrices,
        );
      },
    });
    const { stance, guard, reactions, reactionBanks } = this.combatConfig;
    const combatReactionMotionById = Object.fromEntries(
      Object.keys(reactions).map((id) => [
        id,
        reactionBanks?.[id] === "battle" ? fightMotion : motion,
      ]),
    );
    const chaiReady = Boolean(chaiMotion && (!("buffer" in chaiMotion) || chaiMotion.buffer));
    const bankFor = (bankName) => (
      bankName === "global"
        ? motion
        : bankName === "chai"
          ? (chaiReady ? chaiMotion : fightMotion)
          : fightMotion
    );
    const useFallbackStance = Boolean(archetype?.stanceBank === "chai" && !chaiReady);
    const resolvedStance = useFallbackStance
      ? (archetype.fallbackStance || stance)
      : (archetype?.stance || stance);
    const resolvedStanceMotion = useFallbackStance
      ? bankFor(archetype.fallbackStanceBank || "battle")
      : bankFor(archetype?.stanceBank || "battle");
    const useFallbackLoco = Boolean(archetype?.locomotionBank === "chai" && !chaiReady);
    const resolvedLoco = useFallbackLoco
      ? (archetype.fallbackLocomotion || this.combatConfig.locomotion)
      : (archetype?.locomotion || this.combatConfig.locomotion);
    const resolvedLocoMotion = useFallbackLoco
      ? fightMotion
      : bankFor(archetype?.locomotionBank || "battle");
    const resolvedGuard = archetype?.guard || guard;
    const resolvedGuardMotion = archetype?.guard
      ? bankFor(archetype.guardBank || "battle")
      : (this.combatConfig.guardBank === "global" ? motion : fightMotion);

    const archetypeIds = archetype ? archetypePrebakeMoveIds(archetype) : [];
    const extraMoves = { enemyGrabAcquire: ENEMY_GRAB_ACQUIRE_STAGE };
    const evades = {};
    for (const id of archetypeIds) {
      if (COMBAT_ARCHETYPE_MOVES[id]) extraMoves[id] = COMBAT_ARCHETYPE_MOVES[id];
      if (COMBAT_EVASIVE_ACTIONS[id]) evades[id] = COMBAT_EVASIVE_ACTIONS[id];
    }
    // Include default throw victims so Ryo throws still play on any opponent.
    animation.configure({
      motion,
      supplementalMotions,
      sequences: this.animationConfig.sequences,
      locomotionMotionFiles: this.animationConfig.locomotionMotionFiles,
      combatMotion: fightMotion,
      combatMoveMotion: fightMotion,
      combatMoveAnimationProperty: "enemyAnimation",
      combatVictimMotion: motion,
      combatOpponentVictimMotion: fightMotion,
      combatFollowupMotion: null,
      combatBanks: { global: motion, battle: fightMotion, chai: chaiMotion },
      combatStance: resolvedStance,
      combatStanceMotion: resolvedStanceMotion,
      combatGuard: resolvedGuard,
      combatGuardMotion: resolvedGuardMotion,
      combatLocomotion: resolvedLoco,
      combatLocomotionMotion: resolvedLocoMotion,
      combatMoves: MARTIAL_ARTS_MOVES,
      combatExtraMoves: extraMoves,
      combatEvades: evades,
      combatFollowups: MARTIAL_ARTS_FOLLOWUP_STAGES,
      combatReactions: reactions,
      combatReactionMotionById,
      deferOptional: true,
    });
    return animation;
  }

  // Borrow the Story presentation owner's models; do not spawn practice Chai
  // or build another animation implementation. The owner restores transforms.
  async prepareStoryActors(records, banks, signal, { bounds = null } = {}) {
    await banks.fightMotion.ensureLoaded(signal);
    if (banks.chaiMotion && records.some(({ tag }) => tag === "CHAI")) {
      try {
        await banks.chaiMotion.ensureLoaded(signal);
      } catch {
        // Fallback to M_FGT1.BIN if M_FGT4.BIN is absent.
      }
    }
    const resolveStoryMove = (position, dx, dz) => {
      const controller = this.getController();
      if (controller?.resolveHorizontalMove) {
        return controller.resolveHorizontalMove(position, dx, dz, { bounds });
      }
      let x = (Number(position?.x) || 0) + (Number(dx) || 0);
      let z = (Number(position?.z) || 0) + (Number(dz) || 0);
      let hitWall = false;
      let wallNormalX = 0;
      let wallNormalZ = 0;
      if (bounds) {
        if (Number.isFinite(bounds.minX) && x < bounds.minX) { x = bounds.minX; hitWall = true; wallNormalX = 1; }
        else if (Number.isFinite(bounds.maxX) && x > bounds.maxX) { x = bounds.maxX; hitWall = true; wallNormalX = -1; }
        if (Number.isFinite(bounds.minZ) && z < bounds.minZ) { z = bounds.minZ; hitWall = true; wallNormalZ = 1; }
        else if (Number.isFinite(bounds.maxZ) && z > bounds.maxZ) { z = bounds.maxZ; hitWall = true; wallNormalZ = -1; }
      }
      return { x, z, hitWall, wallNormalX, wallNormalZ };
    };
    const result = new Map();
    let npcIndex = 0;
    for (const { tag, root, model } of records) {
      signal.throwIfAborted();
      const player = tag === "AKIR";
      const archetype = player ? null : resolveCombatArchetype({ tag, index: npcIndex++ });
      root.rotationQuaternion = null;
      const yawOffset = player ? 0 : Math.PI;
      const animation = player ? this.playerAnimation
        : this.createOpponentAnimation(
          root,
          model.renderRoot,
          model.loader,
          banks,
          yawOffset,
          archetype,
          resolveStoryMove,
        );
      animation.reset();
      // Pre-bake NPC archetype stance, guard, locomotion, moves, evades, and reactions
      // so the first exchange in a Story fight never hitches on synchronous baking.
      const npcPrebake = new Set([
        "combatStance",
        "combatGuard",
        "combatAdvance",
        "combatStrafeLeft",
        "combatStrafeRight",
        "combat:tigerKnuckle",
        "combat:crescentKick",
        "combat:shoulderBuster",
        "combat:enemyGrabAcquire",
        ...archetypePrebakeMoveIds(archetype).flatMap((id) => [
          `combat:${id}`,
          `combat-evade:${id}`,
          `combat-escape:${id}:attacker`,
        ]),
      ]);
      await animation.prepareClips(Object.keys(animation.clips).filter(name => (
        player
          ? (name.startsWith("combat") && !name.includes(":opponent-victim") && !name.startsWith("combat-escape:"))
          : (npcPrebake.has(name) || name.startsWith("combat-reaction:"))
      )), signal);
      signal.throwIfAborted();
      animation.setState("combatStance");
      animation.apply();
      root.computeWorldMatrix(true);
      const targetHeight = model.renderRoot.getHierarchyBoundingVectors(true).max.y - root.getAbsolutePosition().y + .12;
      result.set(tag, { root, model, animation, archetype, actor: createCombatActorAdapter({
        root, animation, yawOffset, targetHeight, playerRoot: this.playerRoot,
        getController: this.getController,
        getModel: () => model,
        resolveMove: resolveStoryMove,
        setEnabled: value => root.setEnabled(value),
      }) });
    }
    return result;
  }

  get active() { return this.encounter?.active === true; }
  get controlsActive() { return this.encounter?.controlsActive === true; }
  get playerMovementLocked() { return this.encounter?.playerMovementLocked; }
  get hitstopActive() { return this.encounter?.hitstopActive === true; }

  playerTargetYaw() { return this.encounter?.playerTargetYaw() ?? null; }
  playerAnimationState(movement) {
    return combatPlayerAnimationState(this.encounter, movement);
  }
  setActive(active) {
    if (!active) this.combatCamera.reset();
    return this.encounter?.setActive(active);
  }
  updateCameraFraming(controller, deltaSeconds) {
    if (!this.controlsActive) {
      if (this.combatCamera.initialized) this.combatCamera.reset();
      return null;
    }
    return this.combatCamera.update(controller, this.encounter, deltaSeconds);
  }
  update(deltaSeconds) { this.encounter?.update(deltaSeconds); }
  reset() { for (const entry of this.enemies) entry.animation.reset(); }
  disposeEnemies() {
    this.targetIndicator?.dispose();
    this.targetIndicator = null;
    this.effects?.dispose();
    this.effects = null;
    for (const entry of this.enemies) {
      entry.root.setEnabled(false);
      entry.modelRoot.dispose(false, true);
      if (entry.ownsRoot) entry.root.dispose();
    }
    this.enemies.length = 0;
  }
  dispose() {
    this.disposed = true;
    this.encounter?.dispose();
    this.disposeEnemies();
  }

  updateAnimation(deltaSeconds) {
    if (!this.active) return;
    const animationDt = this.hitstopActive ? 0 : deltaSeconds;
    for (const entry of this.enemies) {
      const combatant = this.encounter.combat.combatants.get(entry.id);
      const state = entry.animation.activeOneShot
        ? entry.animation.state
        : isGuarding(combatant)
          ? "combatGuard" : this.encounter.enemies.find(e => e.id === entry.id).movementState || "combatStance";
      entry.animation.update(animationDt, state);
      this.characterRuntime.updateSecondaryMotion(entry.modelRoot, deltaSeconds);
    }
  }
}
