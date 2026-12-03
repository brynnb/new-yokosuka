import worldActionVignettesData from "../data/world-action-vignettes.json" with { type: "json" };
import { INTERACTION_EMOTES } from "../config/animations.js";

const EMOTE_BY_ID = new Map(INTERACTION_EMOTES.map(emote => [emote.id, emote]));
const VIGNETTES = Object.freeze(worldActionVignettesData.vignettes || []);
const VIGNETTE_BY_ID = new Map(VIGNETTES.map(vignette => [vignette.id, vignette]));

function matchesArea(vignette, area) {
  if (!Array.isArray(vignette.areas) || vignette.areas.length === 0) return true;
  if (vignette.areas.includes("*")) return true;
  const normalized = String(area || "").toUpperCase();
  return Boolean(normalized) && vignette.areas.includes(normalized);
}

function matchesExactTag(value, tags) {
  if (!value || !Array.isArray(tags) || tags.length === 0) return false;
  const upper = String(value).trim().toUpperCase();
  return tags.some(tag => upper === String(tag).trim().toUpperCase());
}

function matchesAnyPattern(value, patterns) {
  if (!value || !Array.isArray(patterns) || patterns.length === 0) return false;
  const upper = String(value).toUpperCase();
  return patterns.some(pattern => upper.includes(String(pattern).toUpperCase()));
}

export function resolveWorldActionVignette(area, target = {}) {
  const objectTag = String(target.objectTag || target.tag || "");
  const modelName = String(target.model || target.root?._filename || "");
  const label = String(target.label || target.lockedMessage || target.hint || "");
  const isLockedDoor = Boolean(target.isLockedDoor);

  for (const vignette of VIGNETTES) {
    if (!matchesArea(vignette, area)) continue;
    if (isLockedDoor && vignette.onLockedDoor) return vignette;
    if (vignette.onLockedDoor) continue;
    if (
      matchesExactTag(objectTag, vignette.objectTags)
      || matchesAnyPattern(modelName, vignette.modelPatterns)
      || matchesAnyPattern(objectTag, vignette.tagPatterns)
      || matchesAnyPattern(modelName, vignette.tagPatterns)
      || matchesAnyPattern(label, vignette.labelPatterns)
    ) {
      return vignette;
    }
  }
  return null;
}

/**
 * Data-driven runtime for everyday Shenmue I world-action vignettes
 * (M_JOMO / M_D000 / M_FREE player action emotes: light cords, switches,
 * altar prayer, dojo bow, bed rest, chair sit, door knock, watch check,
 * jukebox, Bunkado gong, shop raffle, and street phone booth).
 */
export class WorldActionVignetteRuntime {
  constructor({
    playEmote = null,
    showHint = null,
    acquireThirdPersonView = null,
  } = {}) {
    this.playEmote = typeof playEmote === "function" ? playEmote : null;
    this.showHint = typeof showHint === "function" ? showHint : null;
    this.acquireThirdPersonView = typeof acquireThirdPersonView === "function"
      ? acquireThirdPersonView
      : null;
    this.lastTriggered = null;
  }

  resolve(area, target) {
    return resolveWorldActionVignette(area, target);
  }

  triggerById(vignetteId, context = {}) {
    const vignette = VIGNETTE_BY_ID.get(vignetteId);
    if (!vignette) return { played: false, vignette: null, emoteId: null };
    return this.#execute(vignette, context);
  }

  triggerForTarget(area, target) {
    const vignette = resolveWorldActionVignette(area, target);
    if (!vignette) return { played: false, vignette: null, emoteId: null };
    return this.#execute(vignette, { area, target });
  }

  #execute(vignette, context) {
    const emote = EMOTE_BY_ID.get(vignette.emoteId);
    let played = false;
    if (emote && this.playEmote) {
      const releaseThirdPersonView = this.acquireThirdPersonView?.() || null;
      const callerOnComplete = typeof context?.onComplete === "function"
        ? context.onComplete
        : null;
      let viewReleased = false;
      const releaseView = () => {
        if (viewReleased) return;
        viewReleased = true;
        if (typeof releaseThirdPersonView === "function") {
          releaseThirdPersonView();
        }
      };
      played = Boolean(
        this.playEmote(emote, null, {
          worldActionVignette: vignette.id,
          ...context,
          onComplete: (result) => {
            releaseView();
            callerOnComplete?.(result);
          },
        }),
      );
      if (!played) {
        releaseView();
      }
    }
    const hintText = context?.hint ?? vignette.hint;
    if (hintText && this.showHint) {
      this.showHint(hintText);
    }
    this.lastTriggered = {
      id: vignette.id,
      emoteId: vignette.emoteId,
      played,
    };
    return {
      played,
      vignette,
      emoteId: vignette.emoteId,
    };
  }
}

export function createWorldActionVignetteRuntime(options) {
  return new WorldActionVignetteRuntime(options);
}
