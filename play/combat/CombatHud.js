import { runtimeAssetUrl } from "../../src/RuntimeAssets.js";
import {
  DEFAULT_GUARD_STABILITY,
  MARTIAL_ARTS_FOLLOWUP_STAGES,
  MARTIAL_ARTS_MOVES,
  MARTIAL_ARTS_STRINGS,
  combatMoveTier,
  formatCombatCommand,
} from "../../src/MartialArtsCombat.js";
import {
  combatCommandGroups,
  maximumCombatCommandGroupCount,
  trimCombatCommandGroups,
} from "./CombatCommandDisplay.js";
import { bindCombatMoveWheel } from "./CombatMoveScroll.js";
const combatDragonUrl = runtimeAssetUrl("play/assets/combat/energy/bgdragon.png");
const combatGreenBeadUrl = runtimeAssetUrl("play/assets/combat/energy/tama12_G.png");
const combatEmptyBeadUrl = runtimeAssetUrl("play/assets/combat/energy/tama12_K.png");
const combatRedBeadUrl = runtimeAssetUrl("play/assets/combat/energy/tama12_R.png");
const combatYellowBeadUrl = runtimeAssetUrl("play/assets/combat/energy/tama12_Y.png");

const HEALTH_BEAD_COUNT = 20;
const MAX_VISIBLE_INPUTS = maximumCombatCommandGroupCount([
  ...Object.values(MARTIAL_ARTS_MOVES).map(
    move => move.displayInput || move.input,
  ),
  ...MARTIAL_ARTS_STRINGS.map(string => string.input),
  ...Object.values(MARTIAL_ARTS_FOLLOWUP_STAGES).map(stage => stage.input),
]);

export class CombatHud {
  constructor({ dom, getController, getEncounter }) {
    this.dom = dom;
    this.getController = getController;
    this.getEncounter = getEncounter;
    this.proficiencyElements = new Map();
    this.lastProficiency = new Map();
  }

  initialize() {
    this.populateHealthGauge(this.dom.combatPlayerGauge);
    this.populateHealthGauge(this.dom.combatEnemyGauge);
    this.populateMoveList();
    bindCombatMoveWheel(this.dom.combatMoveList);
  }

  renderCommands(target, commands) {
    target.replaceChildren();
    commands.forEach((input, commandIndex) => {
      if (commandIndex > 0) {
        const arrow = document.createElement("span");
        arrow.className = "combat-command-arrow";
        arrow.textContent = "\u2192";
        target.append(arrow);
      }
      for (const group of combatCommandGroups(input)) {
        const keycap = document.createElement("span");
        keycap.className = "combat-keycap";
        keycap.textContent = formatCombatCommand(group);
        target.append(keycap);
      }
    });
    target.setAttribute(
      "aria-label",
      commands.length > 0
        ? commands.map(formatCombatCommand).join(" then ")
        : "No command entered",
    );
  }

  populateHealthGauge(gauge) {
    if (!gauge) return;
    const sigil = gauge.querySelector(".combat-health-sigil");
    const beads = gauge.querySelector(".combat-health-beads");
    sigil.src = combatDragonUrl;
    beads.replaceChildren();
    for (let index = 0; index < HEALTH_BEAD_COUNT; index += 1) {
      const bead = document.createElement("img");
      const angle = -Math.PI / 2 + (index / HEALTH_BEAD_COUNT) * Math.PI * 2;
      bead.className = "combat-health-bead";
      bead.alt = "";
      bead.draggable = false;
      bead.style.setProperty("--bead-x", `${48 + Math.cos(angle) * 39}px`);
      bead.style.setProperty("--bead-y", `${48 + Math.sin(angle) * 39}px`);
      beads.append(bead);
    }
  }

  updateHealthGauge(gauge, health, maximumHealth, healthyBeadUrl) {
    if (!gauge) return;
    const safeMaximum = Math.max(1, maximumHealth);
    const orbHealth = (
      Math.max(0, Math.min(safeMaximum, health)) / safeMaximum
    ) * HEALTH_BEAD_COUNT;
    const fullOrbs = Math.floor(orbHealth + 1e-6);
    const hasPartialOrb = orbHealth - fullOrbs > 1e-6;
    for (const [index, bead] of [
      ...gauge.querySelectorAll(".combat-health-bead"),
    ].entries()) {
      bead.src = index < fullOrbs
        ? healthyBeadUrl
        : index === fullOrbs && hasPartialOrb
          ? combatYellowBeadUrl
          : combatEmptyBeadUrl;
    }
    gauge.setAttribute("aria-valuemin", "0");
    gauge.setAttribute("aria-valuemax", String(maximumHealth));
    gauge.setAttribute("aria-valuenow", String(health));
    const label = gauge.querySelector("strong")?.textContent?.trim() || gauge.textContent.trim();
    gauge.title = `${label} ${health} / ${maximumHealth}`;
  }

  update(snapshot) {
    const { dom } = this;
    if (!dom.combatHud) return;
    const moves = this.getEncounter()?.playerMoves || MARTIAL_ARTS_MOVES;
    if (moves !== this.moveListMoves) this.populateMoveList(moves);
    const controlsActive = Boolean(snapshot.active && snapshot.controlsActive);
    dom.app.classList.toggle("combat-controls-active", controlsActive);
    dom.combatHud.hidden = !controlsActive;
    dom.combatPlayerGauge.hidden = !controlsActive;
    dom.combatEnemyGauge.hidden = !controlsActive;
    const targetLabel = dom.combatEnemyGauge.querySelector("strong");
    if (targetLabel) targetLabel.textContent = snapshot.targetName;
    if (dom.combatEnemyStyle) {
      const styleLabel = snapshot.enemyArchetypeLabel || "";
      dom.combatEnemyStyle.textContent = styleLabel;
      dom.combatEnemyStyle.hidden = !controlsActive || !styleLabel;
    }
    dom.combatEnemyGauge.setAttribute("aria-label", `${snapshot.targetName} health`);
    dom.combatEnemyGauge.dataset.targetId = snapshot.targetId || "";
    if (dom.combatModeControlLabel) {
      dom.combatModeControlLabel.textContent = "Toggle Combat";
    }
    const controller = this.getController();
    if (controller) {
      controller.options.inputContext = controlsActive
        ? "combat"
        : "exploration";
      // Health/target feedback updates must not release held movement keys.
      if (this.controlsActive !== controlsActive) controller.keys.clear();
      controller.options.runEnabled = true;
      controller.options.toggleRun = !controlsActive;
      controller.options.toggleAutoRunKey = controlsActive ? null : "KeyQ";
      if (controlsActive) controller.autoRun = false;
    }
    this.controlsActive = controlsActive;
    for (const button of dom.combatMoveList?.querySelectorAll(
      "button[data-position-condition]",
    ) || []) {
      const available = (
        button.dataset.positionCondition === snapshot.playerOpponentPosition
      );
      button.classList.toggle("position-unavailable", !available);
      button.setAttribute("aria-disabled", String(!available));
    }
    this.updateHealthGauge(
      dom.combatPlayerGauge,
      snapshot.playerHealth,
      snapshot.playerMaxHealth,
      combatGreenBeadUrl,
    );
    this.updateHealthGauge(
      dom.combatEnemyGauge,
      snapshot.enemyHealth,
      snapshot.enemyMaxHealth,
      combatRedBeadUrl,
    );
    this.updateGuardMeter(snapshot, controlsActive);
    this.updateStatusCue(snapshot, controlsActive);
    this.updateMoveProficiency(snapshot.playerMoveProficiency);
    if (!dom.combatCommandFeedback) return;
    const inputTokens = trimCombatCommandGroups(
      snapshot.playerInputTokens || [],
      MAX_VISIBLE_INPUTS,
    );
    this.renderCommands(
      dom.combatCommandKeys,
      inputTokens.length > 0 ? [inputTokens] : [],
    );
    dom.combatCommandMove.textContent = snapshot.playerResolvedMoveLabel || "";
    const commandMissed = Boolean(snapshot.playerCommandMissed);
    const commandConnected = Boolean(snapshot.playerCommandConnected);
    if (dom.combatCommandResult) {
      dom.combatCommandResult.textContent = commandMissed
        ? "MISSED"
        : commandConnected && Number.isFinite(snapshot.playerCommandDamage)
          ? `${snapshot.playerCommandDamage} DAMAGE`
          : "";
    }
    dom.combatCommandFeedback.classList.toggle(
      "locked",
      Boolean(snapshot.playerCommandLocked)
        && !commandConnected
        && !commandMissed,
    );
    dom.combatCommandFeedback.classList.toggle("connected", commandConnected);
    dom.combatCommandFeedback.classList.toggle("missed", commandMissed);
    dom.combatCommandFeedback.hidden = !controlsActive || (
      inputTokens.length === 0 && !snapshot.playerResolvedMoveLabel
    );
  }

  updateGuardMeter(snapshot, controlsActive) {
    const { dom } = this;
    const maxStability = Number.isFinite(snapshot.playerMaxGuardStability) && snapshot.playerMaxGuardStability > 0
      ? snapshot.playerMaxGuardStability
      : DEFAULT_GUARD_STABILITY;
    const stability = Number.isFinite(snapshot.playerGuardStability)
      ? Math.max(0, Math.min(maxStability, snapshot.playerGuardStability))
      : maxStability;
    const ratio = stability / maxStability;
    const broken = Boolean(snapshot.playerGuardBroken);
    if (dom.combatPlayerGauge) {
      dom.combatPlayerGauge.classList.toggle("guard-broken", broken);
      dom.combatPlayerGauge.classList.toggle("guard-strained", !broken && ratio < 0.45);
    }
    if (dom.combatGuardMeterFill) {
      dom.combatGuardMeterFill.style.width = `${Math.round(ratio * 100)}%`;
    }
    if (dom.combatGuardMeter) {
      dom.combatGuardMeter.hidden = !controlsActive;
    }
  }

  updateStatusCue(snapshot, controlsActive) {
    const { dom } = this;
    if (!dom.combatStatusCue) return;
    if (!controlsActive) {
      dom.combatStatusCue.hidden = true;
      dom.combatStatusCue.textContent = "";
      dom.combatStatusCue.classList.remove("throw-escape", "guard-broken");
      return;
    }
    if (snapshot.playerThrowEscapeActive) {
      const usingGamepad = dom.worldControlsHud?.dataset?.inputDevice === "gamepad";
      dom.combatStatusCue.textContent = usingGamepad
        ? "THROW ESCAPE! Press B"
        : "THROW ESCAPE! Press L";
      dom.combatStatusCue.classList.add("throw-escape");
      dom.combatStatusCue.classList.remove("guard-broken");
      dom.combatStatusCue.hidden = false;
      return;
    }
    if (snapshot.playerGuardBroken) {
      dom.combatStatusCue.textContent = "GUARD BROKEN!";
      dom.combatStatusCue.classList.add("guard-broken");
      dom.combatStatusCue.classList.remove("throw-escape");
      dom.combatStatusCue.hidden = false;
      return;
    }
    dom.combatStatusCue.hidden = true;
    dom.combatStatusCue.textContent = "";
    dom.combatStatusCue.classList.remove("throw-escape", "guard-broken");
  }

  updateMoveProficiency(proficiencyMap) {
    if (!proficiencyMap || this.proficiencyElements.size === 0) return;
    const tierLabels = {
      novice: "Novice",
      intermediate: "Inter.",
      expert: "Expert",
    };
    for (const [moveId, elements] of this.proficiencyElements) {
      const raw = Number(proficiencyMap[moveId]);
      const value = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0;
      if (this.lastProficiency.get(moveId) === value) continue;
      this.lastProficiency.set(moveId, value);
      const tier = combatMoveTier(value);
      elements.tierEl.textContent = tierLabels[tier] || "Novice";
      elements.tierEl.dataset.tier = tier;
      elements.fillEl.style.width = `${value}%`;
      elements.fillEl.dataset.tier = tier;
      elements.rowEl.dataset.proficiency = String(value);
      elements.rowEl.dataset.tier = tier;
    }
  }

  populateMoveList(moves = this.getEncounter()?.playerMoves || MARTIAL_ARTS_MOVES) {
    const { dom } = this;
    if (!dom.combatMoveList) return;
    this.moveListMoves = moves;
    this.proficiencyElements.clear();
    this.lastProficiency.clear();
    dom.combatMoveList.replaceChildren();
    if (dom.combatMoveCount) dom.combatMoveCount.textContent = "Moves List";
    const commandWithFollowups = (move) => {
      const commands = [move.displayInput];
      let parentMoveId = move.id;
      const visited = new Set();
      while (!visited.has(parentMoveId)) {
        visited.add(parentMoveId);
        const stage = Object.values(MARTIAL_ARTS_FOLLOWUP_STAGES).find(
          candidate => candidate.parentMoveId === parentMoveId,
        );
        if (!stage) break;
        if (stage.input.length > 0) commands.push(stage.input);
        parentMoveId = stage.id;
      }
      return commands;
    };
    for (const category of ["hand", "leg", "throw"]) {
      const section = document.createElement("section");
      const heading = document.createElement("h3");
      heading.textContent = `${category} moves`;
      const list = document.createElement("ol");
      for (const move of Object.values(moves)) {
        if (move.category !== category) continue;
        const item = document.createElement("li");
        const info = document.createElement("div");
        info.className = "combat-move-info";
        const label = document.createElement("button");
        const mastery = document.createElement("div");
        mastery.className = "combat-move-mastery";
        const tierEl = document.createElement("span");
        tierEl.className = "combat-move-tier";
        tierEl.dataset.tier = "novice";
        tierEl.textContent = "Novice";
        const bar = document.createElement("span");
        bar.className = "combat-move-bar";
        const fillEl = document.createElement("span");
        fillEl.className = "combat-move-bar-fill";
        fillEl.dataset.tier = "novice";
        fillEl.style.width = "0%";
        bar.append(fillEl);
        mastery.append(tierEl, bar);
        const command = document.createElement("code");
        label.type = "button";
        label.textContent = move.label;
        label.dataset.moveId = move.id;
        label.title = `Perform ${move.label}`;
        if (move.positionCondition) {
          label.dataset.positionCondition = move.positionCondition;
        }
        label.onclick = () => this.getEncounter()?.performPlayerMove(move.id);
        this.renderCommands(command, commandWithFollowups(move));
        info.append(label, mastery);
        item.append(info, command);
        list.append(item);
        this.proficiencyElements.set(move.id, { tierEl, fillEl, rowEl: item });
      }
      section.append(heading, list);
      dom.combatMoveList.append(section);
    }
    const stringsSection = document.createElement("section");
    const stringsHeading = document.createElement("h3");
    const stringsList = document.createElement("ol");
    stringsHeading.textContent = "Combo strings";
    for (const string of MARTIAL_ARTS_STRINGS) {
      const item = document.createElement("li");
      const label = document.createElement("button");
      const command = document.createElement("code");
      label.type = "button";
      label.textContent = string.label;
      label.title = `Perform ${string.label}`;
      label.onclick = () => this.getEncounter()?.performPlayerString(string.id);
      this.renderCommands(command, [string.input]);
      item.append(label, command);
      stringsList.append(item);
    }
    stringsSection.append(stringsHeading, stringsList);
    dom.combatMoveList.append(stringsSection);
  }
}
