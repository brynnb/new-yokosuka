import catalog from "../data/story-combat.json" with { type: "json" };
import { CombatInput } from "../combat/CombatInput.js";
import { CombatEncounterRuntime } from "../combat/CombatEncounterRuntime.js";
import { createNativeParticleEffectsRuntime } from "../effects/NativeParticleEffects.js";
import { CombatTargetIndicator } from "../combat/CombatTargetIndicator.js";
import { CombatTrainingCoach, completedTrainingMove, trainingInstructions } from "../combat/CombatTraining.js";
import { storyCombatMoveIds } from "../combat/StoryMoveProgression.js";
import { CombatCamera } from "../../src/CombatCamera.js";
import { TacticalCombatAI, resolveCombatArchetype } from "../../src/CombatArchetypes.js";
import { isGuarding, setCombatCommandOverride } from "../../src/MartialArtsCombat.js";
import { combatPlayerAnimationState } from "../characters/PlayerCombatRuntime.js";
import { PLAYER_COMBAT_CONFIG } from "../characters/PlayerMotionLibrary.js";
import { targetRelativeMovement, targetRelativeMovementDirection } from "../../src/ThirdPersonControllerRules.js";
import { Ray } from "@babylonjs/core/Culling/ray.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";

// The horizontal field of view narrows on portrait displays. Scale the opening
// angle with aspect ratio so the offset doesn't push the target off-screen.
// This is only the starting view; players can still orbit freely.
function openingCameraOffset(controller) {
  const engine=controller.scene?.getEngine?.(),width=engine?.getRenderWidth?.(),height=engine?.getRenderHeight?.();
  const aspect=width>0&&height>0?width/height:16/9;
  return Math.PI/9*Math.min(1,Math.sqrt(aspect/(16/9)));
}

// Start behind the player when possible, but don't place the camera inside the
// player when a wall or fence occupies that angle. This runs only while framing
// a new encounter/wave; it never fights the player's subsequent camera orbit.
function avoidObstructedOpeningCamera(controller, actorRoots, targetPosition, projectTarget) {
  if (controller.firstPerson) { controller.updateCamera(1); return; }
  const initialYaw=controller.cameraYaw, desired=controller.cameraDistance;
  const clearance=()=>{
    controller.updateCamera(1);
    const distance=controller.cameraResolvedDistance;
    if (!controller.scene?.pickWithRay || !controller.camera?.position || !controller.cameraTarget || !Number.isFinite(distance)) return {clear:distance,visible:distance,distance};
    const projected=projectTarget();
    // The fallback must still frame the opponent. Otherwise, if every angle
    // intersects scenery, choosing the longest camera arm can face away from
    // the fight entirely (for example, Gui Zhang's narrow street).
    const visible=!projected || (projected.visible && projected.screenX>=.12 && projected.screenX<=.8 && projected.screenY>=0 && projected.screenY<=1);
    if(!visible)return {clear:0,visible:0,distance};
    // Some visible scenery is deliberately not a gameplay camera collider.
    // Check sight separately once at encounter setup; don't change collision
    // flags or hide geometry, and don't raycast on every combat frame.
    const blocker=mesh=>{
      if(!mesh.isVisible || !mesh.isEnabled() || mesh.visibility<=0 || !mesh.getTotalVertices?.())return false;
      for(let node=mesh;node;node=node.parent){
        // Combatants must not block their own framing rays, but a nearby
        // scheduled bystander can obscure the fight just like scenery.
        if(actorRoots.includes(node))return false;
      }
      return true;
    };
    const playerPosition=controller.actorRoot?.position;
    const focuses=[controller.cameraTarget,
      ...[playerPosition,targetPosition].filter(Boolean).flatMap(position=>[.55,1.45].map(y=>position.add(new Vector3(0,y,0))))];
    for(const focus of focuses){
      const direction=controller.camera.position.subtract(focus),length=direction.length();
      if(length<1e-6)return {clear:0,visible:distance,distance};
      if(controller.scene.pickWithRay(new Ray(focus,direction.scale(1/length),length),blocker)?.hit)return {clear:0,visible:distance,distance};
    }
    // Leave extra room for the target indicator when a clear view is available.
    const centered=!projected || projected.screenX<=.7;
    return {clear:centered?distance:0,visible:distance,distance};
  };
  const resolved=clearance();
  if (!Number.isFinite(controller.cameraResolvedDistance) || !Number.isFinite(desired)) return;
  const adequate=Math.min(3, desired*.75);
  let bestYaw=initialYaw, bestDistance=resolved.clear;
  let visibleYaw=initialYaw, visibleDistance=resolved.visible;
  let fallbackYaw=initialYaw, fallbackDistance=resolved.distance;
  if (bestDistance>=adequate) return;
  for (const offset of [Math.PI/4,-Math.PI/4,Math.PI/2,-Math.PI/2,3*Math.PI/4,-3*Math.PI/4,Math.PI]) {
    controller.cameraYaw=initialYaw+offset;
    const view=clearance();
    if(view.distance>fallbackDistance){fallbackYaw=controller.cameraYaw;fallbackDistance=view.distance;}
    if(view.visible>visibleDistance){visibleYaw=controller.cameraYaw;visibleDistance=view.visible;}
    if (view.clear>bestDistance) {bestYaw=controller.cameraYaw;bestDistance=view.clear;}
    if (view.clear>=adequate) break;
  }
  controller.cameraYaw=bestDistance>0?bestYaw:visibleDistance>0?visibleYaw:fallbackYaw;
  controller.updateCamera(1);
}

// Story owns encounter lifetime, formations, waves and results. Practice owns
// neither these models nor this input. Both use the same combat/animation core.
export class StoryCombatRuntime {
  constructor({ actors, createCombatActors, scene, getController, getBinding,
    getCharacter = () => null,
    getMovementInput = () => null,
    getMoveProficiency = () => ({}),
    saveMoveProficiency = () => {},
    updateSecondaryMotion = null,
    capturePlayerState, restorePlayerState, onIntent, createSceneObjects = null, musicControls = null, sounds = null,
    onStateChanged = () => {}, onViewChanged = () => {}, target = window, now = () => performance.now(),
    createIndicator = getEncounter => new CombatTargetIndicator(scene, getEncounter),
  }) {
    Object.assign(this, { actors, createCombatActors, scene, getController, getBinding, capturePlayerState,
      restorePlayerState, onIntent, createSceneObjects, musicControls, sounds, onStateChanged, onViewChanged, target, now, createIndicator, getCharacter, getMovementInput, getMoveProficiency, saveMoveProficiency, updateSecondaryMotion });
    this.active = null;
    this.combatCamera = new CombatCamera({ mode: "story" });
  }

  get encounter() { return this.active?.encounter || null; }
  get controlsActive() {
    return Boolean(this.active?.prepared && this.active.serverView.ready && !this.active.outcome);
  }
  get combatInput() { return this.active?.input || null; }

  async show(view, transaction) {
    if (this.active) {
      if (this.active.transaction !== transaction || this.active.token !== view.token || this.active.definition.id !== view.id) {
        throw new Error("Combat ownership changed without cleanup");
      }
      this.active.serverView = view;
      this.publish();
      return true;
    }
    const definition = catalog.encounters.find(def => def.id === view.id);
    if (!definition || definition.area !== transaction.area) throw new Error(`No combat presentation ${view.id} in ${transaction.area}`);
    if(Boolean(definition.training)!==(view.kind==="training"))throw new Error("Wrong combat/training protocol");
    const owner = { transaction, definition, serverView: view, token: view.token, controller: new AbortController(),
      playerMoveIds: storyCombatMoveIds(this.getCharacter()?.storyFlags, definition.training?.moveId ?? null),
      snapshot: this.capturePlayerState(), actorsBegun: false, prepared: false, records: null,
      wave: 0, defeated: 0, elapsed: 0, waveDelay: null, intro: 0, outcome: null, sentResult: false,
      pollAt: this.now(), feedback: 0, guard: false, damagedAt: 0 };
    this.active = owner;
    const { signal } = owner.controller;
    try {
      const tags = definition.actors.map(actor => actor.tag);
      await this.actors.prepare(tags, { signal });
      signal.throwIfAborted();
      if (definition.sceneObjects) {
        if (!this.createSceneObjects) throw new Error(`No combat scene-object loader for ${definition.id}`);
        owner.objects = this.createSceneObjects(definition.sceneObjects, signal);
        owner.loadingObjects = true;
        try { await owner.objects.load([]); }
        finally {
          owner.loadingObjects = false;
          if (owner.clearLateObjects) owner.objects.clear();
        }
        signal.throwIfAborted();
        owner.objects.prepareActivity({ activityId: definition.id,
          nativeSceneObjectStates: Object.keys(definition.sceneObjects).map(actorTag => ({ actorTag, presented: true })) });
      }
      this.actors.begin(owner, tags);
      owner.actorsBegun = true;
      owner.orientations = tags.map(tag => this.actors.activeActor(tag).root)
        .map(root => [root, root.rotationQuaternion]);
      owner.records = await this.createCombatActors(
        tags.map(tag => ({ tag, ...this.actors.activeActor(tag) })),
        signal,
        { bounds: definition.bounds },
      );
      signal.throwIfAborted();
      owner.input = new CombatInput({ target: this.target, enableToggle: false,
        targetingEnabled: () => Boolean(owner.prepared && owner.serverView.ready && !owner.outcome),
        getBindings: () => ({ controls: this.getBinding("cancel"), hand: this.getBinding("combatHand"),
          leg: this.getBinding("combatLeg"), throw: this.getBinding("combatThrow"), guard: this.getBinding("combatGuard"),
          run: this.getBinding("run"), up: this.getBinding("moveForward"), down: this.getBinding("moveBackward"),
          left: this.getBinding("moveLeft"), right: this.getBinding("moveRight"),
          targetLeft: this.getBinding("combatTargetLeft"), targetRight: this.getBinding("combatTargetRight"),
        }) });
      owner.indicator = this.createIndicator(() => this.encounter);
      owner.effects = this.scene ? createNativeParticleEffectsRuntime({ scene: this.scene }) : null;
      this.startWave(owner);
      const controller = this.getController();
      controller.setFirstPerson(false);
      controller.cameraDistance = Math.max(definition.waves?.length ? 6 : 4, controller.cameraDistance);
      controller.cameraPitch = .24;
      this.frameTarget();
      owner.prepared = true;
      if (definition.musicTrack && this.musicControls?.playTemporaryTrack(definition.musicTrack, { gain: 1, loop: true })) owner.musicTrack = definition.musicTrack;
      this.publish();
      this.sendIntent(owner, "ready");
      return true;
    } catch (error) {
      if (this.active === owner) this.finish(transaction);
      throw error;
    }
  }

  startWave(owner) {
    const { definition: def } = owner;
    const oldHealth = new Map(owner.encounter ? [owner.encounter.player, ...owner.encounter.enemies.map(e => e.combatant)]
      .filter(c => c.team === "player").map(c => [c.id, c.health]) : []);
    owner.encounter?.setActive(false);
    const spawns = def.waves ? [...def.actors.filter(a => a.tag === "AKIR" || a.team === "ally"), ...def.waves[owner.wave].actors] : def.actors;
    for (const [tag, record] of owner.records) {
      const spawn = spawns.find(s => s.tag === tag);
      record.root.setEnabled(Boolean(spawn));
      if (!spawn) continue;
      record.animation.reset();
      if (owner.wave === 0 || tag !== "AKIR") {
        record.root.position.set(spawn.x, spawn.y, spawn.z);
        record.actor.setYaw(spawn.yaw ?? 0);
      }
    }
    const player = owner.records.get("AKIR");
    const enemies = spawns.filter(s => s.tag !== "AKIR").map((spawn, index) => {
      const record = owner.records.get(spawn.tag);
      const archetype = record.archetype || resolveCombatArchetype({ tag: spawn.tag, index });
      return {
        id: spawn.tag,
        name: def.actorDefinitions.find(a => a.actorCode === spawn.tag).label,
        actor: record.actor,
        team: spawn.team === "ally" ? "player" : "enemy",
        archetype: archetype.id,
        archetypeLabel: archetype.label,
        combatOptions: {
          maxHealth: spawn.health,
          minimumHealth: def.training || def.practiceDurationMs ? 1 : (spawn.minimumHealth ?? 0),
          damageScale: spawn.damageScale ?? 1,
          archetype: archetype.id,
        },
        ai: def.training
          ? new CombatTrainingCoach(def.training)
          : new TacticalCombatAI({ archetype }),
        speedScale: def.enemySpeed / 3,
      };
    });
    owner.encounter = new CombatEncounterRuntime({ input: owner.input, playerActor: player.actor, enemies,
      playerOptions: {
        id: "AKIR",
        maxHealth: def.actors[0].health,
        minimumHealth: def.training || def.practiceDurationMs ? 1 : 0,
        allowedMoveIds: owner.playerMoveIds,
        proficiency: 0,
        moveProficiency: this.getMoveProficiency(),
        trackProficiency: true,
      },
      preservePlacement: true, autoRematch: false, allowControlExit: false, waitForFirstAttack: false,
      maxAttackers: def.maxAttackers, sounds: this.sounds, effects: owner.effects,
      reactionSequences: PLAYER_COMBAT_CONFIG.reactions,
      reactionBanks: PLAYER_COMBAT_CONFIG.reactionBanks,
      hitstopEnabled: true,
      onImpact: detail => this.combatCamera.recordImpact(detail),
      onProficiencyChanged: map => this.saveMoveProficiency(map),
      projectTargets: entries => owner.indicator.projectTargets(entries),
      onStateChanged: snapshot => this.onStateChanged(snapshot),
    });
    owner.encounter.setActive(true);
    // Select the taught move just as the regular move scroll does when native
    // inputs have overlapping aliases; command recognition remains shared.
    if(def.training)setCombatCommandOverride(owner.encounter.player,def.training.moveId);
    for (const c of owner.encounter.combat.combatants.values()) {
      if (oldHealth.has(c.id)) c.health = oldHealth.get(c.id);
    }
    owner.waveDelay = null;
    owner.intro = (def.waves?.[owner.wave].introMs || 0) / 1000;
    this.frameTarget();
  }

  frameTarget() {
    const owner = this.active, encounter = owner.encounter;
    const boss = owner.definition.waves?.[owner.wave].bossTag;
    if (boss) encounter.player.targetId = boss;
    const p = encounter.playerActor.position(), e = encounter.enemyActor.position();
    const controller = this.getController();
    controller.cameraYaw = Math.atan2(p.x - e.x, p.z - e.z) + openingCameraOffset(controller);
    avoidObstructedOpeningCamera(controller,[...owner.records.values()].map(record=>record.root),e,
      ()=>owner.indicator.projectTargets([encounter.selectedEnemy])[0]);
    this.combatCamera.syncFromOpeningPose(controller, encounter);
  }

  action(command) {
    const owner = this.active;
    if (!owner?.serverView.ready || owner.outcome) return;
    // Touch buttons enter the same tokens as physical controls. Holding the
    // on-screen guard must modify attacks too, not merely raise Ryo's guard.
    const commands = Array.isArray(command) ? command : [command];
    const attack = ["hand", "leg", "throw"].includes(commands[0]);
    const bindings = owner.input.getBindings();
    const temporaryGuard = owner.guard && !owner.input.held.has(bindings.guard);
    if (temporaryGuard) owner.input.held.add(bindings.guard);
    owner.input.pressed.push(...(attack
      ? [...owner.input.attackTokens(commands[0], bindings), ...commands.slice(1)]
      : commands));
    if (temporaryGuard) owner.input.held.delete(bindings.guard);
  }
  setGuard(value) { if (this.active) this.active.guard = Boolean(value); }

  sendIntent(owner, kind) {
    return this.onIntent(`${owner.definition.training ? "challenge" : "combat"}_${kind}`, owner.token,
      kind === "result" ? { outcome: owner.outcome } : null);
  }

  publish() {
    const owner = this.active;
    if (!owner?.encounter) return;
    const { definition: def, encounter: e } = owner;
    const durationMs = def.practiceDurationMs ?? def.timeoutMs;
    owner.view = { id: def.id, token: owner.token, label: def.label, ready: owner.serverView.ready,
      training: def.training ? trainingInstructions(def.training, owner.input.getBindings()) : null,
      practice: Boolean(def.practiceDurationMs), remainingMs: durationMs == null ? null : Math.max(0, durationMs - owner.elapsed * 1000),
      wave: owner.wave + 1, waveCount: def.waves?.length || 1, waveLabel: def.waves?.[owner.wave].label,
      bossTag: def.waves?.[owner.wave].bossTag, intro: owner.intro > 0,
      defeated: owner.defeated + e.opponents.filter(a => a.combatant.defeated).length,
      totalOpponents: def.waves?.reduce((sum, wave) => sum + wave.actors.length, 0),
      actors: [{ id: "AKIR", combatant: e.player }, ...e.enemies].map(({ id, combatant: c }) => ({
        tag: id, x: c.x, z: c.z, health: Math.ceil(c.health), maxHealth: c.maxHealth, team: c.team === "player" && id !== "AKIR" ? "ally" : c.team,
      })),
    };
    this.onViewChanged(owner.view);
  }

  update(transaction, deltaSeconds) {
    const owner = this.active;
    if (!owner || owner.transaction !== transaction) return true;
    // This is a lease keepalive, not a stream of gameplay input. It also keeps
    // long asset preparation alive; the server caps preparation, not gameplay.
    if (this.now() - owner.pollAt >= 5000 && !owner.sentResult) {
      const action = owner.prepared && !owner.serverView.ready ? "ready" : "poll";
      if (this.sendIntent(owner, action)) owner.pollAt = this.now();
    }
    if (!owner.prepared || !owner.serverView.ready) return true;
    const dt = Math.min(.1, Math.max(0, deltaSeconds));
    const { encounter: e, definition: def } = owner;
    const controller = this.getController();
    if (!owner.outcome) {
      owner.elapsed += dt;
      owner.intro = Math.max(0, owner.intro - dt);
      const keys = new Set(), bindings = owner.input.getBindings();
      for (const [binding, key, arrow] of [
        ["up", "KeyW", "ArrowUp"],
        ["down", "KeyS", "ArrowDown"],
        ["left", "KeyA", "ArrowLeft"],
        ["right", "KeyD", "ArrowRight"],
      ]) {
        if (owner.input.held.has(bindings[binding]) || owner.input.held.has(arrow)) {
          keys.add(key);
        }
      }
      const externalMove = this.getMovementInput?.() || null;
      const touch = controller?.touchInput;
      const touchActive = Boolean(
        touch && ((touch.x || 0) ** 2 + (touch.y || 0) ** 2) > 1e-4,
      );
      const analogInput = touchActive
        ? { x: touch.x || 0, y: touch.y || 0 }
        : (externalMove && ((externalMove.x || 0) ** 2 + (externalMove.y || 0) ** 2) > 1e-4
          ? { x: externalMove.x || 0, y: externalMove.y || 0 }
          : null);
      const runHeld = Boolean(
        owner.input.running
        || owner.input.held.has(bindings.run)
        || (bindings.run === "ShiftLeft" && owner.input.held.has("ShiftRight"))
        || controller?.touchRunning
        || externalMove?.run,
      );
      let moving = false;
      if (owner.intro === 0 && owner.waveDelay === null) {
        if (!e.playerMovementLocked && !e.player.defeated && !e.hitstopActive) {
          const movement = targetRelativeMovement(keys, e.playerTargetYaw() ?? e.player.yaw, analogInput);
          const speed = def.playerSpeed * (runHeld ? 1.5 : 1);
          moving = movement.lengthSquared() > 0;
          if (moving) {
            const dx = movement.x * speed * dt;
            const dz = movement.z * speed * dt;
            if (typeof e.playerActor.moveBy === "function") {
              e.playerActor.moveBy(dx, dz);
            } else {
              const p = e.playerActor.position();
              e.playerActor.setCombatPosition(p.x + dx, p.z + dz, e.playerActor.yaw());
            }
          }
        }
        const buttonGuard = owner.guard && !owner.input.held.has(bindings.guard);
        if (buttonGuard) owner.input.held.add(bindings.guard);
        const oldHealth = e.player.health;
        const events = e.update(dt);
        if(def.training && completedTrainingMove(def.training, events || [], e.player.id))owner.outcome="success";
        if (e.player.health < oldHealth) owner.damagedAt = owner.elapsed;
        // Retain Story's authored recovery: four HP/sec after three seconds
        // without damage. Practice and any future PvP rules do not inherit it.
        if (!e.player.defeated && owner.elapsed - owner.damagedAt > 3) {
          e.player.health = Math.min(e.player.maxHealth, e.player.health + dt * 4);
        }
        if (buttonGuard) owner.input.held.delete(bindings.guard);
      } else owner.input.discardCommands();
      const animationDt = e.hitstopActive ? 0 : dt;
      for (const [tag, record] of owner.records) {
        const c = e.combat.combatants.get(tag);
        if (!c) continue;
        // Paired root motion owns its exact frame positions. Clamp ordinary
        // locomotion only; clipping a throw's two roots independently breaks it.
        if (!c.action && !c.reaction) {
          const p = record.actor.position(), b = def.bounds;
          record.actor.setCombatPosition(Math.max(b.minX, Math.min(b.maxX, p.x)), Math.max(b.minZ, Math.min(b.maxZ, p.z)), record.actor.yaw());
        }
        const state = tag === "AKIR"
          ? combatPlayerAnimationState(e, { moving, combatDirection: targetRelativeMovementDirection(keys, analogInput) })
          : isGuarding(c)
            ? "combatGuard"
            : e.enemies.find(entry => entry.id === tag).movementState || "combatStance";
        record.animation.update(animationDt, state);
        if (record.model?.renderRoot) {
          this.updateSecondaryMotion?.(record.model.renderRoot, dt);
        }
      }
      if (e.player.defeated) owner.outcome = "defeated";
      else if (def.practiceDurationMs && owner.elapsed * 1000 >= def.practiceDurationMs) owner.outcome = "practiced";
      else if (!def.training && def.timeoutMs != null && owner.elapsed * 1000 >= def.timeoutMs) owner.outcome = "failure";
      else if (e.enemiesDefeated && !e.playerMovementLocked) {
        if (!def.waves || owner.wave === def.waves.length - 1) owner.outcome = "success";
        else {
          owner.waveDelay ??= (def.waveDelayMs || 0) / 1000;
          owner.waveDelay -= dt;
          if (owner.waveDelay <= 0) {
            owner.defeated += e.opponents.length;
            owner.wave++;
            this.startWave(owner);
          }
        }
      }
      owner.feedback += dt;
      if (owner.feedback >= .1) { owner.feedback = 0; this.publish(); this.onStateChanged(e.snapshot()); }
    }
    const combatFraming = this.combatCamera.update(controller, e, dt);
    controller.updateCamera(Math.max(.01, dt), combatFraming);
    if (owner.outcome && !owner.sentResult) {
      owner.input.discardCommands();
      this.publish();
      if (this.sendIntent(owner, "result")) owner.sentResult = true;
    }
    return true;
  }

  finish(transaction) {
    const owner = this.active;
    if (!owner || owner.transaction !== transaction) return false;
    this.active = null;
    this.combatCamera.reset();
    owner.clearLateObjects = owner.loadingObjects === true;
    owner.controller.abort(new DOMException("Combat presentation released", "AbortError"));
    owner.input?.dispose();
    owner.indicator?.dispose();
    owner.effects?.dispose();
    try {
      owner.encounter?.setActive(false);
      for (const record of owner.records?.values() || []) record.animation.reset();
    } finally {
      // Scheduled actors may have a source-order quaternion; combat borrows
      // yaw-only orientation, then returns the original object before the
      // presentation owner restores its saved components (also on load error).
      for (const [root, quaternion] of owner.orientations || []) root.rotationQuaternion = quaternion;
      try { if (!owner.loadingObjects) owner.objects?.clear(); }
      finally { try { if (owner.actorsBegun) this.actors.end(owner, "stopped"); }
        finally { try { if (owner.musicTrack) this.musicControls.stopTemporaryTrack(owner.musicTrack); }
          finally { this.restorePlayerState(owner.snapshot); } } }
    }
    return true;
  }
}
