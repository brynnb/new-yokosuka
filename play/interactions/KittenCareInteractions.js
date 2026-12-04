import {
  buildKittenCareRequest,
  computeKittenHungerState,
  formatKittenCareOutcome,
  lookupKittenFood,
  lookupKittenNameChoice,
  selectBestOwnedKittenFood,
} from "../../src/KittenCareCatalog.js";

function createRequestId(prefix = "kitten") {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Client-side controller for Yamanose shrine kitten care (naming, daily feeding
 * with inventory food items, petting, and status/affection feedback).
 * Designed to run as a fallback after authored Story events so existing
 * Yamanose shrine Yarn scripts always take priority when eligible.
 */
export class KittenCareInteractions {
  constructor({
    sendMessage = null,
    getCharacter = () => null,
    getInventory = () => [],
    showHint = null,
    onStateUpdated = null,
    onResult = null,
  } = {}) {
    this.sendMessage = typeof sendMessage === "function" ? sendMessage : null;
    this.getCharacter = typeof getCharacter === "function" ? getCharacter : () => null;
    this.getInventory = typeof getInventory === "function" ? getInventory : () => [];
    this.showHint = typeof showHint === "function" ? showHint : null;
    this.onStateUpdated = typeof onStateUpdated === "function" ? onStateUpdated : null;
    this.onResult = typeof onResult === "function" ? onResult : null;
    this.pending = new Map();
    this.lastState = null;
  }

  canHandle(inspectable, world) {
    if (!inspectable) return false;
    const worldId = String(world?.id || "").toLowerCase();
    const area = String(world?.nativeArea || "").toUpperCase();
    if (worldId !== "yamanose" && area !== "JU00") return false;
    const tag = String(inspectable.objectTag || "").toUpperCase();
    const model = String(inspectable.root?._filename || "").toUpperCase();
    if (tag !== "CATM" && !model.includes("KC1_M")) return false;
    const character = this.getCharacter();
    if (character?.kitten?.adopted || character?.storyFlags?.["story.s1.kitten-adopted.completed"]) {
      return false;
    }
    return true;
  }

  interact() {
    const character = this.getCharacter();
    const inventory = this.getInventory();
    const current = computeKittenHungerState(
      character?.kitten || this.lastState,
      character?.storyTimeMs ?? null,
    );
    if (current.adopted) {
      this.showHint?.("Megumi has already taken the kitten home.");
      return null;
    }
    if (current.hungry) {
      const food = selectBestOwnedKittenFood(inventory);
      if (food) {
        return this.requestFeed(food.key);
      }
      const label = current.name || "The kitten";
      this.showHint?.(
        `${label} looks hungry. Bring Milk, Dried Fish, Sliced Fish, Canned Tuna, Squid Legs, or Salami from Tomato Convenience Store or Abe Store.`,
      );
      return this.requestPet();
    }
    return this.requestPet();
  }

  requestStatus({ requestId = createRequestId("kitten") } = {}) {
    const payload = buildKittenCareRequest({ requestId, action: "status" });
    this.pending.set(requestId, payload);
    this.sendMessage?.(payload);
    return payload;
  }

  requestName(nameChoice, { requestId = createRequestId("kitten") } = {}) {
    const choice = lookupKittenNameChoice(nameChoice);
    if (!choice) {
      throw new Error(`Unknown kitten name choice: ${nameChoice}`);
    }
    const payload = buildKittenCareRequest({
      requestId,
      action: "name",
      nameChoice: choice.key,
    });
    this.pending.set(requestId, payload);
    this.sendMessage?.(payload);
    return payload;
  }

  requestFeed(foodKey, { requestId = createRequestId("kitten") } = {}) {
    const food = lookupKittenFood(foodKey);
    if (!food) {
      throw new Error(`Unknown kitten food item: ${foodKey}`);
    }
    const payload = buildKittenCareRequest({
      requestId,
      action: "feed",
      foodKey: food.key,
    });
    this.pending.set(requestId, payload);
    this.sendMessage?.(payload);
    return payload;
  }

  requestPet({ requestId = createRequestId("kitten") } = {}) {
    const payload = buildKittenCareRequest({ requestId, action: "pet" });
    this.pending.set(requestId, payload);
    this.sendMessage?.(payload);
    return payload;
  }

  handleResult(message) {
    if (!message || message.type !== "kitten_care_result") return null;
    this.pending.delete(message.requestId);
    if (message.kitten) {
      this.lastState = message.kitten;
    }
    this.onStateUpdated?.(message);
    const presentation = formatKittenCareOutcome(message);
    this.showHint?.(presentation.bannerText);
    this.onResult?.(message, presentation);
    return presentation;
  }
}
